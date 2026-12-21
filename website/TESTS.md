# TESTS — Part 107 static web build

Build date: **2026-12-21**. All commands run from
`~/workspace/cloudflare-deploy/part107/`.

## 1. Install — PASS

```sh
bun install
# 85 packages installed [32.78s]
# react 19.3.1, react-dom 19.3.1, @tanstack/react-query 5.108.9,
# vite 7.3.8, tailwindcss 4.3.5, typescript 5.9.3
```

## 2. Typecheck — PASS

```sh
bun run typecheck   # tsc -b --noEmit
# exit 0, no errors
# (One fix during setup: ApiResponse in src/api.ts needed a
#  conditional-type form — T[K] extends (...args) => Promise<infer R> —
#  because plain ReturnType<T[K]> does not satisfy the function constraint.)
```

## 3. Build — PASS

```sh
bun run build
# buildInfo: BUILD_DATE=2026-12-21
# vite v7.3.8 building client environment for production...
# ✓ 84 modules transformed, built in 3.99s
# dist/index.html  0.76 kB
# dist/assets/chicago-sectional-excerpt-BB_xgEKn.jpg  958.35 kB
# dist/assets/index-DkCdlJtd.css  20.33 kB
# dist/assets/index-DMc-OKRj.js  591.27 kB (gzip 188.53 kB)
# Note: chunk-size warning (>500 kB minified) — single-bundle app, no
# code-splitting; acceptable for a static trainer, no action taken.
```

## 4. Question bank — PASS

```sh
bun -e 'import { QUESTIONS, FREE_QUESTIONS } from "./src/data/questions.ts"; ...'
# total: 400 {"Regulations":192,"Operations":88,"Airspace":80,"Weather":20,"Loading":20}
# free tier: 100
# unique ids: 400
# chart questions: 93
```

Counts match the spec exactly (192 / 88 / 80 / 20 / 20 = 400).

## 5. Serve dist/ locally and curl — PASS

```sh
cd dist && python3 -m http.server 8931
curl -s -o /dev/null -w "%{http_code} %{size_download}\n" http://127.0.0.1:8931/
# index: 200 764 bytes
curl .../assets/index-DMc-OKRj.js   # 200 591271 bytes
curl .../assets/index-DkCdlJtd.css  # 200 20330 bytes
curl .../assets/chicago-sectional-excerpt-BB_xgEKn.jpg  # 200 958353 bytes
# <title>Part 107 Drone Test Prep — Sectional Charts & Mock Exams</title>
# Baked freshness summary present in served JS (grep count: 1)
```

## 6. No server calls in the built bundle — PASS

```sh
grep -o "\./actions" dist/assets/*.js   # no matches
grep -c "actions" dist/assets/*.js      # 1 — the word inside question text
                                          # ("emergency actions"), not an API call
grep -o "part107-static[^\"]*" dist/assets/*.js  # part107-static-state-v1
```

The only `fetch(` occurrences in the bundle are library internals
(@tanstack/react-query method names, React DOM resource preloading) —
the app itself never calls `fetch`; `src/api.ts` uses only `localStorage`.

## Not tested here

- **Browser render / click-through** (no live-browser access in this
  environment): the app mounts on `#root` and the bundle loads, but
  interactive behaviour (practice session, mock, Pro toggle) was not
  exercised in a real browser. Worth a quick manual pass after deploy.
- **Cloudflare deploy**: not attempted — no Cloudflare token on this VM
  (see README.md).
