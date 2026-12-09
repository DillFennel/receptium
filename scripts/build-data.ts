import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Recipe, RegistryIngredient } from "../src/domain/types.ts";
import { IngredientCatalog } from "../src/domain/catalog.ts";
import { validateRecipes } from "../src/data/seed.ts";
import { normalizeIngredient } from "../src/domain/normalize.ts";
import { jsonBytes, projectPath, readJson, sha256 } from "../src/lib/files.ts";

interface SourceRow {
  title: string;
  description: string | null;
  page_url: string;
  main_image_url: string | null;
  cooking_time: string | null;
  portions_count: string | null;
  cooking_steps: string[];
  ingredients: { name: string; count: string | null }[];
}
if (existsSync(projectPath("data/full/manifest.json")))
  throw new Error(
    "Full release is active. Use data:full:prepare and data:full:import to rebuild it; data:build only builds the original sample.",
  );
const sourcePath = projectPath("data/source/povarenok.sample.json");
const manifest = readJson<{
  snapshot_sha256: string;
  dataset: string;
  declared_license: string;
}>(projectPath("data/source/manifest.json"));
if (sha256(readFileSync(sourcePath)) !== manifest.snapshot_sha256)
  throw new Error("Source snapshot hash differs from manifest");
const source = readJson<{ rows: { row: SourceRow }[] }>(sourcePath);
const registry = readJson<{ ingredients: RegistryIngredient[] }>(
  projectPath("data/ingredient-registry.json"),
);
const selection = readJson<{
  recipes: { id: string; source_record_id: string; category: string }[];
}>(projectPath("data/selection.json"));
const sourceMap = new Map<string, RegistryIngredient>();
for (const item of registry.ingredients) {
  for (const sourceName of item.source_names) {
    if (
      sourceName !== normalizeIngredient(sourceName) ||
      sourceMap.has(sourceName)
    )
      throw new Error(`Source name collision: ${sourceName}`);
    sourceMap.set(sourceName, item);
  }
}
const catalogBytes = jsonBytes({
  schema_version: "1",
  normalization_version: "ru-v1",
  ingredients: registry.ingredients
    .map(({ source_names, ...i }) => ({ ...i, aliases: [...i.aliases].sort() }))
    .sort((a, b) => a.id.localeCompare(b.id)),
});
const catalog = new IngredientCatalog(catalogBytes);
const rows = new Map(
  source.rows.map(({ row }) => [
    new URL(row.page_url).pathname.match(/\/show\/(\d+)\//)?.[1],
    row,
  ]),
);
function parseTime(value: string | null): number | null {
  if (value === null || !value.trim()) return null;
  const minutes = value.trim().match(/^(\d+)\s+минут(?:а|ы)?$/u);
  if (!minutes || Number(minutes[1]) <= 0)
    throw new Error(`Unreviewed source time format: ${value}`);
  return Number(minutes[1]);
}
const recipes: Recipe[] = selection.recipes.map((item) => {
  const row = rows.get(item.source_record_id);
  if (!row) throw new Error(`Missing selected source ${item.source_record_id}`);
  const servings =
    row.portions_count === null || !row.portions_count.trim()
      ? null
      : Number(row.portions_count);
  if (servings !== null && (!Number.isInteger(servings) || servings <= 0))
    throw new Error("Invalid source servings");
  return {
    id: item.id,
    title: row.title.trim(),
    description: row.description?.trim() ?? "",
    category: item.category,
    cooking_time_minutes: parseTime(row.cooking_time),
    servings,
    image_url: row.main_image_url,
    steps: row.cooking_steps.map((s) => s.trim()),
    ingredients: row.ingredients.map((i, index) => {
      const ingredient = sourceMap.get(normalizeIngredient(i.name));
      if (!ingredient) throw new Error(`Unreviewed ingredient: ${i.name}`);
      return {
        position: index + 1,
        ingredient_id: ingredient.id,
        original_name: i.name.trim(),
        amount_text: i.count?.trim() || null,
      };
    }),
    source: {
      dataset: manifest.dataset,
      record_id: item.source_record_id,
      url: row.page_url,
      license: manifest.declared_license,
    },
  };
});
if (
  new Set(recipes.map((r) => r.id)).size !== recipes.length ||
  new Set(recipes.map((r) => r.source.record_id)).size !== recipes.length
)
  throw new Error("Duplicate selection");
validateRecipes(recipes, catalog);
const used = new Set(
  recipes.flatMap((r) => r.ingredients.map((i) => i.ingredient_id)),
);
if (used.size !== catalog.byId.size)
  throw new Error("Catalog contains unused or missing ingredients");
writeFileSync(projectPath("data/ingredient-catalog.json"), catalogBytes);
writeFileSync(
  projectPath("data/recipes.json"),
  jsonBytes({ schema_version: "1", catalog_version: catalog.version, recipes }),
);
writeFileSync(
  projectPath("data/build-report.json"),
  jsonBytes({
    source_snapshot_sha256: manifest.snapshot_sha256,
    catalog_version: catalog.version,
    recipes: recipes.length,
    ingredients: catalog.byId.size,
    aliases: catalog.data.ingredients.reduce((n, i) => n + i.aliases.length, 0),
    categories: Object.fromEntries(
      [...new Set(recipes.map((r) => r.category))]
        .sort()
        .map((c) => [c, recipes.filter((r) => r.category === c).length]),
    ),
    missing_time: recipes.filter((r) => r.cooking_time_minutes === null).length,
    note: "Structural checks only; recipe correctness and timings are from the source, not experimentally verified.",
  }),
);
console.log(
  `Built ${recipes.length} recipes and ${catalog.byId.size} ingredients. ${catalog.version}`,
);
