// Загрузка и проверка рецептов в SQLite

import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import LineByLine from "n-readlines";
import { contractValidator } from "../lib/contracts.ts";
import { projectPath } from "../lib/files.ts";
import { normalizeIngredient, type SeedRecipe } from "../lib/types.ts";
import { v5 as uuidV5, version as uuidVersion } from "uuid";
import type { FullManifest } from "./full.ts";

const validRecipe = contractValidator<SeedRecipe>("app", "SeedRecipe");

function countRecipes(db: DatabaseSync, dataset: string) {
  return db
    .prepare("SELECT COUNT(*) AS n FROM recipes WHERE source_dataset=?")
    .get(dataset)?.n;
}

// Разделяем строки файла по переносам LF/CRLF. В тексте шагов встречается символ U+2028.
export function* readRecipeLines(path: string) {
  if (!existsSync(path))
    throw new Error(
      "Нет файла рецептов. Выполните npm run data:prepare и npm run data:import.",
    );
  const file = new LineByLine(path, { readChunk: 64 * 1024 });
  try {
    while (true) {
      const line = file.next();
      if (line === null) break;
      const text = line.toString().trim();
      if (text) yield parseRecipe(text);
    }
  } finally {
    if (file.fd !== null) file.close();
  }
}

function parseRecipe(line: string) {
  const recipe: unknown = JSON.parse(line);
  if (!validRecipe(recipe))
    throw new Error(`Invalid recipe: ${JSON.stringify(validRecipe.errors)}`);
  if (!recipe.title.trim() || recipe.steps.some((step) => !step.trim()))
    throw new Error("Empty recipe title or step");
  for (const url of [recipe.source.url, recipe.image_url]) {
    if (url !== null && !["http:", "https:"].includes(new URL(url).protocol))
      throw new Error("Only HTTP(S) source/image URLs allowed");
  }
  return recipe;
}

export function importRecipes(
  db: DatabaseSync,
  directory: string,
  manifest: FullManifest,
) {
  // Готовим запросы один раз на весь файл.
  const find = db.prepare(
    "SELECT id FROM recipes WHERE source_dataset=? AND source_record_id=?",
  );
  const fields = `title, normalized_title, description, category, cooking_time_minutes,
    servings, image_url, steps_json, source_url, source_license`;
  const values = `:title, :normalized_title, :description, :category, :cooking_time_minutes,
    :servings, :image_url, :steps, :url, :license`;
  const save = db.prepare(`
    INSERT INTO recipes(id, source_dataset, source_record_id, ${fields})
    VALUES (:id, :dataset, :record_id, ${values})
    ON CONFLICT(source_dataset, source_record_id) DO UPDATE SET
      (${fields}) = (${values}), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE (${fields}) IS NOT (${values})`);

  // При повторном импорте заменяем состав. Повторения одного продукта объединяем.
  const clear = db.prepare("DELETE FROM recipe_ingredients WHERE recipe_id=?");
  const add = db.prepare(`
    INSERT INTO recipe_ingredients(recipe_id, position, ingredient_id, original_name, amount_text)
    SELECT ?, ?, id, name, ? FROM ingredients WHERE id=?
    ON CONFLICT(recipe_id, ingredient_id) DO UPDATE SET
      amount_text = coalesce(amount_text, 'количество не указано') || ' + ' ||
                    coalesce(excluded.amount_text, 'количество не указано')`);

  const ids = new Set<string>();
  const sources = new Set<string>();
  const path = projectPath(directory, "recipes.jsonl");
  for (const recipe of readRecipeLines(path)) {
    const { source, steps, ingredients, ...row } = recipe;
    if (source.dataset !== manifest.dataset)
      throw new Error("Источник рецепта не совпадает с manifest.json.");
    if (ids.has(row.id) || sources.has(source.record_id))
      throw new Error("Повторяется ID рецепта или записи источника.");
    ids.add(row.id);
    sources.add(source.record_id);

    // Сохраняем старые ID, чтобы работали ссылки, избранное и отзывы.
    const old = find.get(source.dataset, source.record_id);
    if (old && old.id !== row.id) {
      const key = `${source.dataset}/recipes/${source.record_id}`;
      const oldId = String(old.id);
      if (uuidVersion(oldId) !== 4 || row.id !== uuidV5(key, uuidV5.URL))
        throw new Error(
          "Source ID is already mapped to a different recipe UUID",
        );
      row.id = oldId;
    }

    save.run({
      ...row,
      ...source,
      normalized_title: normalizeIngredient(row.title),
      steps: JSON.stringify(steps),
    });
    if (old) clear.run(row.id);
    for (const [index, item] of ingredients.entries()) {
      if (!add.run(row.id, index + 1, item.amount, item.id).changes)
        throw new Error(
          "Неизвестный ингредиент. Сначала выполните npm run data:ingredients.",
        );
    }
  }

  // Проверяем и сам файл, и итог в базе до сохранения изменений.
  if (
    ids.size !== manifest.recipes ||
    countRecipes(db, manifest.dataset) !== manifest.recipes
  )
    throw new Error("Количество рецептов не совпадает с manifest.json.");
}
