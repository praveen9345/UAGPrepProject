// UAGPrep app — preview-unlock gating. Run: node tests/uagprep-app.test.mjs
// (or `npm test` from app/). No harness, no deps: source assertions on the
// shared Trainer, the same pattern as the website test suites.
// The "Unlock (preview)" toggle must be dev-only (__DEV__). Gating it on
// "RevenueCat not configured" (the old behaviour) offered a free unlock in
// any shipped build where RevenueCat failed to configure — the same bug
// class as the BuergerPass v1.3 paywall leak (free users became Pro).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const trainer = fs.readFileSync(path.join(root, "shared/src/native/Trainer.tsx"), "utf8");
let pass = 0, fail = 0; const failures = [];
const ok = (cond, name) => { if (cond) pass++; else { fail++; failures.push(name); } };

// 1. isPro ignores the preview flag outside dev builds.
ok(/const isPro = \(__DEV__ && preview\)/.test(trainer), "isPro gates preview on __DEV__");
// 2. The toggle button only renders in dev builds.
ok(/__DEV__ && !purchasesReady && !isPro \? \(/.test(trainer), "preview toggle button renders only when __DEV__");
// 3. The persisted flag is only restored in dev builds...
ok(/if \(__DEV__\) \{\s*if \(s\.settings\.previewUnlocked\) setPreview\(true\);/.test(trainer), "persisted preview flag restored only in dev builds");
// 4. ...and is cleared in release builds.
ok(/else if \(s\.settings\.previewUnlocked\)[\s\S]{0,300}previewUnlocked: false/.test(trainer), "persisted preview flag cleared in release builds");
// 5. No ungated setPreview(true) remains.
const sets = [...trainer.matchAll(/setPreview\(true\)/g)].length;
ok(sets === 1, `exactly one setPreview(true), inside the __DEV__ branch (got ${sets})`);
// 6. The preview note only renders in dev builds.
ok(/\{__DEV__ \? <Text[^>]*>\{L\("previewNote"\)\}<\/Text> : null\}/.test(trainer), "preview note renders only in dev builds");
// 7. The button does not depend on purchasesReady alone.
ok(!/\{!purchasesReady && !isPro \? \(/.test(trainer), "no purchasesReady-only toggle condition remains");

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) { console.log("FAILURES:\n- " + failures.join("\n- ")); process.exit(1); }
