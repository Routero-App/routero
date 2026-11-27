-- Cheaper poll (20261127000100): routero_private.zona_empresa() answers exactly as before without reading the time-zone database on
-- every call, and the two indexes of the poll's seller and driver scopes exist. Everything inside one transaction that is rolled back.
begin;
insert into auth.users(id, email, email_confirmed_at) values ('a7000000-0000-0000-0000-000000000001', 'sondeo1@b.com', now());
insert into public.empresas(id, nombre, creador_id) values
  ('e7000000-0000-0000-0000-000000000001', 'Sondeo A', 'a7000000-0000-0000-0000-000000000001'),
  ('e7000000-0000-0000-0000-000000000002', 'Sondeo B', 'a7000000-0000-0000-0000-000000000001');
insert into public.membresias(empresa_id, usuario_id, rol, activa) values
  ('e7000000-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-000000000001', 'dueno', true);

create function pg_temp.pon(z jsonb) returns void language sql as $$
  insert into public.config(empresa_id, id, datos) values ('e7000000-0000-0000-0000-000000000001', 'e7000000-0000-0000-0000-000000000001', z)
  on conflict (id) do update set datos = excluded.datos $$;
create function pg_temp.zona() returns text language sql as $$ select routero_private.zona_empresa('e7000000-0000-0000-0000-000000000001') $$;
create function pg_temp.es(que text, obtenido text, esperado text) returns void language plpgsql as $$
begin if obtenido is distinct from esperado then raise exception 'sondeo: % -> % (expected %)', que, obtenido, esperado; end if; end $$;

-- 1. No config row, no zone, null, empty: the default
select pg_temp.es('no config row', routero_private.zona_empresa('e7000000-0000-0000-0000-000000000002'), 'America/New_York');
select pg_temp.es('unknown company', routero_private.zona_empresa('e7000000-0000-0000-0000-0000000000ff'), 'America/New_York');
select pg_temp.pon('{}');                         select pg_temp.es('config without zone', pg_temp.zona(), 'America/New_York');
select pg_temp.pon('{"zona_horaria":null}');      select pg_temp.es('null zone', pg_temp.zona(), 'America/New_York');
select pg_temp.pon('{"zona_horaria":""}');        select pg_temp.es('empty zone', pg_temp.zona(), 'America/New_York');

-- 2. A valid zone comes back as stored
select pg_temp.pon('{"zona_horaria":"America/Los_Angeles"}'); select pg_temp.es('Los Angeles', pg_temp.zona(), 'America/Los_Angeles');
select pg_temp.pon('{"zona_horaria":"UTC"}');                 select pg_temp.es('UTC', pg_temp.zona(), 'UTC');

-- 3. Values the server does not list as a zone name (hand-written: the save path refuses them) fall back to the default, as before.
--    They include strings that AT TIME ZONE itself would accept (an abbreviation, a POSIX rule, an offset): the app's own date code
--    only understands zone names, so they must never reach it.
do $$
declare v text;
begin
  foreach v in array array['No/Existe', 'america/new_york', 'PST', 'XYZ5', '+05', 'America/New_York; drop table x', ' America/New_York', '25:00'] loop
    if not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = v) then
      perform pg_temp.pon(jsonb_build_object('zona_horaria', v));
      perform pg_temp.es('invalid zone ' || quote_literal(v), pg_temp.zona(), 'America/New_York');
    end if;
  end loop;
end $$;

-- 4. Same answer as the old definition for EVERY name the server knows (the copy is complete) ...
do $$
declare r record; n int := 0;
begin
  if (select count(*) from routero_private.zonas_horarias) <> (select count(*) from pg_catalog.pg_timezone_names) or
     exists (select 1 from pg_catalog.pg_timezone_names z where not exists (select 1 from routero_private.zonas_horarias k where k.nombre = z.name)) then
    raise exception 'sondeo: zonas_horarias is not a complete copy of pg_timezone_names';
  end if;
  for r in select z.name from pg_catalog.pg_timezone_names z loop
    perform pg_temp.pon(jsonb_build_object('zona_horaria', r.name));
    if pg_temp.zona() is distinct from r.name then raise exception 'sondeo: valid zone % not returned', r.name; end if;
    n := n + 1;
  end loop;
  if n < 300 then raise exception 'sondeo: only % zone names checked', n; end if;
end $$;
--    ... and a valid name that is NOT in the copy (a zone added by a later server release) is still accepted through the server's list
delete from routero_private.zonas_horarias where nombre = 'Asia/Tokyo';
select pg_temp.pon('{"zona_horaria":"Asia/Tokyo"}'); select pg_temp.es('zone missing from the copy', pg_temp.zona(), 'Asia/Tokyo');
insert into routero_private.zonas_horarias(nombre) values ('Asia/Tokyo');

-- 5. "Today" follows the company's zone: Kiritimati (UTC+14) is always 1 or 2 calendar days ahead of Pago Pago (UTC-11)
do $$
declare a date; b date;
begin
  perform pg_temp.pon('{"zona_horaria":"Pacific/Kiritimati"}'); a := routero_private.hoy_empresa('e7000000-0000-0000-0000-000000000001');
  perform pg_temp.pon('{"zona_horaria":"Pacific/Pago_Pago"}');  b := routero_private.hoy_empresa('e7000000-0000-0000-0000-000000000001');
  if a <> (now() at time zone 'Pacific/Kiritimati')::date or b <> (now() at time zone 'Pacific/Pago_Pago')::date or (a - b) not in (1, 2) then
    raise exception 'sondeo: hoy_empresa does not follow the zone (% / %)', a, b;
  end if;
end $$;

-- 6. The usual call no longer reads the time-zone database: 400 calls (configured zone, then no zone) in well under a second.
--    The old definition needed several seconds for the same loop on any machine.
do $$
declare t0 timestamptz := clock_timestamp(); i int; ms numeric;
begin
  perform pg_temp.pon('{"zona_horaria":"America/Chicago"}');
  for i in 1..200 loop perform pg_temp.zona(); end loop;
  for i in 1..200 loop perform routero_private.zona_empresa('e7000000-0000-0000-0000-000000000002'); end loop;
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  if ms > 1000 then raise exception 'sondeo: 400 zona_empresa calls took % ms (the time-zone database is being read again?)', round(ms); end if;
end $$;

-- 7. Saving the zone is still strict (routero_aplicar, entity config), as the owner
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a7000000-0000-0000-0000-000000000001', true);
do $$
declare r jsonb; v int;
begin
  begin
    r := public.routero_aplicar('e7000000-0000-0000-0000-000000000001', gen_random_uuid(), 'config', 'e7000000-0000-0000-0000-000000000001', 0, '{"zona_horaria":"PST"}');
    raise exception 'sondeo: saving an abbreviation as the zone was accepted: %', r;
  exception when invalid_parameter_value then null;
  end;
  begin
    r := public.routero_aplicar('e7000000-0000-0000-0000-000000000001', gen_random_uuid(), 'config', 'e7000000-0000-0000-0000-000000000001', 0, '{"zona_horaria":"No/Existe"}');
    raise exception 'sondeo: saving an unknown zone was accepted: %', r;
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;

-- 8. The two indexes of the poll exist, are valid and have exactly these columns
do $$
declare r record;
begin
  for r in select * from (values ('public.ventas', 'ventas_empresa_id_creada_por_creada_en_idx', 'empresa_id,creada_por,creada_en'),
                                 ('public.rutas', 'rutas_empresa_id_chofer_id_idx', 'empresa_id,chofer_id')) as e(tabla, indice, columnas) loop
    if not exists (
      select 1 from pg_catalog.pg_index i join pg_catalog.pg_class c on c.oid = i.indexrelid
       where i.indrelid = r.tabla::regclass and c.relname = r.indice and i.indisvalid and i.indpred is null
         and (select string_agg(a.attname, ',' order by k.ord) from unnest(i.indkey) with ordinality k(attnum, ord)
                join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) = r.columnas) then
      raise exception 'sondeo: index % on % (%) is missing or different', r.indice, r.tabla, r.columnas;
    end if;
  end loop;
end $$;

-- 9. The copy of the zone names is not readable by the app's roles
do $$
begin
  if has_table_privilege('authenticated', 'routero_private.zonas_horarias', 'select') or has_table_privilege('anon', 'routero_private.zonas_horarias', 'select')
     or has_table_privilege('authenticated', 'routero_private.zonas_horarias', 'insert') then
    raise exception 'sondeo: zonas_horarias is open to anon/authenticated';
  end if;
end $$;
rollback;
