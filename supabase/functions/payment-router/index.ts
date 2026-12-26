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

// Réseaux XOF documentés par SasPay et réservés au SoftPay direct.
// Les réseaux connus pour retourner couramment un checkout hébergé ne sont pas proposés.
const NETWORK_COUNTRIES: Record<string, string> = {
  "moov_tg": "TG", "togocel": "TG",
  "celtiis_bj": "BJ", "moov_bj": "BJ", "mtn_bj": "BJ",
  "moov_ci": "CI", "mtn_ci": "CI",
  "moov_bf": "BF",
  "mobi_cash_ml": "ML", "moov_ml": "ML",
  "freemoney_sn": "SN", "wizall_sn": "SN",
  "airtel_ne": "NE"
};
const COUNTRY_PREFIX: Record<string, string> = {
  TG: "+228", BJ: "+229", CI: "+225", BF: "+226", ML: "+223", SN: "+221", NE: "+227"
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
function providerMessage(payload: any): string {
  const message = payload?.error?.message || payload?.message || payload?.detail;
  return typeof message === "string" && message.trim()
    ? message.trim()
    : "SasPay n'a pas pu envoyer la demande de paiement.";
}
function digits(value: string): string {
  return value.replace(/\D/g, "");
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

  let admin: any = null;
  let subscriptionId: string | null = null;
  let attemptId: string | null = null;
  let providerRequestStarted = false;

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

    const country = String(body?.country_code || "").trim().toUpperCase();
    const network = String(body?.network || "").trim().toLowerCase();
    if (!/^[A-Z]{2}$/.test(country) || NETWORK_COUNTRIES[network] !== country) {
      return json({
        error: "unsupported_country_or_network",
        message: "Ce réseau Mobile Money n'est pas proposé pour le pays sélectionné. Choisissez un autre opérateur."
      }, 400);
    }

    const customerName = String(body?.customer_name || "").trim().replace(/\s+/g, " ");
    const email = String(body?.email || authData.user.email || "").trim();
    const phone = String(body?.phone || "").trim().replace(/[().\s-]/g, "").replace(/^00/, "+");
    const phoneDigits = digits(phone);
    const prefix = COUNTRY_PREFIX[country] || "";
    if (
      customerName.length < 2 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      phoneDigits.length < 8 || phoneDigits.length > 15 ||
      (phone.startsWith("+") && prefix && !phone.startsWith(prefix))
    ) {
      return json({
        error: "invalid_customer_details",
        message: "Vérifiez votre nom, votre e-mail et le numéro associé à l'opérateur choisi."
      }, 400);
    }

    admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("business_id,full_name").eq("id", authData.user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.business_id) {
      return json({ error: "business_not_found", message: "Aucune entreprise BATIYO n'est associée à ce compte." }, 404);
    }

    // Une demande encore en attente ne doit jamais générer un second push USSD.
    const pendingSince = new Date(Date.now() - 30 * 60 * 1000).toISOString();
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
      if (pending.provider === "saspay") {
        return json({
          success: true,
          existing: true,
          provider: "saspay",
          subscription_id: pending.id,
          payment_id: pending.provider_reference || null,
          status: "pending",
          instructions: "Une demande est déjà en cours. Vérifiez le téléphone saisi et validez l'invitation Mobile Money avant de recommencer."
        });
      }
      return json({
        error: "payment_already_pending",
        message: "Un autre paiement d'abonnement est déjà en attente. Vérifiez son résultat avant d'en lancer un nouveau."
      }, 409);
    }

    const customerParts = customerName.split(/\s+/);
    const firstName = customerParts[0];
    const lastName = customerParts.slice(1).join(" ") || customerParts[0];

    const { data: sub, error: subError } = await admin.from("business_subscriptions").insert({
      business_id: profile.business_id,
      plan_id: planId,
      status: "pending",
      billing_period_months: plan.months,
      amount_fcfa: plan.amount,
      provider: "saspay",
      metadata: {
        payment_flow: "softpay_direct",
        country_code: country,
        network,
        customer_name: customerName,
        customer_email: email,
        customer_phone: phone
      }
    }).select("id,business_id").single();
    if (subError) throw subError;
    subscriptionId = sub.id;

    const idempotencyKey = "batiyo-" + crypto.randomUUID();
    const { data: attempt, error: attemptError } = await admin.from("subscription_payment_attempts").insert({
      subscription_id: sub.id,
      idempotency_key: idempotencyKey,
      provider: "saspay",
      status: "initializing",
      country_code: country,
      operator_code: network,
      amount_fcfa: plan.amount,
      metadata: { flow: "softpay_direct" }
    }).select("id").single();
    if (attemptError) throw attemptError;
    attemptId = attempt.id;

    const description = plan.label + " - BATIYO-SUB:" + sub.id;
    const softpayPayload = {
      amount: plan.amount.toFixed(2),
      currency: "XOF",
      country,
      network,
      description,
      customer: {
        email,
        first_name: firstName,
        last_name: lastName,
        phone
      }
    };

    providerRequestStarted = true;
    const response = await fetch(base + "/payments/softpay/", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey
      },
      body: JSON.stringify(softpayPayload),
      signal: AbortSignal.timeout(25000)
    });
    const payload = await response.json().catch(() => ({}));
    const payment = payload?.data || payload;
    const paymentId = String(payment?.id || "").trim();
    const checkoutUrl = String(payment?.checkout_url || "").trim();
    const paymentStatus = String(payment?.status || "").toUpperCase();

    // SoftPay peut exceptionnellement renvoyer un checkout hébergé selon le réseau/la route.
    // BATIYO ne redirige jamais dans ce parcours : ce moyen est donc refusé proprement.
    if (response.ok && checkoutUrl) {
      const now = new Date().toISOString();
      await admin.from("subscription_payment_attempts").update({
        status: "fallback",
        provider_reference: paymentId || null,
        metadata: { flow: "softpay_direct", outcome: "hosted_checkout_required", network },
        updated_at: now
      }).eq("id", attempt.id);
      await admin.from("business_subscriptions").update({
        status: "failed",
        provider_reference: paymentId || null,
        metadata: {
          payment_flow: "softpay_direct",
          country_code: country,
          network,
          payment_outcome: "hosted_checkout_required"
        },
        updated_at: now
      }).eq("id", sub.id).eq("status", "pending");
      return json({
        error: "softpay_checkout_required",
        message: "SasPay n'a pas envoyé de demande USSD pour cet opérateur. Aucun paiement n'a été validé dans BATIYO. Choisissez un autre réseau Mobile Money."
      }, 409);
    }

    if (!response.ok || !paymentId || paymentStatus !== "PENDING") {
      const message = providerMessage(payment);
      const now = new Date().toISOString();
      await admin.from("subscription_payment_attempts").update({
        status: "failed",
        metadata: { flow: "softpay_direct", http_status: response.status, provider_error: message },
        updated_at: now
      }).eq("id", attempt.id);
      await admin.from("business_subscriptions").update({
        status: "failed",
        metadata: {
          payment_flow: "softpay_direct",
          country_code: country,
          network,
          saspay_error: message
        },
        updated_at: now
      }).eq("id", sub.id).eq("status", "pending");
      return json({ error: "saspay_softpay_initialization_failed", message }, 502);
    }

    const now = new Date().toISOString();
    const instructions = String(payment?.instructions || payment?.message || "Une demande de paiement a été envoyée à votre téléphone. Validez-la pour terminer.");
    const { error: saveSubError } = await admin.from("business_subscriptions").update({
      provider_reference: paymentId,
      metadata: {
        payment_flow: "softpay_direct",
        country_code: country,
        network,
        customer_name: customerName,
        customer_email: email,
        customer_phone: phone,
        saspay_status: paymentStatus,
        saspay_instructions: instructions
      },
      updated_at: now
    }).eq("id", sub.id);
    if (saveSubError) throw saveSubError;

    const { error: saveAttemptError } = await admin.from("subscription_payment_attempts").update({
      provider_reference: paymentId,
      status: "pending",
      metadata: { flow: "softpay_direct", saspay_status: paymentStatus },
      updated_at: now
    }).eq("id", attempt.id);
    if (saveAttemptError) throw saveAttemptError;

    return json({
      success: true,
      provider: "saspay",
      subscription_id: sub.id,
      payment_id: paymentId,
      status: "pending",
      push_sent: true,
      network,
      country_code: country,
      phone,
      instructions,
      message: "Demande Mobile Money envoyée. Vérifiez votre téléphone et validez l'invitation USSD ou la notification de votre opérateur."
    }, 201);
  } catch (error) {
    console.error("BATIYO SASPay SoftPay error", error);
    if (admin && subscriptionId && providerRequestStarted) {
      const now = new Date().toISOString();
      if (attemptId) {
        await admin.from("subscription_payment_attempts").update({
          status: "unknown",
          metadata: { flow: "softpay_direct", outcome: "unknown_after_timeout" },
          updated_at: now
        }).eq("id", attemptId);
      }
      await admin.from("business_subscriptions").update({
        metadata: { payment_flow: "softpay_direct", saspay_outcome: "unknown_after_timeout" },
        updated_at: now
      }).eq("id", subscriptionId).eq("status", "pending");
      return json({
        success: true,
        provider: "saspay",
        subscription_id: subscriptionId,
        status: "processing",
        message: "La réponse de SasPay tarde. Ne relancez pas la demande : une vérification est nécessaire pour éviter un second débit."
      }, 202);
    }
    if (admin && subscriptionId) {
      const now = new Date().toISOString();
      if (attemptId) {
        await admin.from("subscription_payment_attempts").update({
          status: "failed",
          metadata: { flow: "softpay_direct", outcome: "initialization_failed_before_provider_request" },
          updated_at: now
        }).eq("id", attemptId);
      }
      await admin.from("business_subscriptions").update({ status: "failed", updated_at: now })
        .eq("id", subscriptionId).eq("status", "pending");
    }
    return json({
      error: "payment_initialization_failed",
      message: "Impossible d'envoyer la demande Mobile Money. Réessayez après avoir vérifié le statut de votre paiement."
    }, 500);
  }
});
