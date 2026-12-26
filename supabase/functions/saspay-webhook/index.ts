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
  let difference = 0;
  for (let i = 0; i < aa.length; i++) difference |= aa[i] ^ bb[i];
  return difference === 0;
}
async function sign(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
  return Array.from(bytes).map(value => value.toString(16).padStart(2, "0")).join("");
}
function apiBase(apiKey: string): string {
  if (apiKey.startsWith("sk_test_")) return "https://sandbox-api.saspay.me/api/v1";
  if (apiKey.startsWith("sk_live_")) return "https://api.saspay.me/api/v1";
  return "";
}
function addMonths(date: Date, months: number): Date {
  const result = new Date(date), day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  result.setUTCDate(Math.min(day, new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate()));
  return result;
}
function extractSubscriptionId(description: unknown): string {
  const match = String(description || "").match(/BATIYO-SUB:([0-9a-f-]{36})/i);
  return match ? match[1] : "";
}

Deno.serve(async (req: Request) => {
  try {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method === "GET" || req.method === "HEAD") {
      return req.method === "HEAD"
        ? new Response(null, { status: 200, headers: cors })
        : json({ success: true, status: "ok", service: "batiyo-saspay-softpay-webhook" });
    }
    if (req.method !== "POST") return json({ success: false, error: "method_not_allowed" }, 405);

    // Les sondes de disponibilité du tableau SASPAY sont de petits POST sans
    // signature. On les accuse réception sans lancer de traitement financier.
    // Toute notification de paiement doit porter sa signature HMAC.
    const probeSignature = req.headers.get("X-Webhook-Signature") || "";
    const contentLength = Number(req.headers.get("content-length") || "0");
    if (!probeSignature && contentLength > 0 && contentLength <= 512) {
      const probeBody = await req.text();
      console.log("SASPAY webhook connectivity probe acknowledged", {
        contentLength,
        bodyLength: probeBody.length
      });
      return json({ success: true, received: true, verification: true, processing: false });
    }

    const rawBody = await req.text();
    let preliminary: any = null;
  try { preliminary = JSON.parse(rawBody || "{}"); } catch { /* signature validation will reject */ }
  // SasPay peut présenter l'événement de validation dans le corps ou dans l'en-tête.
  const eventCandidates = [
    preliminary?.event,
    preliminary?.event_type,
    preliminary?.eventType,
    preliminary?.type,
    preliminary?.name,
    preliminary?.data?.event,
    req.headers.get("X-Webhook-Event")
  ].map(value => String(value || "").trim().toLowerCase());
  const isTestEvent =
    eventCandidates.some(value => value.replace(/[\\s_-]+/g, ".") === "webhook.test") ||
    /webhook[\\s._-]*test/i.test(rawBody);

  const signatureHeader = req.headers.get("X-Webhook-Signature") || "";
  // Le test de connectivité du tableau de bord peut être un petit POST sans
  // signature ni identifiant de transaction. On l'accuse réception sans
  // jamais toucher aux abonnements. Les événements financiers restent signés.
  const isUnsignedProbe =
    !signatureHeader &&
    rawBody.length <= 256 &&
    !/(transaction\\.(success|failed|cancelled)|"id"\\s*:|"amount"\\s*:)/i.test(rawBody);

  if (isTestEvent || isUnsignedProbe) {
    return json({ success: true, received: true, verification: true, processing: false });
  }

  const webhookSecret = Deno.env.get("SASPAY_WEBHOOK_SECRET") || "";
  const apiKey = Deno.env.get("SASPAY_SECRET_KEY") || "";
  const base = apiBase(apiKey);
  if (!webhookSecret || !base) return json({ success: false, error: "saspay_webhook_not_configured" }, 503);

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

    const paymentId = String(data?.id || "").trim();
    if (!paymentId) return json({ success: false, error: "transaction_id_missing" }, 400);

    // Le webhook déclenche une vérification indépendante auprès de SasPay.
    const verifyResponse = await fetch(base + "/payments/" + encodeURIComponent(paymentId) + "/verify/", {
      headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
    const verifyPayload = await verifyResponse.json().catch(() => ({}));
    if (!verifyResponse.ok || verifyPayload?.success === false) {
      return json({ success: false, error: "transaction_verification_unavailable" }, 503);
    }
    const verified = verifyPayload?.data || verifyPayload;
    const verifiedStatus = String(verified?.status || "").toUpperCase();
    const amount = Number(verified?.requested_amount);
    const currency = String(verified?.currency || "").toUpperCase();
    const marker = extractSubscriptionId(verified?.description || data?.description);
    if (!Number.isFinite(amount) || currency !== "XOF") {
      return json({ success: false, error: "invalid_transaction_amount_or_currency" }, 400);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    let sub: any = null;
    if (marker) {
      const { data: found, error } = await admin.from("business_subscriptions")
        .select("id,status,amount_fcfa,billing_period_months,metadata")
        .eq("id", marker).eq("provider", "saspay").maybeSingle();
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
    if (amount !== Number(sub.amount_fcfa)) return json({ success: false, error: "amount_mismatch" }, 409);

    if (sub.status === "active") return json({ success: true, received: true, already_processed: true });
    if (sub.status !== "pending") return json({ success: true, received: true, already_settled: true, status: sub.status });

    let nextSubscriptionStatus = "";
    let nextAttemptStatus = "";
    if (event === "transaction.success" && verifiedStatus === "SUCCESS") {
      nextSubscriptionStatus = "active";
      nextAttemptStatus = "succeeded";
    } else if (event === "transaction.failed" && verifiedStatus === "FAILED") {
      nextSubscriptionStatus = "failed";
      nextAttemptStatus = "failed";
    } else if (event === "transaction.cancelled" && ["CANCELLED", "CANCELED"].includes(verifiedStatus)) {
      nextSubscriptionStatus = "cancelled";
      nextAttemptStatus = "failed";
    } else {
      return json({ success: true, received: true, awaiting_final_status: true, provider_status: verifiedStatus });
    }

    const now = new Date();
    const metadata = {
      ...(sub.metadata || {}),
      saspay_status: verifiedStatus,
      saspay_transaction_id: paymentId,
      saspay_reference: verified?.reference || data?.reference || null,
      saspay_country: verified?.country || data?.country || null,
      saspay_network: verified?.network || data?.network || null,
      saspay_msisdn: verified?.msisdn || data?.msisdn || null,
      saspay_fee: verified?.client_fee || data?.fee || null,
      saspay_debited_amount: verified?.debited_amount || data?.charged || null,
      saspay_net_amount: verified?.net_amount || data?.net_amount || null,
      saspay_webhook_event: event
    };
    const update: Record<string, unknown> = {
      status: nextSubscriptionStatus,
      provider_reference: paymentId,
      payment_reference: paymentId,
      metadata,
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
    }).eq("subscription_id", sub.id).eq("provider", "saspay")
      .eq("provider_reference", paymentId);
    if (attemptError) throw attemptError;

    return json({
      success: true,
      received: true,
      activated: nextSubscriptionStatus === "active",
      status: nextSubscriptionStatus
    });
  } catch (error) {
    console.error("BATIYO SASPay webhook processing failed", error);
    return json({ success: false, error: "webhook_processing_failed" }, 500);
  }
  } catch (error) {
    console.error("BATIYO SASPay webhook fatal handler error", error);
    return json({ success: false, error: "webhook_handler_error" }, 500);
  }
});
