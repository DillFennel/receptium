// Для бэкапов БД
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import { projectPath } from "../src/lib/files.ts";
const input = projectPath(process.env.DATABASE_PATH ?? ".local/recipes.sqlite");
const target = projectPath(
  process.argv[2] ??
    ".local/backups/recipes-" +
      new Date().toISOString().replaceAll(":", "-") +
      ".sqlite",
);
mkdirSync(dirname(target), { recursive: true });
const db = new DatabaseSync(input, { readOnly: true });
try {
  await backup(db, target);
  console.log("Backup: " + target);
} finally {
  db.close();
}
