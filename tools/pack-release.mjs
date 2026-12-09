import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
await build({ root });
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const runtimeEntries = ["manifest.json", "background.js", "index.html", "build", "core", "icons", "LICENSE"];
const distDir = join(root, "dist");
const stageDir = join(distDir, "stage");
const zipPath = join(distDir, `headerscope-v${manifest.version}.zip`);

rmSync(distDir, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });
for (const entry of runtimeEntries) {
  const source = join(root, entry);
  if (!existsSync(source)) throw new Error(`Missing required runtime entry: ${entry}`);
  cpSync(source, join(stageDir, entry), { recursive: true });
}
execFileSync("zip", ["-rq", zipPath, "."], { cwd: stageDir, stdio: "inherit" });
rmSync(stageDir, { recursive: true, force: true });
console.log(`Packed release archive: ${zipPath}`);
