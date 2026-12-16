import type { Services } from "./services.ts";
import type { RecipeRepository } from "./database.ts";
import {
  ApiError,
  CATEGORIES,
  MAX_PRODUCTS,
  emptyFilters,
  hasIngredient,
  removeExcluded,
  type SearchFilters,
} from "../lib/types.ts";
import {
  checkRequestSize,
  contractValidator,
  invalid,
  readJsonBody,
} from "../lib/contracts.ts";

export async function handleApi(request: Request, services: Services) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  const ok = (data: unknown) => Response.json({ data }, { headers });
  const empty = () => new Response(null, { status: 204, headers });

  try {
    const { repo, parseQuery, getSession, checkModelLimit } = services;
    const { method } = request;
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const params = url.searchParams;
    if (url.href.length > 8192)
      throw new ApiError(414, "URI_TOO_LONG", "Слишком длинный адрес запроса");

    // Создаём сессию только при записи данных.
    const write = ["POST", "PUT", "DELETE"].includes(method);
    if (write) checkOrigin(request.headers, services.origin);
    const { hash, setCookie } = getSession(
      request.headers.get("cookie"),
      write,
    );
    if (setCookie) headers.set("Set-Cookie", setCookie);

    if (method === "GET" && path === "/ingredients") {
      if (url.search) invalid("Список ингредиентов не принимает параметры.");
      return ok({ items: repo.listIngredients() });
    }

    if (method === "POST" && path === "/ai/parse-query") {
      // Nginx ограничивает обращения к модели по IP, приложение — по сессии.
      checkModelLimit(hash);
      const body = await readJson(request);
      return ok(await parseQuery(body));
    }

    if (method === "GET" && path === "/recipes")
      return ok(repo.search(parseFilters(params, repo), hash));

    const match = path.match(
      /^\/recipes\/([0-9a-fA-F-]{36})(?:\/(favorite|review))?$/,
    );
    if (!match) notFound();
    const [, id, action] = match;
    if (method === "GET" && !action) {
      if (url.search) invalid("Для просмотра рецепта достаточно его ID.");
      return ok(repo.detail(id, hash));
    }

    if (!action || (method !== "PUT" && method !== "DELETE")) notFound();
    if (action === "favorite") {
      const saved = method === "PUT";
      const result = repo.setFavorite(id, hash, saved);
      return saved ? ok(result) : empty();
    }
    if (method === "DELETE") {
      repo.deleteReview(id, hash);
      return empty();
    }
    const review = validateReview(await readJson(request));
    return ok(repo.saveReview(id, hash, review));
  } catch (error) {
    const failure = error instanceof ApiError ? error : internalError(error);
    if (failure.status === 429) headers.set("Retry-After", "60");
    return Response.json(failure.toResponseBody(), {
      status: failure.status,
      headers,
    });
  }
}

function internalError(error: unknown) {
  console.error(error instanceof Error ? error.message : "Unknown error");
  return new ApiError(
    500,
    "INTERNAL_ERROR",
    "Не удалось выполнить запрос. Повторите попытку.",
  );
}

function notFound(): never {
  throw new ApiError(404, "NOT_FOUND", "Маршрут не найден.");
}

function checkOrigin(headers: Headers, expected: string) {
  const origin = headers.get("origin");
  const site = headers.get("sec-fetch-site");
  const url = new URL(expected);
  const localAlias =
    (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
    origin ===
      expected.replace(
        url.hostname,
        url.hostname === "localhost" ? "127.0.0.1" : "localhost",
      ) &&
    headers.get("host") === new URL(origin).host;
  if (
    (origin && origin !== expected && !localAlias) ||
    (!origin && site && site !== "same-origin")
  )
    throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "Запрос не прошел");
}

function readJson(request: Request) {
  const header = request.headers.get("content-type");
  const type = header?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json")
    throw new ApiError(415, "CONTENT_TYPE", "Используйте формат JSON.");
  checkRequestSize(Number(request.headers.get("content-length")));
  return readJsonBody(request.body);
}

// В API повторный параметр приходит второй парой, на странице Next.js — массивом.
type Params = Iterable<[string, string | string[] | undefined]>;

function positiveInteger(
  value: string | undefined,
  max: number,
  label: string,
) {
  if (value === undefined) return null;
  const number = Number(value);
  if (!/^[1-9]\d*$/.test(value) || number > max)
    invalid(`Проверьте поле «${label}».`);
  return number;
}

export function parseFilters(
  params: Params,
  repo: RecipeRepository,
): SearchFilters {
  const result = emptyFilters();
  const input: Record<string, string> = {};
  for (const [key, value] of params) {
    if (!Object.hasOwn(result, key)) invalid("Неизвестный параметр.");
    if (Array.isArray(value) || Object.hasOwn(input, key))
      invalid("Параметр указан несколько раз.");
    if (value !== undefined) input[key] = value;
  }

  const tooMany = `Можно выбрать не более ${MAX_PRODUCTS} продуктов.`;
  for (const key of ["include", "exclude", "required"] as const) {
    const raw = input[key];
    if (!raw) continue;
    const ids = [...new Set(raw.split(","))];
    if (ids.length > MAX_PRODUCTS) invalid(tooMany);
    result[key] = repo.ingredientsByIds(ids);
    if (result[key].length !== ids.length)
      invalid("Выберите продукты из актуального словаря.");
  }
  result.include = removeExcluded(result.include, result.exclude);
  result.required = removeExcluded(result.required, result.exclude);
  if (result.include.length + result.exclude.length > MAX_PRODUCTS)
    invalid(tooMany);
  if (result.required.some((item) => !hasIngredient(result.include, item)))
    invalid("Обязательные ингредиенты должны входить в список имеющихся.");

  result.query = (input.query ?? "").trim();
  if ([...result.query].length > 200)
    invalid("Название для поиска слишком длинное.");
  result.category = input.category ?? "";
  if (result.category && !Object.hasOwn(CATEGORIES, result.category))
    invalid("Неизвестная категория.");
  result.max_time = positiveInteger(
    input.max_time,
    10080,
    "Время приготовления",
  );

  const { sort = "overlap", favorites_only = "false" } = input;
  if (sort !== "overlap" && sort !== "missing")
    invalid("Неизвестный способ сортировки.");
  if (favorites_only !== "true" && favorites_only !== "false")
    invalid("Укажите true или false.");
  result.sort = sort;
  result.favorites_only = favorites_only === "true";

  result.page = positiveInteger(input.page, 100000, "Страница") ?? result.page;
  result.page_size =
    positiveInteger(input.page_size, 50, "Размер страницы") ?? result.page_size;
  return result;
}

const validReview = contractValidator<{ rating: number; text?: string | null }>(
  "app",
  "ReviewRequest",
);

function validateReview(value: unknown) {
  if (!validReview(value))
    invalid(
      "Выберите оценку от 1 до 5 звёзд. Отзыв может содержать до 1000 символов.",
    );
  return { rating: value.rating, text: value.text?.trim() || null };
}
