# UAGPrepProject

UAGPrep — FAA Part 107 drone exam trainer (UAG / Remote Pilot).
Live website: https://uagprep.pages.dev/

Private repository. Payment is **not wired yet** — the Pro unlock in the
app and website is an honestly-labelled preview only. Do not launch a store
listing as if payment works.

## Layout

- `website/` — the public website / web trainer. Static Vite + React app, the
  same trainer that is live at https://uagprep.pages.dev/ (Cloudflare Pages).
  Run: `cd website && npm install && npm run build` (see `website/README.md`).
  Prices: $19.99 one-time, launch $14.99 until 23 Mar 2027. Free: diagnostic + chart trainer;
  killer feature "Can I Fly Here?" (GO / NEED PERMISSION / NO-GO).
- `app/` — the native Expo / React Native app for Android and iOS
  (`com.appdesk.part107`, UAGPrep v1.0.2).
  Run: `cd app && npm install && npx expo start`, then `npm run android` /
  `npm run ios`. iOS is generated on demand with `expo prebuild` / EAS —
  there is no checked-in `ios/` folder. Android native project is in
  `app/android/` (prebuilt by Expo). See `app/eas.json` for EAS profiles.
- `shared/` — `@app-desk/shared`, the shared TypeScript package the native
  app imports (`Trainer`, `ErrorBoundary`, exam/paywall/SRS logic). In this
  repo it lives at `shared/` and the app references it as `file:../shared`
  (in `app/package.json`, `app/tsconfig.json` and `app/metro.config.js` —
  adjusted from the original monorepo layout `../../packages/shared`).

## Binary assets NOT in this push

`push_files` can only push UTF-8 text, so binary assets are intentionally
omitted and must be added separately (e.g. with a local `git push`, or
GitHub web upload) before the app/website will build and run fully:

- `website/public/logo.webp`, `website/src/assets/logo.webp`,
  `website/src/assets/app-icon.webp`
- `website/src/assets/chicago-sectional-excerpt.jpg`,
  `website/src/assets/denver-sectional-excerpt.jpg` — real FAA sectional
  excerpts used by the chart trainer (Chicago edition effective 24 Dec 2026)
- `app/assets/icon.png`, `app/assets/adaptive-icon.png`,
  `app/assets/splash.png`
- `app/assets/chicago-sectional-excerpt.jpg` — chart image used by the
  native app (`app/index.tsx`)
- Android launcher/splash images under
  `app/android/app/src/main/res/mipmap-*/` (`*.webp`) and
  `app/android/app/src/main/res/drawable-*/splashscreen_logo.png`
- Also omitted: `android/gradle/wrapper/gradle-wrapper.jar` (regenerate with
  `gradle wrapper`), `android/app/debug.keystore` (debug keystore — never
  commit a keystore), `android/local.properties` (local SDK path),
  `node_modules/`, `dist/`, build outputs, `.apk` files, `.env` / secrets.
  `app/android/gradle.properties` was sanitised in this push: the local
  truststore path/password from this machine was removed.

## Data

- Website question bank: `website/src/data/questions-600.ts` (600 questions:
  Regulations 288, Operations 150, Airspace 120, Weather 30, Loading 12;
  exam blueprint 48/25/20/5/2, 60 scored questions, 120 min, 70% to pass).
- Native bank: `app/assets/bank.json` (600 questions, same breakdown) and
  `app/assets/content.json`.
