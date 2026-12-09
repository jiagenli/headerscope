import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { stageRuntime } from "./runtime-files.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
await build({ root });
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const distDir = join(root, "dist");
const stageDir = join(distDir, "stage");
const zipPath = join(distDir, `headerscope-v${manifest.version}.zip`);

rmSync(distDir, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });
stageRuntime(root, stageDir);
execFileSync("zip", ["-rq", zipPath, "."], { cwd: stageDir, stdio: "inherit" });
rmSync(stageDir, { recursive: true, force: true });
console.log(`Packed release archive: ${zipPath}`);
