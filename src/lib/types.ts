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

export const searchPaths = {
  catalog: "/recipes",
  favorites: "/favorites",
  results: "/recipes/search",
};

export type SearchMode = keyof typeof searchPaths;

export const MAX_PRODUCTS = 30; // include + exclude <= MAX_PRODUCTS
export const MAX_TEXT_LENGTH = 4000; // максимальный размер сырого текста от пользователя

// Страница для пагинации
interface Page<T> {
  items: T[]; // массив элементов на текущей странице (ReceiptHead[] или Review[])
  total: number; // кол-во элементов в items
  page: number; // номер страницы
  page_size: number; // максимум элементов на странице
  total_pages: number; // всего страниц
}

// Ингредиент
export interface Ingredient {
  id: string;
  name: string;
  normalized_name: string;
  aliases: string[];
}

// Ингредиент в рецепте
export interface RecipeIngredient extends Ingredient {
  position: number;
  amount: string | null;
}

// Краткая информация о рецепте
export interface ReceiptHead {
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
  matched: Ingredient[]; // совпавшие ингридиенты
  missing: Ingredient[]; // отсутствующие ингридиенты
}

// Страница карточек рецептов
export type RecipePage = Page<ReceiptHead>;

// Отзыв
export interface Review {
  rating: number; // оценка от 1 до 5
  text: string | null; // текст отзыва
  created_at: string;
  updated_at: string;
}

// Детальная информация о рецепте
export interface ReceiptFull extends ReceiptHead {
  servings: number | null; // количество порций
  steps: string[]; // шаги приготовления
  ingredients: RecipeIngredient[];
  source: { dataset: string; record_id: string; url: string; license: string };
  own_review: Review | null;
  reviews: Page<Review>;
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

// Проверка, есть ли ингридиент в списке
export function hasIngredient(list: Ingredient[], ingredient: Ingredient) {
  return list.some((item) => item.id === ingredient.id);
}

// Чистит include и required от пересечений с exclude
export function removeExcluded(selection: IngredientSelection) {
  const allowed = (item: Ingredient) => !hasIngredient(selection.exclude, item);
  selection.include = selection.include.filter(allowed);
  selection.required = selection.required.filter(allowed);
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
      params.set(
        key,
        filters[key].map((ingredient) => ingredient.id).join(","),
      );
  if (filters.query) params.set("query", filters.query);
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

// Ошибка API
export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
  toResponseBody(requestId: string) {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ? { details: this.details } : {}),
      },
      request_id: requestId,
    };
  }
}
