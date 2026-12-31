// Cloudflare Pages Advanced Mode worker (_worker.js) for Mollie payments.
// Same-origin API under /api/pay/* — no CORS headers, no CORS needed.
// Never unlock on redirect alone: only on a Mollie-confirmed `paid` status
// (webhook fetch-to-confirm, or the verify endpoint). The Mollie API key
// comes only from env.MOLLIE_API_KEY and is never exposed to the browser.
import { CONFIG } from "./config";
import { createPayment, getPayment, updatePayment, MollieError, type MollieAmount } from "./mollie";
import {
  checkRateLimit, getPaidRecord, markPaid, registerDevice, removeDevice, revokePaid,
  type KVLike,
} from "./store";
import { computeAmount, localeFromAcceptLanguage, normalizeEmail } from "./validate";

export interface Env {
  MOLLIE_API_KEY?: string;
  PAID: KVLike;
  // Platform-provided static-asset binding (Pages Advanced Mode).
  // Optional in the type so unit tests can pass an env without it.
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Reject cross-origin POSTs; allow no-Origin (server/curl) calls. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

/** Mollie keeps status "paid" after a refund, so a FULL refund is detected
 * via the refunded amount (a partial refund keeps access). Never trust the
 * posted webhook body for this — only the API-fetched payment. */
function isFullyRefunded(p: { status: string; amount?: MollieAmount; amountRefunded?: string; amountRemaining?: string }): boolean {
  if (p.status !== "paid") return false;
  if (p.amountRefunded !== undefined) {
    const refunded = Number(p.amountRefunded);
    const amount = Number(p.amount?.value ?? 0);
    return refunded > 0 && amount > 0 && refunded >= amount;
  }
  return p.amountRemaining === "0.00";
}

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return request.headers.get("cf-connecting-ip") ?? "unknown";
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // Static assets and SPA pages: let Pages serve them. In Advanced Mode
    // this worker handles EVERY request; without this fallback the whole
    // site 404s (learned live on BuergerPass Dec 31, 2026 — and the live
    // UAGPrep site was down from its first worker deploy until this fix).
    if (!path.startsWith("/api/pay/")) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return json(404, { error: "not_found" });
    }
    if (request.method === "POST" && !sameOrigin(request)) return json(403, { error: "forbidden" });
    if (!env.PAID) return json(503, { error: "payment_unavailable" });

    // POST /api/pay/create {email, voucher?} -> {checkoutUrl}
    if (path === "/api/pay/create" && request.method === "POST") {
      const body = await readJson(request);
      const email = normalizeEmail(body.email);
      if (!email) return json(400, { error: "invalid_email" });
      if (!(await checkRateLimit(env.PAID, clientIp(request)))) {
        return json(429, { error: "rate_limited" });
      }
      const key = env.MOLLIE_API_KEY;
      if (!key) return json(503, { error: "payment_unavailable" });
      const amount = computeAmount(new Date(), body.voucher);
      const origin = url.origin;
      let payment;
      try {
        // The payment id is assigned by Mollie at creation, so the redirect
        // URL containing `?paid=1&payment=${id}` cannot be set in the
        // create call: create with the plain return URL, then PATCH the
        // final one (same pattern as the BuergerPass worker).
        payment = await createPayment(key, {
          amount,
          currency: CONFIG.currency,
          description: CONFIG.description,
          redirectUrl: `${origin}/?paid=1`,
          webhookUrl: `${origin}/api/pay/webhook`,
          metadata: { email, product: CONFIG.product },
          locale: localeFromAcceptLanguage(request.headers.get("Accept-Language")),
        });
      } catch {
        return json(502, { error: "payment_failed" });
      }
      const checkoutUrl = payment._links?.checkout?.href;
      if (!checkoutUrl) return json(502, { error: "payment_failed" });
      try {
        await updatePayment(key, payment.id, { redirectUrl: `${origin}/?paid=1&payment=${payment.id}` });
      } catch {
        // Non-fatal: the browser also stores the payment id in
        // sessionStorage as fallback for the return-page check.
      }
      return json(200, { checkoutUrl });
    }

    // POST /api/pay/webhook (form body id=tr_…) — fetch-to-confirm, never
    // trust the posted body for status. 200 always, except 503 when the
    // Mollie fetch itself failed (so Mollie retries).
    if (path === "/api/pay/webhook" && request.method === "POST") {
      const key = env.MOLLIE_API_KEY;
      if (!key) return json(503, { error: "payment_unavailable" });
      let id = "";
      try {
        const form = await request.formData();
        id = String(form.get("id") ?? "");
      } catch {
        const text = await request.text().catch(() => "");
        id = new URLSearchParams(text).get("id") ?? "";
      }
      if (!id) return json(200, { ok: true });
      let payment;
      try {
        payment = await getPayment(key, id);
      } catch (e) {
        if (e instanceof MollieError && e.status === 404) return json(200, { ok: true });
        return json(503, { error: "payment_lookup_failed" });
      }
      const email = normalizeEmail(payment.metadata?.email);
      if (isFullyRefunded(payment)) {
        if (email) await revokePaid(env.PAID, email, payment.id);
      } else if (payment.status === "paid") {
        if (email) await markPaid(env.PAID, email, payment);
      }
      return json(200, { ok: true });
    }

    // GET /api/pay/verify?payment=tr_…&device=… -> {paid, email?}
    if (path === "/api/pay/verify" && request.method === "GET") {
      const key = env.MOLLIE_API_KEY;
      if (!key) return json(503, { error: "payment_unavailable" });
      const paymentId = url.searchParams.get("payment") ?? "";
      if (!paymentId) return json(200, { paid: false });
      let payment;
      try {
        payment = await getPayment(key, paymentId);
      } catch {
        return json(502, { paid: false, error: "payment_lookup_failed" });
      }
      if (payment.status !== "paid") return json(200, { paid: false });
      const email = normalizeEmail(payment.metadata?.email);
      if (isFullyRefunded(payment)) {
        if (email) await revokePaid(env.PAID, email, payment.id);
        return json(200, { paid: false });
      }
      if (!email) return json(200, { paid: false });
      await markPaid(env.PAID, email, payment);
      const device = url.searchParams.get("device");
      if (device) {
        const reg = await registerDevice(env.PAID, email, device);
        if (!reg.ok) return json(200, { paid: true, email, deviceLimit: true });
      }
      return json(200, { paid: true, email });
    }

    // GET /api/pay/status?email=…&device=… -> {paid, devices?}
    if (path === "/api/pay/status" && request.method === "GET") {
      const email = normalizeEmail(url.searchParams.get("email"));
      if (!email) return json(200, { paid: false });
      const rec = await getPaidRecord(env.PAID, email);
      if (!rec) return json(200, { paid: false });
      // Re-validate against Mollie: a full refund must revoke access even
      // when the refund webhook was missed. Fails open on Mollie errors so
      // a paying user is never locked out by a transient failure.
      const key = env.MOLLIE_API_KEY;
      if (key) {
        try {
          const payment = await getPayment(key, rec.paymentId);
          if (isFullyRefunded(payment)) {
            await revokePaid(env.PAID, email, rec.paymentId);
            return json(200, { paid: false });
          }
        } catch {
          // Mollie down — keep the stored record.
        }
      }
      const device = url.searchParams.get("device");
      if (device) {
        const reg = await registerDevice(env.PAID, email, device);
        if (!reg.ok) {
          return json(200, { paid: true, devices: reg.devices.length, deviceLimit: true });
        }
        return json(200, { paid: true, devices: reg.record.devices.length });
      }
      return json(200, { paid: true, devices: rec.devices.length });
    }

    // POST /api/pay/device/remove {email, deviceId} -> {ok, devices}
    if (path === "/api/pay/device/remove" && request.method === "POST") {
      const body = await readJson(request);
      const email = normalizeEmail(body.email);
      const deviceId = typeof body.deviceId === "string" ? body.deviceId : "";
      if (!email || !deviceId) return json(400, { error: "invalid_request" });
      const remaining = await removeDevice(env.PAID, email, deviceId);
      if (remaining < 0) return json(200, { ok: false, devices: 0 });
      return json(200, { ok: true, devices: remaining });
    }

    return json(404, { error: "not_found" });
  },
};
