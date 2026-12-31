// KV helpers for paid records, payment lookups, devices and rate limits.
// Works over an injected KV-like interface (Cloudflare KVNamespace shape),
// so Node tests can pass an in-memory stub — no KV import here.
import { CONFIG } from "./config";

export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Device { id: string; addedAt: string }
export interface PaidRecord {
  paymentId: string;
  paidAt: string;
  amount: string;
  currency: string;
  devices: Device[];
}
export interface PaymentLookup { email: string; product: string }

export const MAX_DEVICES = 5;
export const RATE_LIMIT_MAX = 10; // payment creates per IP per hour
const RATE_LIMIT_TTL_SEC = 3600;

export const paidKey = (email: string) => `paid:uag:${email}`;
export const payKey = (paymentId: string) => `pay:${paymentId}`;
const rateKey = (ip: string) => `rl:${ip}`;

export async function getPaidRecord(kv: KVLike, email: string): Promise<PaidRecord | null> {
  const raw = await kv.get(paidKey(email));
  if (!raw) return null;
  try {
    const rec = JSON.parse(raw) as PaidRecord;
    if (!rec || typeof rec.paymentId !== "string" || !Array.isArray(rec.devices)) return null;
    return rec;
  } catch {
    return null;
  }
}

export async function putPaidRecord(kv: KVLike, email: string, rec: PaidRecord): Promise<void> {
  await kv.put(paidKey(email), JSON.stringify(rec));
}

export async function getPaymentLookup(kv: KVLike, paymentId: string): Promise<PaymentLookup | null> {
  const raw = await kv.get(payKey(paymentId));
  if (!raw) return null;
  try {
    const rec = JSON.parse(raw) as PaymentLookup;
    if (!rec || typeof rec.email !== "string") return null;
    return rec;
  } catch {
    return null;
  }
}

export async function putPaymentLookup(kv: KVLike, paymentId: string, email: string): Promise<void> {
  await kv.put(payKey(paymentId), JSON.stringify({ email, product: CONFIG.product } satisfies PaymentLookup));
}

/** Create the paid record (or refresh it) for a confirmed payment. */
export async function markPaid(
  kv: KVLike,
  email: string,
  payment: { id: string; amount?: { value: string; currency: string } },
): Promise<PaidRecord> {
  const existing = await getPaidRecord(kv, email);
  const rec: PaidRecord = existing ?? {
    paymentId: payment.id,
    paidAt: new Date().toISOString(),
    amount: payment.amount?.value ?? "",
    currency: payment.amount?.currency ?? CONFIG.currency,
    devices: [],
  };
  rec.paymentId = payment.id;
  await putPaidRecord(kv, email, rec);
  await putPaymentLookup(kv, payment.id, email);
  return rec;
}

export type RegisterResult =
  | { ok: true; record: PaidRecord }
  | { ok: false; error: "device_limit"; devices: Device[] };

/** Register a device on a paid record (max 5). Re-registering is a no-op. */
export async function registerDevice(
  kv: KVLike,
  email: string,
  deviceId: string,
): Promise<RegisterResult> {
  const rec = await getPaidRecord(kv, email);
  if (!rec) return { ok: false, error: "device_limit", devices: [] };
  if (rec.devices.some((d) => d.id === deviceId)) return { ok: true, record: rec };
  if (rec.devices.length >= MAX_DEVICES) {
    return { ok: false, error: "device_limit", devices: rec.devices };
  }
  rec.devices.push({ id: deviceId, addedAt: new Date().toISOString() });
  await putPaidRecord(kv, email, rec);
  return { ok: true, record: rec };
}

/** Remove a paid record and its payment lookup (refund auto-revoke). */
export async function revokePaid(kv: KVLike, email: string, paymentId: string): Promise<void> {
  await kv.delete(paidKey(email));
  await kv.delete(payKey(paymentId));
}

/** Remove one device; returns the remaining device count (-1 if no record). */
export async function removeDevice(kv: KVLike, email: string, deviceId: string): Promise<number> {
  const rec = await getPaidRecord(kv, email);
  if (!rec) return -1;
  rec.devices = rec.devices.filter((d) => d.id !== deviceId);
  await putPaidRecord(kv, email, rec);
  return rec.devices.length;
}

/**
 * Rate limit: at most RATE_LIMIT_MAX creates per IP per hour.
 * Returns true when the call is allowed (and counts it).
 */
export async function checkRateLimit(kv: KVLike, ip: string): Promise<boolean> {
  const raw = await kv.get(rateKey(ip));
  const count = raw ? Number(JSON.parse(raw).count ?? 0) || 0 : 0;
  if (count >= RATE_LIMIT_MAX) return false;
  await kv.put(rateKey(ip), JSON.stringify({ count: count + 1 }), { expirationTtl: RATE_LIMIT_TTL_SEC });
  return true;
}
