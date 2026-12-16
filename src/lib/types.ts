// Разные типы данных

// Категории рецептов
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

const searchPaths = {
  catalog: "/recipes",
  favorites: "/favorites",
  results: "/recipes/search",
};

export type SearchMode = keyof typeof searchPaths;

export const MAX_PRODUCTS = 30; // include + exclude <= MAX_PRODUCTS
export const MAX_TEXT_LENGTH = 4000; // максимальный размер сырого текста от пользователя

// Ингредиент
export interface Ingredient {
  id: string;
  name: string;
  normalized_name: string;
  aliases: string[];
}

// Ингредиент в рецепте
interface RecipeIngredient extends Ingredient {
  position: number;
  amount: string | null;
}

// Общие поля рецепта в файле и в карточке.
interface RecipeInfo {
  id: string;
  title: string;
  category: Category;
  description: string;
  cooking_time_minutes: number | null;
  image_url: string | null;
}

// Краткая информация о рецепте
export interface ReceiptHead extends RecipeInfo {
  ingredient_count: number;
  rating: number | null;
  rating_count: number;
  is_favorite: boolean;
  matched: Ingredient[]; // совпавшие ингридиенты
  missing: Ingredient[]; // отсутствующие ингридиенты
}

// Страница карточек рецептов
export interface RecipePage {
  items: ReceiptHead[]; // рецепты на текущей странице
  total: number; // кол-во рецептов на всех страницах
  page: number; // номер страницы
  page_size: number; // максимум рецептов на странице
  total_pages: number; // всего страниц
}

// Отзыв
export interface Review {
  rating: number; // оценка от 1 до 5
  text: string | null; // текст отзыва
  created_at: string;
  updated_at: string;
}

// Одна строка из recipes.jsonl
export interface SeedRecipe extends RecipeInfo {
  servings: number | null; // количество порций
  steps: string[]; // шаги приготовления
  ingredients: { id: string; amount: string | null }[];
  source: { dataset: string; record_id: string; url: string; license: string };
}

// Детальная информация о рецепте
export interface ReceiptFull extends ReceiptHead, SeedRecipe {
  ingredients: RecipeIngredient[];
  own_review: Review | null;
  reviews: Review[];
}

// Выбор ингридиентов пользователем
export interface IngredientSelection {
  include: Ingredient[];
  exclude: Ingredient[];
  required: Ingredient[];
}

// Все параметры поиска рецепта
export interface SearchFilters extends IngredientSelection {
  query: string; // Запрос в строке поиска, по названию ищет
  category: string; // Категория рецепта
  max_time: number | null; // Максимальное время приготовления в минутах
  sort: "overlap" | "missing"; // либо по % совпадения, либо min количеству отсутствующих ингридиентов
  favorites_only: boolean;
  page: number;
  page_size: number;
}

// Приводит ингридиент к нужному формату
export function normalizeIngredient(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/\p{White_Space}+/gu, " ")
    .replace(/^ +| +$/g, "");
}

// Создает чистый выбор ингридиентов
export const emptySelection = (): IngredientSelection => ({
  include: [],
  exclude: [],
  required: [],
});

// Для URL и сохранения в браузере достаточно ID.
export function ingredientIds(items: Ingredient[]) {
  return items.map((item) => item.id);
}

// Проверка, есть ли ингридиент в списке
export function hasIngredient(list: Ingredient[], ingredient: Ingredient) {
  return list.some((item) => item.id === ingredient.id);
}

// Чистит include и required от пересечений с exclude
export function removeExcluded(items: Ingredient[], exclude: Ingredient[]) {
  return items.filter((item) => !hasIngredient(exclude, item));
}

// В форме обязательными могут быть только выбранные продукты.
export function cleanSelection(selection: IngredientSelection) {
  const exclude = selection.exclude.slice(0, MAX_PRODUCTS);
  const include = removeExcluded(selection.include, exclude).slice(
    0,
    MAX_PRODUCTS - exclude.length,
  );
  return {
    include,
    exclude,
    required: selection.required.filter((item) => hasIngredient(include, item)),
  };
}

// Создает пустые фильтры
export const emptyFilters = (): SearchFilters => ({
  ...emptySelection(),
  query: "",
  category: "",
  max_time: null,
  sort: "overlap",
  favorites_only: false,
  page: 1,
  page_size: 12,
});

// Кладем выбраные фильтры в URL страницы
export function searchUrl(mode: SearchMode, filters: SearchFilters): string {
  const params = new URLSearchParams();
  for (const key of ["include", "exclude", "required"] as const)
    if (filters[key].length)
      params.set(key, ingredientIds(filters[key]).join(","));
  if (filters.query) params.set("query", filters.query);
  if (filters.category) params.set("category", filters.category);
  if (filters.max_time !== null)
    params.set("max_time", String(filters.max_time));
  if (filters.include.length && filters.sort !== "overlap")
    params.set("sort", filters.sort);
  if (mode !== "favorites" && filters.favorites_only)
    params.set("favorites_only", "true");
  if (filters.page > 1) params.set("page", String(filters.page));
  if (filters.page_size !== 12)
    params.set("page_size", String(filters.page_size));
  return searchPaths[mode] + (params.size ? "?" + params : "");
}

// Ошибка API
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
  toResponseBody() {
    return { error: { code: this.code, message: this.message } };
  }
}
