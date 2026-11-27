-- Routero: a cheaper poll (load test of 27 Nov 2026, supabase/pruebas/carga/RESULTADOS.md).
-- Every device calls routero_cambios_desde every 20 seconds; in the load test that poll was 86 % of all requests and the database CPU
-- was the first thing to saturate. Two causes, fixed here without changing any result:
--
-- 1. routero_private.zona_empresa() checked the company's time zone with EXISTS (... pg_catalog.pg_timezone_names ...). That view is a
--    function that opens the server's whole time-zone database on every call (10-30 ms of CPU), and zona_empresa runs in every poll
--    (hoy_empresa), in the per-row sales scope (ve_venta) and several times per routero_panel. A company WITHOUT a configured zone
--    paid the same price. Now the names are looked up in routero_private.zonas_horarias, a copy of pg_timezone_names taken when
--    this migration runs. A name that is not in the copy (a zone added by a later PostgreSQL release, or a value written by hand) is
--    still checked against pg_timezone_names, so the answer is ALWAYS the one the old function gave; only the usual case is faster.
--    The strict check when the zone is saved (routero_aplicar, entity 'config') is unchanged.
-- 2. The poll's seller scope filters ventas by creada_por and the driver scope joins rutas by chofer_id; neither had an index, so
--    each poll read every sale / route of the company.
-- Tests: supabase/pruebas/pruebas_sondeo.sql.

begin;

create table routero_private.zonas_horarias (
  nombre text primary key
);
comment on table routero_private.zonas_horarias is
  'Copy of pg_timezone_names.name, so routero_private.zona_empresa() does not read the time-zone database on every call. Names missing here are still checked against pg_timezone_names.';
insert into routero_private.zonas_horarias (nombre) select z.name from pg_catalog.pg_timezone_names z on conflict do nothing;
revoke all on table routero_private.zonas_horarias from public, anon, authenticated;

create or replace function routero_private.zona_empresa(p_empresa uuid) returns text
language plpgsql stable security definer set search_path to '' as $$
declare z text;
begin
  select c.datos ->> 'zona_horaria' into z from public.config c where c.empresa_id = p_empresa and c.id = p_empresa;
  if z is null or z = '' then return 'America/New_York'; end if;
  if exists (select 1 from routero_private.zonas_horarias k where k.nombre = z) then return z; end if;
  -- not in the copy: ask the server itself (slow; only a zone newer than the copy or a hand-written value gets here)
  if exists (select 1 from pg_catalog.pg_timezone_names n where n.name = z) then return z; end if;
  return 'America/New_York';
end $$;

-- seller scope of the poll (sales created by one person, by day) and driver scope (routes of one driver)
create index if not exists ventas_empresa_id_creada_por_creada_en_idx on public.ventas using btree (empresa_id, creada_por, creada_en);
create index if not exists rutas_empresa_id_chofer_id_idx on public.rutas using btree (empresa_id, chofer_id);

commit;
