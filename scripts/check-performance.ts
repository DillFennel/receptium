import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { Ingredient } from "../src/lib/types.ts";

const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
const ingredients = await fetch(base + "/api/v1/ingredients");
if (!ingredients.ok) throw new Error("App is unavailable");
const dictionary: Ingredient[] = (await ingredients.json()).data.items;
const egg = dictionary.find((i) => i.name === "Яйцо куриное")!.id;
const catalogResponse = await fetch(base + "/api/v1/recipes?page_size=1");
if (!catalogResponse.ok) throw new Error("Catalog is unavailable");
const recipeCount = (await catalogResponse.json()).data.total as number;
let cookie: string | undefined;
const results: Record<
  string,
  {
    samples: number;
    p50_ms: number;
    p95_ms: number;
    max_ms: number;
    budget_ms: number;
  }
> = {};
for (const [name, path, body, count, budget] of [
  ["catalog", "/recipes", null, 20, 500],
  ["search", "/recipes?include=" + egg + "&required=" + egg, null, 20, 500],
  [
    "mock_ai",
    "/ai/parse-query",
    { text: "Есть яйца и лук, без молока" },
    5,
    15000,
  ],
] as const) {
  const values: number[] = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    const response = await fetch(base + "/api/v1" + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(cookie ? { cookie } : {}),
        origin: base,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    cookie ??= response.headers.get("set-cookie")?.split(";")[0];
    const result = await response.json();
    if (!response.ok) throw new Error(JSON.stringify(result));
    values.push(performance.now() - start);
  }
  values.sort((a, b) => a - b);
  const rounded = (n: number) => Math.round(n * 100) / 100;
  results[name] = {
    samples: count,
    p50_ms: rounded(values[Math.floor(count * 0.5)]),
    p95_ms: rounded(values[Math.min(count - 1, Math.ceil(count * 0.95) - 1)]),
    max_ms: rounded(values[count - 1]),
    budget_ms: budget,
  };
}
const report = {
  environment: `Sequential requests to ${base}; ${recipeCount} recipes. Server mode and model type depend on the running deployment.`,
  date: new Date().toISOString(),
  results,
};
mkdirSync("artifacts", { recursive: true });
writeFileSync(
  "artifacts/performance.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report, null, 2));
if (Object.values(results).some((r) => r.max_ms >= r.budget_ms))
  process.exitCode = 1;
