// Проверки контрактов

import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { projectPath, readJson } from "./files.ts";
import { ApiError, MAX_TEXT_LENGTH } from "./types.ts";

// Для проверки JSON
const ajv = new Ajv2020({
  allErrors: true,
  strict: false,
  strictNumbers: true,
});

// Подключает доп. проверки форматов
addFormats.default(ajv);

// Запоминаем контракты app и model
for (const service of ["app", "model"]) {
  const spec = readJson<object>(
    projectPath(`contracts/${service}.openapi.json`),
  );
  ajv.addSchema(spec, service);
}

// Возвращаем функцию для проверки по выбраной схеме
export function contractValidator<T = unknown>(
  service: "app" | "model",
  name: string,
) {
  const validate = ajv.getSchema<T>(`${service}#/components/schemas/${name}`);
  if (!validate || "$async" in validate)
    throw new Error(`Expected synchronous contract ${service}:${name}`);
  return validate;
}

// Проверка каталога ингридиентов
export const catalogValidator = ajv.compile(
  readJson<object>(projectPath("contracts/ingredient-catalog.schema.json")),
);

export function invalid(message: string): never {
  throw new ApiError(422, "VALIDATION_ERROR", message);
}

export function invalidModel(message: string): never {
  throw new ApiError(502, "MODEL_INVALID_RESPONSE", message);
}

// Приложение и мок принимают один и тот же запрос.
const validRequest = contractValidator<{ text: string }>(
  "model",
  "ModelParseRequest",
);

export function queryText(body: unknown) {
  if (!validRequest(body) || !body.text.trim())
    invalid(`Введите от 1 до ${MAX_TEXT_LENGTH} символов.`);
  return body.text;
}

export function checkRequestSize(bytes: number) {
  if (bytes > 16 * 1024)
    throw new ApiError(413, "BODY_TOO_LARGE", "Слишком большой запрос.");
}

// Читаем по частям, потому что заголовок Content-Length может отсутствовать.
export async function readJsonBody(
  body: AsyncIterable<Uint8Array> | null,
  source: "request" | "model" = "request",
): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    size += chunk.byteLength;
    if (source === "request") checkRequestSize(size);
    else if (size > 64 * 1024) invalidModel("Ответ модели слишком большой.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    if (source === "model") invalidModel("Модель вернула некорректный JSON.");
    throw new ApiError(400, "INVALID_JSON", "Некорректный JSON.");
  }
}
