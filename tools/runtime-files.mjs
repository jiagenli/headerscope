import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const coreModules = ["filters", "header-value", "paste", "rules-compiler", "state", "tester-worker"];
const iconSizes = [16, 32, 48, 128];

export const runtimeFiles = [
  "manifest.json", "background.js", "index.html", "LICENSE",
  ...coreModules.map(name => `core/${name}.js`),
  ...iconSizes.flatMap(size => [`icons/icon${size}.png`, `icons/icon${size}-off.png`])
];
// Vite owns this directory and empties it on every build.
export const runtimeDirectories = ["build"];

export function listFiles(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path, base) : [relative(base, path).split("\\").join("/")];
  }).sort();
}
export function stageRuntime(root, stageDir) {
  mkdirSync(stageDir, { recursive: true });
  for (const entry of [...runtimeFiles, ...runtimeDirectories]) {
    const source = join(root, entry);
    if (!existsSync(source)) throw new Error(`Missing required runtime entry: ${entry}`);
    mkdirSync(dirname(join(stageDir, entry)), { recursive: true });
    cpSync(source, join(stageDir, entry), { recursive: true });
  }
  return listFiles(stageDir);
}
