import { randomUUID } from "node:crypto";
import { ApiError } from "../lib/errors.ts";
import type { Services } from "./services.ts";
import { parseFilters, positiveInteger, validateReview } from "./validation.ts";

async function readJson(request: Request): Promise<unknown> {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  )
    throw new ApiError(415, "CONTENT_TYPE", "Используйте формат JSON.");
  if (Number(request.headers.get("content-length") ?? 0) > 16384)
    throw new ApiError(413, "BODY_TOO_LARGE", "Слишком большой запрос.");
  const reader = request.body?.getReader();
  if (!reader)
    throw new ApiError(400, "INVALID_JSON", "Запрос не содержит JSON.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 16384) {
      await reader.cancel();
      throw new ApiError(413, "BODY_TOO_LARGE", "Слишком большой запрос.");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Некорректный JSON.");
  }
}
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
    if (url.href.length > 8192)
      throw new ApiError(414, "URI_TOO_LONG", "Слишком длинный адрес запроса.");
    if (request.method !== "GET") {
      const origin = request.headers.get("origin"),
        site = request.headers.get("sec-fetch-site");
      if (
        (origin && origin !== services.origin) ||
        (!origin && site && site !== "same-origin")
      )
        throw new ApiError(
          403,
          "ORIGIN_NOT_ALLOWED",
          "Запрос должен быть отправлен со страницы приложения.",
        );
    }
    // Only bootstrap and writes create identities: parallel reads must not replace a new cookie.
    const cookie = request.headers.get("cookie");
    const session =
      sessions.read(cookie) ??
      (route === "/ingredients" || request.method !== "GET"
        ? sessions.ensure(cookie)
        : { hash: "", setCookie: undefined });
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
        items: catalog.data.ingredients
          .map(({ id, name }) => ({ id, name }))
          .sort((a, b) => a.name.localeCompare(b.name, "ru")),
      });
    }
    if (request.method === "POST" && route === "/ai/parse-query") {
      limiter.check("ai:session:" + session.hash, 10);
      limiter.check(
        "ai:ip:" +
          (services.trustProxy
            ? (request.headers.get("x-real-ip") ?? "unknown")
            : "direct"),
        20,
      );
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
        for (const key of url.searchParams.keys())
          if (
            !["reviews_page", "reviews_page_size"].includes(key) ||
            url.searchParams.getAll(key).length > 1
          )
            throw new ApiError(
              422,
              "VALIDATION_ERROR",
              "Неизвестный параметр рецепта.",
            );
        return respond(
          repo.detail(
            id,
            session.hash,
            positiveInteger(
              url.searchParams.get("reviews_page"),
              1,
              100000,
              "Страница отзывов",
            ),
            positiveInteger(
              url.searchParams.get("reviews_page_size"),
              10,
              50,
              "Размер страницы",
            ),
          ),
        );
      }
      if (
        (action === "favorite" || action === "review") &&
        ["PUT", "DELETE"].includes(request.method)
      ) {
        limiter.check("write:" + session.hash, 30);
        limiter.check(
          "write:ip:" +
            (services.trustProxy
              ? (request.headers.get("x-real-ip") ?? "unknown")
              : "direct"),
          120,
        );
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
