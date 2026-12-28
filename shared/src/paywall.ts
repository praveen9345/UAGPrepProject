// One entitlement per app, shared across iOS / Android / web via RevenueCat.
// The Space preview unlock is a local flag only — real payment is StoreKit /
// Play Billing / web checkout in the native + web builds. Never invent a
// purchase: if RevenueCat reports no entitlement, the user is on the free tier.

export interface Entitlement {
  /** RevenueCat entitlement id — one per app. */
  id: string;
  /** True only when RevenueCat confirms an active entitlement for this user. */
  active: boolean;
}

export interface FreeTier {
  freeQuestionCount: number;
  freeMockCount: number;
}

export const PART107_ENTITLEMENT = "uagprep_lifetime" as const;
export const GERMAN_ENTITLEMENT = "lifetime" as const;

// Audit 2026-12-21: free tiers rebalanced to the research recommendation.
// Part 107: 100 free questions + 1 free full 60Q mock. German: all questions
// free (the learner's 310) + 1 free mock per day.
export const PART107_FREE: FreeTier = { freeQuestionCount: 100, freeMockCount: 1 };
export const GERMAN_FREE: FreeTier = { freeQuestionCount: 460, freeMockCount: 1 };

/** Can this user start a question? Free tier = first N questions of the bank. */
export function canAccessQuestion(ent: Entitlement, free: FreeTier, questionIndex: number): boolean {
  return ent.active || questionIndex < free.freeQuestionCount;
}

/** Can this user start a timed mock? Part 107 allows 1 free mock in total;
 * German allows 1 free mock per day (pass mocksUsedToday for the German app). */
export function canStartMock(ent: Entitlement, free: FreeTier, mocksUsed: number): boolean {
  return ent.active || mocksUsed < free.freeMockCount;
}

// Prices — decision 2026-12-28 (Nisha approved): $14.99 launch until
// 23 Mar 2027, then $19.99 full, one-time. Earlier audits had $29.99 /
// $39.99, then $19.99 / $24.99 — both superseded. Change only with a
// pricing decision recorded in the app's ASO.md — never silently.
export const PART107_PRICE = { launchUsd: 14.99, fullUsd: 19.99, kind: "one-time" } as const;
/** Last day of the $14.99 launch price; $19.99 applies from 24 Mar 2027. */
export const PART107_LAUNCH_END = "2027-03-23" as const;
export const GERMAN_PRICE = { launchEur: 4.99, fullEur: 6.99, kind: "one-time" } as const;

/** Launch voucher: $5 off the $19.99 full price, so $14.99 — the same as
 * the launch price, and it keeps $14.99 after the launch ends. The code
 * is a plain launch code, not a store promo code: App Store / Play promo
 * codes (up to 100 per version) are generated in App Store Connect / Play
 * Console and redeemed in the store app, not here. A voucher NEVER
 * unlocks Pro by itself — it only changes the price shown.
 * Payment status (Dec 28, 2026): the RevenueCat code is implemented
 * (shared/src/native/purchases.ts + Paywall.tsx), entitlement/product
 * "uagprep_lifetime" pending creation in the existing BuergerPass
 * RevenueCat project + the App Store Connect IAP. Purchase is NOT live
 * until the product exists, the offering is set, and a sandbox purchase
 * is verified in TestFlight. No Stripe: purchase only via App Store /
 * Google Play in-app purchase; the website is a preview that takes no
 * payment. */
export const PART107_VOUCHER_CODE = "FLY5" as const;
export const PART107_VOUCHER_DISCOUNT_USD = 5 as const;

/** Check a voucher code (case-insensitive, surrounding spaces ignored).
 * Returns the price the learner would pay, or null when the code is wrong. */
export function applyVoucherCode(code: string): { ok: true; priceUsd: number } | { ok: false; priceUsd: null } {
  const clean = code.trim().toUpperCase();
  if (clean && clean === PART107_VOUCHER_CODE) {
    const priceUsd = Math.round((PART107_PRICE.fullUsd - PART107_VOUCHER_DISCOUNT_USD) * 100) / 100;
    return { ok: true, priceUsd };
  }
  return { ok: false, priceUsd: null };
}
