# UAGPrep App Store submission — v1.0.3 (build 4) — prepared 31 Dec 2026

App: UAGPrep, Apple ID 6853322812, bundle com.appdesk.part107
Version: 1.0.3, iOS build 4, Android versionCode 4
Previous live version: 1.0.2 (build 3) — approved and live 31 Dec 2026 ~02:34 CET
IAP: uagprep_lifetime — already Approved, do NOT resubmit. Price unchanged: $14.99 launch until 23 Mar 2027, then $19.99. Automatic release after approval.

## Build 4 — verified (do not rebuild)
- Source commit 24e715609c39f71a9318d7c97b6a7d25e854e7f5 (one combined commit, 5 files)
- GitHub iOS run 52463710206 SUCCESS, artifact UAGPrep-iOS-Signed-IPA 22,939,654 bytes
- TestFlight deploy run 52468924999 SUCCESS — build 4 uploaded to TestFlight
- Local IPA verified: ~/workspace/uagprep-video/UAGPrep-1.0.3-build4.ipa, 23,134,727 bytes — Info.plist: version 1.0.3, build 4, bundle com.appdesk.part107, MinimumOSVersion 16.4, SDK iphoneos26.5
- Android run 52463710171 SUCCESS, artifact 24,708,404 bytes
- Website tests 102 passed, 0 failed (re-run 31 Dec 2026, same result)

## What's in 1.0.3 (vs 1.0.2)
- Bottom tab bar fix: the tab bar no longer overlaps the iPhone home indicator / Android gesture bar; labels no longer clip ("Mock Exam" etc.). Same in-flow safe-area pattern already shipping in BuergerPass v1.2.
- Colour/contrast fixes in the app (WCAG AA): invisible dark-on-amber notice text, pricing card, accent/dim tokens.
- Size/performance: question bank lazy-loaded per language, chart images compressed, R8 shrink on Android.
- No price, IAP, privacy, or availability change.

## What's New (EN-US — copy verbatim)
Fixed the bottom tab bar overlapping the home indicator on iPhone and the gesture bar on Android — all tab labels are now fully visible. Also improved text contrast and app size/performance.

## What's New (ES)
Se corrigió la barra inferior de pestañas, que se superponía al indicador de inicio en iPhone y a la barra de gestos en Android: ahora todas las etiquetas son visibles. También se mejoraron el contraste del texto y el rendimiento.

## What's New (DE)
Die untere Tab-Leiste überlappte den Home-Indikator auf dem iPhone und die Gestenleiste auf Android — jetzt sind alle Tab-Beschriftungen vollständig sichtbar. Außerdem wurden Textkontrast und Leistung verbessert.

## Browser submission steps (parent agent — subagent cannot use live browser)
1. Sign in to App Store Connect as owner praveen93459345@gmail.com (NOT sandbox tester app.desk-test@ik.me).
2. UAGPrep > create version 1.0.3, select build 4 (must show VALID / APP_STORE_ELIGIBLE).
3. Export compliance: "None of the algorithms mentioned above" (usesNonExemptEncryption=false, same as 1.0.2).
4. What's New EN (above); description, screenshots, IAP, pricing, availability unchanged (174 territories, China excluded).
5. Upload preview video to this 1.0.3 version: ~/workspace/uagprep-video/uagprep-preview-30s.mp4 — 886x1920, 28.9s, H.264, 30fps, 1.17 MB (Apple accepted size; verified 31 Dec 2026). Allow up to 24h processing.
6. Automatic release ON, submit, record submission ID, verify Waiting for Review.
7. Set/keep a 6-hourly review watch; on approval verify public listing before calling live.

## Not in this build
- Mollie website provider info (commit e1000ea, 30 Dec 2026) is website-only, not in build 4.
- Sandbox Buy/Restore still NOT verified — payment unverified until a completed sandbox/real purchase + Restore (Nisha tests the purchase herself in the store for 1.0.2; Sauce Labs sandbox test for BuergerPass is planned separately today).
