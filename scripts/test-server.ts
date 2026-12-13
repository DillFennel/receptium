import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
const directory = mkdtempSync(join(tmpdir(), "recipe-e2e-"));
cpSync("tests/fixtures", join(directory, "data"), { recursive: true });
for (const path of ["data/ingredient-catalog.json", "contracts", "database"])
  cpSync(path, join(directory, path), { recursive: true });

const env: NodeJS.ProcessEnv = {
  ...process.env,
  NODE_ENV: "production",
  RECIPE_ROOT: directory,
  DATABASE_PATH: join(directory, "recipes.sqlite"),
  SESSION_SECRET: "local-e2e-secret-not-for-deployment-0000",
  APP_ORIGIN: "http://127.0.0.1:3100",
  MODEL_URL: "http://127.0.0.1:8100",
  MODEL_MOCK_PORT: "8100",
  MODEL_MOCK_HOST: "127.0.0.1",
};
env.PORT = "3100";
env.HOSTNAME = "127.0.0.1";
const mock = spawn(process.execPath, ["mocks/model/server.ts"], {
  env,
  stdio: "inherit",
});
const web = spawn(process.execPath, [".next/standalone/server.js"], {
  env,
  stdio: "inherit",
});
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  mock.kill("SIGTERM");
  web.kill("SIGTERM");
  setTimeout(() => {
    rmSync(directory, { recursive: true, force: true });
    process.exit(code);
  }, 500);
}
for (const c of [mock, web])
  c.once("exit", (code) => {
    if (!stopping) stop(code ?? 1);
  });
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
