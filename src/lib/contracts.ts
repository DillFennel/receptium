// Проверки контрактов

import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { projectPath, readJson } from "./files.ts";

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
