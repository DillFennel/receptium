"""Pinned source -> staged release. Requires pyarrow (see data/README.md).

No live application files or database are changed by this preparation step.
"""
import hashlib
import json
import pathlib
import re
import subprocess
import unicodedata
import uuid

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


for index, (name, expected) in enumerate(FILES):
    path = cache / f"part-{index}.parquet"
    url = f"https://huggingface.co/datasets/{DATASET}/resolve/{REVISION}/data/{name}"
    if not path.exists():
        partial = path.with_suffix(".part")
        subprocess.run(["curl", "--fail", "--location", "--retry", "3", url, "--output", str(partial)], check=True)
        partial.rename(path)
    if sha(path) != expected:
        raise ValueError(f"Source checksum mismatch: {path}")

catalog = json.loads((ROOT / "data/ingredient-catalog.json").read_text(encoding="utf-8"))
ingredients_by_name = {}
for ingredient in catalog:
    ingredient["aliases"].sort()
    for name in [ingredient["normalized_name"], *ingredient["aliases"]]:
        key = normalize(name)
        if key in ingredients_by_name and ingredients_by_name[key] != ingredient:
            raise ValueError(f"Ingredient collision: {key}")
        ingredients_by_name[key] = ingredient

categories = {
    "Горячие блюда": "main", "Выпечка": "baking", "Десерты": "desserts", "Салаты": "salads",
    "Закуски": "appetizers", "Бульоны и супы": "soups", "Заготовки": "preserves", "Напитки": "drinks",
    "Соусы": "sauces", "Каши": "breakfast", "Блюда из лаваша": "appetizers",
    "Готовим в мультиварке": "multicooker", "Готовим в пароварке": "steamer", "Готовим в аэрогриле": "airgrill",
    "Украшения для блюд": "decorations", "Приготовление молочных продуктов": "dairy", "Маринад, панировка": "marinades",
}
ids = set()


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
                category = categories[row["kroshki"][0]]
                if any(c in row["kroshki"] for c in ["Блюда из яиц", "Сырники"]):
                    category = "breakfast"
                ingredients = []
                for line in row["ingredients"]:
                    key = normalize(line["name"])
                    if not key:
                        raise ValueError(f"Empty ingredient: {record_id}")
                    if key not in ingredients_by_name:
                        ingredient = {
                            "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{DATASET}/ingredients/{key}")),
                            "name": line["name"].strip(),
                            "normalized_name": key,
                            "aliases": [],
                        }
                        ingredients_by_name[key] = ingredient
                        catalog.append(ingredient)
                    ingredients.append({
                        "id": ingredients_by_name[key]["id"],
                        "amount": (line["count"] or "").strip() or None,
                    })
                recipe = {
                    "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{DATASET}/recipes/{record_id}")),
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
                out.write(json.dumps(recipe, ensure_ascii=False, separators=(",", ":")) + "\n")
        print(f"Prepared {len(ids)} recipes", flush=True)

catalog.sort(key=lambda i: i["id"])
dump(stage / "ingredient-catalog.json", catalog)
manifest = {"dataset": DATASET, "recipes": len(ids), "ingredients": len(catalog)}
dump(stage / "manifest.json", manifest)
print(json.dumps(manifest, ensure_ascii=False, indent=2))
