// UAGPrep unit tests — run: npm test (from website/).
// Covers bank integrity, mock maths, readiness/study maths, cheat-sheet
// values, i18n parity, contrast tokens, pricing/date constants, perf budget.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, "..");
const root = path.join(web, "..");
let pass = 0, fail = 0; const failures = [];
const ok = (cond, name) => { if (cond) pass++; else { fail++; failures.push(name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

// Bundle the real data modules with esbuild, then test the real data.
const entry = path.join(here, ".entry.ts");
fs.writeFileSync(entry, `
export { QUESTIONS, FREE_QUESTIONS, TOPICS, TOPIC_WEIGHT, MOCK_COUNTS, BANK_TARGET, buildMock, shuffle } from "../src/data/questions";
export { UI, lessonsFor, chartSpotsFor, legendFor, metarsFor } from "../src/data/content";
`);
const out = path.join(here, ".bundle.cjs");
execFileSync(path.join(web, "node_modules/.bin/esbuild"), [entry, "--bundle", "--platform=node", "--format=cjs", `--outfile=${out}`], { stdio: "pipe" });
const D = (await import(out)).default ?? await import(out);
const { QUESTIONS, FREE_QUESTIONS, TOPICS, TOPIC_WEIGHT, MOCK_COUNTS, BANK_TARGET, buildMock, shuffle, UI, lessonsFor, chartSpotsFor, legendFor, metarsFor } = D;

// 1. Question bank
eq(QUESTIONS.length, 600, "bank exactly 600");
eq(BANK_TARGET, 600, "BANK_TARGET 600");
const split = Object.fromEntries(TOPICS.map(t => [t, QUESTIONS.filter(q => q.topic === t).length]));
eq(split, { Regulations: 288, Operations: 150, Airspace: 120, Weather: 30, Loading: 12 }, "blueprint split 288/150/120/30/12");
eq(new Set(QUESTIONS.map(q => q.id)).size, 600, "unique ids");
ok(QUESTIONS.every(q => q.choices.length === 3), "every question 3 choices");
ok(QUESTIONS.every(q => Number.isInteger(q.correct) && q.correct >= 0 && q.correct < 3), "correct index valid");
ok(QUESTIONS.every(q => q.text.trim().length > 10 && q.explanation.trim().length > 20), "text+explanation present");
ok(QUESTIONS.every(q => q.citation && q.citation.trim().length >= 3), "citation present");
ok(QUESTIONS.every(q => new Set(q.choices.map(c => c.trim().toLowerCase())).size === 3), "choices distinct");
eq(FREE_QUESTIONS.length, 100, "free pool 100");
eq(Object.values(TOPIC_WEIGHT).reduce((a, b) => a + b, 0), 100, "topic weights sum 100");

// 2. Chart drills: 5 regions, images exist, chart questions valid
for (const r of ["chicago", "denver", "newyork", "losangeles", "dallas"]) {
  const p = path.join(web, "src/assets", `${r}-sectional-excerpt.jpg`);
  ok(fs.existsSync(p) && fs.statSync(p).size > 50000, `chart image exists ${r}`);
  ok(fs.statSync(p).size < 700000, `chart image compressed ${r} (${Math.round(fs.statSync(p).size / 1024)}KB)`);
}
const chartQs = QUESTIONS.filter(q => q.chart);
ok(chartQs.length >= 15, `chart questions >=15 (got ${chartQs.length})`);
ok(chartQs.every(q => q.correct >= 0 && q.correct < 3), "chart answers valid");
for (const lang of ["en", "es", "de"]) ok(chartSpotsFor(lang).length >= 5, `chart spots ${lang}`);

// 3. Mock scoring maths
for (let i = 0; i < 25; i++) {
  const m = buildMock();
  if (m.length !== 60 || new Set(m.map(q => q.id)).size !== 60) { ok(false, "mock 60 unique"); break; }
  if (i === 24) ok(true, "mock 60 unique x25");
}
const m0 = buildMock();
eq(Object.fromEntries(TOPICS.map(t => [t, m0.filter(q => q.topic === t).length])), MOCK_COUNTS, "mock topic counts 29/15/12/3/1");
eq(Object.values(MOCK_COUNTS).reduce((a, b) => a + b, 0), 60, "mock counts sum 60");
const pct = (c, t) => t === 0 ? 0 : Math.round(c / t * 100);
eq(pct(42, 60), 70, "42/60 = 70% pass line");
eq(Math.ceil(60 * 0.7), 42, "pass line ceil");
ok(pct(41, 60) < 70 && pct(51, 60) >= 85, "below-pass and 85% margin maths");
eq(shuffle([1, 2, 3]).sort(), [1, 2, 3], "shuffle preserves elements");

// 4. Readiness + study calculator edge cases (mirrors ReadinessMaths formulas)
const perDay = (unseen, days) => days > 0 ? Math.ceil(unseen / days) : null;
eq(perDay(600, 30), 20, "600 unseen / 30 days = 20/day");
eq(perDay(0, 10), 0, "0 unseen = 0/day");
eq(perDay(100, 0), null, "0 days = null (no divide-by-zero)");
eq(perDay(101, 10), 11, "ceil rounding up");
const mockAvg = ms => ms.length ? Math.round(ms.reduce((a, m) => a + pct(m.correct, m.total), 0) / ms.length) : null;
eq(mockAvg([]), null, "no mocks = null readiness");
eq(mockAvg([{ correct: 51, total: 60 }, { correct: 54, total: 60 }]), 88, "mock average maths");

// 5. Can I Fly Here presets/logic (source-level: verdicts + honest fallback)
const fly = fs.readFileSync(path.join(web, "src/FlyHere.tsx"), "utf8");
for (const v of ['verdict: "go"', 'verdict: "permission"', 'verdict: "nogo"']) ok(fly.includes(v), `fly verdict present ${v}`);
ok(/noData/.test(fly), "fly honest no-data fallback present");
ok(fly.includes("107.41") || fly.includes("LAANC"), "fly cites authorisation/LAANC");

// 6. Cheat sheet / OOP values vs cited rules (in App.tsx + guide page)
const app = fs.readFileSync(path.join(web, "src/App.tsx"), "utf8");
for (const s of ["400 ft AGL", "100 mph (87 kt)", "3 SM", "55 lb", "0.55 lb", "11 ft-lb", "25 ft-lb", "107.110", "107.140", "24 months", "10 days"])
  ok(app.includes(s), `cheat sheet value ${s}`);

// 7. i18n parity EN/ES/DE, no empty strings
const langs = ["en", "es", "de"];
const keySets = langs.map(l => new Set(Object.keys(UI[l])));
for (let i = 1; i < 3; i++) {
  const missing = [...keySets[0]].filter(k => !keySets[i].has(k));
  const extra = [...keySets[i]].filter(k => !keySets[0].has(k));
  eq([missing, extra], [[], []], `i18n key parity en vs ${langs[i]}`);
}
for (const l of langs) ok(Object.values(UI[l]).every(v => typeof v === "string" && v.trim().length > 0), `no empty UI strings ${l}`);
for (const l of langs) {
  ok(lessonsFor(l).length >= 5, `lessons ${l}`);
  ok(legendFor(l).length >= 5, `legend ${l}`);
  ok(metarsFor(l).length >= 1, `metars ${l}`);
}
ok(!/STRATEGY · SEO|Launch strategy|Launch-Strategie/.test(app), "no strategy content in App");

// 8. Contrast tokens WCAG AA
const lum = h => { h = h.replace("#", ""); const c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const pairs = [
  ["PSI notice amber-950/amber-50", "#451a03", "#fffbeb"], ["pricing navy/white", "#0a2540", "#ffffff"],
  ["pricing slate-600/white", "#475569", "#ffffff"], ["light accent btn", "#ffffff", "#0369a1"],
  ["light dim/surface", "#475569", "#f8fafc"], ["dark text/bg", "#eef4fb", "#0a1626"],
  ["dark dim/surface", "#b9c9dc", "#10233a"], ["dark accent/bg", "#7dd3fc", "#0a1626"],
  ["dark on-accent", "#082f49", "#7dd3fc"], ["dark on-green", "#052e16", "#4ade80"],
  ["dark on-red", "#450a0a", "#f87171"], ["light white/green", "#ffffff", "#15803d"],
  ["fly GO", "#14532d", "#dcfce7"], ["fly permission", "#78350f", "#fef3c7"], ["fly NO-GO", "#7f1d1d", "#fee2e2"],
  ["native notice", "#92400e", "#fef3c7"], ["chart caption", "#5b6478", "#f3ecd9"],
];
for (const [n, a, b] of pairs) ok(ratio(a, b) >= 4.5, `contrast AA ${n} (${ratio(a, b).toFixed(2)}:1)`);
ok(app.includes("bg-amber-50 p-6 text-amber-950"), "PSI card explicit dark text class");
ok(app.includes("grid-cols-7"), "bottom nav 7 columns one row");

// 9. Pricing / dates consistency website + app source
const appSrc = fs.readFileSync(path.join(root, "app/app/index.tsx"), "utf8");
for (const [name, src] of [["website", app], ["app", appSrc]]) {
  ok(src.includes("$14.99"), `${name} launch price $14.99`);
  ok(src.includes("$19.99"), `${name} regular price $19.99`);
  ok(/23 Mar/.test(src), `${name} price revert 23 Mar`);
}
ok(app.includes("FLY5"), "voucher FLY5 present");
ok(app.includes("23–25 Jan 2027"), "PSI blackout dates");
ok(app.includes("24 Dec 2026"), "sectional edition date");
ok(app.includes("NOT FOR NAVIGATION") || JSON.stringify(UI).includes("NOT FOR NAVIGATION"), "disclaimer NOT FOR NAVIGATION");

// 10. Perf budget (dist, if built)
const dist = path.join(web, "dist");
if (fs.existsSync(dist)) {
  const js = fs.readdirSync(path.join(dist, "assets")).filter(f => f.endsWith(".js"));
  let gzipTotal = 0, rawTotal = 0;
  for (const f of js) { const b = fs.readFileSync(path.join(dist, "assets", f)); rawTotal += b.length; gzipTotal += zlib.gzipSync(b).length; }
  console.log(`bundle: ${js.length} JS chunks, ${Math.round(rawTotal / 1024)}KB raw, ${Math.round(gzipTotal / 1024)}KB gzip`);
  ok(gzipTotal < 260 * 1024, `JS gzip budget <260KB (${Math.round(gzipTotal / 1024)}KB)`);
  ok(js.length >= 2, "code-split chunks present (lazy FlyHere)");
  const total = fs.readdirSync(dist, { recursive: true }).reduce((a, f) => { const p = path.join(dist, f); return a + (fs.statSync(p).isFile() ? fs.statSync(p).size : 0); }, 0);
  console.log(`dist total: ${(total / 1048576).toFixed(2)}MB`);
  ok(total < 6 * 1048576, "dist total <6MB");
} else console.log("dist not built — perf budget skipped");

fs.rmSync(entry, { force: true }); fs.rmSync(out, { force: true });
console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) { console.log("FAILURES:\n- " + failures.join("\n- ")); process.exit(1); }
