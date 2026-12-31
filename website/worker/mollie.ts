// Dependency-free Mollie API wrapper (plain fetch, Bearer key, JSON).
// No SDK, no Node APIs — runs in a Cloudflare Worker (_worker.js).
import { CONFIG } from "./config";

export interface MollieAmount { value: string; currency: string }
export interface MolliePayment {
  id: string;
  status: string;
  amount?: MollieAmount;
  // Mollie keeps status "paid" after a refund: amountRefunded is the only
  // signal (amountRemaining drops to "0.00" on a full refund).
  amountRefunded?: string;
  amountRemaining?: string;
  description?: string;
  metadata?: Record<string, unknown>;
  _links?: { checkout?: { href: string } };
}

export class MollieError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call(key: string, path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(`${CONFIG.mollieBase}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = (body as { detail?: string; title?: string }).detail
      ?? (body as { title?: string }).title
      ?? `Mollie request failed (${res.status})`;
    throw new MollieError(res.status, detail);
  }
  return body;
}

export async function createPayment(
  key: string,
  opts: {
    amount: string; currency: string; description: string;
    redirectUrl: string; webhookUrl: string;
    metadata: Record<string, unknown>; locale: string;
  },
): Promise<MolliePayment> {
  const body = await call(key, "/payments", {
    method: "POST",
    body: JSON.stringify({
      amount: { value: opts.amount, currency: opts.currency },
      description: opts.description,
      redirectUrl: opts.redirectUrl,
      webhookUrl: opts.webhookUrl,
      metadata: opts.metadata,
      locale: opts.locale,
    }),
  });
  return body as MolliePayment;
}

export async function getPayment(key: string, id: string): Promise<MolliePayment> {
  const body = await call(key, `/payments/${encodeURIComponent(id)}`);
  return body as MolliePayment;
}

// Update an open payment (Mollie PATCH /v2/payments/{id}).
// Used to set the final redirectUrl once the payment id is known:
// the id is only assigned by Mollie at creation, so the redirect URL
// containing `?paid=1&payment={id}` cannot be set in the create call —
// Mollie does NOT substitute a {id} placeholder (proven live Dec 31,
// 2026: the redirect came back with a literal "{id}" and the site
// wrongly showed "Payment failed" for a payment that had succeeded).
export async function updatePayment(
  key: string,
  id: string,
  patch: { redirectUrl?: string; webhookUrl?: string; description?: string; metadata?: Record<string, unknown> },
): Promise<MolliePayment> {
  const body = await call(key, `/payments/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
  return body as MolliePayment;
}

export async function createRefund(
  key: string,
  id: string,
  amount?: { value: string; currency: string },
): Promise<unknown> {
  return call(key, `/payments/${encodeURIComponent(id)}/refunds`, {
    method: "POST",
    body: JSON.stringify(amount ? { amount } : {}),
  });
}
