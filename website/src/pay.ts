// Browser client for the same-origin Mollie pay API (/api/pay/*).
// No Mollie key here — the worker holds it server-side.

const DEVICE_KEY = "uag-device-id";
const PAID_EMAIL_KEY = "uag-paid-email";

/** Stable per-device id, created once and kept in localStorage. */
export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const id = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `uag-device-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return `uag-device-${Date.now().toString(36)}`;
  }
}

export function getPaidEmail(): string | null {
  try { return localStorage.getItem(PAID_EMAIL_KEY); } catch { return null; }
}

export function setPaidEmail(email: string | null): void {
  try {
    if (email) localStorage.setItem(PAID_EMAIL_KEY, email);
    else localStorage.removeItem(PAID_EMAIL_KEY);
  } catch { /* storage blocked: keep in-memory only */ }
}

async function readErr(res: Response): Promise<string> {
  try {
    const body = await res.json() as { error?: string };
    return body.error ?? `request failed (${res.status})`;
  } catch {
    return `request failed (${res.status})`;
  }
}

/** Start a Mollie checkout. Returns the Mollie checkout URL to redirect to. */
export async function createCheckout(email: string, voucher?: string): Promise<string> {
  const res = await fetch("/api/pay/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, voucher: voucher || undefined }),
  });
  if (!res.ok) throw new Error(await readErr(res));
  const body = await res.json() as { checkoutUrl?: string };
  if (!body.checkoutUrl) throw new Error("payment_failed");
  return body.checkoutUrl;
}

/** After Mollie redirects back (?paid=1&payment=tr_…): confirm the payment. */
export async function verifyReturn(
  paymentId: string,
  deviceId: string,
): Promise<{ paid: boolean; email?: string; deviceLimit?: boolean }> {
  const res = await fetch(
    `/api/pay/verify?payment=${encodeURIComponent(paymentId)}&device=${encodeURIComponent(deviceId)}`,
  );
  if (!res.ok) throw new Error(await readErr(res));
  return res.json() as Promise<{ paid: boolean; email?: string; deviceLimit?: boolean }>;
}

/** Restore on another device: is this email paid? Registers this device. */
export async function checkPaid(
  email: string,
  deviceId: string,
): Promise<{ paid: boolean; devices?: number; deviceLimit?: boolean }> {
  const res = await fetch(
    `/api/pay/status?email=${encodeURIComponent(email)}&device=${encodeURIComponent(deviceId)}`,
  );
  if (!res.ok) throw new Error(await readErr(res));
  return res.json() as Promise<{ paid: boolean; devices?: number; deviceLimit?: boolean }>;
}

/** Remove this device from the paid record, freeing a device slot. */
export async function removeDevice(email: string, deviceId: string): Promise<number> {
  const res = await fetch("/api/pay/device/remove", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, deviceId }),
  });
  if (!res.ok) throw new Error(await readErr(res));
  const body = await res.json() as { devices?: number };
  return body.devices ?? 0;
}
