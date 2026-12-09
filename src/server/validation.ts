import type { IngredientCatalog } from "../domain/catalog.ts";
import {
  CATEGORIES,
  MAX_PRODUCTS,
  emptyFilters,
  type SearchFilters,
} from "../domain/application.ts";
import { ApiError } from "../lib/errors.ts";
export function invalid(message: string): never {
  throw new ApiError(422, "VALIDATION_ERROR", message);
}
export function positiveInteger(
  value: string | null,
  fallback: number,
  max: number,
  label: string,
): number {
  if (value === null) return fallback;
  if (!/^[1-9]\d*$/.test(value) || Number(value) > max)
    invalid(`Проверьте поле «${label}».`);
  return Number(value);
}
export function parseFilters(
  params: URLSearchParams,
  catalog: IngredientCatalog,
): SearchFilters {
  const allowed = new Set([
    "include",
    "exclude",
    "required",
    "q",
    "category",
    "max_time",
    "sort",
    "favorites_only",
    "page",
    "page_size",
    "catalog_version",
  ]);
  for (const key of params.keys())
    if (!allowed.has(key) || params.getAll(key).length > 1)
      invalid("Неизвестный или повторяющийся параметр поиска.");
  if (
    params.has("catalog_version") &&
    params.get("catalog_version") !== catalog.version
  )
    throw new ApiError(
      409,
      "CATALOG_VERSION_MISMATCH",
      "Словарь обновился. Перезагрузите страницу и проверьте продукты.",
    );
  const result = emptyFilters();
  for (const key of ["include", "exclude", "required"] as const) {
    const raw = params.get(key);
    result[key] = raw ? [...new Set(raw.split(","))] : [];
    if (
      result[key].length > MAX_PRODUCTS ||
      result[key].some((id) => !catalog.byId.has(id))
    )
      invalid("Выберите продукты из актуального словаря.");
  }
  if (result.include.length + result.exclude.length > MAX_PRODUCTS)
    invalid(`Можно выбрать не более ${MAX_PRODUCTS} продуктов.`);
  if (result.include.some((id) => result.exclude.includes(id)))
    invalid("Продукт одновременно выбран и исключён. Уточните списки.");
  if (result.required.some((id) => !result.include.includes(id)))
    invalid("Обязательные ингредиенты должны входить в список имеющихся.");
  result.q = (params.get("q") ?? "").trim();
  if ([...result.q].length > 200)
    invalid("Название для поиска слишком длинное.");
  result.category = params.get("category") ?? "";
  if (result.category && !(result.category in CATEGORIES))
    invalid("Неизвестная категория.");
  result.max_time = params.has("max_time")
    ? positiveInteger(params.get("max_time"), 1, 10080, "Время приготовления")
    : null;
  const sort = params.get("sort") ?? "overlap";
  if (sort !== "overlap" && sort !== "missing")
    invalid("Неизвестный способ сортировки.");
  result.sort = sort;
  const favorite = params.get("favorites_only");
  if (favorite !== null && !["true", "false"].includes(favorite))
    invalid("Некорректный фильтр избранного.");
  result.favorites_only = favorite === "true";
  result.page = positiveInteger(params.get("page"), 1, 100000, "Страница");
  result.page_size = positiveInteger(
    params.get("page_size"),
    12,
    50,
    "Размер страницы",
  );
  return result;
}
export function validateReview(value: unknown): {
  rating: number;
  text: string | null;
} {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid("Ожидается оценка и необязательный отзыв.");
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some((k) => !["rating", "text"].includes(k)))
    invalid("Неизвестное поле отзыва.");
  if (
    typeof row.rating !== "number" ||
    !Number.isInteger(row.rating) ||
    row.rating < 1 ||
    row.rating > 5
  )
    invalid("Выберите оценку от 1 до 5 звёзд.");
  if (
    row.text !== undefined &&
    row.text !== null &&
    typeof row.text !== "string"
  )
    invalid("Текст отзыва должен быть строкой.");
  const text = typeof row.text === "string" ? row.text.trim() : null;
  if (text && [...text].length > 1000)
    invalid("Отзыв не должен превышать 1000 символов.");
  return { rating: row.rating, text: text || null };
}
