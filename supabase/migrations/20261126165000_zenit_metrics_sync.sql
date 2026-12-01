-- BATIYO -> ZENIT server-side metrics synchronization
-- Secrets are created separately in Supabase Vault; never commit raw keys.

create or replace function public.zenit_platform_metrics()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'source_app','BATIYO',
    'period','all_time',
    'currency','XOF',
    'businesses_count',(select count(*)::int from public.businesses where deleted_at is null),
    'clients_count',(select count(*)::int from public.clients where deleted_at is null),
    'projects_count',(select count(*)::int from public.projects where deleted_at is null),
    'quotes_count',(select count(*)::int from public.quotes where deleted_at is null),
    'invoices_count',(select count(*)::int from public.invoices where deleted_at is null),
    'expenses_count',(select count(*)::int from public.expenses where deleted_at is null),
    'payments_count',(select count(*)::int from public.payments where deleted_at is null),
    'catalog_items_count',(select count(*)::int from public.catalog_items where deleted_at is null),
    'products_count',(select count(*)::int from public.catalog_items where deleted_at is null),
    'suppliers_count',(select count(*)::int from public.suppliers where deleted_at is null),
    'purchases_count',(select count(*)::int from public.purchases where deleted_at is null),
    'documents_count',(select count(*)::int from public.documents where deleted_at is null),
    'quotes_total',(select coalesce(sum(total),0) from public.quotes where deleted_at is null),
    'invoices_total',(select coalesce(sum(total),0) from public.invoices where deleted_at is null),
    'revenue_paid_total',(select coalesce(sum(paid_amount),0) from public.invoices where deleted_at is null),
    'expenses_total',(select coalesce(sum(amount),0) from public.expenses where deleted_at is null),
    'payments_total',(select coalesce(sum(amount),0) from public.payments where deleted_at is null),
    'updated_at',now()
  );
$$;

revoke all on function public.zenit_platform_metrics() from public, anon, authenticated;
grant execute on function public.zenit_platform_metrics() to service_role;

create or replace function public.zenit_check_sync_trigger(p_token text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    (select decrypted_secret = p_token
     from vault.decrypted_secrets
     where name = 'zenit_sync_trigger_token'
     order by created_at desc
     limit 1),
    false
  );
$$;

revoke all on function public.zenit_check_sync_trigger(text) from public, anon, authenticated;
grant execute on function public.zenit_check_sync_trigger(text) to service_role;

create or replace function public.zenit_get_server_api_key()
returns text
language sql
security definer
set search_path = ''
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = 'zenit_server_api_key'
  order by created_at desc
  limit 1;
$$;

revoke all on function public.zenit_get_server_api_key() from public, anon, authenticated;
grant execute on function public.zenit_get_server_api_key() to service_role;
