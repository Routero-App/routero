-- SUPERSEDED on 2026-11-27 by supabase/migrations/20261127000100_routero_sondeo_ligero.sql, which keeps the exact old answers
-- (lookup in a copy of the zone names, pg_timezone_names only for a name missing from it). Kept as the version measured in phase 1.
-- CANDIDATE FIX, measured in the load-test scratch database only (NOT a migration).
-- routero_private.zona_empresa() validated the company's time zone with EXISTS (... pg_catalog.pg_timezone_names ...).
-- pg_timezone_names is a set-returning function that walks the whole time zone database on every call (~20-30 ms of CPU),
-- and zona_empresa runs on every routero_cambios_desde (hoy_empresa) and several times per routero_panel: it was the top
-- statement by total time in the load test. This version reads the setting and lets the server validate it cheaply.
-- Difference: AT TIME ZONE also accepts POSIX/abbreviation strings (e.g. 'EST5EDT', 'UTC+3') that are not in pg_timezone_names.
-- A stricter production fix: validate zona_horaria once when config is saved (routero_aplicar 'config') and trust it here.
create or replace function routero_private.zona_empresa(p_empresa uuid) returns text
language plpgsql stable security definer set search_path to '' as $$
declare z text;
begin
  select c.datos ->> 'zona_horaria' into z from public.config c where c.empresa_id = p_empresa and c.id = p_empresa;
  if z is null or z = '' then return 'America/New_York'; end if;
  begin
    perform pg_catalog.now() at time zone z;
    return z;
  exception when others then
    return 'America/New_York';
  end;
end $$;
