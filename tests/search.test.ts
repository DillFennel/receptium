import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  catalog,
  createCatalogRepo,
  importSample,
  recipes,
} from "./fixtures.ts";
import { RecipeRepository } from "../src/server/database.ts";
import { parseFilters } from "../src/server/api.ts";
import {
  emptyFilters,
  type Ingredient,
  type SeedRecipe,
} from "../src/lib/types.ts";

const base = recipes[0];
const [a, b, c, x, y] = catalog;
function recipe(
  name: string,
  ingredients: Ingredient[],
  time: number | null = 20,
): SeedRecipe {
  return {
    ...base,
    id: randomUUID(),
    title: name,
    cooking_time_minutes: time,
    category: "main",
    source: { ...base.source, record_id: name },
    ingredients: ingredients.map(({ id }) => ({ id, amount: "1 шт" })),
  };
}
test("overlap and minimum purchases have different priority; required is AND, excluded is absolute", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const high = recipe("Больше совпадений", [a, b, c, x, y]),
      low = recipe("Меньше докупок", [a, x]);
    importSample(db, [high, low]);
    const repo = new RecipeRepository(db),
      f = { ...emptyFilters(), include: [a, b, c] };
    const first = repo.search(f, null);
    assert.deepEqual(
      first.items.map((r) => r.id),
      [high.id, low.id],
    );
    assert.deepEqual(
      first.items.map((r) => [r.matched.length, r.missing.length]),
      [
        [3, 2],
        [1, 1],
      ],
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
    importSample(db, [duplicate, known]);
    const repo = new RecipeRepository(db),
      f = { ...emptyFilters(), include: [a] };
    const rows = repo.search(f, null).items;
    assert.deepEqual(
      rows.map((r) => r.id),
      [known.id, duplicate.id],
    );
    assert.equal(rows[1].ingredient_count, 2);
    assert.deepEqual(rows[1].matched, [a]);
    assert.deepEqual(repo.detail(duplicate.id, null).ingredients, [
      { ...a, position: 1, amount: "1 шт + 1 шт" },
      { ...b, position: 3, amount: "1 шт" },
    ]);
    assert.equal(repo.search({ ...f, max_time: 30 }, null).total, 1);
    assert.equal(repo.search({ ...emptyFilters(), query: "%" }, null).total, 0);
    assert.equal(
      repo.search({ ...emptyFilters(), exclude: [b] }, null).total,
      0,
    );
  } finally {
    db.close();
  }
});
test("search rejects unknown IDs and required products outside include", () => {
  const repo = createCatalogRepo();
  for (const params of [
    new URLSearchParams({ include: a.id, required: b.id }),
    new URLSearchParams({ include: randomUUID() }),
  ])
    assert.throws(() => parseFilters(params, repo), { status: 422 });
});
test("search removes excluded products from both available and required lists", () => {
  const filters = parseFilters(
    new URLSearchParams({
      include: [a.id, a.id, b.id].join(","),
      required: [a.id, b.id].join(","),
      exclude: b.id,
    }),
    createCatalogRepo(),
  );
  assert.deepEqual(filters.include, [a]);
  assert.deepEqual(filters.required, [a]);
  assert.deepEqual(filters.exclude, [b]);
});

test("recipes without ingredients remain in the catalog and pass exclusions but cannot match include", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const incomplete: SeedRecipe = {
      ...recipe("Без состава", []),
      steps: [],
      category: "sauces",
    };
    const complete = recipe("С составом", [a]);
    importSample(db, [incomplete, complete]);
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
        .search({ ...emptyFilters(), exclude: [a] }, null)
        .items.map((r) => r.id),
      [incomplete.id],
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

test("Выбор и исключение сыра не распространяются на моцареллу", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const cheese = catalog.find((i) => i.normalized_name === "сыр")!;
    const mozzarella = catalog.find((i) => i.normalized_name === "моцарелла")!;
    const tomato = catalog.find((i) => i.normalized_name === "томат")!;
    importSample(db, [recipe("Капрезе", [tomato, mozzarella])]);
    const repo = new RecipeRepository(db);
    const filters = { ...emptyFilters(), include: [tomato, cheese] };
    const [item] = repo.search(filters, null).items;
    assert.deepEqual(item.missing.map((i) => i.id), [mozzarella.id]);
    assert.equal(repo.search({ ...filters, required: [cheese] }, null).total, 0);
    const exclude = { ...emptyFilters(), include: [tomato], exclude: [cheese] };
    assert.equal(repo.search(exclude, null).total, 1);
  } finally {
    db.close();
  }
});
