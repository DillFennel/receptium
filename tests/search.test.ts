import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { loadCatalog } from "../src/domain/catalog.ts";
import { loadSeed } from "../src/data/seed.ts";
import { importRecipes } from "../src/data/importer.ts";
import { RecipeRepository } from "../src/server/repository.ts";
import { parseFilters } from "../src/server/validation.ts";
import { emptyFilters } from "../src/domain/application.ts";
import type { Recipe } from "../src/domain/types.ts";
const catalog = loadCatalog(),
  base = loadSeed(catalog)[0];
const [a, b, c, x, y] = catalog.data.ingredients.slice(0, 5).map((i) => i.id);
function recipe(name: string, ids: string[], time: number | null = 20): Recipe {
  return {
    ...base,
    id: randomUUID(),
    title: name,
    cooking_time_minutes: time,
    category: "main",
    source: { ...base.source, record_id: name },
    ingredients: ids.map((id, i) => ({
      ingredient_id: id,
      position: i + 1,
      original_name: catalog.byId.get(id)!.name,
      amount_text: "1 шт",
    })),
  };
}
test("overlap and minimum purchases have different priority; required is AND, excluded is absolute", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const high = recipe("Больше совпадений", [a, b, c, x, y]),
      low = recipe("Меньше докупок", [a, x]);
    importRecipes(db, catalog, [high, low]);
    const repo = new RecipeRepository(db),
      f = { ...emptyFilters(), include: [a, b, c] };
    const first = repo.search(f, null);
    assert.deepEqual(
      first.items.map((r) => r.id),
      [high.id, low.id],
    );
    assert.deepEqual(
      first.items.map((r) => r.missing_count),
      [2, 1],
    );
    assert.deepEqual(
      repo.search({ ...f, sort: "missing" }, null).items.map((r) => r.id),
      [low.id, high.id],
    );
    assert.deepEqual(
      repo.search({ ...f, required: [a, b] }, null).items.map((r) => r.id),
      [high.id],
    );
    assert.equal(repo.search({ ...f, exclude: [x] }, null).total, 0);
    assert.equal(
      repo.search({ ...f, required: [c], max_time: 10 }, null).total,
      0,
    );
    assert.equal(
      repo.search({ ...f, page: 2, page_size: 1 }, null).items[0].id,
      low.id,
    );
    assert.equal(repo.search({ ...f, page: 3, page_size: 1 }, null).total, 2);
  } finally {
    db.close();
  }
});
test("repeated ingredient lines count once and retain original amounts; unknown times do not pass an active time filter", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const duplicate = recipe("Повтор", [a, a, b], null),
      known = recipe("Известное время", [a, b], 20);
    importRecipes(db, catalog, [duplicate, known]);
    const repo = new RecipeRepository(db),
      f = { ...emptyFilters(), include: [a] };
    const rows = repo.search(f, null).items;
    assert.deepEqual(
      rows.map((r) => r.id),
      [known.id, duplicate.id],
    );
    assert.equal(rows[1].ingredient_count, 2);
    assert.equal(rows[1].score, 0.5);
    assert.equal(
      repo.detail(duplicate.id, null).ingredients[0].amount_text,
      "1 шт + 1 шт",
    );
    assert.equal(repo.search({ ...f, max_time: 30 }, null).total, 1);
    assert.equal(repo.search({ ...emptyFilters(), q: "%" }, null).total, 0);
    assert.equal(
      repo.search({ ...emptyFilters(), exclude: [b] }, null).total,
      0,
    );
  } finally {
    db.close();
  }
});
test("search rejects unknown IDs, include/exclude overlap and required products outside include", () => {
  for (const params of [
    new URLSearchParams({ include: a, exclude: a }),
    new URLSearchParams({ include: a, required: b }),
    new URLSearchParams({ include: randomUUID() }),
  ])
    assert.throws(() => parseFilters(params, catalog));
  assert.deepEqual(
    parseFilters(
      new URLSearchParams({ include: a + "," + a, required: a }),
      catalog,
    ).include,
    [a],
  );
});

test("incomplete source recipes remain in catalog; unknown composition never satisfies ingredient filters", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const incomplete = {
      ...recipe("Без состава", []),
      steps: [],
      category: "sauces",
    };
    const complete = recipe("С составом", [a]);
    importRecipes(db, catalog, [incomplete, complete]);
    const repo = new RecipeRepository(db);
    assert.equal(repo.search(emptyFilters(), null).total, 2);
    assert.deepEqual(repo.detail(incomplete.id, null).steps, []);
    assert.equal(
      repo.search({ ...emptyFilters(), category: "sauces" }, null).items[0]
        .ingredient_count,
      0,
    );
    assert.deepEqual(
      repo
        .search({ ...emptyFilters(), exclude: [b] }, null)
        .items.map((r) => r.id),
      [complete.id],
    );
    assert.deepEqual(
      repo
        .search({ ...emptyFilters(), include: [a] }, null)
        .items.map((r) => r.id),
      [complete.id],
    );
  } finally {
    db.close();
  }
});
