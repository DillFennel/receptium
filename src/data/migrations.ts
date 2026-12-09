import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { projectPath } from "../lib/files.ts";
import { mergeIngredientLines } from "./ingredient-lines.ts";
import type { Recipe } from "../domain/types.ts";

function migrateV2(db: DatabaseSync) {
  const version = Number(
    db.prepare("PRAGMA user_version").get()?.user_version ?? 0,
  );
  if (version > 3)
    throw new Error("Database was created by a newer application");
  if (version >= 2) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    const columns = db.prepare("PRAGMA table_info(recipe_ingredients)").all();
    if (columns.find((c) => c.name === "position")?.pk) {
      const rows = db
        .prepare("SELECT * FROM recipe_ingredients ORDER BY recipe_id,position")
        .all();
      db.exec(`CREATE TABLE recipe_ingredients_v2 (
        recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
        position INTEGER NOT NULL CHECK(position>=1),
        ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
        original_name TEXT NOT NULL CHECK(length(trim(original_name)) BETWEEN 1 AND 200),
        amount_text TEXT CHECK(length(amount_text)<=200),
        PRIMARY KEY(recipe_id,ingredient_id)
      ) STRICT`);
      const groups = new Map<string, Recipe["ingredients"]>();
      for (const row of rows) {
        const id = String(row.recipe_id),
          group = groups.get(id) ?? [];
        group.push({
          position: Number(row.position),
          ingredient_id: String(row.ingredient_id),
          original_name: String(row.original_name),
          amount_text:
            row.amount_text === null ? null : String(row.amount_text),
        });
        groups.set(id, group);
      }
      const insert = db.prepare(
        "INSERT INTO recipe_ingredients_v2 VALUES(?,?,?,?,?)",
      );
      for (const [id, lines] of groups)
        for (const l of mergeIngredientLines(lines))
          insert.run(
            id,
            l.position,
            l.ingredient_id,
            l.original_name,
            l.amount_text,
          );
      db.exec(`DROP TABLE recipe_ingredients;
        ALTER TABLE recipe_ingredients_v2 RENAME TO recipe_ingredients;
        CREATE INDEX recipe_ingredients_lookup_idx ON recipe_ingredients(ingredient_id,recipe_id);`);
    }
    db.exec(`CREATE TABLE IF NOT EXISTS reviews (
      session_hash TEXT NOT NULL CHECK(length(session_hash)=64 AND session_hash NOT GLOB '*[^0-9a-f]*'),
      recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      text TEXT CHECK(text IS NULL OR length(text) BETWEEN 1 AND 1000),
      created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY(session_hash,recipe_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS reviews_recipe_created_idx ON reviews(recipe_id,created_at DESC,session_hash);
    PRAGMA user_version=2;`);
    if (db.prepare("PRAGMA foreign_key_check").all().length)
      throw new Error("Migration breaks foreign keys");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function migrateDatabase(db: DatabaseSync) {
  migrateV2(db);
  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) === 3)
    return;
  // Rebuild only recipes: preserve IDs and all FK references, including user data.
  const schema = readFileSync(projectPath("database/schema.sql"), "utf8");
  const create = schema.match(/CREATE TABLE recipes \([\s\S]*?\) STRICT;/)?.[0];
  if (!create) throw new Error("Missing recipes schema");
  db.exec("PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE;");
  try {
    db.exec(
      create.replace("CREATE TABLE recipes (", "CREATE TABLE recipes_v3 ("),
    );
    db.exec(`INSERT INTO recipes_v3 SELECT * FROM recipes;
      DROP TABLE recipes; ALTER TABLE recipes_v3 RENAME TO recipes;
      CREATE INDEX recipes_category_time_idx ON recipes(category,cooking_time_minutes,id);
      CREATE INDEX recipes_title_idx ON recipes(normalized_title,id);
      PRAGMA user_version=3;`);
    if (db.prepare("PRAGMA foreign_key_check").all().length)
      throw new Error("Migration breaks foreign keys");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.exec("PRAGMA foreign_keys=ON");
  }
}
