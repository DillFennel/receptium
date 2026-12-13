import type { IngredientCatalog } from "../data/catalog.ts";
import {
  MAX_PRODUCTS,
  MAX_TEXT_LENGTH,
  normalizeIngredient,
  type ParsedQuery,
} from "../lib/recipes.ts";
import { ApiError } from "../lib/errors.ts";
import { contractValidator } from "../lib/contracts.ts";
import { invalid, readJsonBody } from "./api.ts";

type ModelOutput = { include: string[]; exclude: string[] };
const validRequest = contractValidator<{ text: string }>(
  "model",
  "ModelParseRequest",
);
const validResponse = contractValidator<ModelOutput>(
  "model",
  "ModelParseResponse",
);

export function queryText(body: unknown): string {
  if (!validRequest(body) || !body.text.trim())
    invalid(`Введите от 1 до ${MAX_TEXT_LENGTH} символов.`);
  return body.text;
}

export function parseModelOutput(value: unknown): ModelOutput {
  if (
    !validResponse(value) ||
    [...value.include, ...value.exclude].some((name) => !name.trim())
  )
    throw new ApiError(
      502,
      "MODEL_INVALID_RESPONSE",
      "Ответ модели не соответствует формату include/exclude.",
    );
  return value;
}

export function resolveNames(
  value: ModelOutput,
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

function modelFailure(timeout: boolean) {
  if (timeout)
    return new ApiError(
      504,
      "MODEL_TIMEOUT",
      "Модель не ответила вовремя. Выберите продукты вручную.",
    );
  return new ApiError(
    503,
    "MODEL_UNAVAILABLE",
    "Модель временно недоступна. Выберите продукты вручную.",
  );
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
      const version = response.headers.get("x-catalog-version");
      if (
        response.status === 409 ||
        (response.ok && version && version !== this.catalog.version)
      )
        throw new ApiError(
          503,
          "MODEL_CATALOG_MISMATCH",
          "Словарь модели требует обновления. Выберите продукты вручную.",
        );
      if (!response.ok) throw modelFailure(response.status === 504);
      const parsed = await readJsonBody(response.body, "model");
      return resolveNames(parseModelOutput(parsed), this.catalog);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw modelFailure(signal.aborted);
    }
  }
}
