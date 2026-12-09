import { DatabaseSync } from "node:sqlite";
import { loadCatalog } from "../src/domain/catalog.ts";
import { loadSeed } from "../src/data/seed.ts";
import { importRecipes } from "../src/data/importer.ts";
const catalog = loadCatalog(),
  recipes = loadSeed(catalog),
  db = new DatabaseSync(":memory:");
try {
  if (recipes.length < 50) throw new Error("At least 50 demo recipes required");
  importRecipes(db, catalog, recipes);
  const again = importRecipes(db, catalog, recipes);
  if (again.unchanged !== recipes.length || again.inserted || again.updated)
    throw new Error("Import is not idempotent");
  if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok")
    throw new Error("SQLite integrity check failed");
  console.log(
    `Checked ${recipes.length} recipes, ${catalog.byId.size} ingredients, contracts, SQLite and repeat import.`,
  );
} finally {
  db.close();
}
