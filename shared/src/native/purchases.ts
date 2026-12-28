// RevenueCat (StoreKit / Play Billing) wrapper — iOS AND Android.
// One implementation covers both platforms: react-native-purchases works
// on iOS (StoreKit) and Android (Google Play Billing); only the API key
// differs (EXPO_PUBLIC_REVENUECAT_IOS_KEY / _ANDROID_KEY, set as EAS
// secrets at build time — never committed, never invented here).
//
// UAGPrep lives in the SAME RevenueCat account (app.desk@ik.me) and the
// SAME existing BuergerPass RevenueCat project — do NOT create a new
// account or project. UAGPrep is another app inside that project, with
// its own entitlement and product, both id "uagprep_lifetime" (separate
// from BuergerPass "buergerpass_lifetime" / "lifetime"). Because it is
// the same project, the SAME iOS public API key applies — no key value
// is written anywhere in this repo; the key is set as the GitHub secret
// EXPO_PUBLIC_REVENUECAT_IOS_KEY at build time.
// - No key = purchases disabled, preview unlock only.
// - react-native-purchases is loaded lazily (require) so the app also
//   runs without it (e.g. web / test builds).
// - NEVER invent a purchase: entitlement is active only when RevenueCat
//   says so.
// - NO Stripe: purchase is only via App Store / Google Play in-app
//   purchase. The website is a preview that takes no payment.
// - UAGPrep has never been sold before, so there is no paid-download
//   grandfathering (no detectPaidDownloadUnlock).
// - v1.1 Build 6 lesson (BuergerPass): purchase/restore must NEVER fail
//   silently. purchasePackage returns { ok, error } with plain-language
//   errors and surfaces store errors instead of returning false.
// - v1.0.1: no dynamic `import("react-native")` — Metro/Hermes can
//   mishandle dynamic imports of the framework package; use a static
//   Platform import.
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

export interface PurchaseState {
  configured: boolean;
  entitled: boolean;
  /** Local preview unlock (test builds / Spaces parity). NOT a real purchase. */
  previewUnlocked: boolean;
}

export interface LifetimeOffering {
  /** react-native-purchases package object (opaque to callers). */
  pkg: any;
  /** Store product id, e.g. "uagprep_lifetime". */
  productId: string;
  /** Localised store price, e.g. "$14.99" — read from the store, never hardcoded. */
  priceString: string;
}

/** AsyncStorage key for a voucher / discount code the user typed in. */
export const VOUCHER_STORAGE_KEY = "app-desk:voucher-code";

let configured = false;
let configurePromise: Promise<boolean> | null = null;

function getPurchases(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-purchases").default;
  } catch {
    return null;
  }
}

function apiKeyForPlatform(): string | undefined {
  return Platform.OS === "ios"
    ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
    : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
}

/**
 * Configure RevenueCat once, on app start. Safe to call repeatedly and
 * safe to call when no key is set (returns false, purchases stay off).
 * iOS uses the iOS key, Android the Android key.
 */
export function configurePurchases(): Promise<boolean> {
  if (configured) return Promise.resolve(true);
  if (configurePromise) return configurePromise;
  configurePromise = (async () => {
    try {
      const Purchases = getPurchases();
      const key = apiKeyForPlatform();
      if (!Purchases || !key) return false;
      await Purchases.configure({ apiKey: key });
      configured = true;
      return true;
    } catch {
      return false;
    }
  })();
  return configurePromise;
}

export async function checkEntitlement(entitlementId: string): Promise<PurchaseState> {
  const fallback: PurchaseState = { configured: false, entitled: false, previewUnlocked: false };
  try {
    const ok = await configurePurchases();
    if (!ok) return fallback;
    const Purchases = getPurchases();
    const info = await Purchases.getCustomerInfo();
    const active = !!info.entitlements.active[entitlementId];
    return { configured: true, entitled: active, previewUnlocked: false };
  } catch {
    return fallback;
  }
}

/**
 * The lifetime package from the current RevenueCat offering, with its
 * real store price. Prefers a package whose product id mentions
 * "lifetime", otherwise the first available package. Returns null when
 * purchases are not configured or no offering/package exists yet —
 * the caller must then hide the Buy button, not show a made-up price.
 */
export async function getLifetimeOffering(entitlementId: string): Promise<LifetimeOffering | null> {
  try {
    const ok = await configurePurchases();
    if (!ok) return null;
    const Purchases = getPurchases();
    const offerings = await Purchases.getOfferings();
    const packages: any[] = offerings.current?.availablePackages ?? [];
    if (!packages.length) return null;
    const pkg =
      packages.find((p) => String(p.product?.identifier ?? "").toLowerCase().includes("lifetime")) ??
      packages[0];
    const product = pkg.product ?? {};
    return {
      pkg,
      productId: String(product.identifier ?? ""),
      priceString: String(product.priceString ?? ""),
    };
  } catch {
    return null;
  }
}

export async function purchasePackage(entitlementId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const Purchases = getPurchases();
    if (!Purchases) return { ok: false, error: "Purchase is not set up in this version yet." };
    const offering = await getLifetimeOffering(entitlementId);
    if (!offering) return { ok: false, error: "No product found in the store yet — the in-app purchase is still waiting for App Store review. Please try again later." };
    const { customerInfo } = await Purchases.purchasePackage(offering.pkg);
    const entitled = !!customerInfo.entitlements.active[entitlementId];
    return entitled
      ? { ok: true }
      : { ok: false, error: "The store did not confirm the purchase. No money was taken — please try again." };
  } catch (e: any) {
    // User cancelled the store sheet: not an error, just no purchase.
    if (e?.userCancelled) return { ok: false };
    const msg = String(e?.message ?? e ?? "");
    return { ok: false, error: msg ? `Purchase failed: ${msg}` : "Purchase failed. No money was taken — please try again." };
  }
}

/** Re-check the store for a past purchase (e.g. new phone, reinstall). */
export async function restorePurchases(entitlementId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const ok = await configurePurchases();
    if (!ok) return { ok: false, error: "Purchase is not set up in this version yet." };
    const Purchases = getPurchases();
    const info = await Purchases.restorePurchases();
    const entitled = !!info.entitlements.active[entitlementId];
    return entitled
      ? { ok: true }
      : { ok: false, error: "No past purchase was found for this account." };
  } catch (e: any) {
    const msg = String(e?.message ?? e ?? "");
    return { ok: false, error: msg ? `Restore failed: ${msg}` : "Restore failed — please try again." };
  }
}

// ---------------------------------------------------------------------------
// Voucher / discount codes
// ---------------------------------------------------------------------------
// App Store promo codes and Google Play promo codes are redeemed IN THE
// STORE app (App Store / Play Store), not inside this app — there is no
// in-app validation for them and none is invented here. This field only
// stores a code the user typed in, on their own device, so support /
// marketing can see it and the user can paste it when redeeming it in
// the store. A stored code alone NEVER unlocks anything.
// (The FLY5 launch code — $5 off the $19.99 full price, so $14.99 — is
// a display-only price code handled by applyVoucherCode in paywall.ts;
// it also never unlocks anything by itself.)
/** Save a voucher / discount code locally (trimmed, upper-cased). */
export async function saveVoucherCode(code: string): Promise<string> {
  const clean = code.trim().toUpperCase();
  if (clean) await AsyncStorage.setItem(VOUCHER_STORAGE_KEY, clean);
  return clean;
}

export async function getVoucherCode(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(VOUCHER_STORAGE_KEY);
  } catch {
    return null;
  }
}

export async function clearVoucherCode(): Promise<void> {
  try {
    await AsyncStorage.removeItem(VOUCHER_STORAGE_KEY);
  } catch {
    // Storage failure must never block the app.
  }
}
