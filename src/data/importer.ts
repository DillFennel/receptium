import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import type { IngredientCatalog } from "./catalog.ts";
import type { Recipe } from "./types.ts";
import { projectPath } from "../lib/files.ts";
import { prepareRecipe } from "./prepare-recipe.ts";

export function initializeDatabase(db: DatabaseSync) {
  db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;");
  const version = db.prepare("PRAGMA user_version").get()?.user_version;
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    )
    .all();
  if (version === 0 && !tables.length) {
    db.exec(readFileSync(projectPath("database/schema.sql"), "utf8"));
    return;
  }
  const names = new Set(tables.map((table) => table.name));
  const required = [
    "ingredients",
    "recipes",
    "recipe_ingredients",
    "favorites",
    "reviews",
  ];
  if (version !== 3 || required.some((name) => !names.has(name)))
    throw new Error("Нужна база рецептов версии 3 или пустая база.");
}

// Раньше часть рецептов получала случайные UUID. Сохраняем их в старых
// базах только при переходе на UUIDv5, рассчитанный для той же записи.
function matchesSourceId(recipe: Recipe) {
  const { dataset, record_id } = recipe.source;
  const urlNamespace = Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex");
  const uuid = createHash("sha1")
    .update(urlNamespace)
    .update(`${dataset}/recipes/${record_id}`)
    .digest()
    .subarray(0, 16);
  uuid[6] = (uuid[6] & 0x0f) | 0x50;
  uuid[8] = (uuid[8] & 0x3f) | 0x80;
  return uuid.toString("hex") === recipe.id.replaceAll("-", "");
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
  const fields = [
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
  const params = fields.map((name) => ":" + name).join(", ");
  const columns = fields.join(", ");
  const saveRecipe = db.prepare(`
    INSERT INTO recipes(id, ${columns}) VALUES(:id, ${params})
    ON CONFLICT(source_dataset, source_record_id) DO UPDATE SET
      (${columns}) = (${params}), updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`);
  const findSource = db.prepare(
    "SELECT * FROM recipes WHERE source_dataset=? AND source_record_id=?",
  );
  const getLines = db.prepare(
    "SELECT position,ingredient_id,original_name,amount_text FROM recipe_ingredients WHERE recipe_id=? ORDER BY position",
  );
  getLines.setReturnArrays(true);
  const deleteLines = db.prepare(
    "DELETE FROM recipe_ingredients WHERE recipe_id=?",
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
    for (const recipe of recipes) {
      const { row, lines } = prepareRecipe(recipe, catalog);
      const sourceKey = JSON.stringify([
        row.source_dataset,
        row.source_record_id,
      ]);
      if (ids.has(row.id) || sources.has(sourceKey))
        throw new Error("Duplicate recipe or source ID");
      ids.add(row.id);
      sources.add(sourceKey);

      const old = findSource.get(row.source_dataset, row.source_record_id);
      if (old && old.id !== row.id) {
        if (String(old.id)[14] !== "4" || !matchesSourceId(recipe))
          throw new Error(
            `Source ID is already mapped to a different recipe UUID: ${row.source_record_id}`,
          );
        row.id = String(old.id);
      }
      if (
        old &&
        Object.entries(row).every(([name, value]) => old[name] === value) &&
        JSON.stringify(getLines.all(row.id)) === JSON.stringify(lines)
      ) {
        report.unchanged++;
        continue;
      }

      saveRecipe.run(row);
      if (old) deleteLines.run(row.id);
      for (const line of lines) insertLine.run(row.id, ...line);
      if (old) report.updated++;
      else report.inserted++;
    }
    if (db.prepare("PRAGMA foreign_key_check").get())
      throw new Error("Foreign key check failed");
    db.exec("COMMIT");
    return report;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
