import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cookies } from "next/headers.js";
import { loadCatalog } from "../data/catalog.ts";
import { ApiError } from "../lib/errors.ts";
import { projectPath } from "../lib/files.ts";
import { ensureRecipeData } from "../data/full-dataset.ts";
import { RecipeRepository } from "./database.ts";
import { QueryParser } from "./model.ts";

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

// Все запросы в одном процессе используют одно подключение к базе.
export function getServices(): Services {
  return (singleton.recipeServices ??= createServices());
}

// Для серверных страниц читаем сессию из cookie текущего запроса.
export async function pageServices() {
  const { catalog, repo, sessions } = getServices();
  const jar = await cookies();
  const sessionHash = sessions.read(jar.toString())?.hash ?? null;
  return { catalog, repo, sessionHash };
}

export type SearchParams = Record<string, string | string[] | undefined>;

export function searchParamsToURL(params: SearchParams) {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      out.append(key, item);
    }
  }
  return out;
}

// Анонимные сессии для избранного и отзывов.
interface Session {
  hash: string;
  setCookie?: string;
}

function sessionSecret(): string {
  const configured = process.env.SESSION_SECRET;
  if (configured) {
    if (configured.length < 32)
      throw new Error("SESSION_SECRET must contain at least 32 characters");
    return configured;
  }
  if (process.env.NODE_ENV === "production")
    throw new Error("Set SESSION_SECRET before production startup");
  const path = projectPath(".local/session-secret");
  mkdirSync(projectPath(".local"), { recursive: true });
  if (!existsSync(path)) {
    try {
      writeFileSync(path, randomBytes(48).toString("base64url"), {
        flag: "wx",
        mode: 0o600,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  return readFileSync(path, "utf8").trim();
}

export class Sessions {
  name: string;
  private secret: string;
  private secure: boolean;
  constructor(secret: string, secure = false) {
    this.secret = secret;
    this.secure = secure;
    this.name = secure ? "__Host-recipe_session" : "recipe_session_dev";
  }
  private sign(token: string) {
    return createHmac("sha256", this.secret).update(token).digest("base64url");
  }
  read(header: string | null): Session | null {
    const value = header
      ?.split(";")
      .map((v) => v.trim())
      .find((v) => v.startsWith(this.name + "="))
      ?.slice(this.name.length + 1);
    if (!value) return null;
    const [token, signature, ...extra] = value.split(".");
    if (
      extra.length ||
      !/^[A-Za-z0-9_-]{43}$/.test(token ?? "") ||
      !/^[A-Za-z0-9_-]{43}$/.test(signature ?? "")
    )
      return null;
    const expected = this.sign(token);
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected)))
      return null;
    return { hash: createHash("sha256").update(token).digest("hex") };
  }
  ensure(header: string | null): Session {
    const existing = this.read(header);
    if (existing) return existing;
    const token = randomBytes(32).toString("base64url");
    return {
      hash: createHash("sha256").update(token).digest("hex"),
      setCookie: `${this.name}=${token}.${this.sign(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=15552000${this.secure ? "; Secure" : ""}`,
    };
  }
}

// Ограничение количества запросов по сессии и IP.
export class RateLimiter {
  private buckets = new Map<string, { count: number; until: number }>();
  private maxBuckets: number;
  constructor(maxBuckets = 10000) {
    this.maxBuckets = maxBuckets;
  }
  check(key: string, limit: number, windowMs = 60000, now = Date.now()) {
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.until <= now) {
      for (const [k, v] of this.buckets)
        if (v.until <= now) this.buckets.delete(k);
      if (!bucket && this.buckets.size >= this.maxBuckets)
        throw new ApiError(
          429,
          "RATE_LIMITED",
          "Слишком много запросов. Попробуйте через минуту.",
        );
      bucket = { count: 0, until: now + windowMs };
      this.buckets.set(key, bucket);
    }
    if (++bucket.count > limit)
      throw new ApiError(
        429,
        "RATE_LIMITED",
        "Слишком много запросов. Попробуйте через минуту.",
      );
  }
}
