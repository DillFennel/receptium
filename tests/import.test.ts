import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { loadCatalog, IngredientCatalog } from "../src/domain/catalog.ts";
import { loadSeed } from "../src/data/seed.ts";
import { importRecipes, initializeDatabase } from "../src/data/importer.ts";

const catalog = loadCatalog(),
  recipes = loadSeed(catalog);
test("repeat import preserves recipe identity, timestamps and favorites; changes keep saved recipes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    assert.equal(importRecipes(db, catalog, recipes).inserted, 50);
    const id = recipes[0].id;
    db.prepare("INSERT INTO favorites(session_hash,recipe_id) VALUES(?,?)").run(
      "a".repeat(64),
      id,
    );
    db.prepare(
      "INSERT INTO reviews(session_hash,recipe_id,rating,text) VALUES(?,?,?,?)",
    ).run("a".repeat(64), id, 5, "Отзыв сохраняется");
    const before = db.prepare("SELECT * FROM recipes WHERE id=?").get(id);
    assert.equal(importRecipes(db, catalog, recipes).unchanged, 50);
    assert.deepEqual(
      db.prepare("SELECT * FROM recipes WHERE id=?").get(id),
      before,
    );
    const changed = structuredClone(recipes);
    changed[0].title += " — уточнение";
    const report = importRecipes(db, catalog, changed);
    assert.equal(report.updated, 1);
    assert.equal(report.unchanged, 49);
    assert.equal(
      db.prepare("SELECT recipe_id FROM favorites").get()?.recipe_id,
      id,
    );
    assert.equal(
      db.prepare("SELECT text FROM reviews").get()?.text,
      "Отзыв сохраняется",
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM recipes").get()?.n, 50);
  } finally {
    db.close();
  }
});

test("conflicting source identity rolls back the entire import", () => {
  const db = new DatabaseSync(":memory:");
  try {
    importRecipes(db, catalog, recipes);
    const changed = structuredClone(recipes);
    changed[0].title = "Изменение перед конфликтом";
    changed[1].id = randomUUID();
    assert.throws(
      () => importRecipes(db, catalog, changed),
      /different recipe UUID/,
    );
    assert.equal(
      db.prepare("SELECT title FROM recipes WHERE id=?").get(recipes[0].id)
        ?.title,
      recipes[0].title,
    );
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally {
    db.close();
  }
});

test("a shared alias cannot silently merge different ingredients", () => {
  const conflicting = structuredClone(catalog.data);
  conflicting.ingredients[1].aliases.push(
    conflicting.ingredients[0].normalized_name,
  );
  assert.throws(
    () => new IngredientCatalog(JSON.stringify(conflicting)),
    /collision/,
  );
});

test("v1 migration merges repeated ingredient rows without losing favorites or original amounts", () => {
  const db = new DatabaseSync(":memory:");
  try {
    importRecipes(db, catalog, recipes);
    const recipe = recipes.find(
      (r) =>
        new Set(r.ingredients.map((i) => i.ingredient_id)).size <
        r.ingredients.length,
    )!;
    db.prepare("INSERT INTO favorites(session_hash,recipe_id) VALUES(?,?)").run(
      "c".repeat(64),
      recipe.id,
    );
    db.exec("DROP TABLE recipe_ingredients");
    db.exec(`CREATE TABLE recipe_ingredients (
      recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      position INTEGER NOT NULL, ingredient_id TEXT NOT NULL REFERENCES ingredients(id),
      original_name TEXT NOT NULL, amount_text TEXT, PRIMARY KEY(recipe_id,position)
    ) STRICT; PRAGMA user_version=1;`);
    const insert = db.prepare(
      "INSERT INTO recipe_ingredients VALUES(?,?,?,?,?)",
    );
    for (const r of recipes)
      for (const l of r.ingredients)
        insert.run(
          r.id,
          l.position,
          l.ingredient_id,
          l.original_name,
          l.amount_text,
        );
    initializeDatabase(db);
    const columns = db.prepare("PRAGMA table_info(recipe_ingredients)").all();
    assert.equal(columns.find((c) => c.name === "ingredient_id")?.pk, 2);
    assert.equal(columns.find((c) => c.name === "position")?.pk, 0);
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM recipe_ingredients WHERE recipe_id=?",
        )
        .get(recipe.id)?.n,
      new Set(recipe.ingredients.map((i) => i.ingredient_id)).size,
    );
    assert.equal(
      db.prepare("SELECT recipe_id FROM favorites").get()?.recipe_id,
      recipe.id,
    );
    assert.equal(importRecipes(db, catalog, recipes).unchanged, recipes.length);
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally {
    db.close();
  }
});
