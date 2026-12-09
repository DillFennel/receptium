import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { projectPath } from "../lib/files.ts";
export interface Session {
  hash: string;
  setCookie?: string;
}
export function sessionSecret(): string {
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
