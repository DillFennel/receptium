import { copyFileSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import { loadCatalog } from "../src/domain/catalog.ts";
import { importRecipes } from "../src/data/importer.ts";
import {
  fileHash,
  readRecipeLines,
  type FullManifest,
} from "../src/data/full-dataset.ts";
import { jsonBytes, projectPath, readJson } from "../src/lib/files.ts";

const stage = projectPath(".local/full-prepared");
const release = readJson<FullManifest>(stage + "/manifest.json");
const catalog = loadCatalog(stage + "/ingredient-catalog.json");
if (
  catalog.version !== release.catalog_version ||
  fileHash(stage + "/recipes.jsonl") !== release.recipes_sha256
)
  throw new Error("Staged dataset checksum mismatch");
const dryRun = process.argv.includes("--check");
const path = projectPath(
  dryRun
    ? ".local/full-check.sqlite"
    : (process.env.DATABASE_PATH ?? ".local/recipes.sqlite"),
);
mkdirSync(dirname(path), { recursive: true });
const db = new DatabaseSync(path);
try {
  if (!dryRun) {
    mkdirSync(projectPath(".local/backups"), { recursive: true });
    const snapshot = projectPath(
      ".local/backups/pre-full-" +
        new Date().toISOString().replaceAll(":", "-") +
        ".sqlite",
    );
    await backup(db, snapshot);
    console.log("Backup: " + snapshot);
  }
  const interactions = () =>
    ["favorites", "reviews"].map((table) => {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(table))
        return [];
      return db
        .prepare("SELECT * FROM " + table + " ORDER BY session_hash,recipe_id")
        .all();
    });
  const before = interactions();
  const started = performance.now();
  const report = importRecipes(
    db,
    catalog,
    readRecipeLines(stage + "/recipes.jsonl"),
  );
  if (report.inserted + report.updated + report.unchanged !== release.recipes)
    throw new Error("Source count mismatch");
  if (JSON.stringify(before) !== JSON.stringify(interactions()))
    throw new Error("User interactions changed");
  if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok")
    throw new Error("Database integrity failure");
  db.exec("ANALYZE; PRAGMA optimize; PRAGMA wal_checkpoint(TRUNCATE);");
  if (!dryRun) {
    mkdirSync(projectPath("data/full"), { recursive: true });
    // Run with web/model stopped: publish the same dictionary and release to both.
    for (const [source, target] of [
      ["recipes.jsonl", "full/recipes.jsonl"],
      ["ingredient-registry.json", "ingredient-registry.json"],
      ["ingredient-catalog.json", "ingredient-catalog.json"],
      ["sample.json", "recipes.json"],
      ["manifest.json", "full/manifest.json"],
    ]) {
      const destination = projectPath("data", target);
      copyFileSync(stage + "/" + source, destination + ".tmp");
      renameSync(destination + ".tmp", destination);
    }
    writeFileSync(
      projectPath(".local/full-import-report.json"),
      jsonBytes({
        ...report,
        seconds: (performance.now() - started) / 1000,
        integrity: "ok",
        interactions_preserved: true,
        database: path,
      }),
    );
  }
  console.log(
    jsonBytes({
      ...report,
      seconds: (performance.now() - started) / 1000,
      integrity: "ok",
      interactions_preserved: true,
      dry_run: dryRun,
    }),
  );
} finally {
  db.close();
}
