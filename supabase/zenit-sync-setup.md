# ZENIT metrics sync for BATIYO

BATIYO sends two different kinds of analytics to ZENIT:

1. **Browser SDK** (`src/21-zenit.js`): page views, pseudonymous visitor/session identifiers and non-sensitive action counts.
2. **Server snapshot** (`supabase/functions/zenit-sync/index.ts`): aggregate platform-wide counts and totals read directly from BATIYO Supabase with the server-only Supabase key.

## Server sync flow

- `public.zenit_platform_metrics()` returns aggregate counts and totals only. It does not return customer names, email addresses, phone numbers, or document contents.
- `public.zenit_get_server_api_key()` reads the ZENIT server key from Supabase Vault and is executable only by `service_role`.
- `public.zenit_check_sync_trigger(text)` validates a separate random trigger token stored in Vault.
- The `zenit-sync` Edge Function reads the aggregates, then sends one `app_snapshot` event to `https://zenit-unv7.onrender.com/api/v1/events` using the server key.
- Supabase Cron job `zenit-batiyo-sync` invokes the Edge Function every 15 minutes through `pg_net`.

## Vault secret names

These values are stored in Supabase Vault, not in Git:

- `zenit_server_api_key`
- `zenit_sync_trigger_token`
- `zenit_batiyo_project_url`
- `zenit_batiyo_anon_jwt`

Do not put the ZENIT server key in `index.html`, browser JavaScript, or a public repository.

## Verify

Check Supabase > Database > Cron Jobs for `zenit-batiyo-sync`. Check `cron.job_run_details` for execution history. In ZENIT, the BATIYO project should receive a new `app_snapshot` event about every 15 minutes. The per-app page displays the most recent snapshot independently of the recent event-history pagination.
