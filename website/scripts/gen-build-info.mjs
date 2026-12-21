// Regenerates src/buildInfo.ts at build time (run by `npm run build`).
// Static Pages build: there is no server, so the FAA freshness snapshot is
// baked into the bundle instead of fetched on demand. Rebuild to refresh it.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const date = new Date().toISOString().slice(0, 10); // UTC build date, YYYY-MM-DD

const summary =
  "FAA Part 107: 60 scored MCQs, 120 min, 70% pass; " +
  "sectional-chart image questions added 26 Oct 2026; " +
  "current sectional edition effective 24 Dec 2026, next 18 Feb 2027, then 15 Apr 2027.";

const out =
  `// Generated at build time by scripts/gen-build-info.mjs (run before \`vite build\`).\n` +
  `// Static Pages build: there is no server, so the FAA freshness snapshot is\n` +
  `// baked into the build instead of fetched on demand. Rebuild daily to refresh it.\n` +
  `export const BUILD_DATE = ${JSON.stringify(date)};\n` +
  `export const FRESHNESS_SUMMARY = ${JSON.stringify(summary)};\n`;

writeFileSync(join(root, "src", "buildInfo.ts"), out);
console.log(`buildInfo: BUILD_DATE=${date}`);
