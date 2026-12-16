// Управление импортом ингредиентов и рецептов в SQLite

import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { projectPath, readJson } from "../lib/files.ts";
import { importIngredients } from "./catalog.ts";
import { importRecipes } from "./recipes.ts";

// Содержимое data/manifest.json
export interface FullManifest {
  dataset: string; // название датасета
  recipes: number; // количество рецептов
  ingredients: number; // количество ингредиентов
}

type ImportMode = "all" | "ingredients" | "recipes";

// Полный импорт или только выбранная часть.
// Без явной команды запускаем импорт только для пустой базы.
export function importDataset(
  db: DatabaseSync,
  mode?: ImportMode,
  directory = "data",
) {
  const path = projectPath(directory, "manifest.json");
  const manifest = readJson<FullManifest>(path);
  initializeDatabase(db);

  if (!mode) {
    const hasData = db
      .prepare(
        "SELECT 1 FROM ingredients UNION ALL SELECT 1 FROM recipes LIMIT 1",
      )
      .get();
    if (hasData) return { manifest, ingredients: 0, recipes: 0 };
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    if (mode !== "recipes")
      importIngredients(db, directory, manifest.ingredients);
    if (mode !== "ingredients") importRecipes(db, directory, manifest);
    if (db.prepare("PRAGMA foreign_key_check").get())
      throw new Error("Foreign key check failed");
    db.exec("COMMIT");
    return {
      manifest,
      ingredients: mode === "recipes" ? 0 : manifest.ingredients,
      recipes: mode === "ingredients" ? 0 : manifest.recipes,
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// Создаём таблицы в пустой базе или проверяем версию существующей.
function initializeDatabase(db: DatabaseSync) {
  db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;");
  const version = db.prepare("PRAGMA user_version").get()?.user_version;
  const tables = db.prepare(`SELECT name FROM sqlite_schema
    WHERE type='table' AND name NOT LIKE 'sqlite_%'`);
  const names = new Set(tables.all().map((row) => row.name));
  if (version === 0 && names.size === 0) {
    db.exec(readFileSync(projectPath("database/schema.sql"), "utf8"));
    return;
  }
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
