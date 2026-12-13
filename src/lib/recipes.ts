export const CATEGORIES = {
  soups: "Супы",
  salads: "Салаты",
  main: "Основные блюда",
  appetizers: "Закуски",
  breakfast: "Завтраки",
  desserts: "Десерты",
  baking: "Выпечка",
  drinks: "Напитки",
  preserves: "Заготовки",
  sauces: "Соусы",
  multicooker: "В мультиварке",
  steamer: "В пароварке",
  airgrill: "В аэрогриле",
  decorations: "Украшения для блюд",
  dairy: "Молочные продукты",
  marinades: "Маринады и панировка",
} as const;
export type Category = keyof typeof CATEGORIES;
export const MAX_PRODUCTS = 30;
export const MAX_TEXT_LENGTH = 4000;

export interface IngredientRef {
  id: string;
  name: string;
}

export interface IngredientSelection {
  include: string[];
  exclude: string[];
  required: string[];
}

export interface SearchFilters extends IngredientSelection {
  q: string;
  category: string;
  max_time: number | null;
  sort: "overlap" | "missing";
  favorites_only: boolean;
  page: number;
  page_size: number;
}

export interface RecipeSummary {
  id: string;
  title: string;
  category: Category;
  description: string;
  cooking_time_minutes: number | null;
  image_url: string | null;
  ingredient_count: number;
  rating: number | null;
  rating_count: number;
  is_favorite: boolean;
  matched: IngredientRef[];
  missing: IngredientRef[];
  matched_count: number | null;
  missing_count: number | null;
  score: number | null;
}

interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export type RecipePage = Page<RecipeSummary>;

export interface Review {
  rating: number;
  text: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecipeDetail extends RecipeSummary {
  servings: number | null;
  steps: string[];
  ingredients: {
    ingredient: IngredientRef;
    position: number;
    original_name: string;
    amount_text: string | null;
  }[];
  source: { url: string; dataset: string; record_id: string; license: string };
  own_review: Review | null;
  reviews: Page<Review>;
}

export interface ParsedQuery {
  include: IngredientRef[];
  exclude: IngredientRef[];
  unresolved: { group: "include" | "exclude"; name: string }[];
  conflicts: IngredientRef[];
  catalog_version: string;
}

/** ru-v1; deliberately no stemming, substitutions or removal of punctuation. */
export function normalizeIngredient(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/\p{White_Space}+/gu, " ")
    .replace(/^ +| +$/g, "");
}

export const emptyFilters = (): SearchFilters => ({
  include: [],
  exclude: [],
  required: [],
  q: "",
  category: "",
  max_time: null,
  sort: "overlap",
  favorites_only: false,
  page: 1,
  page_size: 12,
});

const searchPaths = {
  catalog: "/recipes",
  favorites: "/favorites",
  results: "/recipes/search",
};
export type SearchMode = keyof typeof searchPaths;

export function searchUrl(mode: SearchMode, filters: SearchFilters): string {
  const params = new URLSearchParams();
  for (const key of ["include", "exclude", "required"] as const)
    if (filters[key].length) params.set(key, filters[key].join(","));
  if (filters.q) params.set("q", filters.q);
  if (filters.category) params.set("category", filters.category);
  if (filters.max_time !== null)
    params.set("max_time", String(filters.max_time));
  if (filters.sort !== "overlap") params.set("sort", filters.sort);
  if (mode !== "favorites" && filters.favorites_only)
    params.set("favorites_only", "true");
  if (filters.page > 1) params.set("page", String(filters.page));
  if (filters.page_size !== 12)
    params.set("page_size", String(filters.page_size));
  return searchPaths[mode] + (params.size ? "?" + params : "");
}
