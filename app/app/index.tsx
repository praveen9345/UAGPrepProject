// UAGPrep — Part 107 Drone Test Prep, Expo entry.
// Bank + content are generated at build time from the canonical Space files
// (scripts/export-banks.mjs) plus the audit rebalance in
// scripts/part107-extra-questions.mjs. Never hand-edit the JSON in assets/.
// Brand: UAGPrep (short brand, audit 2026-12-21). Original drone+compass logo.
// Pricing (decision 2026-12-28): $14.99 launch until 23 Mar 2027 · $19.99 one-time. Free: 100 questions +
// 1 free full 60Q mock. Killer feature: "Can I Fly Here?" (free).
import { Trainer, type TrainerConfig } from "@app-desk/shared/src/native/Trainer";
import { ErrorBoundary } from "@app-desk/shared/src/native/ErrorBoundary";
import { useMemo } from "react";

// Bank + content JSON are require()d lazily on first render, not at module
// load, so cold start does not parse ~445kB of JSON before first paint.
// They stay bundled in the app (fully offline); Metro has no native code
// splitting, so this is a startup/memory win, not a download-size win.
function buildConfig(): TrainerConfig {
  const bank = (require("../assets/bank.json") as any).questions;
  const content: any = require("../assets/content.json");
  return {
    appId: "part107",
    storageKey: "part107-native-v1",
    title: "UAGPrep",
    subtitle: "FAA Part 107 · 60Q · 2H · 70% to pass",
    accent: "#0369a1",
    bg: "#ffffff",
    surface: "#ffffff",
    surface2: "#f1f5f9",
    text: "#0a2540",
    dim: "#475569",
    border: "#e2e8f0",
    bank,
    examCount: 60,
    examMinutes: 120,
    passMark: 42,
    topicWeights: { Regulations: 29, Operations: 15, Airspace: 12, Weather: 3, Loading: 1 },
    freeQuestions: 100,
    freeMocks: 1,
    priceLabel: "$14.99 launch (until 23 Mar 2027) · $19.99 one-time",
    launchPriceLabel: "$14.99 launch · until 23 Mar 2027",
    entitlementId: "uagprep_lifetime",
    languages: [
      { code: "en", label: "English" },
      { code: "es", label: "Español" },
      { code: "de", label: "Deutsch" },
    ],
    defaultLang: "en",
    labelsFor: (lang: string) => content.ui[lang] ?? content.ui.en,
    topics: content.topics,
    disclaimer: "Not affiliated with or endorsed by the FAA. For training only — NOT FOR NAVIGATION. UAGPrep is an independent study app.",
    chartSpots: content.chartSpots,
    legend: content.legend,
    metars: content.metars,
    lessons: content.lessons,
    chartImage: require("../assets/chicago-sectional-excerpt.jpg"),
    // Sectional images per region (Chart tab switch), 1200px versions
    // (same crops as the website; resized Dec 29, 2026 for app size).
    chartImages: {
      chicago: require("../assets/chicago-sectional-excerpt.jpg"),
      denver: require("../assets/denver-sectional-excerpt.jpg"),
      newyork: require("../assets/newyork-sectional-excerpt.jpg"),
      losangeles: require("../assets/losangeles-sectional-excerpt.jpg"),
      dallas: require("../assets/dallas-sectional-excerpt.jpg"),
    },
    chartEdition: "Cropped from the FAA Chicago VFR Sectional, edition effective 24 Dec 2026 (next 18 Feb 2027, then 15 Apr 2027). Public-domain FAA publication (17 U.S.C. § 105).",
    killer: { label: "Can I Fly Here?", icon: "📍", kind: "fly", sub: "One plain answer before every flight — GO, permission, or no-go." },
    killerShort: "Fly Here",
    logoImage: require("../assets/icon.png"),
  };
}

export default function Part107App() {
  const config = useMemo(buildConfig, []);
  return (
    <ErrorBoundary accent="#0369a1">
      <Trainer config={config} />
    </ErrorBoundary>
  );
}
