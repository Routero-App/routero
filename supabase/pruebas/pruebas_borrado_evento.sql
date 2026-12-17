-- Deletion worker runs by event (20261205000400): INSERT of a 'pendiente' row on routero_private.borrados -> pg_net request.
-- No per-minute cron, no wake-up on UPDATE (the run that holds the lease completes the job itself).
-- net.http_post and vault.decrypted_secrets are recording doubles from boot.sql. Everything is rolled back at the end.
begin;
create function pg_temp.llamadas() returns bigint language sql as $$ select count(*) from net.llamadas_prueba $$;
create function pg_temp.nuevo(estado text, lease_hasta timestamptz default null) returns uuid language plpgsql as $$
declare i uuid;
begin
  insert into routero_private.borrados(usuario_id, tipo, empresas, locales, evidencia_dias, fundamento, estado, lease_hasta)
  values (gen_random_uuid(), 'cuenta', '{}', '{}', 0, 'fundamento de prueba largo', estado, lease_hasta) returning id into i;
  return i;
end $$;
create function pg_temp.exigir(ok boolean, msg text) returns void language plpgsql as $$
begin if not ok then raise exception 'FALLO: %', msg; end if; end $$;

-- wired: one trigger, AFTER, row level, INSERT only, with a WHEN condition
select pg_temp.exigir(count(*) = 1, 'trigger borrado_por_evento ausente') from pg_trigger
 where tgrelid = 'routero_private.borrados'::regclass and tgname = 'borrado_por_evento' and not tgisinternal
   and tgtype & 1 = 1 and tgtype & 2 = 0 and tgtype & 4 = 4 and tgtype & 16 = 0 and tgtype & 8 = 0 and tgtype & 32 = 0   -- row, after, insert only
   and tgqual is not null;
select pg_temp.exigir(count(*) = 1, 'solo un trigger en borrados') from pg_trigger where tgrelid = 'routero_private.borrados'::regclass and not tgisinternal;

-- insert as pendiente: one request, with the worker URL, token header and "procesar" body
select pg_temp.exigir(pg_temp.llamadas() = 0, 'la tabla espia debe empezar vacia');
select pg_temp.nuevo('pendiente') as a \gset
select pg_temp.exigir(pg_temp.llamadas() = 1, 'insertar pendiente debe llamar una vez');
select pg_temp.exigir(url = 'https://proyecto-de-prueba.supabase.co/functions/v1/eliminar-cuenta'
   and headers->>'x-routero-worker' = 'secreto-de-prueba-no-real' and body = '{"accion":"procesar"}'::jsonb, 'url, cabecera o cuerpo incorrectos')
  from net.llamadas_prueba;

-- procesando (what routero_borrado_tomar sets) does NOT fire: the worker cannot trigger itself
update routero_private.borrados set estado = 'procesando', lease = gen_random_uuid(), lease_hasta = now() + interval '10 minutes' where id = :'a';
select pg_temp.exigir(pg_temp.llamadas() = 1, 'procesando no debe llamar');
-- same state again (lease re-taken) does not fire
update routero_private.borrados set estado = 'procesando' where id = :'a';
select pg_temp.exigir(pg_temp.llamadas() = 1, 'mismo estado no debe llamar');
-- datos_borrados does NOT fire: the same run holds the lease and completes the job itself
update routero_private.borrados set estado = 'datos_borrados' where id = :'a';
select pg_temp.exigir(pg_temp.llamadas() = 1, 'datos_borrados no debe llamar');
-- completo does not fire
update routero_private.borrados set estado = 'completo', finalizada_en = now(), lease = null, lease_hasta = null where id = :'a';
select pg_temp.exigir(pg_temp.llamadas() = 1, 'completo no debe llamar');
-- an update that does not touch estado does not fire
update routero_private.borrados set fundamento = 'otro fundamento de prueba' where id = :'a';
select pg_temp.exigir(pg_temp.llamadas() = 1, 'actualizar otra columna no debe llamar');
-- rows inserted already in another state do not fire
select pg_temp.nuevo('completo');
select pg_temp.nuevo('datos_borrados');
select pg_temp.exigir(pg_temp.llamadas() = 1, 'insertar otro estado no debe llamar');

-- real worker flow: routero_borrado_tomar takes the row and moves it to procesando without firing
truncate net.llamadas_prueba;
delete from routero_private.borrados;
select pg_temp.nuevo('pendiente');
select pg_temp.exigir(pg_temp.llamadas() = 1, 'pendiente nuevo');
select pg_temp.exigir(public.routero_borrado_tomar() is not null, 'tomar debe devolver el trabajo');
select pg_temp.exigir(pg_temp.llamadas() = 1, 'tomar no debe disparar otra llamada');

-- missing secret: the insert is refused (no silent skip)
delete from vault.decrypted_secrets where name = 'routero_borrado_url';
create function pg_temp.falla_sin_url() returns void language plpgsql as $$
begin
  begin perform pg_temp.nuevo('pendiente'); raise exception 'NO FALLO';
  exception when others then
    if sqlerrm = 'NO FALLO' or sqlstate <> '55000' then raise exception 'esperaba 55000, obtuve % %', sqlstate, sqlerrm; end if;
    if sqlerrm <> 'servicio no disponible' or sqlerrm ilike '%vault%' then raise exception 'mensaje para el usuario debe ser neutro, obtuve %', sqlerrm; end if;
  end;
end $$;
select pg_temp.falla_sin_url();
insert into vault.decrypted_secrets values ('routero_borrado_url', 'https://proyecto-de-prueba.supabase.co/functions/v1/eliminar-cuenta');

-- daily sweep: one request per row the worker could take now (no live lease), at least one
truncate net.llamadas_prueba;
delete from routero_private.borrados;
select pg_temp.exigir(routero_private.borrado_barrido() = 1 and pg_temp.llamadas() = 1, 'sin trabajos: una llamada (purga de retencion)');
truncate net.llamadas_prueba;
select pg_temp.nuevo('procesando', now() - interval '1 minute');          -- lease expired: counts
select pg_temp.nuevo('datos_borrados', now() - interval '1 minute');      -- lease expired: counts
select pg_temp.nuevo('procesando', now() + interval '5 minutes');         -- live lease: does not count
select pg_temp.nuevo('completo');                                         -- done: does not count
truncate net.llamadas_prueba;                                             -- (inserts above may have fired; only the sweep is measured)
select pg_temp.exigir(routero_private.borrado_barrido() = 2 and pg_temp.llamadas() = 2, 'barrido: una llamada por trabajo atascado');
-- cap: 60 stuck rows -> 50 requests
delete from routero_private.borrados;
insert into routero_private.borrados(usuario_id, tipo, empresas, locales, evidencia_dias, fundamento, estado, lease_hasta)
  select gen_random_uuid(), 'cuenta', '{}', '{}', 0, 'fundamento de prueba largo', 'procesando', now() - interval '1 minute' from generate_series(1, 60);
truncate net.llamadas_prueba;
select pg_temp.exigir(routero_private.borrado_barrido() = 50 and pg_temp.llamadas() = 50, 'barrido: maximo 50 llamadas');

-- the functions are not callable by clients
select pg_temp.exigir(not has_function_privilege('authenticated', 'routero_private.borrado_despertar()', 'execute')
  and not has_function_privilege('anon', 'routero_private.borrado_barrido()', 'execute')
  and not has_function_privilege('service_role', 'routero_private.borrado_despertar()', 'execute'), 'privilegios');

-- the worker token has one source of truth (Vault): the Edge Function asks routero_borrado_worker_valido (20261217000100)
select pg_temp.exigir(public.routero_borrado_worker_valido('secreto-de-prueba-no-real'), 'el token de Vault debe valer');
select pg_temp.exigir(not public.routero_borrado_worker_valido(x), 'token malo aceptado: ' || coalesce(x, 'null'))
  from unnest(array['', 'secreto-de-prueba-no-real ', 'secreto-de-prueba-no-rea', 'SECRETO-DE-PRUEBA-NO-REAL', null]) x;
select pg_temp.exigir(has_function_privilege('service_role', 'public.routero_borrado_worker_valido(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.routero_borrado_worker_valido(text)', 'execute')
  and not has_function_privilege('anon', 'public.routero_borrado_worker_valido(text)', 'execute'), 'solo service_role valida el token');
delete from vault.decrypted_secrets where name = 'routero_borrado_worker';
select pg_temp.exigir(not public.routero_borrado_worker_valido(''), 'sin secreto en Vault nada vale');

-- the per-minute job no longer exists (only where pg_cron exists; the throwaway test PostgreSQL has none)
do $$ begin
  if to_regnamespace('cron') is not null then
    if exists (select 1 from cron.job where jobname = 'routero-borrados') then raise exception 'FALLO: routero-borrados sigue programado'; end if;
    if not exists (select 1 from cron.job where jobname = 'routero-borrados-diario' and schedule = '17 4 * * *') then raise exception 'FALLO: falta el barrido diario'; end if;
  else
    raise notice 'sin esquema cron: se omite la comprobacion de jobs';
  end if;
end $$;
rollback;
select 'borrado por evento: ok' as resultado;
