import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { loadCatalog } from "../src/domain/catalog.ts";
import { loadSeed } from "../src/data/seed.ts";
import { importRecipes } from "../src/data/importer.ts";
import { projectPath, jsonBytes } from "../src/lib/files.ts";

const databasePath = projectPath(
  process.env.DATABASE_PATH ?? ".local/recipes.sqlite",
);
mkdirSync(dirname(databasePath), { recursive: true });
const catalog = loadCatalog(),
  db = new DatabaseSync(databasePath);
try {
  const report = importRecipes(db, catalog, loadSeed(catalog));
  mkdirSync(projectPath(".local"), { recursive: true });
  writeFileSync(projectPath(".local/import-report.json"), jsonBytes(report));
  console.log(jsonBytes({ ...report, database: databasePath }));
} finally {
  db.close();
}
