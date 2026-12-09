import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

// Next.js bundles server modules; import.meta.url no longer points into src/.
export const ROOT = resolve(process.env.RECIPE_ROOT ?? process.cwd());
export const projectPath = (...parts: string[]) => resolve(ROOT, ...parts);
export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}
export function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}
export function jsonBytes(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}
