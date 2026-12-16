import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after } from "node:test";
import { loadCatalog } from "../src/data/catalog.ts";
import { importDataset, type FullManifest } from "../src/data/full.ts";
import { readRecipeLines } from "../src/data/recipes.ts";
import { projectPath, readJson } from "../src/lib/files.ts";
import { RecipeRepository } from "../src/server/database.ts";

export const catalog = loadCatalog();
export const manifest = readJson<FullManifest>(
  projectPath("tests/fixtures/manifest.json"),
);
export const recipes = [
  ...readRecipeLines(projectPath("tests/fixtures/recipes.jsonl")),
];

export function writeRecipes(dir: string, sample: typeof recipes) {
  const lines = sample.map((recipe) => JSON.stringify(recipe));
  writeFileSync(join(dir, "recipes.jsonl"), lines.join("\n"));
}

export function createSampleDir(sample = recipes, items = catalog) {
  const dir = mkdtempSync(join(tmpdir(), "recipe-test-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const counts = {
    ...manifest,
    recipes: sample.length,
    ingredients: items.length,
  };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(counts));
  writeFileSync(join(dir, "ingredient-catalog.json"), JSON.stringify(items));
  writeRecipes(dir, sample);
  return dir;
}

export function importSample(db: DatabaseSync, sample = recipes) {
  return importDataset(db, "all", createSampleDir(sample));
}

export function createCatalogRepo() {
  const db = new DatabaseSync(":memory:");
  after(() => db.close());
  importDataset(db, "ingredients");
  return new RecipeRepository(db);
}
