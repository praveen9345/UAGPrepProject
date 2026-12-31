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

// 2. Chart drills: 5 regions, images exist, chart questions valid.
// Chart images are AVIF (CRF 45, 1200x1200) since Dec 31, 2026: the old
// JPGs (423-540 kB) breached the 250 kB single-image cap and re-encoding
// them as JPG/WebP only made them bigger (already near-optimal). AVIF
// CRF 45 keeps the small chart text legible (verified visually side by
// side) and lands at 185-249 kB — inside the hard cap.
for (const r of ["chicago", "denver", "newyork", "losangeles", "dallas"]) {
  const p = path.join(web, "src/assets", `${r}-sectional-excerpt.avif`);
  ok(fs.existsSync(p) && fs.statSync(p).size > 50000, `chart image exists ${r}`);
  ok(fs.statSync(p).size < 250 * 1024, `chart image within 250 kB cap ${r} (${Math.round(fs.statSync(p).size / 1024)}KB)`);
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

// 11. Mollie payments — mocked fetch + in-memory KV, no network, no real keys
const payEntry = path.join(here, ".entry-pay.ts");
fs.writeFileSync(payEntry, `
export { computeAmount, normalizeEmail, isLaunchPrice, localeFromAcceptLanguage } from "../worker/validate";
export { CONFIG } from "../worker/config";
export { default as worker } from "../worker/_worker";
`);
const payOut = path.join(here, ".bundle-pay.cjs");
execFileSync(path.join(web, "node_modules/.bin/esbuild"), [payEntry, "--bundle", "--platform=node", "--format=cjs", `--outfile=${payOut}`], { stdio: "pipe" });
const PAY = await import(payOut);
const { computeAmount, normalizeEmail, isLaunchPrice, localeFromAcceptLanguage, CONFIG, worker } = PAY;

// Price maths: launch until 2027-03-23 inclusive, regular after
eq(computeAmount(new Date("2026-12-31T12:00:00Z")), "14.99", "launch price Dec 2026");
eq(computeAmount(new Date("2027-03-23T23:59:59Z")), "14.99", "launch price on 2027-03-23");
eq(computeAmount(new Date("2027-03-24T00:00:00Z")), "19.99", "regular price on 2027-03-24");
ok(isLaunchPrice(new Date("2027-03-23T00:00:00Z")) && !isLaunchPrice(new Date("2027-03-24T00:00:00Z")), "launch boundary inclusive");
// Voucher FLY5: $5 off regular only
eq(computeAmount(new Date("2027-03-24T00:00:00Z"), "FLY5"), "14.99", "FLY5 on regular = $14.99");
eq(computeAmount(new Date("2027-03-23T12:00:00Z"), "FLY5"), "14.99", "FLY5 on launch stays $14.99");
eq(computeAmount(new Date("2027-03-24T00:00:00Z"), "WRONG"), "19.99", "wrong voucher ignored");
eq(computeAmount(new Date("2027-03-24T00:00:00Z"), "fly5"), "14.99", "lowercase fly5 works");
eq(computeAmount(new Date("2027-03-24T00:00:00Z"), "  FLY5  "), "14.99", "trimmed FLY5 works");
// Email validation
eq(normalizeEmail("  Buyer@Example.COM "), "buyer@example.com", "email lowercase+trim");
for (const bad of ["nope", "a@b", "a@b.c", "@x.com", "a b@c.com", "", "a@.com", "x".repeat(250) + "@example.com"]) {
  eq(normalizeEmail(bad), null, `invalid email rejected: ${String(bad).slice(0, 20)}`);
}
// Locale mapping
eq(localeFromAcceptLanguage("de-DE,de;q=0.9"), "de_DE", "locale de");
eq(localeFromAcceptLanguage("es-ES"), "es_ES", "locale es");
eq(localeFromAcceptLanguage("fr-FR"), "en_US", "locale default en");

// Mocked Mollie fetch (records every call; never touches the network)
const mockRes = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
let mollieCalls = [];
let mollieMode = "paid"; // paid | open | throw | notfound | refunded | partial | patchfail
const savedFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  mollieCalls.push({ url, init });
  if (mollieMode === "throw") throw new Error("network down");
  if (url.endsWith("/v2/payments") && init?.method === "POST") {
    return mockRes(201, { id: "tr_test123", status: "open", _links: { checkout: { href: "https://www.mollie.com/checkout/test" } } });
  }
  if (url.includes("/v2/payments/")) {
    const id = url.split("/v2/payments/")[1].split("?")[0];
    if (init?.method === "PATCH" && mollieMode === "patchfail") return mockRes(500, { status: 500, title: "Server Error" });
    if (mollieMode === "notfound" || id === "tr_fake") return mockRes(404, { status: 404, title: "Not Found" });
    // Mollie keeps status "paid" after a refund; amountRefunded is the signal.
    const amountRefunded = mollieMode === "refunded" ? "14.99" : mollieMode === "partial" ? "5.00" : "0.00";
    const amountRemaining = mollieMode === "refunded" ? "0.00" : mollieMode === "partial" ? "9.99" : "14.99";
    return mockRes(200, { id, status: mollieMode === "open" ? "open" : "paid", metadata: { email: "buyer@example.com", product: "uagprep" }, amount: { value: "14.99", currency: "USD" }, amountRefunded, amountRemaining });
  }
  throw new Error("unexpected fetch " + url);
};
const makeKV = () => {
  const m = new Map();
  return { store: m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } };
};
const PLACEHOLDER_KEY = "test_00000000000000000000000000000000";
async function callWorker(kv, { method = "GET", path, body, headers = {}, key = PLACEHOLDER_KEY } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) { init.body = typeof body === "string" ? body : JSON.stringify(body); if (!init.headers["Content-Type"]) init.headers["Content-Type"] = "application/json"; }
  const res = await worker.fetch(new Request(`https://uagprep.pages.dev${path}`, init), { MOLLIE_API_KEY: key, PAID: kv });
  let data = null; try { data = await res.json(); } catch { /* no body */ }
  return { status: res.status, data };
}

// Create route: returns checkoutUrl, calls Mollie with the right payload
{
  const kv = makeKV(); mollieCalls = []; mollieMode = "paid";
  const r = await callWorker(kv, { method: "POST", path: "/api/pay/create", body: { email: "Buyer@Example.com" }, headers: { "Accept-Language": "de-DE" } });
  eq(r.status, 200, "create 200");
  eq(r.data.checkoutUrl, "https://www.mollie.com/checkout/test", "create returns checkoutUrl");
  eq(mollieCalls.length, 2, "create + PATCH redirect");
  const sent = JSON.parse(mollieCalls[0].init.body);
  eq(sent.amount, { value: "14.99", currency: "USD" }, "create amount USD 14.99");
  eq(sent.metadata, { email: "buyer@example.com", product: "uagprep" }, "create metadata email+product");
  // The redirect URL cannot contain a {id} placeholder: Mollie does NOT
  // substitute it (proven live Dec 31, 2026 — the redirect came back with
  // a literal "{id}"). Create with the plain return URL, then PATCH the
  // final URL with the real payment id.
  eq(sent.redirectUrl, "https://uagprep.pages.dev/?paid=1", "create redirectUrl plain");
  eq(sent.webhookUrl, "https://uagprep.pages.dev/api/pay/webhook", "create webhookUrl");
  const patched = JSON.parse(mollieCalls[1].init.body);
  eq(mollieCalls[1].init.method, "PATCH", "redirect PATCH method");
  eq(patched.redirectUrl, "https://uagprep.pages.dev/?paid=1&payment=tr_test123", "PATCH sets final redirectUrl with real id");
  eq(sent.locale, "de_DE", "create locale de_DE");
  ok(mollieCalls[0].init.headers.Authorization === `Bearer ${PLACEHOLDER_KEY}`, "create uses Bearer key");
  const bad = await callWorker(kv, { method: "POST", path: "/api/pay/create", body: { email: "not-an-email" } });
  eq(bad.status, 400, "create bad email 400");
  eq(bad.data.error, "invalid_email", "create bad email code");
  const noKey = await callWorker(kv, { method: "POST", path: "/api/pay/create", body: { email: "a@b.com" }, key: null });
  eq(noKey.status, 503, "create missing key 503");
  eq(noKey.data.error, "payment_unavailable", "create missing key code");
  const xorig = await callWorker(kv, { method: "POST", path: "/api/pay/create", body: { email: "a@b.com" }, headers: { Origin: "https://evil.example" } });
  eq(xorig.status, 403, "create cross-origin 403");
  const other = await callWorker(kv, { path: "/something-else" });
  eq(other.status, 404, "non-pay path 404");
}

// A failed redirect PATCH is non-fatal: create still returns checkoutUrl
{
  const kv = makeKV(); mollieCalls = []; mollieMode = "patchfail";
  const r = await callWorker(kv, { method: "POST", path: "/api/pay/create", body: { email: "buyer@example.com" } });
  eq(r.status, 200, "create 200 even when PATCH fails");
  eq(r.data.checkoutUrl, "https://www.mollie.com/checkout/test", "create returns checkoutUrl even when PATCH fails");
  eq(mollieCalls.length, 2, "create still attempted the PATCH");
}

// Static-asset fallback: in Advanced Mode the worker handles EVERY request,
// so non-/api paths must fall through to env.ASSETS. Without this the whole
// site 404s — the live UAGPrep site was down from its first worker deploy
// (ffe70148, Dec 31, 2026) until this fix; only /api/pay/* answered.
{
  const kv = makeKV();
  const assets = { fetch: async (req) => new Response("asset:" + new URL(req.url).pathname, { status: 200, headers: { "Content-Type": "text/html" } }) };
  const env = { MOLLIE_API_KEY: PLACEHOLDER_KEY, PAID: kv, ASSETS: assets };
  const home = await worker.fetch(new Request("https://uagprep.pages.dev/"), env);
  eq(home.status, 200, "homepage falls through to ASSETS");
  eq(await home.text(), "asset:/", "ASSETS serves homepage");
  const asset = await worker.fetch(new Request("https://uagprep.pages.dev/assets/logo.webp"), env);
  eq(asset.status, 200, "asset path falls through to ASSETS");
  // Without an ASSETS binding (unit-test envs), non-API paths still 404.
  const noAssets = await worker.fetch(new Request("https://uagprep.pages.dev/"), { MOLLIE_API_KEY: PLACEHOLDER_KEY, PAID: kv });
  eq(noAssets.status, 404, "homepage without ASSETS binding 404s");
  // /api/pay/* paths never fall through to assets.
  const unknown = await worker.fetch(new Request("https://uagprep.pages.dev/api/pay/nope"), env);
  eq(unknown.status, 404, "unknown /api/pay path 404s, never assets");
  eq(await unknown.json(), { error: "not_found" }, "unknown /api/pay path returns JSON 404");
}

// Webhook fetch-to-confirm
{
  const kv = makeKV(); mollieMode = "paid";
  const r = await callWorker(kv, { method: "POST", path: "/api/pay/webhook", body: "id=tr_paid", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  eq(r.status, 200, "webhook paid 200");
  const rec = JSON.parse(kv.store.get("paid:uag:buyer@example.com") ?? "null");
  ok(rec && rec.paymentId === "tr_paid", "webhook paid writes KV record");
  ok(kv.store.get("pay:tr_paid") !== undefined, "webhook writes payment lookup");
  mollieMode = "open";
  const r2 = await callWorker(kv, { method: "POST", path: "/api/pay/webhook", body: "id=tr_open", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  eq(r2.status, 200, "webhook open 200");
  ok(kv.store.get("paid:uag:buyer@example.com") && !kv.store.has("pay:tr_open"), "webhook open writes nothing");
  mollieMode = "notfound";
  const r3 = await callWorker(kv, { method: "POST", path: "/api/pay/webhook", body: "id=tr_fake", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  eq(r3.status, 200, "webhook fake id 200 (no retry)");
  ok(!kv.store.has("pay:tr_fake"), "webhook fake id writes nothing");
  mollieMode = "throw";
  const r4 = await callWorker(kv, { method: "POST", path: "/api/pay/webhook", body: "id=tr_paid", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  eq(r4.status, 503, "webhook Mollie fetch fails 503 (retry)");
}

// Verify route
{
  const kv = makeKV(); mollieMode = "paid";
  const r = await callWorker(kv, { path: "/api/pay/verify?payment=tr_paid&device=dev1" });
  eq(r.status, 200, "verify 200");
  eq(r.data, { paid: true, email: "buyer@example.com" }, "verify paid true + email");
  const rec = JSON.parse(kv.store.get("paid:uag:buyer@example.com") ?? "null");
  ok(rec && rec.devices.some((d) => d.id === "dev1"), "verify registers device");
  mollieMode = "open";
  const r2 = await callWorker(kv, { path: "/api/pay/verify?payment=tr_open" });
  eq(r2.data.paid, false, "verify open paid:false");
}

// Refund auto-revoke: Mollie keeps status "paid" after a refund, so a FULL
// refund must revoke the paid record; a partial refund keeps access.
{
  // Webhook with a fully refunded payment revokes the record + lookup.
  const kv = makeKV(); mollieMode = "paid";
  await callWorker(kv, { method: "POST", path: "/api/pay/webhook", body: "id=tr_paid", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  ok(kv.store.has("paid:uag:buyer@example.com"), "refund setup: record exists");
  mollieMode = "refunded";
  const r = await callWorker(kv, { method: "POST", path: "/api/pay/webhook", body: "id=tr_paid", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  eq(r.status, 200, "webhook refunded 200");
  ok(!kv.store.has("paid:uag:buyer@example.com"), "webhook refunded revokes record");
  ok(!kv.store.has("pay:tr_paid"), "webhook refunded removes lookup");
  // Partial refund keeps access.
  const kv2 = makeKV(); mollieMode = "paid";
  await callWorker(kv2, { method: "POST", path: "/api/pay/webhook", body: "id=tr_paid", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  mollieMode = "partial";
  const r2 = await callWorker(kv2, { method: "POST", path: "/api/pay/webhook", body: "id=tr_paid", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  eq(r2.status, 200, "webhook partial refund 200");
  ok(kv2.store.has("paid:uag:buyer@example.com"), "webhook partial refund keeps record");
  // Verify with a fully refunded payment revokes + paid:false.
  const kv3 = makeKV(); mollieMode = "paid";
  await callWorker(kv3, { path: "/api/pay/verify?payment=tr_paid&device=dev1" });
  mollieMode = "refunded";
  const r3 = await callWorker(kv3, { path: "/api/pay/verify?payment=tr_paid" });
  eq(r3.data.paid, false, "verify refunded paid:false");
  ok(!kv3.store.has("paid:uag:buyer@example.com"), "verify refunded revokes record");
  // Status re-validates: a stored record whose payment was refunded is revoked.
  const kv4 = makeKV(); mollieMode = "paid";
  await callWorker(kv4, { path: "/api/pay/verify?payment=tr_paid&device=dev1" });
  mollieMode = "refunded";
  const r4 = await callWorker(kv4, { path: "/api/pay/status?email=buyer@example.com" });
  eq(r4.data.paid, false, "status refunded paid:false");
  ok(!kv4.store.has("paid:uag:buyer@example.com"), "status refunded revokes record");
  // Status fails open when Mollie is down.
  const kv5 = makeKV(); mollieMode = "paid";
  await callWorker(kv5, { path: "/api/pay/verify?payment=tr_paid&device=dev1" });
  mollieMode = "throw";
  const r5 = await callWorker(kv5, { path: "/api/pay/status?email=buyer@example.com" });
  eq(r5.data.paid, true, "status Mollie down keeps paid (fail open)");
}

// Status route + 5-device limit + remove frees a slot
{
  const kv = makeKV(); mollieMode = "paid";
  await callWorker(kv, { path: "/api/pay/verify?payment=tr_paid&device=dev1" });
  const missing = await callWorker(kv, { path: "/api/pay/status?email=nobody@example.com" });
  eq(missing.data, { paid: false }, "status unknown email paid:false");
  for (const d of ["dev2", "dev3", "dev4", "dev5"]) {
    const r = await callWorker(kv, { path: `/api/pay/status?email=buyer@example.com&device=${d}` });
    eq(r.data.paid, true, `status ${d} paid`);
  }
  const sixth = await callWorker(kv, { path: "/api/pay/status?email=buyer@example.com&device=dev6" });
  eq(sixth.data.deviceLimit, true, "6th device rejected");
  eq(sixth.data.devices, 5, "6th device sees 5 devices");
  const rem = await callWorker(kv, { method: "POST", path: "/api/pay/device/remove", body: { email: "buyer@example.com", deviceId: "dev2" } });
  eq(rem.data, { ok: true, devices: 4 }, "remove device leaves 4");
  const retry = await callWorker(kv, { path: "/api/pay/status?email=buyer@example.com&device=dev6" });
  eq(retry.data.deviceLimit, undefined, "removed slot lets 6th device in");
  eq(retry.data.devices, 5, "device count back to 5");
}

// Rate limit: 11th create in an hour -> 429
{
  const kv = makeKV(); mollieMode = "paid";
  let last = 0;
  for (let i = 0; i < 11; i++) {
    const r = await callWorker(kv, { method: "POST", path: "/api/pay/create", body: { email: "buyer@example.com" } });
    last = r.status;
  }
  eq(last, 429, "11th create/hour 429");
}

// i18n parity for the NEW pay keys (all 3 languages, no empty strings)
{
  const payKeys = ["payEmailLabel", "payEmailPlaceholder", "payWithMollie", "payVoucherLabel", "payVoucherPlaceholder", "payError", "payFailed", "payCanceled", "paySuccess", "restoreTitle", "restoreButton", "restoreNotFound", "deviceLimit", "removeDevice", "payingRedirect"];
  for (const k of payKeys) for (const l of langs) ok(typeof UI[l][k] === "string" && UI[l][k].trim().length > 0, `pay key ${k} present in ${l}`);
}

// Forbidden strings: no QrSortable / profile / org / real-key values in src + worker.
// NOTE: one pre-existing footer line in src/App.tsx ("QrSortable ·
// Einzelunternehmen · Nisha Das …") is the provider name Nisha authorised
// Dec 30, 2026 for the Mollie verification pages — display text, NOT a
// Mollie org/profile ID or API key, and not part of the payment code. The
// scan below allows exactly that one known line and fails on any other
// "qrsortable" mention anywhere in src/ or worker/.
{
  const forbidden = [/pfl_/, /test_dHar/, /live_[A-Za-z0-9]{20,}/, /org_\d+/];
  const scanDir = (dir) => {
    for (const f of fs.readdirSync(dir, { recursive: true })) {
      const p = path.join(dir, f);
      if (!fs.statSync(p).isFile()) continue;
      const text = fs.readFileSync(p, "utf8");
      for (const re of forbidden) ok(!re.test(text), `forbidden ${re} absent in ${path.relative(web, p)}`);
    }
  };
  scanDir(path.join(web, "src"));
  scanDir(path.join(web, "worker"));
  const appText = fs.readFileSync(path.join(web, "src/App.tsx"), "utf8");
  const qrHits = appText.match(/qrsortable/gi) ?? [];
  eq(qrHits.length, 1, "exactly one pre-existing QrSortable footer mention in App.tsx");
  ok(appText.includes("QrSortable · Einzelunternehmen"), "that one mention is the authorised provider footer line");
  for (const f of ["src/api.ts", "src/pay.ts", "src/data/content.ts"]) {
    ok(!/qrsortable/i.test(fs.readFileSync(path.join(web, f), "utf8")), `no qrsortable in ${f}`);
  }
  const workerText = fs.readdirSync(path.join(web, "worker")).map((f) => fs.readFileSync(path.join(web, "worker", f), "utf8")).join("\n");
  ok(!/qrsortable/i.test(workerText), "no qrsortable in worker/");
}

// 12. No free Pro unlock in the UI: Pro may only be granted after a
// server-verified payment (Mollie return) or a server-verified restore.
// A button that calls setPro(true) on click is a revenue leak — the
// BuergerPass v1.3 app had exactly this bug (free users became Pro).
{
  ok(!/onClick=\{\(\) => setPro\(true\)\}/.test(app), "no free-unlock button grants Pro on click");
  const grants = app.match(/setPro\(true\)/g) ?? [];
  eq(grants.length, 1, "setPro(true) only in verified restore (return uses setPro.mutate)");
  ok(!app.includes("t.previewNote"), "no preview-unlock note in App");
  ok(!app.includes("t.previewNoPay"), "no preview-no-pay note in App");
  ok((app.match(/<PayForm/g) ?? []).length >= 2, "PayForm rendered in Home + MockIntro");
  ok(!/no payment is taken on this website yet/i.test(app), "no stale 'no payment taken here' copy in App");
}

// 13. Pro is re-validated on load (regression: Dec 31, 2026 — the Pro flag
// lived in localStorage and was never re-checked, so flipping it granted
// Pro without paying). On load, stored Pro must be confirmed against the
// worker (GET /api/pay/status via pay.checkPaid); a definitive "not paid"
// clears Pro and the stored email, a failed check fails open (keeps Pro),
// and Pro with no paid email on file is cleared.
{
  const checkPaidUses = (app.match(/pay\.checkPaid\(/g) ?? []).length;
  ok(checkPaidUses >= 2, `checkPaid used on load as well as restore (got ${checkPaidUses})`);
  ok(/proRevalidated/.test(app), "load-time Pro re-validation effect exists");
  ok(/checkPaid\(email, deviceId\)/.test(app), "re-validation checks the stored paid email");
  ok(/if \(!r\.paid\)[\s\S]{0,200}setPro\.mutate\(false\)/.test(app), "re-validation clears Pro when the worker says not paid");
  ok(/api\.setPaidEmail\(\{ email: null \}\)/.test(app), "re-validation clears the stored paid email when not paid");
  ok(/pay\.setPaidEmail\(null\)/.test(app), "re-validation clears the browser paid-email key when not paid");
  ok(/if \(!email\)[\s\S]{0,200}setPro\.mutate\(false\)/.test(app), "Pro with no paid email on file is cleared");
  ok(/fail open, keep Pro/.test(app), "re-validation fails open when the worker is unreachable");
}

// Worker bundle builds and lands in dist/
execFileSync("node", [path.join(web, "scripts/build-worker.mjs")], { stdio: "pipe" });
ok(fs.existsSync(path.join(web, "dist/_worker.js")), "dist/_worker.js exists after build-worker");
ok(fs.statSync(path.join(web, "dist/_worker.js")).size > 1000, "dist/_worker.js non-trivial");
ok(fs.readFileSync(path.join(web, "dist/_worker.js"), "utf8").includes("/api/pay/create"), "worker bundle has pay routes");

globalThis.fetch = savedFetch;
fs.rmSync(payEntry, { force: true }); fs.rmSync(payOut, { force: true });

fs.rmSync(entry, { force: true }); fs.rmSync(out, { force: true });
console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) { console.log("FAILURES:\n- " + failures.join("\n- ")); process.exit(1); }
