import type { Recipe } from "./types.ts";
import type { IngredientCatalog } from "./catalog.ts";
import { normalizeIngredient } from "../lib/recipes.ts";
import { contractValidator } from "../lib/contracts.ts";

type Line = Recipe["ingredients"][number];

const validRecipe = contractValidator("app", "SeedRecipe");

export function prepareRecipe(recipe: Recipe, catalog: IngredientCatalog) {
  if (!validRecipe(recipe))
    throw new Error(`Invalid recipe: ${JSON.stringify(validRecipe.errors)}`);
  const { source, steps, ingredients, ...details } = recipe;
  if (!recipe.title.trim() || steps.some((step) => !step.trim()))
    throw new Error("Empty recipe title or step");
  for (const url of [source.url, recipe.image_url]) {
    if (url !== null && !["http:", "https:"].includes(new URL(url).protocol))
      throw new Error("Only HTTP(S) source/image URLs allowed");
  }

  // Один продукт может встречаться несколько раз с разными единицами измерения.
  const merged = new Map<string, Line>();
  for (const [index, line] of ingredients.entries()) {
    if (!catalog.byId.has(line.ingredient_id))
      throw new Error(`Unknown recipe ingredient ${line.ingredient_id}`);
    if (line.position !== index + 1 || !line.original_name.trim())
      throw new Error("Invalid ingredient name or position");

    const previous = merged.get(line.ingredient_id);
    if (!previous) {
      merged.set(line.ingredient_id, { ...line });
    } else {
      const first = previous.amount_text ?? "количество не указано";
      const next = line.amount_text ?? "количество не указано";
      previous.amount_text = first + " + " + next;
    }
  }

  const row = {
    ...details,
    normalized_title: normalizeIngredient(recipe.title),
    steps_json: JSON.stringify(steps),
    source_dataset: source.dataset,
    source_record_id: source.record_id,
    source_url: source.url,
    source_license: source.license,
  };
  const lines = [...merged.values()].map((line) => [
    line.position,
    line.ingredient_id,
    line.original_name,
    line.amount_text,
  ]);
  return { row, lines };
}
