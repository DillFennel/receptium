import { loadCatalog } from "../src/data/catalog.ts";
import { readRecipeLines } from "../src/data/full-dataset.ts";
import { projectPath } from "../src/lib/files.ts";

export const catalog = loadCatalog();
export const recipes = [
  ...readRecipeLines(projectPath("tests/fixtures/recipes.jsonl")),
];
