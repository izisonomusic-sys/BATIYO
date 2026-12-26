import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-webhook-signature, x-webhook-timestamp, x-webhook-event",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" }
});
const encoder = new TextEncoder();

function equal(a: string, b: string): boolean {
  const aa = encoder.encode(a), bb = encoder.encode(b);
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}
async function sign(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
  return Array.from(bytes).map(x => x.toString(16).padStart(2, "0")).join("");
}
function apiBase(apiKey: string): string {
  if (apiKey.startsWith("sk_test_")) return "https://sandbox-api.saspay.me/api/v1";
  if (apiKey.startsWith("sk_live_")) return "https://api.saspay.me/api/v1";
  return "";
}
function addMonths(date: Date, months: number): Date {
  const d = new Date(date), day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
}
function extractSubscriptionId(description: unknown): string {
  const match = String(description || "").match(/BATIYO-SUB:([0-9a-f-]{36})/i);
  return match ? match[1] : "";
}
function isValidMoney(payment: any, expectedAmount: number): boolean {
  return String(payment?.currency || "").toUpperCase() === "XOF" &&
    Number.isFinite(Number(payment?.requested_amount)) &&
    Number(payment.requested_amount) === Number(expectedAmount);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method === "GET" || req.method === "HEAD") {
    return req.method === "HEAD"
      ? new Response(null, { status: 200, headers: cors })
      : json({ success: true, status: "ok", service: "batiyo-saspay-webhook" });
  }
  if (req.method !== "POST") return json({ success: false, error: "method_not_allowed" }, 405);

  const rawBody = await req.text();
  let preliminary: any = null;
  try { preliminary = JSON.parse(rawBody || "{}"); } catch { /* handled after signature validation */ }
  const eventHint = String(preliminary?.event || req.headers.get("X-Webhook-Event") || "");
  // SasPay utilise webhook.test pour valider l'URL depuis le tableau de bord.
  // Cet événement de test ne touche jamais aux abonnements.
  if (eventHint === "webhook.test") {
    return json({ success: true, received: true, verification: true, processing: false });
  }

  const webhookSecret = Deno.env.get("SASPAY_WEBHOOK_SECRET") || "";
  const apiKey = Deno.env.get("SASPAY_SECRET_KEY") || "";
  const base = apiBase(apiKey);
  if (!webhookSecret || !base) {
    return json({ success: false, error: "saspay_webhook_not_configured" }, 503);
  }

  const signature = req.headers.get("X-Webhook-Signature") || "";
  const timestamp = req.headers.get("X-Webhook-Timestamp") || "";
  const timestampNumber = Number(timestamp);
  if (!/^\d+$/.test(timestamp) || !Number.isFinite(timestampNumber) ||
      Math.abs(Math.floor(Date.now() / 1000) - timestampNumber) > 300) {
    return json({ success: false, error: "invalid_or_expired_timestamp" }, 401);
  }
  const expected = await sign(webhookSecret, timestamp + "." + rawBody);
  if (!signature || !equal(signature.toLowerCase(), expected)) {
    return json({ success: false, error: "invalid_signature" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceKey) return json({ success: false, error: "server_not_configured" }, 503);

  try {
    const payload = JSON.parse(rawBody || "{}");
    const event = String(payload?.event || req.headers.get("X-Webhook-Event") || "");
    const data = payload?.data || {};
    if (!["transaction.success", "transaction.failed", "transaction.cancelled"].includes(event)) {
      return json({ success: true, received: true, ignored: true, event });
    }

    const paymentId = String(data.id || "").trim();
    if (!paymentId) return json({ success: false, error: "transaction_id_missing" }, 400);

    // Toujours re-vérifier la transaction côté SasPay avant de changer l'accès Pro.
    const verifyResponse = await fetch(base + "/payments/" + encodeURIComponent(paymentId) + "/verify/", {
      headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
    const verifyPayload = await verifyResponse.json().catch(() => ({}));
    if (!verifyResponse.ok || verifyPayload?.success === false) {
      console.error("SasPay transaction verification unavailable", verifyResponse.status);
      return json({ success: false, error: "transaction_verification_unavailable" }, 503);
    }
    const verified = verifyPayload?.data || verifyPayload;
    const verifiedStatus = String(verified?.status || "").toUpperCase();
    const subscriptionId = extractSubscriptionId(verified?.description || data?.description);

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    let sub: any = null;
    if (subscriptionId) {
      const { data: found, error } = await admin.from("business_subscriptions")
        .select("id,status,amount_fcfa,billing_period_months,metadata")
        .eq("id", subscriptionId).eq("provider", "saspay").maybeSingle();
      if (error) throw error;
      sub = found;
    }
    if (!sub) {
      const { data: found, error } = await admin.from("business_subscriptions")
        .select("id,status,amount_fcfa,billing_period_months,metadata")
        .eq("provider", "saspay").eq("provider_reference", paymentId).maybeSingle();
      if (error) throw error;
      sub = found;
    }
    if (!sub) return json({ success: true, received: true, unmatched: true });

    if (!isValidMoney(verified, Number(sub.amount_fcfa))) {
      return json({ success: false, error: "payment_amount_or_currency_mismatch" }, 409);
    }

    const now = new Date();
    let nextSubscriptionStatus = "";
    let nextAttemptStatus = "";
    if (verifiedStatus === "SUCCESS") {
      nextSubscriptionStatus = "active";
      nextAttemptStatus = "succeeded";
    } else if (event === "transaction.failed" && ["FAILED", "FAILURE"].includes(verifiedStatus)) {
      nextSubscriptionStatus = "failed";
      nextAttemptStatus = "failed";
    } else if (event === "transaction.cancelled" && ["CANCELLED", "CANCELED", "FAILED"].includes(verifiedStatus)) {
      nextSubscriptionStatus = "cancelled";
      nextAttemptStatus = "failed";
    } else {
      return json({ success: true, received: true, awaiting_final_status: true });
    }

    if (sub.status === "active" && nextSubscriptionStatus !== "active") {
      return json({ success: true, received: true, already_active: true });
    }

    const oldMetadata = (sub.metadata || {}) as Record<string, unknown>;
    const nextMetadata = {
      ...oldMetadata,
      saspay_status: verifiedStatus,
      saspay_transaction_id: paymentId,
      saspay_reference: verified?.reference || data?.reference || null,
      saspay_network: verified?.network || data?.network || null,
      saspay_country: verified?.country || data?.country || null,
      saspay_charged_amount: verified?.debited_amount || data?.charged || null,
      saspay_net_amount: verified?.net_amount || data?.net_amount || null,
      saspay_fee: verified?.client_fee || data?.fee || null,
      saspay_webhook_event: event
    };

    const update: Record<string, unknown> = {
      status: nextSubscriptionStatus,
      provider_reference: paymentId,
      payment_reference: paymentId,
      metadata: nextMetadata,
      updated_at: now.toISOString()
    };
    if (nextSubscriptionStatus === "active") {
      update.starts_at = now.toISOString();
      update.ends_at = addMonths(now, Number(sub.billing_period_months || 1)).toISOString();
    }
    const { error: updateError } = await admin.from("business_subscriptions").update(update)
      .eq("id", sub.id).eq("status", "pending");
    if (updateError) throw updateError;

    const { error: attemptError } = await admin.from("subscription_payment_attempts").update({
      status: nextAttemptStatus,
      provider_reference: paymentId,
      metadata: { saspay_event: event, saspay_status: verifiedStatus },
      updated_at: now.toISOString()
    }).eq("subscription_id", sub.id).eq("provider", "saspay");
    if (attemptError) throw attemptError;

    return json({
      success: true,
      received: true,
      activated: nextSubscriptionStatus === "active",
      status: nextSubscriptionStatus
    });
  } catch (error) {
    console.error("SasPay webhook processing failed", error);
    return json({ success: false, error: "webhook_processing_failed" }, 500);
  }
});
