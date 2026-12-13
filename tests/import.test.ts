import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { IngredientCatalog } from "../src/data/catalog.ts";
import { catalog, recipes } from "./fixtures.ts";
import { importRecipes } from "../src/data/importer.ts";

test("repeat import preserves recipe identity, timestamps and favorites; changes keep saved recipes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    assert.equal(importRecipes(db, catalog, recipes).inserted, recipes.length);
    const id = recipes[0].id;
    db.prepare("INSERT INTO favorites(session_hash,recipe_id) VALUES(?,?)").run(
      "a".repeat(64),
      id,
    );
    db.prepare(
      "INSERT INTO reviews(session_hash,recipe_id,rating,text) VALUES(?,?,?,?)",
    ).run("a".repeat(64), id, 5, "Отзыв сохраняется");
    const before = db.prepare("SELECT * FROM recipes WHERE id=?").get(id);
    assert.equal(importRecipes(db, catalog, recipes).unchanged, recipes.length);
    assert.deepEqual(
      db.prepare("SELECT * FROM recipes WHERE id=?").get(id),
      before,
    );
    const changed = structuredClone(recipes);
    // ID, который data:prepare вычисляет для записи №9 из источника.
    changed[0].id = "b0bfe3eb-7160-5c19-9590-9da840587547";
    changed[0].title += " — уточнение";
    const report = importRecipes(db, catalog, changed);
    assert.equal(report.updated, 1);
    assert.equal(report.unchanged, recipes.length - 1);
    assert.equal(
      db.prepare("SELECT title FROM recipes WHERE id=?").get(id)?.title,
      changed[0].title,
    );
    assert.equal(
      db.prepare("SELECT recipe_id FROM favorites").get()?.recipe_id,
      id,
    );
    assert.equal(
      db.prepare("SELECT text FROM reviews").get()?.text,
      "Отзыв сохраняется",
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM recipes").get()?.n,
      recipes.length,
    );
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

test("import refuses an unsupported database without changing saved recipes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    importRecipes(db, catalog, recipes);
    const id = recipes[0].id;
    db.prepare("INSERT INTO favorites(session_hash,recipe_id) VALUES(?,?)").run(
      "c".repeat(64),
      id,
    );
    db.exec("PRAGMA user_version=2");
    const changes = db.prepare("SELECT total_changes() AS n").get()?.n;
    assert.throws(() => importRecipes(db, catalog, recipes), /версии 3/);
    assert.equal(db.prepare("SELECT total_changes() AS n").get()?.n, changes);
    assert.equal(
      db.prepare("SELECT recipe_id FROM favorites").get()?.recipe_id,
      id,
    );
    assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 2);
  } finally {
    db.close();
  }
});
