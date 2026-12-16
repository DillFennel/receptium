import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { projectPath } from "../src/lib/files.ts";
import { startLocalAI } from "./local-ai.ts";

export async function startSite(dev: boolean) {
  const children: ReturnType<typeof spawn>[] = [];
  let stopping = false;

  function launch(program: string, args: string[], env: NodeJS.ProcessEnv) {
    const child = spawn(program, args, { env, stdio: "inherit" });
    children.push(child);
    child.once("error", (error) => {
      console.error(error.message);
      stop(1);
    });
    child.once("exit", (code) => {
      if (!stopping) stop(code ?? 1);
    });
  }

  function run(file: string, ...args: string[]) {
    launch(process.execPath, [file, ...args], process.env);
  }
  function stop(code = 0) {
    if (stopping) return;
    stopping = true;
    for (const child of children) child.kill("SIGTERM");
    setTimeout(() => process.exit(code), 300).unref();
  }

  const origin = new URL(
    process.env.APP_ORIGIN ?? `http://localhost:${process.env.PORT || 3000}`,
  );
  const local = ["localhost", "127.0.0.1"].includes(origin.hostname);
  process.env.APP_ORIGIN = origin.origin;

  // Сохраняем ключ между запусками, чтобы в разработке не пропадало избранное.
  let secret = process.env.SESSION_SECRET;
  if (!secret && local) {
    const path = projectPath(".local/session-secret");
    mkdirSync(projectPath(".local"), { recursive: true });
    if (!existsSync(path))
      writeFileSync(path, randomBytes(48).toString("base64url"), {
        mode: 0o600,
        flag: "wx",
      });
    secret = readFileSync(path, "utf8").trim();
  }

  if (!secret || secret.length < 32)
    throw new Error("Укажите SESSION_SECRET длиной от 32 символов.");
  process.on("SIGINT", () => stop());
  process.on("SIGTERM", () => stop());
  if (local && !process.env.MODEL_URL && process.env.MODEL_MODE === "local") {
    try {
      process.env.MODEL_URL = await startLocalAI(launch);
      process.env.MODEL_TIMEOUT_MS ??= "105000";
    } catch (error) {
      console.error(error);
      stop(1);
      return;
    }
  } else if (local && !process.env.MODEL_URL) {
    run("mocks/model/server.ts");
    process.env.MODEL_URL = `http://127.0.0.1:${process.env.MODEL_MOCK_PORT ?? 8000}`;
  }
  process.env.SESSION_SECRET = secret;
  if (dev) {
    run(
      "node_modules/next/dist/bin/next",
      "dev",
      "--webpack",
      "--hostname",
      "127.0.0.1",
    );
  } else {
    process.env.RECIPE_ROOT = process.cwd();
    process.env.HOSTNAME ??= local ? "127.0.0.1" : "0.0.0.0";
    run(".next/standalone/server.js");
  }
}
