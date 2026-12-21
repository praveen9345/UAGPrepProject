# Part 107 Drone Test Prep — static web version

Static-only build of the FAA Part 107 (UAG) drone exam trainer, ready for
**Cloudflare Pages free hosting**. No server, no database, no API calls.

## What it is

- Same React 19 UI and 400-question bank as the Muse Space
  (`~/workspace/ts-spaces/part-107-drone-test-prep/`, read-only source):
  practice by topic, 10-question diagnostic, timed 60-question mocks,
  flashcards, spaced repetition, bookmarks, chart trainer with the Chicago
  sectional excerpt, lessons, and strategy view. Interface in English,
  Spanish and German (exam questions stay English — the FAA exam is
  English-only, 14 CFR 107.61).
- **Free tier:** 100 questions (every 4th of 400) + diagnostic + chart
  trainer. **Pro preview:** full 400-question bank + timed 60-question
  mocks via an in-app toggle. The unlock is a **preview only** — no payment
  is taken on the web; the real purchase is a one-time in-app purchase via
  StoreKit in the native iOS app, restorable on every platform.

## How state works (localStorage, no server)

All progress lives in the browser under localStorage key
`part107-static-state-v1`: attempts (last 60), per-question progress with
spaced-repetition intervals **[1, 3, 7, 16, 35] days**, settings (language
`en`, daily goal `20`, Pro `false` by default), and question reports
(count only). It works offline and per-device; nothing syncs across
devices. `src/api.ts` exposes the same method names/signatures as the
Space server actions (`getState`, `submitSession`, `toggleBookmark`,
`updateSettings`, `setPro`, `reportQuestion`, `resetProgress`,
`refreshFreshness`) implemented over localStorage.

**Freshness snapshot (baked in at build time, 2026-12-21):**
“FAA Part 107: 60 scored MCQs, 120 min, 70% pass; sectional-chart image
questions added 26 Oct 2026; current sectional edition effective
29 Oct 2026, next 24 Dec 2026.” `refreshFreshness` returns this snapshot
(no network). Rebuild to refresh it — `scripts/gen-build-info.mjs`
regenerates `src/buildInfo.ts` with the current date on every build.

## Build

```sh
bun install        # or: npm install
bun run typecheck  # tsc -b --noEmit
bun run build      # regenerates buildInfo, then vite build -> dist/
bun run preview    # serves dist/ on :4173
```

Output is a plain `dist/` folder (`index.html` + `assets/`, relative asset
URLs via `base: "./"`). Tailwind CSS 4 via `@tailwindcss/vite`
(`src/theme.css` imports `tailwindcss` + `tailwindcss-safe-area`).

## Deploy (NOT done — needs Cloudflare auth)

```sh
npx wrangler login            # browser OAuth, once; or set
                              # CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID
npx wrangler pages deploy dist --project-name part107-drone-test-prep
```

`wrangler.toml` names the Pages project `part107-drone-test-prep`.
**No Cloudflare token exists on this VM and no account was created here** —
a browser task is creating the Cloudflare account separately. Do not deploy
from this machine until that auth is in place. No money was spent.

## Source notes

- `src/App.tsx`, `src/data/*`, `src/theme.css`, `src/assets/*` are copied
  from the Space client. Only the Space SDK was removed: `SafeAreaTopScrim`
  is a local fixed-div stub, the `actionFields` macro spread became
  `name="note" maxLength={500}`, and `main.tsx` uses a plain
  `new QueryClient()` with a `#root` mount point.
- `dist/` is a build artifact (regenerate with `bun run build`); `node_modules/`
  is not committed anywhere. Nothing under `~/workspace/ts-spaces/` was
  modified and no database was touched.
