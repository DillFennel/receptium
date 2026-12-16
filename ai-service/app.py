
from __future__ import annotations

import csv
import hashlib
import json
import logging
import os
import re
import time

import httpx
import numpy as np
from fastapi import FastAPI, Header, HTTPException, Response
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sentence_transformers import SentenceTransformer

try:  # лемматизация: «маслом кунжутным» == «масло кунжутное»; без pymorphy3 этот шаг пропускается
    import pymorphy3
    MORPH = pymorphy3.MorphAnalyzer()
except ImportError:
    MORPH = None

log = logging.getLogger("recipe-ai")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

# ---------- Настройки (можно менять через переменные окружения) ----------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
LLM_MODEL = os.getenv("LLM_MODEL", "qwen2.5:1.5b")
EMB_MODEL = os.getenv("EMB_MODEL", "deepvk/USER2-small")
QUERY_PREFIX = os.getenv("QUERY_PREFIX", "search_query: ")
DOC_PREFIX = os.getenv("DOC_PREFIX", "search_document: ")
CATALOG_PATH = os.getenv("CATALOG_PATH", os.path.join(BASE_DIR, "ingredient-catalog.json"))
DICT_PATH = os.getenv("DICT_PATH", os.path.join(BASE_DIR, "dictionary.csv"))
ALIASES_PATH = os.getenv("ALIASES_PATH", os.path.join(BASE_DIR, "aliases.csv"))
# Порог больше НЕ отбрасывает продукты: ниже него совпадение только помечается как неуверенное.
LOW_SCORE = float(os.getenv("LOW_SCORE", os.getenv("THRESHOLD", "0.6")))
TIMEOUT_S = float(os.getenv("TIMEOUT_S", "90"))
MAX_TEXT_LEN = int(os.getenv("MAX_TEXT_LEN", "4000"))   # по контракту model.openapi.json
MAX_ITEMS = int(os.getenv("MAX_ITEMS", "30"))            # не больше 30 id в include и в exclude
ALLOW_DEBUG = os.getenv("ALLOW_DEBUG", "0") == "1"

# Слова, которые LLM иногда возвращает, но это не продукты. Без порога они бы привязались к случайному ID.
NOT_FOOD = {"ужин", "обед", "завтрак", "перекус", "блюдо", "еда", "рецепт", "что-то", "что-нибудь",
            "продукт", "продукты", "ингредиент", "ингредиенты"}


def norm(s: str) -> str:
    """Нижний регистр, ё -> е, одиночные пробелы."""
    return re.sub(r"\s+", " ", s.strip().lower().replace("ё", "е"))


# ---------- Версия каталога ----------
def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


if os.getenv("CATALOG_VERSION"):
    CATALOG_VERSION = os.getenv("CATALOG_VERSION")
elif os.path.exists(CATALOG_PATH):
    CATALOG_VERSION = file_sha256(CATALOG_PATH)
else:
    raise RuntimeError(f"Не найден каталог {CATALOG_PATH}: версия словаря неизвестна (или задайте CATALOG_VERSION)")

# Словари должны быть собраны из этой же версии каталога (build_dictionaries.py пишет catalog_version.txt)
_built = os.path.join(os.path.dirname(DICT_PATH), "catalog_version.txt")
if not os.getenv("CATALOG_VERSION"):
    if not os.path.exists(_built) or open(_built, encoding="utf-8").read().strip() != CATALOG_VERSION:
        raise RuntimeError("Словари собраны из другой версии каталога: выполните python build_dictionaries.py")

# ---------- Словарь и синонимы (загружаются один раз при старте) ----------
def load_dictionary(path: str) -> dict[str, str]:
    names: dict[str, str] = {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            i, name = row["id"].strip(), norm(row["name"])
            if i in names:
                raise RuntimeError(f"{path}: повторяется id {i}")
            if name in names.values():
                raise RuntimeError(f"{path}: повторяется название «{name}»")
            names[i] = name
    return names


def load_aliases(path: str, names: dict[str, str]) -> dict[str, str]:
    if not os.path.exists(path):
        log.warning("Файл синонимов %s не найден, работаю без него", path)
        return {}
    aliases: dict[str, str] = {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            alias, i = norm(row["alias"]), row["id"].strip()
            if i not in names:
                raise RuntimeError(f"{path}: синоним «{alias}» ссылается на несуществующий id {i}")
            if alias in aliases and aliases[alias] != i:
                raise RuntimeError(f"{path}: синоним «{alias}» указан для двух id: {aliases[alias]} и {i}")
            aliases[alias] = i
    return aliases


NAMES = load_dictionary(DICT_PATH)          # id -> название
ALIASES = load_aliases(ALIASES_PATH, NAMES)  # синоним -> id
EXACT = {**ALIASES, **{name: i for i, name in NAMES.items()}}  # название важнее синонима

WORD_RE = re.compile(r"[a-zа-я0-9%]+(?:-[a-zа-я0-9]+)*")


def lemma_key(text: str) -> str | None:
    """Набор лемм без учёта порядка: «с маслом кунжутным» и «кунжутное масло» -> «кунжутный масло»."""
    if MORPH is None:
        return None
    lemmas = [MORPH.parse(w)[0].normal_form.replace("ё", "е") for w in WORD_RE.findall(norm(text))]
    lemmas = [w for w in lemmas if w not in {"с", "со", "и", "в", "на", "из"}]
    return " ".join(sorted(lemmas)) or None


LEMMA_INDEX: dict[str, str] = {}
if MORPH is not None:
    for _text, _i in [(n, i) for i, n in NAMES.items()] + list(ALIASES.items()):  # названия раньше синонимов
        LEMMA_INDEX.setdefault(lemma_key(_text), _i)
    LEMMA_INDEX.pop(None, None)
else:
    log.warning("pymorphy3 не установлен: поиск по леммам выключен (pip install pymorphy3)")

# Вектора считаются и для названий, и для синонимов; у каждого вектора свой id.
VEC_TEXTS = list(NAMES.values()) + list(ALIASES.keys())
VEC_IDS = np.array(list(NAMES.keys()) + list(ALIASES.values()))

print(f"Загружаю {EMB_MODEL}...")
encoder = SentenceTransformer(EMB_MODEL)
DICT_VECS = encoder.encode([DOC_PREFIX + t for t in VEC_TEXTS], normalize_embeddings=True)
print(f"Словарь: {len(NAMES)} продуктов, {len(ALIASES)} синонимов")

# ---------- Промпт ----------
SYSTEM_PROMPT = """Ты извлекаешь продукты из запроса пользователя для поиска рецептов.
Верни JSON с двумя списками:
- include: продукты, которые у пользователя ЕСТЬ или которые он ХОЧЕТ в блюде;
- exclude: продукты, которые нужно ИСКЛЮЧИТЬ ("без", "не люблю", "кроме", "аллергия на", "нет").
Правила:
- Бери только продукты, прямо упомянутые в тексте. Ничего не придумывай.
- Слова вроде "ужин", "блюдо", "что-нибудь", "рецепт" — не продукты, не включай их.
- Пиши продукт в начальной форме, единственном числе, нижнем регистре.
- Название из нескольких слов — ОДИН продукт, не дели его: "масло кунжутное", "филе куриное", "сыр твердый".
- Исправляй опечатки и сокращения: "куритца" -> "курица", "фил" -> "филе".
- Если продуктов нет, верни пустые списки.

Примеры:
"есть курица, рис и морковка" -> {"include": ["курица", "рис", "морковь"], "exclude": []}
"хочу что-то с грибами, но без лука и чеснока" -> {"include": ["грибы"], "exclude": ["лук", "чеснок"]}
"у меня аллергия на орехи, есть творог" -> {"include": ["творог"], "exclude": ["орехи"]}
"что приготовить на ужин?" -> {"include": [], "exclude": []}
"есть куриное фил, пожарю на кунжутном масле" -> {"include": ["филе куриное", "масло кунжутное"], "exclude": []}
"хочу с оливковым маслом, но без кунжута" -> {"include": ["масло оливковое"], "exclude": ["кунжут"]}
"""

SCHEMA = {
    "type": "object",
    "properties": {
        "include": {"type": "array", "items": {"type": "string"}},
        "exclude": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["include", "exclude"],
}


class LLMAnswer(BaseModel):
    include: list[str]
    exclude: list[str]


class ParseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")          # additionalProperties: false
    text: str = Field(..., min_length=1, max_length=MAX_TEXT_LEN, description="Текст пользователя")


# ---------- Логика ----------
def call_llm(text: str) -> LLMAnswer:
    try:
        r = httpx.post(
            f"{OLLAMA_URL}/api/chat",
            json={
                "model": LLM_MODEL,
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": text},
                ],
                "format": SCHEMA,          # Ollama обязана ответить по этой схеме
                "stream": False,
                "options": {"temperature": 0},
            },
            timeout=TIMEOUT_S,
        )
        r.raise_for_status()
    except httpx.TimeoutException:
        raise HTTPException(504, "Модель не ответила вовремя", headers={"X-Catalog-Version": CATALOG_VERSION})
    except httpx.HTTPError as e:
        raise HTTPException(503, f"Модель недоступна: {e}", headers={"X-Catalog-Version": CATALOG_VERSION})

    try:
        return LLMAnswer(**json.loads(r.json()["message"]["content"]))
    except (KeyError, json.JSONDecodeError, ValidationError):
        raise HTTPException(502, "Модель вернула некорректный ответ")


def clean(items: list[str]) -> list[str]:
    """Нормализация, без пустых строк, не-продуктов и дублей; порядок сохраняется."""
    seen, out = set(), []
    for it in items:
        it = norm(it)
        if it and it not in NOT_FOOD and it not in seen:
            seen.add(it)
            out.append(it)
    return out


def map_to_ids(items: list[str]) -> list[dict]:
    """Каждому продукту — ID: точное совпадение или ближайший по эмбеддингу. Ничего не отбрасывается."""
    matches: list[dict | None] = [None] * len(items)
    to_encode = []
    for k, item in enumerate(items):
        key = None if item in EXACT else lemma_key(item)
        if item in EXACT:
            i = EXACT[item]
            matches[k] = {"raw": item, "id": i, "name": NAMES[i], "via": "exact", "score": 1.0}
        elif key in LEMMA_INDEX:
            i = LEMMA_INDEX[key]
            matches[k] = {"raw": item, "id": i, "name": NAMES[i], "via": "lemmas", "score": 1.0}
        else:
            to_encode.append(k)

    if to_encode:
        vecs = encoder.encode([QUERY_PREFIX + items[k] for k in to_encode], normalize_embeddings=True)
        sims = vecs @ DICT_VECS.T
        for k, row in zip(to_encode, sims):
            best = int(np.argmax(row))
            i = str(VEC_IDS[best])
            matches[k] = {"raw": items[k], "id": i, "name": NAMES[i], "via": VEC_TEXTS[best],
                          "score": round(float(row[best]), 3)}
    return matches


# ---------- API ----------
app = FastAPI(title="Recipe AI service")


@app.get("/health")
def health():
    return {"status": "ok", "llm": LLM_MODEL, "embedder": EMB_MODEL, "catalog_version": CATALOG_VERSION,
            "dictionary": len(NAMES), "aliases": len(ALIASES), "lemma_keys": len(LEMMA_INDEX),
            "low_score": LOW_SCORE}


@app.post("/v1/parse-query")
def parse_query(req: ParseRequest, response: Response, debug: bool = False,
                x_catalog_version: str | None = Header(default=None)):
    version_header = {"X-Catalog-Version": CATALOG_VERSION}
    response.headers.update(version_header)
    if x_catalog_version is not None and x_catalog_version.strip() != CATALOG_VERSION:
        raise HTTPException(409, f"Несовместимый словарь: у сервиса {CATALOG_VERSION}", headers=version_header)

    text = req.text.strip()
    if not text:                                       # только пробелы: продуктов нет
        return {"include": [], "exclude": []}

    t0 = time.perf_counter()
    raw = call_llm(text)
    t_llm = time.perf_counter() - t0

    inc_m = map_to_ids(clean(raw.include))
    exc_m = map_to_ids(clean(raw.exclude))

    exclude = list(dict.fromkeys(m["id"] for m in exc_m))[:MAX_ITEMS]
    include = [i for i in dict.fromkeys(m["id"] for m in inc_m) if i not in exclude][:MAX_ITEMS]  # исключение важнее

    low = [m for m in inc_m + exc_m if m["score"] < LOW_SCORE]
    for m in low:
        log.info("неуверенное совпадение ингредиента (%.3f)", m["score"])

    result = {"include": include, "exclude": exclude}
    if debug and ALLOW_DEBUG:
        result["debug"] = {
            "llm_raw": raw.model_dump(),
            "include_matches": inc_m,
            "exclude_matches": exc_m,
            "low_confidence": low,
            "llm_seconds": round(t_llm, 2),
            "total_seconds": round(time.perf_counter() - t0, 2),
        }
    return result


# ---------- Простая страница для ручной проверки ----------
PAGE = """<!doctype html><html lang="ru"><meta charset="utf-8">
<title>Тест ИИ-сервиса</title>
<style>
 body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px}
 textarea{width:100%;height:80px;font-size:16px;padding:8px}
 button{margin-top:8px;padding:8px 20px;font-size:16px;cursor:pointer}
 pre{background:#f4f4f4;padding:12px;border-radius:6px;white-space:pre-wrap}
 .chips span{display:inline-block;margin:3px;padding:4px 10px;border-radius:14px}
 .inc{background:#d8f5d8}.exc{background:#f9d6d6}.low{outline:2px dashed #c90}
</style>
<h2>Тест разбора запроса</h2>
<textarea id="t">есть курица, помидорки и сыр, только без лука</textarea>
<button onclick="go()">Разобрать</button>
<div class="chips" id="chips"></div>
<pre id="out"></pre>
<script>
async function go(){
  const out=document.getElementById('out'), chips=document.getElementById('chips');
  out.textContent='Думаю...'; chips.innerHTML='';
  const r=await fetch('/v1/parse-query?debug=true',{method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({text:document.getElementById('t').value})});
  const j=await r.json();
  out.textContent=JSON.stringify(j,null,2);
  if(r.ok){
    const d=j.debug, info={};
    [...d.include_matches,...d.exclude_matches].forEach(m=>info[m.id]=m);
    const low=new Set(d.low_confidence.map(m=>m.id));
    const chip=(id,cls,sign)=>{const m=info[id];
      chips.innerHTML+='<span class="'+cls+(low.has(id)?' low':'')+'" title="'+id+' | «'+m.raw+'» → '+m.via+' ('+m.score+')">'
        +sign+' '+m.name+'</span>';};
    j.include.forEach(id=>chip(id,'inc','+'));
    j.exclude.forEach(id=>chip(id,'exc','−'));
  }
}
</script></html>"""


@app.get("/", response_class=HTMLResponse)
def page():
    return PAGE
