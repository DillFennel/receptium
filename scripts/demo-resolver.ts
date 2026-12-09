import { loadCatalog } from "../src/domain/catalog.ts";
import { QueryParser } from "../src/server/query-parser.ts";
import { randomUUID } from "node:crypto";
const parser = new QueryParser(loadCatalog(), {
  modelUrl: process.env.MODEL_URL ?? "http://127.0.0.1:8000",
});
const result = await parser.parse(
  {
    text:
      process.argv[2] ?? "Есть яйца, лук и рис. Хочу что-нибудь без молока.",
  },
  randomUUID(),
);
console.log(JSON.stringify(result, null, 2));
