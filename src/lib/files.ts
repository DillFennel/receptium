// Работа с файлами

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Путь к корневой папке проекта
export const ROOT = resolve(process.env.RECIPE_ROOT ?? process.cwd());
// Строим полный путь к файлу из относительного
export const projectPath = (...parts: string[]) => resolve(ROOT, ...parts);
export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}
export function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}
