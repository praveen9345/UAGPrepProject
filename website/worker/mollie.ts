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
