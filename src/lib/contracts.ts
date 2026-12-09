import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type { ValidateFunction } from "ajv";
import { projectPath, readJson } from "./files.ts";
import { ApiError } from "./errors.ts";

const ajv = new Ajv2020({
  allErrors: true,
  strict: false,
  strictNumbers: true,
});
// ajv-formats exposes its plugin as CJS default as well as .default.
addFormats.default(ajv);
const compiled = new Map<string, ValidateFunction>();
export function contractValidator(
  service: "app" | "model",
  name: string,
): ValidateFunction {
  const key = `${service}:${name}`;
  if (!compiled.has(key)) {
    const spec = readJson<{ components: { schemas: Record<string, unknown> } }>(
      projectPath(`contracts/${service}.openapi.json`),
    );
    if (!spec.components.schemas[name])
      throw new Error(`Unknown contract ${key}`);
    compiled.set(
      key,
      ajv.compile({
        $ref: `#/components/schemas/${name}`,
        components: spec.components,
      }),
    );
  }
  return compiled.get(key)!;
}
export function assertContract(
  service: "app" | "model",
  name: string,
  value: unknown,
  response = false,
): void {
  const validate = contractValidator(service, name);
  if (!validate(value)) {
    throw new ApiError(
      response ? 502 : 422,
      response ? "MODEL_INVALID_RESPONSE" : "VALIDATION_ERROR",
      response ? "Ответ модели нарушает контракт." : "Проверьте поля запроса.",
      response
        ? undefined
        : {
            fields: validate.errors?.map((e) => ({
              path: e.instancePath,
              message: e.message ?? "Invalid value",
            })),
          },
    );
  }
}
export const catalogValidator = ajv.compile(
  readJson<object>(projectPath("contracts/ingredient-catalog.schema.json")),
);
