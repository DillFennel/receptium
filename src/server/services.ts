// Общая логика сервера

import { createHmac, hash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cookies } from "next/headers.js";
import { importDataset } from "../data/full.ts";
import { projectPath } from "../lib/files.ts";
import { ApiError } from "../lib/types.ts";
import { RecipeRepository } from "./database.ts";
import { createQueryParser } from "./model.ts";

function createServices() {
  const env = process.env;
  const origin = new URL(env.APP_ORIGIN ?? "http://localhost:3000").origin;
  const secret = env.SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("Укажите SESSION_SECRET длиной от 32 символов.");
  const getSession = createSessionReader(secret, origin.startsWith("https:"));
  const path = projectPath(env.DATABASE_PATH ?? ".local/recipes.sqlite");
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    importDataset(db);
    const repo = new RecipeRepository(db);
    return {
      repo,
      parseQuery: createQueryParser(repo),
      getSession,
      checkModelLimit: createModelLimit(),
      origin,
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

// Все запросы в одном процессе используют одно подключение к базе.
export type Services = ReturnType<typeof createServices>;
const server = globalThis as typeof globalThis & { recipeServices?: Services };

export function getServices() {
  return (server.recipeServices ??= createServices());
}

// Для серверных страниц читаем сессию из cookie текущего запроса.
export async function pageServices() {
  const { repo, getSession } = getServices();
  const cookie = (await cookies()).toString();
  return { repo, sessionHash: getSession(cookie).hash || null };
}

// Анонимные сессии для избранного и отзывов.
export function createSessionReader(secret: string, secure = false) {
  const name = secure ? "__Host-recipe_session" : "recipe_session_dev";
  const flags =
    "Path=/; HttpOnly; SameSite=Lax; Max-Age=15552000" +
    (secure ? "; Secure" : "");
  const sign = (token: string) =>
    createHmac("sha256", secret).update(token).digest("base64url");

  return function getSession(header: string | null, create = false) {
    const cookie = header
      ?.split(";")
      .map((s) => s.trim())
      .find((item) => item.startsWith(name + "="));
    const value = cookie?.slice(name.length + 1);
    // В cookie записаны токен и его подпись через точку.
    const parts = value?.match(/^([\w-]{43})\.([\w-]{43})$/);
    if (parts) {
      const [, token, signature] = parts;
      if (timingSafeEqual(Buffer.from(signature), Buffer.from(sign(token))))
        return { hash: hash("sha256", token) };
    }
    if (!create) return { hash: "" };

    const token = randomBytes(32).toString("base64url");
    return {
      hash: hash("sha256", token),
      setCookie: `${name}=${token}.${sign(token)}; ${flags}`,
    };
  };
}

// Одна сессия может обратиться к модели 10 раз в минуту.
export function createModelLimit() {
  const counters = new Map<string, { count: number; until: number }>();

  return function checkModelLimit(session: string) {
    const now = Date.now();
    // Самые старые счётчики стоят в начале Map.
    for (const [id, counter] of counters) {
      if (counter.until > now) break;
      counters.delete(id);
    }
    const current = counters.get(session);
    if (current ? current.count >= 10 : counters.size >= 10000)
      throw new ApiError(
        429,
        "RATE_LIMITED",
        "Слишком много запросов. Попробуйте через минуту.",
      );
    if (current) current.count++;
    else counters.set(session, { count: 1, until: now + 60000 });
  };
}
