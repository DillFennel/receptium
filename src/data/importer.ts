import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { IngredientCatalog } from "../domain/catalog.ts";
import type { Recipe } from "../domain/types.ts";
import { normalizeIngredient } from "../domain/normalize.ts";
import { projectPath } from "../lib/files.ts";
import { validateRecipes } from "./seed.ts";
import { mergeIngredientLines } from "./ingredient-lines.ts";
import { migrateDatabase } from "./migrations.ts";

export function initializeDatabase(db: DatabaseSync) {
  db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;");
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    )
    .all()
    .map((row) => row.name);
  if (!tables.length)
    db.exec(readFileSync(projectPath("database/schema.sql"), "utf8"));
  else if (
    ["ingredients", "recipes", "recipe_ingredients", "favorites"].some(
      (t) => !tables.includes(t),
    )
  )
    throw new Error("Database is not a recipe-finder database");
  migrateDatabase(db);
}
export function importRecipes(
  db: DatabaseSync,
  catalog: IngredientCatalog,
  recipes: Iterable<Recipe>,
) {
  initializeDatabase(db);
  const existingIngredients = db.prepare("SELECT id FROM ingredients").all();
  if (existingIngredients.some((row) => !catalog.byId.has(String(row.id))))
    throw new Error(
      "New catalog omits existing ingredient IDs; prepare a complete catalog release",
    );
  const columns = [
    "id",
    "title",
    "normalized_title",
    "description",
    "category",
    "cooking_time_minutes",
    "servings",
    "image_url",
    "steps_json",
    "source_dataset",
    "source_record_id",
    "source_url",
    "source_license",
  ];
  const insert = db.prepare(
    `INSERT INTO recipes(${columns.join(",")}) VALUES(${columns.map(() => "?").join(",")})`,
  );
  const update = db.prepare(
    `UPDATE recipes SET ${columns
      .slice(1)
      .map((c) => `${c}=?`)
      .join(",")}, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`,
  );
  const findSource = db.prepare(
    "SELECT * FROM recipes WHERE source_dataset=? AND source_record_id=?",
  );
  const getLines = db.prepare(
    "SELECT position,ingredient_id,original_name,amount_text FROM recipe_ingredients WHERE recipe_id=? ORDER BY position",
  );
  const insertLine = db.prepare(
    "INSERT INTO recipe_ingredients(recipe_id,position,ingredient_id,original_name,amount_text) VALUES(?,?,?,?,?)",
  );
  const upsertIngredient =
    db.prepare(`INSERT INTO ingredients(id,name,normalized_name,aliases_json) VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,normalized_name=excluded.normalized_name,aliases_json=excluded.aliases_json,
    updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE name<>excluded.name OR normalized_name<>excluded.normalized_name OR aliases_json<>excluded.aliases_json`);
  const report = {
    inserted: 0,
    updated: 0,
    unchanged: 0,
    ingredients: catalog.byId.size,
    catalog_version: catalog.version,
  };
  db.exec("BEGIN IMMEDIATE");
  try {
    const ids = new Set<string>(),
      sources = new Set<string>();
    for (const i of catalog.data.ingredients)
      upsertIngredient.run(
        i.id,
        i.name,
        i.normalized_name,
        JSON.stringify(i.aliases),
      );
    for (const r of recipes) {
      validateRecipes([r], catalog);
      const sourceKey = JSON.stringify([r.source.dataset, r.source.record_id]);
      if (ids.has(r.id) || sources.has(sourceKey))
        throw new Error("Duplicate recipe or source ID");
      ids.add(r.id);
      sources.add(sourceKey);
      const values = [
        r.id,
        r.title,
        normalizeIngredient(r.title),
        r.description,
        r.category,
        r.cooking_time_minutes,
        r.servings,
        r.image_url,
        JSON.stringify(r.steps),
        r.source.dataset,
        r.source.record_id,
        r.source.url,
        r.source.license,
      ];
      const old = findSource.get(r.source.dataset, r.source.record_id);
      if (old && old.id !== r.id)
        throw new Error(
          `Source ID is already mapped to a different recipe UUID: ${r.source.record_id}`,
        );
      const sameFields =
        old && columns.every((column, index) => old[column] === values[index]);
      const oldLines = old
        ? getLines
            .all(r.id)
            .map((line) => [
              line.position,
              line.ingredient_id,
              line.original_name,
              line.amount_text,
            ])
        : [];
      const mergedLines = mergeIngredientLines(r.ingredients);
      const newLines = mergedLines.map((line) => [
        line.position,
        line.ingredient_id,
        line.original_name,
        line.amount_text,
      ]);
      if (sameFields && JSON.stringify(oldLines) === JSON.stringify(newLines)) {
        report.unchanged++;
        continue;
      }
      if (old) {
        update.run(...values.slice(1), r.id);
        report.updated++;
      } else {
        insert.run(...values);
        report.inserted++;
      }
      db.prepare("DELETE FROM recipe_ingredients WHERE recipe_id=?").run(r.id);
      for (const line of mergedLines)
        insertLine.run(
          r.id,
          line.position,
          line.ingredient_id,
          line.original_name,
          line.amount_text,
        );
    }
    if (db.prepare("PRAGMA foreign_key_check").all().length)
      throw new Error("Foreign key check failed");
    db.exec("COMMIT");
    return report;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
