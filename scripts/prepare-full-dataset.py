"""Pinned source -> staged release. Requires pyarrow (see data/README.md).

No live application files or database are changed by this preparation step.
"""
import collections
import hashlib
import json
import pathlib
import re
import subprocess
import unicodedata
import uuid
from datetime import datetime, timezone

import pyarrow.parquet as pq

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATASET = "d0rj/povarenok_recipes_detail"
REVISION = "86f48150a1abe0387cc0af1502a538a64e5c446a"
FILES = [
    ("train-00000-of-00002-d1fbf0221320b7a4.parquet", "8a50b497d6c652c52e4ecbc8b09678ca53b1dba29829ab6fcab7ca3dfa1d452c"),
    ("train-00001-of-00002-8ce75ff1e8c43597.parquet", "14fb1955c34d94cb2e637396bf470eeb69e14e5704cf6eef7f7e9b655080d1af"),
]
cache = ROOT / ".local/dataset-source"
stage = ROOT / ".local/full-prepared"
cache.mkdir(parents=True, exist_ok=True)
stage.mkdir(parents=True, exist_ok=True)


def sha(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def normalize(value):
    return " ".join(unicodedata.normalize("NFKC", value).lower().replace("ё", "е").split())


sources = []
for index, (name, expected) in enumerate(FILES):
    path = cache / f"part-{index}.parquet"
    url = f"https://huggingface.co/datasets/{DATASET}/resolve/{REVISION}/data/{name}"
    if not path.exists():
        partial = path.with_suffix(".part")
        subprocess.run(["curl", "--fail", "--location", "--retry", "3", url, "--output", str(partial)], check=True)
        partial.rename(path)
    if sha(path) != expected:
        raise ValueError(f"Source checksum mismatch: {path}")
    sources.append({"url": url, "sha256": expected, "bytes": path.stat().st_size})

registry = json.loads((ROOT / "data/ingredient-registry.json").read_text())
by_name = {}
for item in registry["ingredients"]:
    for name in [item["normalized_name"], *item["aliases"], *item["source_names"]]:
        key = normalize(name)
        if key in by_name and by_name[key]["id"] != item["id"]:
            raise ValueError(f"Ingredient collision: {key}")
        by_name[key] = item
selection = {r["source_record_id"]: r for r in json.loads((ROOT / "data/selection.json").read_text())["recipes"]}
categories = {
    "Горячие блюда": "main", "Выпечка": "baking", "Десерты": "desserts", "Салаты": "salads",
    "Закуски": "appetizers", "Бульоны и супы": "soups", "Заготовки": "preserves", "Напитки": "drinks",
    "Соусы": "sauces", "Каши": "breakfast", "Блюда из лаваша": "appetizers",
    "Готовим в мультиварке": "multicooker", "Готовим в пароварке": "steamer", "Готовим в аэрогриле": "airgrill",
    "Украшения для блюд": "decorations", "Приготовление молочных продуктов": "dairy", "Маринад, панировка": "marinades",
}
stats = collections.Counter()
category_counts = collections.Counter()
ids = set()
sample = {}


def positive(value, pattern):
    if value is None or not value.strip():
        return None
    match = re.fullmatch(pattern, value.strip())
    if not match or int(match[1]) <= 0:
        raise ValueError(f"Unexpected numeric value: {value}")
    return int(match[1])


with (stage / "recipes.jsonl").open("w", encoding="utf-8") as out:
    for index in range(len(FILES)):
        parquet = pq.ParquetFile(cache / f"part-{index}.parquet")
        for batch in parquet.iter_batches(batch_size=1000, columns=["title", "page_url", "description", "kroshki", "ingredients", "cooking_time", "portions_count", "main_image_url", "cooking_steps"]):
            for row in batch.to_pylist():
                record_id = re.fullmatch(r"https://www\.povarenok\.ru/recipes/show/(\d+)/", row["page_url"])[1]
                if record_id in ids:
                    raise ValueError(f"Duplicate source ID: {record_id}")
                ids.add(record_id)
                existing = selection.get(record_id)
                category = existing["category"] if existing else categories[row["kroshki"][0]]
                if not existing and any(c in row["kroshki"] for c in ["Блюда из яиц", "Сырники"]):
                    category = "breakfast"
                ingredients = []
                for position, line in enumerate(row["ingredients"], 1):
                    key = normalize(line["name"])
                    if not key:
                        raise ValueError(f"Empty ingredient: {record_id}")
                    if key not in by_name:
                        item = {"id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{DATASET}/ingredients/{key}")), "name": line["name"].strip(), "normalized_name": key, "aliases": [], "source_names": [key]}
                        registry["ingredients"].append(item)
                        by_name[key] = item
                    item = by_name[key]
                    if key not in item["source_names"]:
                        item["source_names"].append(key)
                    ingredients.append({"position": position, "ingredient_id": item["id"], "original_name": line["name"].strip(), "amount_text": (line["count"] or "").strip() or None})
                recipe = {
                    "id": existing["id"] if existing else str(uuid.uuid5(uuid.NAMESPACE_URL, f"{DATASET}/recipes/{record_id}")),
                    "title": row["title"].strip(), "description": (row["description"] or "").strip(), "category": category,
                    "cooking_time_minutes": positive(row["cooking_time"], r"(\d+) минут(?:а|ы)?"),
                    "servings": positive(row["portions_count"], r"(\d+)"), "image_url": row["main_image_url"],
                    "steps": [s.strip() for s in row["cooking_steps"]], "ingredients": ingredients,
                    "source": {"dataset": DATASET, "record_id": record_id, "url": row["page_url"], "license": "Apache-2.0"},
                }
                # The source contains relative /i/... sponsor overlays in this field.
                # Retain the recipe, show our placeholder instead of treating an overlay as a photo.
                if recipe["image_url"] and recipe["image_url"].startswith("/i/"):
                    recipe["image_url"] = None
                    stats["relative_service_images_omitted"] += 1
                out.write(json.dumps(recipe, ensure_ascii=False, separators=(",", ":")) + "\n")
                stats["recipes"] += 1
                stats["without_steps"] += not bool(recipe["steps"])
                stats["without_ingredients"] += not bool(ingredients)
                stats["without_time"] += recipe["cooking_time_minutes"] is None
                stats["without_servings"] += recipe["servings"] is None
                stats["max_step_length"] = max(stats["max_step_length"], max(map(len, recipe["steps"]), default=0))
                category_counts[category] += 1
                if existing:
                    sample[record_id] = recipe
        print(f"Prepared {stats['recipes']} recipes", flush=True)

if len(sample) != len(selection):
    raise ValueError("Full source omits existing sample IDs")
for item in registry["ingredients"]:
    item["source_names"].sort()
    item["aliases"].sort()
registry["ingredients"].sort(key=lambda i: i["id"])
catalog = {"schema_version": "1", "normalization_version": "ru-v1", "ingredients": [{k: v for k, v in i.items() if k != "source_names"} for i in registry["ingredients"]]}
dump(stage / "ingredient-registry.json", registry)
dump(stage / "ingredient-catalog.json", catalog)
catalog_version = "sha256:" + sha(stage / "ingredient-catalog.json")
dump(stage / "sample.json", {"schema_version": "1", "catalog_version": catalog_version, "recipes": [sample[key] for key in selection]})
report = {"dataset": DATASET, "revision": REVISION, "prepared_at": datetime.now(timezone.utc).isoformat(), "sources": sources, **stats, "ingredients": len(catalog["ingredients"]), "aliases": sum(len(i["aliases"]) for i in catalog["ingredients"]), "categories": dict(sorted(category_counts.items())), "catalog_version": catalog_version, "recipes_sha256": sha(stage / "recipes.jsonl"), "omitted_records": 0, "note": "All source records retained, including absent steps/ingredients. No recipe content generated. Images are remote source URLs only."}
dump(stage / "manifest.json", report)
print(json.dumps(report, ensure_ascii=False, indent=2))
