import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { loadCatalog } from "../domain/catalog.ts";
import { projectPath } from "../lib/files.ts";
import { ensureRecipeData } from "../data/full-dataset.ts";
import { RecipeRepository } from "./repository.ts";
import { QueryParser } from "./query-parser.ts";
import { Sessions, sessionSecret } from "./session.ts";
import { RateLimiter } from "./rate-limit.ts";

export function createServices() {
  const catalog = loadCatalog();
  const path = projectPath(
    process.env.DATABASE_PATH ?? ".local/recipes.sqlite",
  );
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    ensureRecipeData(db, catalog);
  } catch (error) {
    db.close();
    throw error;
  }
  const origin = new URL(process.env.APP_ORIGIN ?? "http://localhost:3000")
    .origin;
  const timeout = Number(process.env.MODEL_TIMEOUT_MS ?? 10000);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 12000)
    throw new Error("MODEL_TIMEOUT_MS must be between 1 and 12000");
  return {
    catalog,
    repo: new RecipeRepository(db),
    parser: new QueryParser(catalog, {
      modelUrl: process.env.MODEL_URL ?? "http://127.0.0.1:8000",
      timeoutMs: timeout,
    }),
    sessions: new Sessions(sessionSecret(), origin.startsWith("https:")),
    limiter: new RateLimiter(),
    origin,
    trustProxy: process.env.TRUST_PROXY === "true",
  };
}
export type Services = ReturnType<typeof createServices>;
const singleton = globalThis as typeof globalThis & {
  recipeServices?: Services;
};
export function getServices(): Services {
  return (singleton.recipeServices ??= createServices());
}
