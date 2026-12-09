import {
  closeSync,
  existsSync,
  openSync,
  readSync,
  readFileSync,
} from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { createHash } from "node:crypto";
import type { Recipe } from "../domain/types.ts";
import { projectPath, readJson } from "../lib/files.ts";
import type { IngredientCatalog } from "../domain/catalog.ts";
import type { DatabaseSync } from "node:sqlite";
import { importRecipes, initializeDatabase } from "./importer.ts";
import { loadSeed } from "./seed.ts";

export function* readRecipeLines(path: string): Generator<Recipe> {
  const fd = openSync(path, "r"),
    decoder = new StringDecoder("utf8"),
    buffer = Buffer.alloc(1024 * 1024);
  let rest = "";
  try {
    let length: number;
    while ((length = readSync(fd, buffer, 0, buffer.length, null))) {
      rest += decoder.write(buffer.subarray(0, length));
      let end: number;
      while ((end = rest.indexOf("\n")) !== -1) {
        const line = rest.slice(0, end);
        rest = rest.slice(end + 1);
        if (line.trim()) yield JSON.parse(line);
      }
    }
    rest += decoder.end();
    if (rest.trim()) yield JSON.parse(rest);
  } finally {
    closeSync(fd);
  }
}
export function fileHash(path: string): string {
  const fd = openSync(path, "r"),
    buffer = Buffer.alloc(1024 * 1024),
    hash = createHash("sha256");
  try {
    let length: number;
    while ((length = readSync(fd, buffer, 0, buffer.length, null)))
      hash.update(buffer.subarray(0, length));
    return hash.digest("hex");
  } finally {
    closeSync(fd);
  }
}
export interface FullManifest {
  dataset: string;
  revision: string;
  recipes: number;
  ingredients: number;
  catalog_version: string;
  recipes_sha256: string;
}
export function ensureRecipeData(db: DatabaseSync, catalog: IngredientCatalog) {
  initializeDatabase(db);
  const path = projectPath("data/full/manifest.json");
  if (!existsSync(path) || process.env.RECIPE_DATASET === "sample") {
    importRecipes(db, catalog, loadSeed(catalog));
    return;
  }
  const release = readJson<FullManifest>(path);
  if (catalog.version !== release.catalog_version)
    throw new Error("Full dataset/catalog version mismatch");
  const count = Number(
    db
      .prepare("SELECT COUNT(*) AS n FROM recipes WHERE source_dataset=?")
      .get(release.dataset)?.n,
  );
  const stored = db
    .prepare("SELECT id,name,normalized_name,aliases_json FROM ingredients")
    .all();
  const sameCatalog =
    stored.length === catalog.byId.size &&
    stored.every((row) => {
      const item = catalog.byId.get(String(row.id));
      return (
        item &&
        item.name === row.name &&
        item.normalized_name === row.normalized_name &&
        JSON.stringify(item.aliases) === row.aliases_json
      );
    });
  if (count === release.recipes && sameCatalog) return;
  const recipesPath = projectPath("data/full/recipes.jsonl");
  if (fileHash(recipesPath) !== release.recipes_sha256)
    throw new Error("Full dataset checksum mismatch");
  importRecipes(db, catalog, readRecipeLines(recipesPath));
}
