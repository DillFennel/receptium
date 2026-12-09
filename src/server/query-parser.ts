import type { IngredientCatalog } from "../domain/catalog.ts";
import { normalizeIngredient } from "../domain/normalize.ts";
import {
  MAX_PRODUCTS,
  MAX_TEXT_LENGTH,
  type IngredientRef,
  type ParsedQuery,
} from "../domain/application.ts";
import { ApiError } from "../lib/errors.ts";
import { invalid } from "./validation.ts";

export function queryText(body: unknown): string {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => k !== "text")
  )
    invalid("Передайте текст запроса.");
  const text = (body as { text?: unknown }).text;
  if (
    typeof text !== "string" ||
    !text.trim() ||
    [...text].length > MAX_TEXT_LENGTH
  )
    invalid(`Введите от 1 до ${MAX_TEXT_LENGTH} символов.`);
  return text;
}
export function parseModelOutput(value: unknown): {
  include: string[];
  exclude: string[];
} {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ApiError(
      502,
      "MODEL_INVALID_RESPONSE",
      "Модель вернула некорректный ответ.",
    );
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).length !== 2 ||
    Object.keys(row).some((k) => !["include", "exclude"].includes(k)) ||
    ![row.include, row.exclude].every(
      (list) =>
        Array.isArray(list) &&
        list.length <= MAX_PRODUCTS &&
        list.every(
          (v) => typeof v === "string" && v.trim() && [...v].length <= 120,
        ),
    )
  )
    throw new ApiError(
      502,
      "MODEL_INVALID_RESPONSE",
      "Ответ модели не соответствует формату include/exclude.",
    );
  return row as { include: string[]; exclude: string[] };
}
export function resolveNames(
  value: { include: string[]; exclude: string[] },
  catalog: IngredientCatalog,
): ParsedQuery {
  const resolved: ParsedQuery = {
    include: [],
    exclude: [],
    unresolved: [],
    conflicts: [],
    catalog_version: catalog.version,
  };
  for (const group of ["include", "exclude"] as const) {
    const ids = new Set<string>(),
      unknown = new Set<string>();
    for (const name of value[group]) {
      const key = normalizeIngredient(name),
        ingredient = catalog.exact.get(key);
      if (ingredient && !ids.has(ingredient.id)) {
        ids.add(ingredient.id);
        resolved[group].push({ id: ingredient.id, name: ingredient.name });
      } else if (!ingredient && !unknown.has(key)) {
        unknown.add(key);
        resolved.unresolved.push({ group, name: name.trim() });
      }
    }
  }
  if (
    resolved.include.length +
      resolved.exclude.length +
      resolved.unresolved.length >
    MAX_PRODUCTS
  )
    throw new ApiError(
      502,
      "MODEL_INVALID_RESPONSE",
      "Модель вернула слишком много продуктов.",
    );
  const exclude = new Set(resolved.exclude.map((i) => i.id));
  resolved.conflicts = resolved.include.filter((i) => exclude.has(i.id));
  return resolved;
}
export class QueryParser {
  catalog: IngredientCatalog;
  modelUrl: string;
  timeoutMs: number;
  constructor(
    catalog: IngredientCatalog,
    options: { modelUrl: string; timeoutMs?: number },
  ) {
    this.catalog = catalog;
    this.modelUrl = options.modelUrl.replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? 10000;
  }
  async parse(body: unknown, requestId: string): Promise<ParsedQuery> {
    const text = queryText(body),
      signal = AbortSignal.timeout(this.timeoutMs);
    try {
      const response = await fetch(this.modelUrl + "/v1/parse-query", {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          "X-Request-ID": requestId,
          "X-Catalog-Version": this.catalog.version,
        },
        body: JSON.stringify({ text }),
      });
      if (response.status === 409)
        throw new ApiError(
          503,
          "MODEL_CATALOG_MISMATCH",
          "Словарь модели требует обновления. Выберите продукты вручную.",
        );
      if (response.status === 504)
        throw new ApiError(
          504,
          "MODEL_TIMEOUT",
          "Модель не ответила вовремя. Выберите продукты вручную.",
        );
      if (!response.ok)
        throw new ApiError(
          503,
          "MODEL_UNAVAILABLE",
          "Модель временно недоступна. Выберите продукты вручную.",
        );
      const version = response.headers.get("x-catalog-version");
      if (version && version !== this.catalog.version)
        throw new ApiError(
          503,
          "MODEL_CATALOG_MISMATCH",
          "Словари приложения и модели не совпадают.",
        );
      const reader = response.body?.getReader();
      if (!reader)
        throw new ApiError(
          502,
          "MODEL_INVALID_RESPONSE",
          "Модель вернула пустой ответ.",
        );
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 65536) {
          await reader.cancel();
          throw new ApiError(
            502,
            "MODEL_INVALID_RESPONSE",
            "Ответ модели слишком большой.",
          );
        }
        chunks.push(value);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        throw new ApiError(
          502,
          "MODEL_INVALID_RESPONSE",
          "Модель вернула некорректный JSON.",
        );
      }
      return resolveNames(parseModelOutput(parsed), this.catalog);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (signal.aborted)
        throw new ApiError(
          504,
          "MODEL_TIMEOUT",
          "Модель не ответила вовремя. Выберите продукты вручную.",
        );
      throw new ApiError(
        503,
        "MODEL_UNAVAILABLE",
        "Модель временно недоступна. Выберите продукты вручную.",
      );
    }
  }
}
