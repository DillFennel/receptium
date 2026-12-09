import { cpSync, mkdirSync } from "node:fs";
import { projectPath } from "../src/lib/files.ts";
const target = projectPath(".next/standalone");
mkdirSync(target, { recursive: true });
for (const dir of ["data", "contracts", "database", "public"])
  cpSync(projectPath(dir), projectPath(".next/standalone", dir), {
    recursive: true,
  });
mkdirSync(projectPath(".next/standalone/.next"), { recursive: true });
cpSync(
  projectPath(".next/static"),
  projectPath(".next/standalone/.next/static"),
  { recursive: true },
);
console.log("Standalone assets and recipe data prepared.");
