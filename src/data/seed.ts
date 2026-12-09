import type { Recipe } from "../domain/types.ts";
import type { IngredientCatalog } from "../domain/catalog.ts";
import { contractValidator } from "../lib/contracts.ts";
import { projectPath, readJson } from "../lib/files.ts";

export function recipeDetail(recipe: Recipe, catalog: IngredientCatalog) {
  return {
    summary: {
      id: recipe.id,
      title: recipe.title,
      category: recipe.category,
      cooking_time_minutes: recipe.cooking_time_minutes,
      image_url: recipe.image_url,
      ingredient_count: new Set(recipe.ingredients.map((i) => i.ingredient_id))
        .size,
    },
    description: recipe.description,
    servings: recipe.servings,
    steps: recipe.steps,
    ingredients: recipe.ingredients.map((i) => {
      const ingredient = catalog.byId.get(i.ingredient_id);
      if (!ingredient)
        throw new Error(`Unknown recipe ingredient ${i.ingredient_id}`);
      return {
        position: i.position,
        ingredient: { id: ingredient.id, name: ingredient.name },
        original_name: i.original_name,
        amount_text: i.amount_text,
      };
    }),
    source: recipe.source,
    updated_at: "2026-12-06T00:00:00.000Z",
  };
}
export function loadSeed(
  catalog: IngredientCatalog,
  path = projectPath("data/recipes.json"),
): Recipe[] {
  const seed = readJson<{
    schema_version: string;
    catalog_version: string;
    recipes: Recipe[];
  }>(path);
  if (
    seed.schema_version !== "1" ||
    seed.catalog_version !== catalog.version ||
    !Array.isArray(seed.recipes)
  )
    throw new Error("Seed/catalog version mismatch");
  validateRecipes(seed.recipes, catalog);
  return seed.recipes;
}
export function validateRecipes(recipes: Recipe[], catalog: IngredientCatalog) {
  const validate = contractValidator("app", "SeedRecipeDetail");
  const ids = new Set<string>(),
    sources = new Set<string>();
  for (const recipe of recipes) {
    if (!validate(recipeDetail(recipe, catalog)))
      throw new Error(
        `Invalid recipe ${recipe.id}: ${JSON.stringify(validate.errors)}`,
      );
    const sourceKey = JSON.stringify([
      recipe.source.dataset,
      recipe.source.record_id,
    ]);
    if (ids.has(recipe.id) || sources.has(sourceKey))
      throw new Error("Duplicate recipe or source ID");
    ids.add(recipe.id);
    sources.add(sourceKey);
    if (
      !recipe.title.trim() ||
      recipe.steps.some((s) => !s.trim()) ||
      recipe.ingredients.some(
        (i, index) => i.position !== index + 1 || !i.original_name.trim(),
      )
    )
      throw new Error("Invalid recipe content or positions");
    for (const url of [recipe.source.url, recipe.image_url].filter(
      (u): u is string => u !== null,
    )) {
      if (!["http:", "https:"].includes(new URL(url).protocol))
        throw new Error("Only HTTP(S) source/image URLs allowed");
    }
  }
}
