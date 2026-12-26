import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" }
});
function readDefaultKey(name: string): string {
  try {
    const parsed = JSON.parse(Deno.env.get(name) || "{}");
    return typeof parsed?.default === "string" ? parsed.default : "";
  } catch {
    return "";
  }
}
function apiBase(apiKey: string): string {
  if (apiKey.startsWith("sk_test_")) return "https://sandbox-api.saspay.me/api/v1";
  if (apiKey.startsWith("sk_live_")) return "https://api.saspay.me/api/v1";
  return "";
}
function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  result.setUTCDate(Math.min(day, new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate()));
  return result;
}
function subMarker(description: unknown): string {
  const match = String(description || "").match(/BATIYO-SUB:([0-9a-f-]{36})/i);
  return match ? match[1] : "";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") || readDefaultKey("SUPABASE_PUBLISHABLE_KEYS");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || readDefaultKey("SUPABASE_SECRET_KEYS");
  const authorization = req.headers.get("Authorization") || "";
  if (!supabaseUrl || !publishableKey || !serviceKey || !authorization.startsWith("Bearer ")) {
    return json({ error: "authentication_required" }, 401);
  }

  try {
    const userClient = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "invalid_session" }, 401);

    const body = await req.json();
    const subscriptionId = String(body?.subscription_id || "");
    if (!subscriptionId) return json({ error: "subscription_id_required" }, 400);

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("business_id").eq("id", authData.user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.business_id) return json({ error: "business_not_found" }, 404);

    const { data: sub, error: subError } = await admin.from("business_subscriptions")
      .select("id,status,provider,provider_reference,amount_fcfa,billing_period_months,ends_at,metadata")
      .eq("id", subscriptionId).eq("business_id", profile.business_id).maybeSingle();
    if (subError) throw subError;
    if (!sub) return json({ error: "subscription_not_found" }, 404);

    if (sub.provider === "saspay" && sub.status === "pending") {
      const apiKey = Deno.env.get("SASPAY_SECRET_KEY") || "";
      const base = apiBase(apiKey);
      const metadata = (sub.metadata || {}) as Record<string, unknown>;
      const sessionId = String(metadata.saspay_checkout_session_id || sub.provider_reference || "");
      if (!base || !sessionId) {
        return json({
          status: "pending",
          provider: "saspay",
          message: "Le paiement est en attente de configuration ou de confirmation."
        });
      }

      const sessionResponse = await fetch(base + "/checkout-sessions/" +
        encodeURIComponent(sessionId) + "/status/", {
        headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" },
        signal: AbortSignal.timeout(15000)
      });
      const sessionPayload = await sessionResponse.json().catch(() => ({}));
      const session = sessionPayload?.data || sessionPayload;
      if (!sessionResponse.ok || sessionPayload?.success === false) {
        return json({
          status: "pending",
          provider: "saspay",
          message: "SasPay n'a pas encore retourné un statut définitif. Réessayez dans quelques instants."
        }, 200);
      }

      const sessionStatus = String(session?.status || "").toUpperCase();
      if (sessionStatus === "EXPIRED" || sessionStatus === "CANCELLED" || sessionStatus === "CANCELED") {
        const nextStatus = sessionStatus === "EXPIRED" ? "expired" : "cancelled";
        const attemptStatus = sessionStatus === "EXPIRED" ? "expired" : "failed";
        const now = new Date().toISOString();
        const { error: updateError } = await admin.from("business_subscriptions").update({
          status: nextStatus,
          updated_at: now,
          metadata: { ...metadata, saspay_checkout_status: sessionStatus }
        }).eq("id", sub.id).eq("status", "pending");
        if (updateError) throw updateError;
        const { error: attemptError } = await admin.from("subscription_payment_attempts").update({
          status: attemptStatus,
          metadata: { saspay_checkout_status: sessionStatus },
          updated_at: now
        }).eq("subscription_id", sub.id).eq("provider", "saspay");
        if (attemptError) throw attemptError;
        sub.status = nextStatus;
      } else if (sessionStatus === "PAID" && session?.transaction_id) {
        const paymentId = String(session.transaction_id);
        const verifyResponse = await fetch(base + "/payments/" +
          encodeURIComponent(paymentId) + "/verify/", {
          headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" },
          signal: AbortSignal.timeout(15000)
        });
        const verifyPayload = await verifyResponse.json().catch(() => ({}));
        const verified = verifyPayload?.data || verifyPayload;
        const verifiedAmount = Number(verified?.requested_amount);
        const currency = String(verified?.currency || "").toUpperCase();
        const verifiedStatus = String(verified?.status || "").toUpperCase();
        const marker = subMarker(verified?.description);
        if (verifyResponse.ok && verifyPayload?.success !== false &&
            verifiedStatus === "SUCCESS" && currency === "XOF" &&
            Number.isFinite(verifiedAmount) && verifiedAmount === Number(sub.amount_fcfa) &&
            marker === sub.id) {
          const now = new Date();
          const end = addMonths(now, Number(sub.billing_period_months || 1));
          const nextMetadata = {
            ...metadata,
            saspay_checkout_status: "PAID",
            saspay_transaction_id: paymentId,
            saspay_verified_status: verifiedStatus,
            saspay_network: verified?.network || null,
            saspay_country: verified?.country || null,
            saspay_charged_amount: verified?.debited_amount || null,
            saspay_net_amount: verified?.net_amount || null
          };
          const { error: updateError } = await admin.from("business_subscriptions").update({
            status: "active",
            starts_at: now.toISOString(),
            ends_at: end.toISOString(),
            provider_reference: paymentId,
            payment_reference: paymentId,
            metadata: nextMetadata,
            updated_at: now.toISOString()
          }).eq("id", sub.id).eq("status", "pending");
          if (updateError) throw updateError;
          const { error: attemptError } = await admin.from("subscription_payment_attempts").update({
            status: "succeeded",
            provider_reference: paymentId,
            metadata: { verified_by_polling: true, saspay_checkout_session_id: sessionId },
            updated_at: now.toISOString()
          }).eq("subscription_id", sub.id).eq("provider", "saspay");
          if (attemptError) throw attemptError;
          sub.status = "active";
          sub.ends_at = end.toISOString();
        } else if (verifyResponse.ok && verifiedStatus === "SUCCESS") {
          return json({
            error: "payment_verification_mismatch",
            message: "Le paiement est confirmé par SasPay, mais ses informations ne correspondent pas exactement à l'abonnement BATIYO. L'accès n'a pas été activé."
          }, 409);
        }
      }
    }

    // Compatibilité de lecture pour les anciens abonnements Moneroo déjà créés.
    if (sub.provider === "moneroo" && sub.status === "pending" && sub.provider_reference) {
      const key = Deno.env.get("MONEROO_SECRET_KEY") || "";
      if (key) {
        try {
          const response = await fetch("https://api.moneroo.io/v1/payments/" +
            encodeURIComponent(sub.provider_reference) + "/verify", {
            headers: { Authorization: "Bearer " + key, Accept: "application/json" },
            signal: AbortSignal.timeout(12000)
          });
          const payload = await response.json().catch(() => ({}));
          if (response.ok) {
            const payment = payload?.data || payload;
            const status = String(payment?.status || "").toLowerCase();
            const amount = Number(payment?.amount);
            const currency = String(typeof payment?.currency === "object"
              ? (payment.currency?.code || payment.currency?.iso_code || payment.currency?.currency || "")
              : payment?.currency || "").toUpperCase();
            const now = new Date();
            if (amount === Number(sub.amount_fcfa) && currency === "XOF" &&
                (status === "success" || status === "succeeded")) {
              const end = addMonths(now, Number(sub.billing_period_months || 1));
              const { error: updateError } = await admin.from("business_subscriptions").update({
                status: "active",
                starts_at: now.toISOString(),
                ends_at: end.toISOString(),
                payment_reference: sub.provider_reference,
                updated_at: now.toISOString(),
                metadata: { ...(sub.metadata || {}), moneroo_status: status, verified_by_polling: true }
              }).eq("id", sub.id).eq("status", "pending");
              if (updateError) throw updateError;
              await admin.from("subscription_payment_attempts").update({
                status: "succeeded",
                metadata: { verified_by_polling: true },
                updated_at: now.toISOString()
              }).eq("subscription_id", sub.id).eq("provider", "moneroo");
              sub.status = "active";
              sub.ends_at = end.toISOString();
            } else if (["failed", "cancelled", "canceled"].includes(status)) {
              const next = status === "failed" ? "failed" : "cancelled";
              await admin.from("business_subscriptions").update({
                status: next, updated_at: now.toISOString()
              }).eq("id", sub.id).eq("status", "pending");
              sub.status = next;
            }
          }
        } catch (error) {
          console.error("Legacy Moneroo status verification deferred", error);
        }
      }
    }

    return json({
      status: sub.status,
      provider: sub.provider,
      ends_at: sub.ends_at,
      message: sub.status === "active"
        ? "Paiement confirmé. Votre abonnement BATIYO Pro est actif."
        : sub.status === "failed"
          ? "Le paiement a échoué. Vous pouvez réessayer."
          : sub.status === "cancelled"
            ? "Le paiement a été annulé."
            : sub.status === "expired"
              ? "La session de paiement a expiré. Vous pouvez recommencer."
              : "Paiement en attente de confirmation."
    });
  } catch (error) {
    console.error("BATIYO payment-status error", error);
    return json({ error: "payment_status_unavailable", message: "Impossible de vérifier le paiement pour le moment." }, 500);
  }
});
