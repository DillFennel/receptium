import {
  copyFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import { countIngredients } from "../src/data/catalog.ts";
import { importDataset, type FullManifest } from "../src/data/full.ts";
import { formatJson, projectPath, readJson } from "../src/lib/files.ts";

const dryRun = process.argv.includes("--check");
const args = process.argv.slice(2).filter((arg) => arg !== "--check");
const mode = args[0] ?? "all";
if (
  args.length > 1 ||
  (mode !== "all" && mode !== "ingredients" && mode !== "recipes")
)
  throw new Error("Выберите режим импорта all, ingredients или recipes.");
const label = mode === "all" ? "full" : mode;

const stage = projectPath(".local/full-prepared");
const manifestPath = projectPath("data/manifest.json");
const current =
  !dryRun && mode !== "all" && existsSync(manifestPath)
    ? readJson<FullManifest>(manifestPath)
    : null;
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
      `.local/backups/pre-${label}-` +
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
  const { manifest, ...report } = importDataset(db, mode, stage);
  if (JSON.stringify(before) !== JSON.stringify(interactions()))
    throw new Error("User interactions changed");
  if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok")
    throw new Error("Database integrity failure");
  db.exec("ANALYZE; PRAGMA optimize; PRAGMA wal_checkpoint(TRUNCATE);");
  const summary = {
    mode,
    ...report,
    seconds: (performance.now() - started) / 1000,
    integrity: "ok",
    interactions_preserved: true,
  };
  if (!dryRun) {
    mkdirSync(projectPath("data"), { recursive: true });
    // Обновляем только файлы и поля manifest.json выбранной части.
    function publish(file: string) {
      const destination = projectPath("data", file);
      copyFileSync(stage + "/" + file, destination + ".tmp");
      renameSync(destination + ".tmp", destination);
    }
    const published = { ...manifest };
    if (mode !== "recipes") publish("ingredient-catalog.json");
    else
      published.ingredients =
        current?.ingredients ?? Number(countIngredients(db));
    if (mode !== "ingredients") publish("recipes.jsonl");
    else {
      published.dataset = current?.dataset ?? manifest.dataset;
      published.recipes = current?.recipes ?? 0;
    }
    writeFileSync(manifestPath + ".tmp", formatJson(published));
    renameSync(manifestPath + ".tmp", manifestPath);
    writeFileSync(
      projectPath(`.local/${label}-import-report.json`),
      formatJson({ ...summary, database: path }),
    );
  }
  console.log(formatJson({ ...summary, dry_run: dryRun }));
} finally {
  db.close();
}
