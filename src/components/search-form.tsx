"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../lib/api-client.ts";
import {
  emptyFilters,
  searchUrl,
  MAX_PRODUCTS,
  MAX_TEXT_LENGTH,
  type IngredientSelection,
  type IngredientRef,
  type ParsedQuery,
} from "../lib/recipes.ts";
import { IngredientPicker } from "./ingredient-picker.tsx";

const storageKey = "recipe-search-v2";

function readSelection(
  saved: IngredientSelection,
  ingredients: IngredientRef[],
) {
  const ids = new Set(ingredients.map((ingredient) => ingredient.id));
  function knownIds(list: string[], limit: number): string[] {
    if (!Array.isArray(list)) return [];
    return list.filter((id) => ids.has(id)).slice(0, limit);
  }

  const include = knownIds(saved.include, MAX_PRODUCTS);
  const exclude = knownIds(saved.exclude, MAX_PRODUCTS - include.length);
  const required = Array.isArray(saved.required)
    ? saved.required.filter((id) => include.includes(id))
    : [];
  return { include, exclude, required };
}

export function SearchForm({ ingredients }: { ingredients: IngredientRef[] }) {
  const router = useRouter();
  const [text, setText] = useState(""),
    [selection, setSelection] = useState<IngredientSelection>({
      include: [],
      exclude: [],
      required: [],
    });
  const [unresolved, setUnresolved] = useState<ParsedQuery["unresolved"]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw);
        setSelection(readSelection(saved, ingredients));
        setText(
          typeof saved.text === "string"
            ? saved.text.slice(0, MAX_TEXT_LENGTH)
            : "",
        );
        if (Array.isArray(saved.unresolved))
          setUnresolved(
            saved.unresolved
              .filter(
                (v: ParsedQuery["unresolved"][number]) =>
                  v &&
                  ["include", "exclude"].includes(v.group) &&
                  typeof v.name === "string",
              )
              .slice(0, MAX_PRODUCTS),
          );
      }
    } catch {}
    setReady(true);
  }, [ingredients]);
  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({ text, ...selection, unresolved }),
        );
      } catch {}
  }, [text, selection, unresolved, ready]);
  async function parse() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<ParsedQuery>("/ai/parse-query", "POST", {
        text,
      });
      setSelection({
        include: result.include.map((i) => i.id),
        exclude: result.exclude.map((i) => i.id),
        required: [],
      });
      setUnresolved(result.unresolved);
      setNotice(
        result.include.length || result.exclude.length
          ? "Проверьте продукты и отметьте обязательные. Затем можно искать рецепты."
          : "Не удалось выделить продукты. Уточните текст или выберите их из списка.",
      );
      if (result.conflicts.length)
        setError(
          "Некоторые продукты одновременно включены и исключены. Удалите лишние отметки.",
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function search() {
    if (unresolved.length) {
      setError(
        "Уточните нераспознанные продукты: добавьте нужный вариант из списка и уберите предупреждение.",
      );
      return;
    }
    if (selection.include.some((id) => selection.exclude.includes(id))) {
      setError("Продукт одновременно выбран и исключён. Уточните списки.");
      return;
    }
    const filters = { ...emptyFilters(), ...selection };
    router.push(searchUrl("results", filters));
  }
  return (
    <div className="search-workspace">
      <section className="text-query">
        <div className="query-intro">
          <h1>
            Не знаете,
            <br />
            что приготовить?
          </h1>
          <p>
            Напишите, какие продукты есть дома и чего в блюде быть не должно, а
            мы подберём вам рецепты.
          </p>
        </div>
        <label className="sr-only" htmlFor="query">
          Ваш запрос
        </label>
        <textarea
          id="query"
          rows={3}
          maxLength={MAX_TEXT_LENGTH}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Например: есть яйца, лук и рис. Хочу что-нибудь без молока."
        />
        <div className="query-actions">
          <button
            className="button primary"
            type="button"
            disabled={busy || !text.trim()}
            onClick={parse}
          >
            {busy ? (
              <>
                <span className="spinner" />
                Разбираем запрос…
              </>
            ) : (
              "Разобрать запрос"
            )}
          </button>
          <a className="manual-link" href="#products">
            Выбрать вручную <span aria-hidden="true">↓</span>
          </a>
        </div>
        {error && (
          <p role="alert" className="message error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="message success">
            {notice}
          </p>
        )}
        {!!unresolved.length && (
          <div className="message warning">
            <strong>Нужно уточнить</strong>
            {unresolved.map((u, index) => (
              <div className="unresolved" key={index}>
                <span>
                  {u.name} —{" "}
                  {u.group === "include" ? "есть в наличии" : "исключить"}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setUnresolved(unresolved.filter((_, i) => i !== index))
                  }
                >
                  Убрать предупреждение
                </button>
              </div>
            ))}
            <p>
              Выберите нужный продукт из словаря или уберите его из запроса.
            </p>
          </div>
        )}
      </section>
      <div className="kitchen-photo" aria-hidden="true" />
      <section className="selection-section" id="products" tabIndex={-1}>
        <div className="section-step">
          <h2>Ваши продукты</h2>
          <p>Отметьте продукты, которые точно должны быть в рецепте.</p>
        </div>
        <IngredientPicker
          ingredients={ingredients}
          selection={selection}
          onChange={setSelection}
        />
        <div className="search-bottom">
          <button
            type="button"
            className="button primary large"
            onClick={search}
            disabled={busy}
          >
            Найти рецепты <span aria-hidden="true">→</span>
          </button>
          {(selection.include.length > 0 || selection.exclude.length > 0) && (
            <button
              type="button"
              className="quiet-button"
              onClick={() => {
                setSelection({ include: [], exclude: [], required: [] });
                setUnresolved([]);
                setError("");
                setNotice("");
              }}
            >
              Очистить продукты
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
