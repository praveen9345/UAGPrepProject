// Email validation + amount maths for the Mollie pay flow.
// Pure functions, no I/O — unit-tested in tests/run.mjs.
import { CONFIG } from "./config";

const MAX_EMAIL_LEN = 254;
const MAX_LOCAL_LEN = 64;

// Robust-enough email check: one @, non-empty local + domain parts, a dot
// in the domain with at least 2 chars after it, no whitespace anywhere.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Lowercase + trim; returns null when the address is not a valid email. */
export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const email = input.trim().toLowerCase();
  if (email.length === 0 || email.length > MAX_EMAIL_LEN) return null;
  const at = email.indexOf("@");
  if (at <= 0 || at > MAX_LOCAL_LEN) return null;
  if (!EMAIL_RE.test(email)) return null;
  return email;
}

/** UTC date string (YYYY-MM-DD) for a Date, so the launch boundary is timezone-proof. */
export function utcDateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** True while the launch price applies — launchEnd itself is still launch price. */
export function isLaunchPrice(now: Date): boolean {
  return utcDateString(now) <= CONFIG.launchEnd;
}

/** Format a number as a Mollie amount string with exactly 2 decimals. */
export function formatAmount(n: number): string {
  return n.toFixed(2);
}

function toCents(s: string): number {
  return Math.round(Number(s) * 100);
}

/**
 * Amount to charge (2-decimal string).
 * Launch price until launchEnd inclusive, regular price after that.
 * Voucher FLY5 (case-insensitive, trimmed) takes $5 off the REGULAR price
 * only: launch $14.99 + FLY5 stays $14.99; regular $19.99 + FLY5 is $14.99.
 * Any other voucher code is ignored.
 */
export function computeAmount(now: Date, voucher?: unknown): string {
  if (isLaunchPrice(now)) return CONFIG.priceLaunch;
  const code = typeof voucher === "string" ? voucher.trim().toUpperCase() : "";
  if (code === CONFIG.voucherCode) {
    return formatAmount((toCents(CONFIG.priceRegular) - toCents(CONFIG.voucherAmount)) / 100);
  }
  return CONFIG.priceRegular;
}

/** Mollie locale from an Accept-Language header (en_US default). */
export function localeFromAcceptLanguage(header: string | null): string {
  const lang = (header ?? "").trim().toLowerCase();
  if (lang.startsWith("es")) return "es_ES";
  if (lang.startsWith("de")) return "de_DE";
  return "en_US";
}
