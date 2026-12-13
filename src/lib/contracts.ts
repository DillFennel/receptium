import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { projectPath, readJson } from "./files.ts";

const ajv = new Ajv2020({
  allErrors: true,
  strict: false,
  strictNumbers: true,
});
// ajv-formats exposes its plugin as CJS default as well as .default.
addFormats.default(ajv);

for (const service of ["app", "model"]) {
  const spec = readJson<object>(
    projectPath(`contracts/${service}.openapi.json`),
  );
  ajv.addSchema(spec, service);
}

export function contractValidator<T = unknown>(
  service: "app" | "model",
  name: string,
) {
  const validate = ajv.getSchema<T>(`${service}#/components/schemas/${name}`);
  if (!validate || "$async" in validate)
    throw new Error(`Expected synchronous contract ${service}:${name}`);
  return validate;
}

export const catalogValidator = ajv.compile(
  readJson<object>(projectPath("contracts/ingredient-catalog.schema.json")),
);
