// Size gate for the UAGPrep website dist (budgets: ~/AGENTS.md "Size optimization").
// Usage: npm run build && npm run check:size
// Prints a measured table; exits non-zero on any HARD breach. Target breaches
// are warnings only. Never weaken a gate here to make it pass — fix the asset
// or record the breach and the reason (e.g. chart legibility) in the pipeline.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(web, "dist");
if (!fs.existsSync(dist)) { console.error("dist/ missing — run npm run build first"); process.exit(2); }

const KB = 1024, MB = 1024 * 1024;
const gz = (b) => zlib.gzipSync(b, { level: 9 }).length;
const br = (b) => zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
const fmt = (n) => n >= MB ? `${(n / MB).toFixed(2)}MB` : `${(n / KB).toFixed(1)}kB`;

const files = fs.readdirSync(dist, { recursive: true })
  .map((f) => path.join(dist, f)).filter((p) => fs.statSync(p).isFile());
const rel = (p) => path.relative(dist, p);
const distTotal = files.reduce((a, p) => a + fs.statSync(p).size, 0);

// Initial JS = entry chunk referenced by dist/index.html (+ modulepreloads).
const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
const initialRefs = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const initial = [...new Set(initialRefs)].map((r) => path.join(dist, r)).filter((p) => fs.existsSync(p));
if (!initial.length) { console.error("no initial JS chunk found in dist/index.html"); process.exit(2); }
const initialRaw = initial.reduce((a, p) => a + fs.statSync(p).size, 0);
const initialGz = initial.reduce((a, p) => a + gz(fs.readFileSync(p)), 0);
const initialBr = initial.reduce((a, p) => a + br(fs.readFileSync(p)), 0);

// Lazy data/language chunks = every other JS chunk (bank, FlyHere, ...).
const lazyJs = files.filter((p) => p.endsWith(".js") && !initial.includes(p));
const images = files.filter((p) => /\.(jpe?g|png|webp|avif|gif)$/i.test(p));

let hardFail = 0;
const row = (name, value, target, hard) => {
  const status = value > hard ? "FAIL(hard)" : value > target ? "warn(target)" : "ok";
  if (value > hard) hardFail++;
  console.log(`${status.padEnd(12)} ${name.padEnd(44)} ${fmt(value).padStart(9)}  target ≤${fmt(target)}  hard ≤${fmt(hard)}`);
};

console.log("UAGPrep website size check (dist/)");
row("initial JS gzip", initialGz, 170 * KB, 200 * KB);
console.log(`             initial JS raw ${fmt(initialRaw)}, brotli ${fmt(initialBr)} (${initial.map(rel).join(", ")})`);
row("dist total", distTotal, 5 * MB, 8 * MB);
for (const p of lazyJs) row(`lazy chunk gzip ${rel(p)}`, gz(fs.readFileSync(p)), 250 * KB, 350 * KB);
for (const p of images.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size))
  row(`image ${rel(p)}`, fs.statSync(p).size, 120 * KB, 250 * KB);

if (hardFail) { console.error(`\n${hardFail} hard budget breach(es) — see FAIL rows above.`); process.exit(1); }
console.log("\nAll hard budgets pass.");
