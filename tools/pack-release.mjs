import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const version = manifest.version;

const runtimeEntries = [
  "manifest.json",
  "background.js",
  "index.html",
  "ui.js",
  "style.css",
  "tester.js",
  "core",
  "icons",
  "LICENSE"
];

const distDir = join(root, "dist");
const stageDir = join(distDir, "stage");
const zipName = `headerscope-v${version}.zip`;
const zipPath = join(distDir, zipName);

rmSync(distDir, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });

for (const entry of runtimeEntries) {
  const src = join(root, entry);
  if (!existsSync(src)) throw new Error(`Missing required runtime entry: ${entry}`);
  cpSync(src, join(stageDir, entry), { recursive: true });
}

execFileSync("zip", ["-rq", zipPath, "."], { cwd: stageDir, stdio: "inherit" });
rmSync(stageDir, { recursive: true, force: true });

console.log(`Packed release archive: ${zipPath}`);
