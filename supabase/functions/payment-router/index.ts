import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" }
});

const PLANS: Record<string, { months: number; amount: number; label: string }> = {
  "1-mois": { months: 1, amount: 3500, label: "BATIYO Pro - 1 mois" },
  "2-mois": { months: 2, amount: 7000, label: "BATIYO Pro - 2 mois" },
  "6-mois": { months: 6, amount: 21000, label: "BATIYO Pro - 6 mois" },
  "12-mois": { months: 12, amount: 40000, label: "BATIYO Pro - 1 an" }
};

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
function isCheckoutUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === "pay.saspay.me" &&
      url.pathname.startsWith("/checkout/");
  } catch {
    return false;
  }
}
function providerMessage(payload: any): string {
  const message = payload?.error?.message || payload?.message || payload?.detail;
  return typeof message === "string" && message.trim()
    ? message.trim()
    : "SasPay n'a pas pu initialiser le paiement.";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const authorization = req.headers.get("Authorization") || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") || readDefaultKey("SUPABASE_PUBLISHABLE_KEYS");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || readDefaultKey("SUPABASE_SECRET_KEYS");
  if (!authorization.startsWith("Bearer ") || !supabaseUrl || !publishableKey || !serviceKey) {
    return json({ error: "authentication_required", message: "La connexion sécurisée à BATIYO est indisponible." }, 401);
  }

  const apiKey = Deno.env.get("SASPAY_SECRET_KEY") || "";
  const base = apiBase(apiKey);
  if (!base) {
    return json({
      error: "saspay_api_key_missing",
      message: "La clé API SASPay n'est pas encore configurée dans les secrets Supabase."
    }, 503);
  }

  let subscriptionId: string | null = null;
  let attemptId: string | null = null;
  let providerRequestStarted = false;
  let checkoutSessionId = "";
  let checkoutUrl = "";
  let admin: any = null;
  let metadata: Record<string, unknown> = {};

  try {
    const userClient = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "invalid_session" }, 401);

    const body = await req.json();
    const planId = String(body?.plan_id || "");
    const plan = PLANS[planId];
    if (!plan) return json({ error: "invalid_plan", message: "Formule d'abonnement inconnue." }, 400);

    admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("business_id,full_name").eq("id", authData.user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.business_id) {
      return json({ error: "business_not_found", message: "Aucune entreprise BATIYO n'est associée à ce compte." }, 404);
    }

    const customerName = String(body?.customer_name || profile.full_name || "").trim();
    const email = String(body?.email || authData.user.email || "").trim();
    if (customerName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: "invalid_customer_details", message: "Veuillez renseigner un nom et une adresse e-mail valides." }, 400);
    }

    // Ne pas créer une deuxième session si une demande de paiement est déjà en cours.
    const pendingSince = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { data: pendingRows, error: pendingError } = await admin.from("business_subscriptions")
      .select("id,provider,provider_reference,metadata")
      .eq("business_id", profile.business_id)
      .eq("status", "pending")
      .gte("created_at", pendingSince)
      .order("created_at", { ascending: false })
      .limit(1);
    if (pendingError) throw pendingError;
    if (pendingRows?.length) {
      const pending = pendingRows[0];
      const existingUrl = String(pending.metadata?.saspay_checkout_url || "");
      if (pending.provider === "saspay" && isCheckoutUrl(existingUrl)) {
        return json({
          success: true,
          existing: true,
          provider: "saspay",
          subscription_id: pending.id,
          status: "pending",
          action_url: existingUrl,
          message: "Votre paiement est déjà en cours. Vous pouvez reprendre la page de paiement sécurisée."
        });
      }
      return json({
        error: "payment_already_pending",
        message: "Une autre demande d'abonnement est déjà en attente. Vérifiez son résultat avant d'en lancer une nouvelle."
      }, 409);
    }

    const { data: business, error: businessError } = await admin.from("businesses")
      .select("country").eq("id", profile.business_id).maybeSingle();
    if (businessError) throw businessError;
    const businessCountry = String(business?.country || "TG").trim().toUpperCase();
    const countryCode = /^[A-Z]{2}$/.test(businessCountry) ? businessCountry : "TG";

    const { data: sub, error: subError } = await admin.from("business_subscriptions").insert({
      business_id: profile.business_id,
      plan_id: planId,
      status: "pending",
      billing_period_months: plan.months,
      amount_fcfa: plan.amount,
      provider: "saspay",
      metadata: {
        customer_name: customerName,
        customer_email: email,
        country_code: countryCode,
        payment_flow: "hosted_checkout"
      }
    }).select("id,business_id").single();
    if (subError) throw subError;
    subscriptionId = sub.id;
    metadata = {
      customer_name: customerName,
      customer_email: email,
      country_code: countryCode,
      payment_flow: "hosted_checkout"
    };

    const internalIdempotencyKey = "batiyo-saspay-" + sub.id;
    const { data: attempt, error: attemptError } = await admin.from("subscription_payment_attempts").insert({
      subscription_id: sub.id,
      idempotency_key: internalIdempotencyKey,
      provider: "saspay",
      status: "initializing",
      country_code: countryCode,
      operator_code: "hosted_checkout",
      amount_fcfa: plan.amount,
      metadata: { flow: "checkout-session" }
    }).select("id").single();
    if (attemptError) throw attemptError;
    attemptId = attempt.id;

    const description = plan.label + " - BATIYO-SUB:" + sub.id;
    const checkoutPayload = {
      amount: plan.amount.toFixed(2),
      currency: "XOF",
      description,
      customer_email: email,
      customer_name: customerName,
      return_url: "https://batiyo.onrender.com/?saspay_subscription_id=" +
        encodeURIComponent(sub.id) + "#/pricing",
      metadata: {
        app: "BATIYO",
        subscription_id: sub.id,
        business_id: sub.business_id,
        plan_id: planId
      }
    };

    // L'endpoint checkout-sessions ne prend pas Idempotency-Key en charge.
    // Le contrôle interne ci-dessus évite les doubles clics côté BATIYO.
    providerRequestStarted = true;
    const response = await fetch(base + "/checkout-sessions/", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify(checkoutPayload),
      signal: AbortSignal.timeout(20000)
    });
    const payload = await response.json().catch(() => ({}));
    const session = payload?.data || payload;
    checkoutSessionId = String(session?.id || "");
    checkoutUrl = String(session?.checkout_url || "");

    if (!response.ok || payload?.success === false || !checkoutSessionId || !isCheckoutUrl(checkoutUrl)) {
      const message = providerMessage(payload);
      await admin.from("subscription_payment_attempts").update({
        status: "failed",
        metadata: { http_status: response.status, provider_error: message },
        updated_at: new Date().toISOString()
      }).eq("id", attempt.id);
      await admin.from("business_subscriptions").update({
        status: "failed",
        metadata: { ...metadata, saspay_error: message },
        updated_at: new Date().toISOString()
      }).eq("id", sub.id).eq("status", "pending");
      return json({ error: "saspay_checkout_initialization_failed", message }, 502);
    }

    const now = new Date().toISOString();
    const updatedMetadata = {
      ...metadata,
      saspay_checkout_session_id: checkoutSessionId,
      saspay_checkout_url: checkoutUrl,
      saspay_checkout_status: String(session?.status || "PENDING")
    };
    const { error: saveSubError } = await admin.from("business_subscriptions").update({
      provider_reference: checkoutSessionId,
      metadata: updatedMetadata,
      updated_at: now
    }).eq("id", sub.id);
    if (saveSubError) throw saveSubError;

    const { error: saveAttemptError } = await admin.from("subscription_payment_attempts").update({
      provider_reference: checkoutSessionId,
      status: "pending",
      metadata: { flow: "checkout-session", checkout_session_id: checkoutSessionId },
      updated_at: now
    }).eq("id", attempt.id);
    if (saveAttemptError) throw saveAttemptError;

    return json({
      success: true,
      provider: "saspay",
      subscription_id: sub.id,
      checkout_session_id: checkoutSessionId,
      status: "pending",
      action_url: checkoutUrl,
      amount_fcfa: plan.amount,
      currency: "XOF",
      message: "Votre paiement sécurisé est prêt. Vous allez être redirigé vers SasPay."
    });
  } catch (error) {
    console.error("BATIYO SASPay payment-router error", error);

    if (admin && subscriptionId && providerRequestStarted && !checkoutUrl) {
      const now = new Date().toISOString();
      if (attemptId) {
        await admin.from("subscription_payment_attempts").update({
          status: "unknown",
          metadata: { outcome: "unknown_after_timeout" },
          updated_at: now
        }).eq("id", attemptId);
      }
      await admin.from("business_subscriptions").update({
        metadata: { ...metadata, saspay_outcome: "unknown_after_timeout" },
        updated_at: now
      }).eq("id", subscriptionId).eq("status", "pending");
      return json({
        success: true,
        provider: "saspay",
        subscription_id: subscriptionId,
        status: "processing",
        message: "La réponse de SasPay tarde. Ne relancez pas le paiement tout de suite : vérifiez son statut avant toute nouvelle tentative."
      });
    }

    if (admin && subscriptionId && checkoutUrl) {
      // La session a été créée chez SasPay : on laisse le client la terminer même
      // si l'enregistrement secondaire de la référence a rencontré une erreur.
      return json({
        success: true,
        provider: "saspay",
        subscription_id: subscriptionId,
        checkout_session_id: checkoutSessionId,
        status: "pending",
        action_url: checkoutUrl,
        message: "Votre paiement sécurisé est prêt. Vous allez être redirigé vers SasPay."
      });
    }

    if (admin && subscriptionId && !providerRequestStarted) {
      const now = new Date().toISOString();
      if (attemptId) {
        await admin.from("subscription_payment_attempts").update({
          status: "failed",
          metadata: { reason: "initialization_failed_before_provider_request" },
          updated_at: now
        }).eq("id", attemptId);
      }
      await admin.from("business_subscriptions").update({
        status: "failed",
        updated_at: now
      }).eq("id", subscriptionId).eq("status", "pending");
    }

    return json({
      error: "payment_initialization_failed",
      message: "Impossible d'initialiser le paiement SasPay. Réessayez plus tard."
    }, 500);
  }
});
