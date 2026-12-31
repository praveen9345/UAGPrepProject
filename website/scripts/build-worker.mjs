// Bundle worker/_worker.ts -> dist/_worker.js (Cloudflare Pages Advanced Mode).
// Runs as `postbuild` AFTER `vite build` (vite empties dist/, so this must
// run last). Uses the esbuild binary already in node_modules (via vite).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, "..");
const esbuild = path.join(web, "node_modules/.bin/esbuild");
const entry = path.join(web, "worker/_worker.ts");
const out = path.join(web, "dist/_worker.js");

fs.mkdirSync(path.dirname(out), { recursive: true });
execFileSync(esbuild, [
  entry, "--bundle", "--format=esm", "--platform=browser",
  `--outfile=${out}`,
], { stdio: "inherit" });
console.log(`worker bundled: ${out} (${fs.statSync(out).size} bytes)`);
