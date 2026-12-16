import {
  contractValidator,
  invalidModel,
  queryText,
  readJsonBody,
} from "../lib/contracts.ts";
import {
  ApiError,
  MAX_PRODUCTS,
  removeExcluded,
  type IngredientSelection,
} from "../lib/types.ts";
import type { RecipeRepository } from "./database.ts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { projectPath } from "../lib/files.ts";

type ModelOutput = { include: string[]; exclude: string[] };
const validResponse = contractValidator<ModelOutput>(
  "model",
  "ModelParseResponse",
);

// Модель возвращает ID из общего словаря. Исключения имеют приоритет.
export function resolveIds(
  value: unknown,
  repo: RecipeRepository,
): IngredientSelection {
  if (
    !validResponse(value) ||
    [...value.include, ...value.exclude].some((id) => !id.trim())
  )
    invalidModel("Ответ модели не соответствует формату include/exclude.");

  const excludeIds = [...new Set(value.exclude)];
  const includeIds = [...new Set(value.include)];
  const exclude = repo.ingredientsByIds(excludeIds);
  const included = repo.ingredientsByIds(includeIds);
  if (
    exclude.length !== excludeIds.length ||
    included.length !== includeIds.length
  )
    invalidModel("Модель вернула неизвестный идентификатор ингредиента.");
  const include = removeExcluded(included, exclude);
  if (include.length + exclude.length > MAX_PRODUCTS)
    invalidModel("Модель вернула слишком много продуктов.");
  return { include, exclude, required: [] };
}

function modelFailure(timeout: boolean) {
  const hint = "Выберите продукты вручную.";
  if (timeout)
    return new ApiError(
      504,
      "MODEL_TIMEOUT",
      "Модель не ответила вовремя. " + hint,
    );
  return new ApiError(
    503,
    "MODEL_UNAVAILABLE",
    "Модель временно недоступна. " + hint,
  );
}

export function createQueryParser(
  repo: RecipeRepository,
  modelUrl = process.env.MODEL_URL ?? "http://127.0.0.1:8000",
  timeoutMs = Number(process.env.MODEL_TIMEOUT_MS ?? 10000),
) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000)
    throw new Error("MODEL_TIMEOUT_MS must be between 1 and 120000");
  const url = modelUrl.replace(/\/$/, "") + "/v1/parse-query";
  const catalogVersion = createHash("sha256")
    .update(readFileSync(projectPath("data/ingredient-catalog.json")))
    .digest("hex");

  return async function parseQuery(body: unknown) {
    const text = queryText(body);
    const signal = AbortSignal.timeout(timeoutMs);
    let output: unknown;
    try {
      const response = await fetch(url, {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          "X-Catalog-Version": catalogVersion,
        },
        body: JSON.stringify({ text }),
      });
      if (response.status === 409)
        invalidModel("Версии словаря приложения и модели не совпадают.");
      if (!response.ok) throw modelFailure(response.status === 504);
      const version = response.headers.get("X-Catalog-Version");
      if (version && version !== catalogVersion)
        invalidModel("Версии словаря приложения и модели не совпадают.");
      output = await readJsonBody(response.body, "model");
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw modelFailure(signal.aborted);
    }
    return resolveIds(output, repo);
  };
}
