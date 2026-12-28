// UAGPrep — Part 107 Drone Test Prep, Expo entry.
// Bank + content are generated at build time from the canonical Space files
// (scripts/export-banks.mjs) plus the audit rebalance in
// scripts/part107-extra-questions.mjs. Never hand-edit the JSON in assets/.
// Brand: UAGPrep (short brand, audit 2026-12-21). Original drone+compass logo.
// Pricing (decision 2026-12-28): $14.99 launch until 23 Mar 2027 · $19.99 one-time. Free: 100 questions +
// 1 free full 60Q mock. Killer feature: "Can I Fly Here?" (free).
import { Trainer, type TrainerConfig } from "@app-desk/shared/src/native/Trainer";
import { ErrorBoundary } from "@app-desk/shared/src/native/ErrorBoundary";
import bankData from "../assets/bank.json";
import contentData from "../assets/content.json";

const bank = (bankData as any).questions;
const content: any = contentData;

const config: TrainerConfig = {
  appId: "part107",
  storageKey: "part107-native-v1",
  title: "UAGPrep",
  subtitle: "FAA Part 107 · 60Q · 2H · 70% to pass",
  accent: "#0284c7",
  bg: "#ffffff",
  surface: "#ffffff",
  surface2: "#f1f5f9",
  text: "#0a2540",
  dim: "#5b6478",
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
  // Sectional images per region (Chart tab switch). All five JPGs
  // live in the repo under app/assets/ (chicago + denver were there
  // since Dec 21, 2026; newyork/losangeles/dallas added Dec 28,
  // 2026). The CI workflows verify them after checkout and fail
  // fast if one is missing — Metro cannot bundle a missing require.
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

export default function Part107App() {
  return (
    <ErrorBoundary accent="#0284c7">
      <Trainer config={config} />
    </ErrorBoundary>
  );
}
