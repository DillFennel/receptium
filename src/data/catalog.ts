import { readFileSync } from "node:fs";
import type { Catalog, Ingredient } from "./types.ts";
import { normalizeIngredient, type IngredientRef } from "../lib/recipes.ts";
import { projectPath, sha256 } from "../lib/files.ts";
import { catalogValidator } from "../lib/contracts.ts";

export class IngredientCatalog {
  version: string;
  data: Catalog;
  readonly options: IngredientRef[];
  byId = new Map<string, Ingredient>();
  exact = new Map<string, Ingredient>();
  constructor(bytes: Buffer | string) {
    this.version = `sha256:${sha256(bytes)}`;
    this.data = JSON.parse(bytes.toString());
    if (!catalogValidator(this.data))
      throw new Error("Invalid ingredient catalog schema");
    for (const ingredient of this.data.ingredients) {
      if (this.byId.has(ingredient.id))
        throw new Error(`Duplicate ingredient ID: ${ingredient.id}`);
      if (normalizeIngredient(ingredient.name) !== ingredient.normalized_name)
        throw new Error(`Incorrect normalized name: ${ingredient.name}`);
      this.byId.set(ingredient.id, ingredient);
      for (const key of [ingredient.normalized_name, ...ingredient.aliases]) {
        if (normalizeIngredient(key) !== key || this.exact.has(key))
          throw new Error(
            `Catalog alias collision or unnormalized key: ${key}`,
          );
        this.exact.set(key, ingredient);
      }
    }
    this.options = this.data.ingredients
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }
}
export function loadCatalog(
  path = projectPath("data/ingredient-catalog.json"),
): IngredientCatalog {
  return new IngredientCatalog(readFileSync(path));
}
