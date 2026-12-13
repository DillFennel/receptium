import { randomUUID } from "node:crypto";
import type { Services } from "./services.ts";
import type { IngredientCatalog } from "../data/catalog.ts";
import {
  CATEGORIES,
  MAX_PRODUCTS,
  emptyFilters,
  type SearchFilters,
} from "../lib/recipes.ts";
import { contractValidator } from "../lib/contracts.ts";
import { ApiError } from "../lib/errors.ts";

export async function handleApi(
  request: Request,
  services: Services,
): Promise<Response> {
  const requestId = randomUUID(),
    url = new URL(request.url);
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Request-ID": requestId,
    "X-Content-Type-Options": "nosniff",
  });
  const respond = (data: unknown, status = 200) =>
    status === 204
      ? new Response(null, { status, headers })
      : Response.json({ data, request_id: requestId }, { status, headers });
  try {
    const { catalog, repo, parser, sessions, limiter } = services;
    const route = url.pathname.replace(/^\/api\/v1/, "");
    const clientIp = services.trustProxy
      ? (request.headers.get("x-real-ip") ?? "unknown")
      : "direct";
    if (url.href.length > 8192)
      throw new ApiError(414, "URI_TOO_LONG", "Слишком длинный адрес запроса");
    if (request.method !== "GET") {
      const origin = request.headers.get("origin"),
        site = request.headers.get("sec-fetch-site");
      if (
        (origin && origin !== services.origin) ||
        (!origin && site && site !== "same-origin")
      )
        throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "Запрос не прошел");
    }
    // Создаём сессию только при загрузке словаря и записи данных.
    const cookie = request.headers.get("cookie");
    const session =
      route === "/ingredients" || request.method !== "GET"
        ? sessions.ensure(cookie)
        : (sessions.read(cookie) ?? { hash: "" });
    if (session.setCookie) headers.set("Set-Cookie", session.setCookie);
    if (request.method === "GET" && route === "/ingredients") {
      if (url.search)
        throw new ApiError(
          422,
          "VALIDATION_ERROR",
          "Список ингредиентов не принимает параметры.",
        );
      return respond({
        catalog_version: catalog.version,
        items: catalog.options,
      });
    }
    if (request.method === "POST" && route === "/ai/parse-query") {
      limiter.check("ai:session:" + session.hash, 10);
      limiter.check("ai:ip:" + clientIp, 20);
      return respond(await parser.parse(await readJson(request), requestId));
    }
    if (request.method === "GET" && route === "/recipes")
      return respond(
        repo.search(parseFilters(url.searchParams, catalog), session.hash),
      );
    const match = route.match(
      /^\/recipes\/([0-9a-f-]{36})(?:\/(favorite|review))?$/i,
    );
    if (match) {
      const [, id, action] = match;
      if (request.method === "GET" && !action) {
        const { page, pageSize } = parseReviewPagination(url.searchParams);
        return respond(repo.detail(id, session.hash, page, pageSize));
      }
      if (
        (action === "favorite" || action === "review") &&
        ["PUT", "DELETE"].includes(request.method)
      ) {
        limiter.check("write:" + session.hash, 30);
        limiter.check("write:ip:" + clientIp, 120);
        if (action === "favorite") {
          const data = repo.setFavorite(
            id,
            session.hash,
            request.method === "PUT",
          );
          return respond(data, request.method === "DELETE" ? 204 : 200);
        }
        if (request.method === "DELETE") {
          repo.deleteReview(id, session.hash);
          return respond(null, 204);
        }
        return respond(
          repo.saveReview(
            id,
            session.hash,
            validateReview(await readJson(request)),
          ),
        );
      }
    }
    throw new ApiError(404, "NOT_FOUND", "Маршрут не найден.");
  } catch (error) {
    const known =
      error instanceof ApiError
        ? error
        : new ApiError(
            500,
            "INTERNAL_ERROR",
            "Не удалось выполнить запрос. Повторите попытку.",
          );
    if (!(error instanceof ApiError))
      console.error(
        "Request failed",
        requestId,
        error instanceof Error ? error.message : "Unknown error",
      );
    if (known.status === 429) headers.set("Retry-After", "60");
    return Response.json(known.body(requestId), {
      status: known.status,
      headers,
    });
  }
}

// Чтение JSON из запроса пользователя или ответа модели.
const REQUEST_LIMIT = 16 * 1024;

function readJson(request: Request): Promise<unknown> {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  )
    throw new ApiError(415, "CONTENT_TYPE", "Используйте формат JSON.");
  if (Number(request.headers.get("content-length") ?? 0) > REQUEST_LIMIT)
    throw new ApiError(413, "BODY_TOO_LARGE", "Слишком большой запрос.");
  return readJsonBody(request.body, "request");
}

// Читаем по частям, потому что заголовок Content-Length может отсутствовать.
export async function readJsonBody(
  body: AsyncIterable<Uint8Array> | null,
  source: "request" | "model",
): Promise<unknown> {
  const limit = source === "model" ? 64 * 1024 : REQUEST_LIMIT;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    size += chunk.byteLength;
    if (size > limit) {
      if (source === "model")
        throw new ApiError(
          502,
          "MODEL_INVALID_RESPONSE",
          "Ответ модели слишком большой.",
        );
      throw new ApiError(413, "BODY_TOO_LARGE", "Слишком большой запрос.");
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    if (source === "model")
      throw new ApiError(
        502,
        "MODEL_INVALID_RESPONSE",
        "Модель вернула некорректный JSON.",
      );
    throw new ApiError(400, "INVALID_JSON", "Некорректный JSON.");
  }
}

// Проверка параметров поиска и отзывов.
export function invalid(message: string): never {
  throw new ApiError(422, "VALIDATION_ERROR", message);
}

function checkParams(params: URLSearchParams, allowed: string[]) {
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length > 1)
      invalid("Неизвестный или повторяющийся параметр.");
  }
}

function positiveInteger(value: string | null, max: number, label: string) {
  if (value === null) return null;
  if (!/^[1-9]\d*$/.test(value) || Number(value) > max)
    invalid(`Проверьте поле «${label}».`);
  return Number(value);
}

function parseReviewPagination(params: URLSearchParams) {
  checkParams(params, ["reviews_page", "reviews_page_size"]);
  const page = params.get("reviews_page");
  const size = params.get("reviews_page_size");
  return {
    page: positiveInteger(page, 100000, "Страница отзывов") ?? 1,
    pageSize: positiveInteger(size, 50, "Размер страницы") ?? 10,
  };
}

export function parseFilters(
  params: URLSearchParams,
  catalog: IngredientCatalog,
): SearchFilters {
  const result = emptyFilters();
  checkParams(params, [...Object.keys(result), "catalog_version"]);
  if (
    params.has("catalog_version") &&
    params.get("catalog_version") !== catalog.version
  )
    throw new ApiError(
      409,
      "CATALOG_VERSION_MISMATCH",
      "Словарь обновился. Перезагрузите страницу и проверьте продукты.",
    );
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
  if (result.category && !Object.hasOwn(CATEGORIES, result.category))
    invalid("Неизвестная категория.");
  result.max_time = positiveInteger(
    params.get("max_time"),
    10080,
    "Время приготовления",
  );
  const sort = params.get("sort") ?? result.sort;
  if (sort !== "overlap" && sort !== "missing")
    invalid("Неизвестный способ сортировки.");
  result.sort = sort;
  const favorite = params.get("favorites_only");
  if (favorite !== null && !["true", "false"].includes(favorite))
    invalid("Некорректный фильтр избранного.");
  result.favorites_only = favorite === "true";
  result.page =
    positiveInteger(params.get("page"), 100000, "Страница") ?? result.page;
  result.page_size =
    positiveInteger(params.get("page_size"), 50, "Размер страницы") ??
    result.page_size;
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
