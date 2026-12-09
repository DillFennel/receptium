import { spawn } from "node:child_process";
const children: ReturnType<typeof spawn>[] = [];
const run = (
  file: string,
  args: string[],
  extra: Record<string, string> = {},
) => {
  const child = spawn(process.execPath, [file, ...args], {
    stdio: "inherit",
    env: { ...process.env, ...extra },
  });
  children.push(child);
  child.once("exit", (code) => {
    if (code && !stopping) stop(code);
  });
};
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 300).unref();
}
if (!process.env.MODEL_URL) run("mocks/model/server.ts", []);
run(
  "node_modules/next/dist/bin/next",
  ["dev", "--webpack", "--hostname", "127.0.0.1"],
  { MODEL_URL: process.env.MODEL_URL ?? "http://127.0.0.1:8000" },
);
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
