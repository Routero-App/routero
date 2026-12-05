-- Routero: the account/company deletion worker now runs BY EVENT, not by a per-minute cron (AGENTS.md rule 10: no polling).
-- Before: cron.schedule('routero-borrados','* * * * *') called the eliminar-cuenta Edge Function every minute, with or without work.
-- Now: a trigger on routero_private.borrados calls it (pg_net, asynchronous: the transaction is not blocked, the request leaves
-- after commit) when a row is INSERTED as 'pendiente'. This is the ONLY way a new request starts the worker (the Edge function
-- no longer runs the worker inline after 'solicitar'; it answers 202 and the trigger wakes the worker, also for rows created
-- outside the function). No UPDATE fires it: the run that holds the 10-minute lease also finishes the job itself (it calls
-- routero_borrado_completar after datos_borrados), so a wake-up on 'datos_borrados' would always find nothing to take.
--
-- Configuration (Vault, both read at call time; documented in app/public/js/ELIMINAR_CUENTA.md):
--   routero_borrado_worker : the worker token (already existed for the cron)
--   routero_borrado_url    : https://<project-ref>.supabase.co/functions/v1/eliminar-cuenta
-- If either is missing the trigger RAISES (message for the user: 'servicio no disponible'; the detail goes to the server log as a
-- warning): the transaction that wanted to create the request is rolled back and nobody is told "accepted" for work that
-- nothing would process. No silent skip.
--
-- RULE-10 EXCEPTION (approved by Matías on 2026-12-04, Notion #39):
-- ONE daily safety sweep, cron job 'routero-borrados-diario' ('17 4 * * *'). Without it, a deletion whose run died (function
-- crash, Stripe key missing, Storage/Auth error: the row keeps its 10-minute lease and no further event ever arrives) would stay
-- stuck forever. It is the minimum that guarantees a stuck deletion completes. It sends one request per stuck row, at most 50 per sweep (and at
-- least one request per day, because routero_borrado_tomar also purges expired evidence and old completed jobs on every call).
-- The per-minute job 'routero-borrados' is unscheduled.
--
-- The cron statements are wrapped in "if to_regnamespace('cron') is not null": that is ENVIRONMENT DETECTION for the throwaway
-- test PostgreSQL (it has no pg_cron), not a runtime fallback. On Supabase pg_cron is installed and the statements run.
-- Test: supabase/pruebas/pruebas_borrado_evento.sql. Nothing here touches the Edge Function.
begin;

-- Sends ONE request to the worker. Separate from the trigger so the sweep reuses it and tests can observe/replace it.
create or replace function routero_private.borrado_despertar() returns void language plpgsql security definer set search_path to '' as $$
declare v_url text; v_token text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'routero_borrado_url';
  select decrypted_secret into v_token from vault.decrypted_secrets where name = 'routero_borrado_worker';
  if coalesce(v_url, '') = '' or coalesce(v_token, '') = '' then
    raise warning 'borrado_despertar: falta el secreto de Vault routero_borrado_url o routero_borrado_worker';
    raise exception 'servicio no disponible' using errcode = '55000',
      detail = 'falta el secreto de Vault routero_borrado_url o routero_borrado_worker';
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-routero-worker', v_token),
    body := '{"accion":"procesar"}'::jsonb);
end $$;

create or replace function routero_private.borrado_disparar() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform routero_private.borrado_despertar();
  return null;
end $$;

create trigger borrado_por_evento after insert on routero_private.borrados
  for each row when (new.estado = 'pendiente') execute function routero_private.borrado_disparar();

-- Daily sweep body: one request per row the worker could take now (not completed, no live lease), at most 50, at least one.
-- Each request makes the worker take the oldest takeable row itself (routero_borrado_tomar), so the cap bounds the burst and the
-- oldest rows go first; a backlog beyond 50 is drained by the next sweeps.
create or replace function routero_private.borrado_barrido() returns integer language plpgsql security definer set search_path to '' as $$
declare n integer;
begin
  select least(greatest(count(*), 1), 50) into n from routero_private.borrados
   where estado <> 'completo' and (lease_hasta is null or lease_hasta < now());
  for i in 1..n loop perform routero_private.borrado_despertar(); end loop;
  return n;
end $$;

revoke all on function routero_private.borrado_despertar(), routero_private.borrado_disparar(), routero_private.borrado_barrido()
  from public, anon, authenticated, service_role;

do $$
begin
  if to_regnamespace('cron') is not null then   -- environment detection (test PostgreSQL has no pg_cron), not a runtime fallback
    if exists (select 1 from cron.job where jobname = 'routero-borrados') then perform cron.unschedule('routero-borrados'); end if;
    perform cron.schedule('routero-borrados-diario', '17 4 * * *', 'select routero_private.borrado_barrido()');
  end if;
end $$;

commit;
