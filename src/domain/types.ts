export interface Ingredient {
  id: string;
  name: string;
  normalized_name: string;
  aliases: string[];
}
export interface Catalog {
  schema_version: "1";
  normalization_version: "ru-v1";
  ingredients: Ingredient[];
}
export interface RegistryIngredient extends Ingredient {
  source_names: string[];
}
export interface Recipe {
  id: string;
  title: string;
  description: string;
  category: string;
  cooking_time_minutes: number | null;
  servings: number | null;
  image_url: string | null;
  steps: string[];
  ingredients: {
    position: number;
    ingredient_id: string;
    original_name: string;
    amount_text: string | null;
  }[];
  source: { dataset: string; record_id: string; url: string; license: string };
}
