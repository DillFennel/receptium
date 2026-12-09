import { writeFileSync } from "node:fs";
import { loadCatalog } from "../src/domain/catalog.ts";
import { mockParse } from "../mocks/model/parser.ts";
import { resolveNames } from "../src/server/query-parser.ts";
import { jsonBytes, projectPath } from "../src/lib/files.ts";
const catalog = loadCatalog();
const examples = [
  "Есть яйца и лук, без молока",
  "Есть помидоры, картошка и морковь",
  "Хочу что-нибудь без масла",
  "Подскажи вкусное блюдо",
  "Есть рис. Без риса",
];
writeFileSync(
  projectPath("mocks/frontend/ingredient-resolution.json"),
  jsonBytes(
    examples.map((text) => ({
      text,
      model_response: mockParse(text, catalog),
      app_response: resolveNames(mockParse(text, catalog), catalog),
    })),
  ),
);
console.log("Built five mock-only fixtures for the full-text contract.");
