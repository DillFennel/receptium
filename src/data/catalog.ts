// Загрузка и проверка каталога ингредиентов

import type { DatabaseSync } from "node:sqlite";
import { normalizeIngredient, type Ingredient } from "../lib/types.ts";
import { projectPath, readJson } from "../lib/files.ts";
import { catalogValidator } from "../lib/contracts.ts";

// Если путь не указан, загружаем каталог ингредиентов из data.
export function loadCatalog(
  path = projectPath("data/ingredient-catalog.json"),
) {
  const ingredients = readJson<Ingredient[]>(path);
  validateCatalog(ingredients);
  return ingredients;
}

// Проверка каталога перед импортом
export function validateCatalog(items: Ingredient[]) {
  if (!catalogValidator(items))
    throw new Error("Invalid ingredient catalog schema");

  const ids = new Set<string>();
  const names = new Set<string>();
  for (const { id, name, normalized_name, aliases } of items) {
    if (ids.has(id)) throw new Error("Duplicate ingredient ID");
    ids.add(id);
    if (normalizeIngredient(name) !== normalized_name)
      throw new Error(`Incorrect normalized name: ${name}`);

    // По названию или синониму можно найти только один ингредиент
    for (const key of [normalized_name, ...aliases]) {
      if (normalizeIngredient(key) !== key)
        throw new Error(`Unnormalized catalog name: ${key}`);
      if (names.has(key)) throw new Error(`Catalog alias collision: ${key}`);
      names.add(key);
    }
  }
}

// Кол-во ингридиентов в БД
export function countIngredients(db: DatabaseSync) {
  return db.prepare("SELECT COUNT(*) AS n FROM ingredients").get()?.n;
}

// Сохраняем словарь в транзакции, которую открыла команда импорта
export function importIngredients(
  db: DatabaseSync,
  directory: string,
  expectedCount: number,
) {
  const path = projectPath(directory, "ingredient-catalog.json");
  const ingredients = loadCatalog(path);
  if (ingredients.length !== expectedCount)
    throw new Error("Количество ингредиентов не совпадает с manifest.json.");

  const save = db.prepare(`
    INSERT INTO ingredients(id, name, normalized_name, aliases_json)
    VALUES (:id, :name, :normalized_name, :aliases)
    ON CONFLICT(id) DO UPDATE SET
      (name, normalized_name, aliases_json) = (:name, :normalized_name, :aliases),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE (name, normalized_name, aliases_json) <> (:name, :normalized_name, :aliases)`);

  for (const item of ingredients)
    save.run({ ...item, aliases: JSON.stringify(item.aliases) });

  // Лишние строки означают, что в новом словаре пропущены старые ID.
  if (countIngredients(db) !== expectedCount)
    throw new Error("В новом словаре отсутствуют ID из старого словаря.");
}
