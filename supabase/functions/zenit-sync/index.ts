import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const trigger = req.headers.get("x-zenit-trigger") || "";
  if (trigger.length < 32) return json({ ok: false, error: "unauthorized" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const secretMapRaw = Deno.env.get("SUPABASE_SECRET_KEYS") || "{}";
  let secretMap: Record<string, string> = {};
  try { secretMap = JSON.parse(secretMapRaw); } catch { /* legacy key fallback below */ }
  const serviceKey = secretMap.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return json({ ok: false, error: "supabase_admin_environment_missing" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authorized, error: authError } = await admin.rpc(
    "zenit_check_sync_trigger",
    { p_token: trigger },
  );
  if (authError) return json({ ok: false, error: "trigger_validation_failed" }, 500);
  if (authorized !== true) return json({ ok: false, error: "unauthorized" }, 401);

  const { data: zenitKey, error: keyError } = await admin.rpc("zenit_get_server_api_key");
  if (keyError || typeof zenitKey !== "string" || !zenitKey.startsWith("zn_sec_")) {
    return json({ ok: false, error: "zenit_server_key_unavailable" }, 503);
  }

  const { data: metrics, error: metricsError } = await admin.rpc("zenit_platform_metrics");
  if (metricsError || !metrics) {
    return json({ ok: false, error: "metrics_query_failed", details: metricsError?.message || null }, 500);
  }

  const event = {
    name: "app_snapshot",
    timestamp: new Date().toISOString(),
    anonymous_id: "batiyo-platform",
    session_id: "batiyo-server-sync",
    url: "https://batiyo.onrender.com/",
    properties: metrics,
  };

  let ingestResponse: Response;
  try {
    ingestResponse = await fetch("https://zenit-unv7.onrender.com/api/v1/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Zenit-Key": zenitKey,
      },
      body: JSON.stringify({ events: [event] }),
    });
  } catch (error) {
    return json({ ok: false, error: "zenit_unreachable", details: error instanceof Error ? error.message : "network_error" }, 502);
  }

  const responseText = await ingestResponse.text();
  if (!ingestResponse.ok) {
    return json({
      ok: false,
      error: "zenit_ingestion_rejected",
      zenit_status: ingestResponse.status,
      details: responseText.slice(0, 400),
    }, 502);
  }

  let receipt: { accepted?: number } | null = null;
  try { receipt = JSON.parse(responseText); } catch { /* no response body required */ }
  return json({
    ok: true,
    accepted: receipt?.accepted ?? 1,
    synced_at: event.timestamp,
    metrics: {
      businesses_count: metrics.businesses_count,
      clients_count: metrics.clients_count,
      projects_count: metrics.projects_count,
      quotes_count: metrics.quotes_count,
      invoices_count: metrics.invoices_count,
      expenses_count: metrics.expenses_count,
      payments_count: metrics.payments_count,
      products_count: metrics.products_count,
    },
  });
});
