import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { validateCatalog } from "../src/data/catalog.ts";
import {
  catalog,
  createSampleDir,
  importSample,
  manifest,
  recipes,
  writeRecipes,
} from "./fixtures.ts";
import { importDataset } from "../src/data/full.ts";

test("startup fills an empty database but catalog updates require an explicit import", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const initial = createSampleDir(recipes.slice(0, 1));
    const expanded = createSampleDir(recipes.slice(0, 2));
    importDataset(db, undefined, initial);
    const total = db.prepare("SELECT COUNT(*) AS n FROM recipes");
    assert.equal(total.get()?.n, 1);
    importDataset(db, undefined, expanded);
    assert.equal(total.get()?.n, 1);
    importDataset(db, "recipes", expanded);
    assert.equal(total.get()?.n, 2);
  } finally {
    db.close();
  }
});

test("repeat import preserves recipe identity, timestamps and favorites; changes keep saved recipes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const dir = createSampleDir();
    assert.equal(importDataset(db, "all", dir).recipes, recipes.length);
    const id = recipes[0].id;
    db.prepare("INSERT INTO favorites(session_hash,recipe_id) VALUES(?,?)").run(
      "a".repeat(64),
      id,
    );
    db.prepare(
      "INSERT INTO reviews(session_hash,recipe_id,rating,text) VALUES(?,?,?,?)",
    ).run("a".repeat(64), id, 5, "Отзыв сохраняется");
    // Сравниваем и состав после повторной загрузки, включая количества.
    const items = db.prepare(
      "SELECT * FROM recipe_ingredients WHERE recipe_id=? ORDER BY position",
    );
    const beforeItems = items.all(id);
    const before = db.prepare("SELECT * FROM recipes WHERE id=?").get(id);
    assert.equal(importDataset(db, "all", dir).recipes, recipes.length);
    assert.deepEqual(
      db.prepare("SELECT * FROM recipes WHERE id=?").get(id),
      before,
    );
    assert.deepEqual(items.all(id), beforeItems);
    const changed = structuredClone(recipes);
    // ID, который data:prepare вычисляет для записи №9 из источника.
    changed[0].id = "b0bfe3eb-7160-5c19-9590-9da840587547";
    changed[0].title += " — уточнение";
    // В исходном наборе встречаются переносы внутри одного шага.
    changed[0].steps = ["Смазать форму маслом.\u2028Выложить картофель."];
    writeRecipes(dir, changed);
    importDataset(db, "all", dir);
    const saved = db
      .prepare("SELECT title, steps_json FROM recipes WHERE id=?")
      .get(id);
    assert.equal(saved?.title, changed[0].title);
    assert.deepEqual(JSON.parse(String(saved?.steps_json)), changed[0].steps);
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

test("separate and full imports use the current catalog name for each ID", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const updated = structuredClone(catalog);
    const id = recipes[0].ingredients[0].id;
    const product = updated.find((item) => item.id === id)!;
    product.name = "Новый продукт";
    product.normalized_name = "новый продукт";

    const dir = createSampleDir(recipes, updated);
    importDataset(db, "ingredients", dir);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM recipes").get()?.n, 0);
    importDataset(db, "recipes", dir);
    const row = db
      .prepare(
        `
      SELECT i.name, ri.original_name FROM recipe_ingredients ri
      JOIN ingredients i ON i.id = ri.ingredient_id
      WHERE ri.recipe_id = ? AND i.id = ?`,
      )
      .get(recipes[0].id, id);
    assert.equal(row?.name, product.name);
    assert.equal(row?.original_name, product.name);
    assert.equal(importDataset(db, "all", dir).recipes, recipes.length);
  } finally {
    db.close();
  }
});

test("recipe-only import rolls back when an ingredient ID is unknown", () => {
  const db = new DatabaseSync(":memory:");
  try {
    importDataset(db, "ingredients");
    const changed = structuredClone(recipes);
    changed[1].ingredients[0].id = randomUUID();
    assert.throws(
      () => importDataset(db, "recipes", createSampleDir(changed)),
      /data:ingredients/,
    );
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM recipes").get()?.n, 0);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS n FROM ingredients").get()?.n,
      manifest.ingredients,
    );
  } finally {
    db.close();
  }
});

test("an incomplete recipe file cannot partially update a full database", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const dir = createSampleDir();
    importDataset(db, "all", dir);
    const incomplete = structuredClone(recipes.slice(0, -1));
    incomplete[0].title = "Изменение из неполного файла";
    writeRecipes(dir, incomplete);
    assert.throws(() => importDataset(db, "all", dir), /Количество рецептов/);
    assert.equal(
      db.prepare("SELECT title FROM recipes WHERE id=?").get(recipes[0].id)
        ?.title,
      recipes[0].title,
    );
  } finally {
    db.close();
  }
});

test("conflicting source identity rolls back the entire import", () => {
  const db = new DatabaseSync(":memory:");
  try {
    importSample(db);
    const newIngredient = {
      id: randomUUID(),
      name: "Тестовый продукт",
      normalized_name: "тестовый продукт",
      aliases: [],
    };
    const updatedCatalog = [...catalog, newIngredient];
    const changed = structuredClone(recipes);
    changed[0].title = "Изменение перед конфликтом";
    changed[1].id = randomUUID();
    const dir = createSampleDir(changed, updatedCatalog);
    assert.throws(() => importDataset(db, "all", dir), /different recipe UUID/);
    assert.equal(
      db.prepare("SELECT 1 FROM ingredients WHERE id=?").get(newIngredient.id),
      undefined,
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
  const conflicting = structuredClone(catalog);
  conflicting[1].aliases.push(conflicting[0].normalized_name);
  assert.throws(() => validateCatalog(conflicting), /collision/);
});

test("import refuses an unsupported database without changing saved recipes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const dir = createSampleDir();
    importDataset(db, "all", dir);
    const id = recipes[0].id;
    db.prepare("INSERT INTO favorites(session_hash,recipe_id) VALUES(?,?)").run(
      "c".repeat(64),
      id,
    );
    db.exec("PRAGMA user_version=2");
    const changes = db.prepare("SELECT total_changes() AS n").get()?.n;
    assert.throws(() => importDataset(db, "all", dir), /версии 3/);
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
