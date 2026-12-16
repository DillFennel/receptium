import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { projectPath } from "../src/lib/files.ts";

type Launch = (program: string, args: string[], env: NodeJS.ProcessEnv) => void;

export async function startLocalAI(launch: Launch) {
  const python = projectPath(".local/ai312/bin/python");
  const work = projectPath(".local/ai-run");
  const url = "http://127.0.0.1:8112";
  const ollama = "http://127.0.0.1:11545";
  const catalog = projectPath("data/ingredient-catalog.json");
  const dictionary = work + "/dictionary.csv";
  const aliases = work + "/aliases.csv";
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    OLLAMA_MODELS: work + "/models",
    OLLAMA_HOST: new URL(ollama).host,
    OLLAMA_NO_CLOUD: "1",
    OLLAMA_URL: ollama,
    HF_HOME: work + "/hf",
    HF_HUB_OFFLINE: "1",
    PYTHONDONTWRITEBYTECODE: "1",
    CATALOG_PATH: catalog,
    DICT_PATH: dictionary,
    ALIASES_PATH: aliases,
  };
  delete env.SESSION_SECRET;
  console.log("Запускаю локальный ИИ — Ollama и FastAPI…");
  execFileSync(
    python,
    [
      "ai-service/build_dictionaries.py",
      "--catalog",
      catalog,
      "--extra",
      "ai-service/extra_aliases.csv",
      "--exclude",
      "ai-service/exclude.txt",
      "--out-dict",
      dictionary,
      "--out-aliases",
      aliases,
      "--report",
      work + "/report.txt",
    ],
    { stdio: "inherit", env },
  );
  launch(projectPath(".local/ai-ollama/split/ollama"), ["serve"], env);
  launch(
    python,
    [
      "-m",
      "uvicorn",
      "app:app",
      "--app-dir",
      "ai-service",
      "--host",
      "127.0.0.1",
      "--port",
      "8112",
    ],
    env,
  );
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    await sleep(500);
    try {
      const health = await fetch(url + "/health", {
        signal: AbortSignal.timeout(1500),
      });
      if (!health.ok) continue;
      const { llm, embedder } = await health.json();
      const tags = await fetch(ollama + "/api/tags", {
        signal: AbortSignal.timeout(1500),
      });
      if (!tags.ok) continue;
      const { models } = await tags.json();
      if (!models.some((m: { name: string }) => m.name === llm))
        throw new Error("В Ollama отсутствует модель " + llm);
      console.log("Локальный ИИ готов — " + llm + " и " + embedder);
      return url;
    } catch (e) {
      if (!(
        e instanceof TypeError ||
        (e instanceof Error && e.name === "TimeoutError")
      ))
        throw e;
    }
  }
  throw new Error("Локальный ИИ не запустился за 90 секунд.");
}
