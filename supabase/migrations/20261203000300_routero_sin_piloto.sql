-- Remove the La Popular single-company pilot sync path completely.
--
-- Rule 10 of AGENTS.md (replace, don't keep the old way around): Routero has one sync path, the multi-company one
-- (routero_* functions, routero_senal). The pilot path (lp_commit / lp_snapshot / lp_reservar / lp_sheet_orders /
-- lp_device_enabled, public.lp_sync_signal, and the whole lp_private schema) goes away with the client code that called it
-- (app/public/js/03-sync.js). Approved by Matias on 2026-12-02, including the loss of the pilot's data in the hosted database.
--
-- Dependency order: Realtime membership, the signal table (its policy lp_signal_read goes with it), the RPCs (they read
-- lp_private), then the lp_private schema with CASCADE (7 tables: applied, counters, devices, google_outbox, reservas,
-- sheet_orders, snapshot; 3 functions: enqueue_google, link_sheet_order, record_receipt_payments; the triggers
-- lp_link_sheet_order, lp_queue_google and lp_record_receipt_payments on lp_private.snapshot). Plain "if exists": re-runnable.

begin;

-- 1. Realtime: take public.lp_sync_signal out of the publication (only if it is still there)
do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'lp_sync_signal'
  ) then
    alter publication supabase_realtime drop table public.lp_sync_signal;
  end if;
end
$$;

-- 2. The signal table (also removes its RLS policy lp_signal_read and its grants)
drop table if exists public.lp_sync_signal;

-- 3. The pilot RPCs
drop function if exists public.lp_commit(uuid, integer, jsonb);
drop function if exists public.lp_snapshot();
drop function if exists public.lp_reservar(text, integer);
drop function if exists public.lp_sheet_orders();
drop function if exists public.lp_device_enabled();

-- 4. The pilot's private schema: tables, functions and triggers
drop schema if exists lp_private cascade;

commit;
