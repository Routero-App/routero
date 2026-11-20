-- Pruebas de la PERSONALIZACIÓN por empresa en el servidor (20261120000100). Corre sobre todas las migraciones de Routero.
-- Cualquier fallo lanza una excepción y detiene el script. Todo dentro de una transacción que se revierte.
--   1. solo config:empresa guarda; otro perfil, otra empresa, anon y una persona dada de baja no
--   2. la validación rechaza claves, tipos, valores y tamaños que no corresponden (y nada cambia)
--   3. guardar sube la versión; cada empresa ve solo lo suyo; routero_mis_membresias la trae
--   4. no hay escritura directa a la tabla y las funciones tienen los permisos justos
begin;
insert into auth.users(id,email,email_confirmed_at)
  select ('a2000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid, 'pz' || n || '@p.com', now() from generate_series(1, 6) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a2000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
-- Empresa A: u1 dueño, u2 despacho (tiene config:empresa), u3 vendedor (no la tiene). Empresa B: u4 dueño.
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e2',1),'Pers A',pg_temp.u(1)),(pg_temp.id('e2',2),'Pers B',pg_temp.u(4));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e2',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e2',1),pg_temp.u(2),'despacho',true),(pg_temp.id('e2',1),pg_temp.u(3),'vendedor',true),
 (pg_temp.id('e2',2),pg_temp.u(4),'dueno',true);

set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, true) $$;
create function pg_temp.q(sql text) returns bigint language plpgsql as $$
declare r bigint; begin reset role; execute sql into r; set local role authenticated; return r; end $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', left(sql, 160);
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: % (%)', sqlstate, codigo, sqlerrm, left(sql, 160); end if;
  end;
end $$;
create function pg_temp.guardar(p jsonb) returns jsonb language sql as
  $$ select public.routero_guardar_personalizacion('e2000000-0000-0000-0000-000000000001', p) $$;
create function pg_temp.valido() returns jsonb language sql as $$ select jsonb_build_object('v', 1,
  'vocabulario', jsonb_build_object('cliente', jsonb_build_object('s','Tienda','p','Tiendas','g','f'), 'unidad', jsonb_build_object('s','Paquete','p','Paquetes','g','m')),
  'modulos', jsonb_build_object('inventario', false, 'bloquearSinExistencias', false, 'camiones', false, 'sheets', false),
  'vistas', jsonb_build_object('pos', jsonb_build_object('vista','cuadricula','orden','az','foto',true,'existencias',false,'precio',true,'sku',true),
                               'inicio', jsonb_build_array('ventasHoy','ultimosTickets')),
  'recibo', jsonb_build_object('vendedor', false, 'notas', true),
  'aspecto', jsonb_build_object('tema','oscuro','fuente','grande')) $$;

-- ===== 1. Quién puede guardar
do $$
declare ea uuid := pg_temp.id('e2',1); r jsonb;
begin
  perform pg_temp.como(pg_temp.u(3));    -- vendedor: sin config:empresa
  perform pg_temp.falla($f$select pg_temp.guardar(pg_temp.valido())$f$, '42501');
  perform pg_temp.como(pg_temp.u(4));    -- dueño de OTRA empresa
  perform pg_temp.falla($f$select pg_temp.guardar(pg_temp.valido())$f$, '42501');
  if pg_temp.q('select count(*) from public.empresas where personalizacion_version <> 0') <> 0 then raise exception '1a nadie debió guardar'; end if;
  perform pg_temp.como(pg_temp.u(2));    -- despacho: la plantilla trae config:empresa
  r := pg_temp.guardar(pg_temp.valido());
  if r->>'estado' <> 'aplicada' or (r->>'version')::int <> 1 then raise exception '1b despacho guarda: %', r; end if;
end $$;
reset role;
update public.membresias set activa = false where empresa_id = pg_temp.id('e2',1) and usuario_id = pg_temp.u(2);
set local role authenticated;
do $$
begin
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla($f$select pg_temp.guardar(pg_temp.valido())$f$, '42501');
  if public.routero_personalizacion(pg_temp.id('e2',1)) is not null then raise exception '1c dado de baja no lee'; end if;
end $$;
reset role;
update public.membresias set activa = true where empresa_id = pg_temp.id('e2',1) and usuario_id = pg_temp.u(2);
set local role anon;
select pg_temp.falla($f$select public.routero_guardar_personalizacion('e2000000-0000-0000-0000-000000000001', '{}')$f$, '42501');
select pg_temp.falla($f$select public.routero_personalizacion('e2000000-0000-0000-0000-000000000001')$f$, '42501');
reset role;
set local role authenticated;

-- ===== 2. Validación: cada caso debe fallar con 22023 y no cambiar nada
do $$
declare v0 integer; malo jsonb;
  casos jsonb[] := array[
    '[]'::jsonb, '"texto"'::jsonb, '{"otra":1}'::jsonb, '{"v":"1"}'::jsonb, '{"v":0}'::jsonb, '{"v":100}'::jsonb,
    '{"vocabulario":[]}'::jsonb, '{"vocabulario":{"jefe":{"s":"Jefe"}}}'::jsonb, '{"vocabulario":{"cliente":{"x":"a"}}}'::jsonb,
    '{"vocabulario":{"cliente":{"s":""}}}'::jsonb, '{"vocabulario":{"cliente":{"s":"<b>Tienda</b>"}}}'::jsonb,
    jsonb_build_object('vocabulario', jsonb_build_object('cliente', jsonb_build_object('s', repeat('a', 31)))),
    '{"vocabulario":{"cliente":{"s":"Tienda","p":5}}}'::jsonb, '{"vocabulario":{"cliente":{"s":"Tienda","g":"x"}}}'::jsonb,
    '{"modulos":{"inventario":"si"}}'::jsonb, '{"modulos":{"minas":true}}'::jsonb, '{"modulos":[true]}'::jsonb,
    '{"vistas":{"pos":{"vista":"mosaico"}}}'::jsonb, '{"vistas":{"pos":{"orden":"azar"}}}'::jsonb, '{"vistas":{"pos":{"foto":"si"}}}'::jsonb,
    '{"vistas":{"pos":{"otra":1}}}'::jsonb, '{"vistas":{"extra":1}}'::jsonb, '{"vistas":{"inicio":["inventada"]}}'::jsonb, '{"vistas":{"inicio":"ventasHoy"}}'::jsonb,
    jsonb_build_object('vistas', jsonb_build_object('inicio', (select jsonb_agg('ventasHoy'::text) from generate_series(1, 21)))),
    '{"recibo":{"logo":true}}'::jsonb, '{"recibo":{"vendedor":"no"}}'::jsonb,
    '{"aspecto":{"tema":"rosa"}}'::jsonb, '{"aspecto":{"fuente":"comic"}}'::jsonb, '{"aspecto":{"color":"#fff"}}'::jsonb,
    jsonb_build_object('vocabulario', jsonb_build_object('cliente', jsonb_build_object('s', 'ok')), 'recibo', (select jsonb_object_agg('c' || n, repeat('x', 400)) from generate_series(1, 60) n))
  ];
begin
  perform pg_temp.como(pg_temp.u(1));
  v0 := (public.routero_personalizacion(pg_temp.id('e2',1))->>'version')::int;
  foreach malo in array casos loop
    begin
      perform pg_temp.guardar(malo);
      raise exception 'NO FALLO: %', left(malo::text, 120);
    exception when others then
      if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
      if sqlstate <> '22023' then raise exception '2a esperaba 22023 y fue % (%) para %', sqlstate, sqlerrm, left(malo::text, 120); end if;
    end;
  end loop;
  if (public.routero_personalizacion(pg_temp.id('e2',1))->>'version')::int <> v0 then raise exception '2b la versión no debió cambiar'; end if;
  perform pg_temp.falla($f$select public.routero_guardar_personalizacion(null, '{}')$f$, '22023');
  -- lo válido y lo parcial sí pasan (el cliente completa con lo de fábrica)
  perform pg_temp.guardar('{}'); perform pg_temp.guardar('{"v":1,"modulos":{"inventario":true}}');
end $$;

-- ===== 3. Versión, aislamiento entre empresas y mis_membresias
do $$
declare r jsonb; m jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  r := pg_temp.guardar(pg_temp.valido());
  if (r->>'version')::int <> 4 then raise exception '3a la versión sube en cada guardado (1 del despacho + 2 parciales + este = 4): %', r; end if;
  r := public.routero_personalizacion(pg_temp.id('e2',1));
  if r #>> '{datos,vocabulario,cliente,s}' <> 'Tienda' or r #>> '{datos,aspecto,tema}' <> 'oscuro' or (r #>> '{datos,modulos,inventario}') <> 'false' then raise exception '3b lo guardado se lee igual: %', r; end if;
  -- la vendedora de la misma empresa lo lee (lo ven todos los dispositivos), pero no lo cambia
  perform pg_temp.como(pg_temp.u(3));
  if public.routero_personalizacion(pg_temp.id('e2',1))->>'version' <> r->>'version' then raise exception '3c el vendedor lee lo de su empresa'; end if;
  m := public.routero_mis_membresias()->0;
  if m->'personalizacion' <> r->'datos' or (m->>'personalizacion_version')::int <> (r->>'version')::int then raise exception '3d mis_membresias trae la personalización: %', m; end if;
  if m->'marca' is null or m #>> '{perfil,nombre}' is null then raise exception '3e mis_membresias conserva marca y perfil'; end if;
  -- la otra empresa no ve nada de A y la suya sigue sin personalizar
  perform pg_temp.como(pg_temp.u(4));
  if public.routero_personalizacion(pg_temp.id('e2',1)) is not null then raise exception '3f B no debe leer A'; end if;
  m := public.routero_mis_membresias()->0;
  if m->'personalizacion' <> '{}'::jsonb or (m->>'personalizacion_version')::int <> 0 or m->>'empresa' <> 'Pers B' then raise exception '3g B sigue de fábrica: %', m; end if;
end $$;

-- ===== 4. Sin escritura directa y permisos de las funciones
do $$
declare n bigint;
begin
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla($f$update public.empresas set personalizacion = '{"modulos":{"inventario":true}}' where id = 'e2000000-0000-0000-0000-000000000001'$f$, '42501');
  perform pg_temp.falla($f$update public.empresas set personalizacion_version = 99 where id = 'e2000000-0000-0000-0000-000000000001'$f$, '42501');
  perform pg_temp.falla($f$select routero_private.validar_personalizacion('{}')$f$, '42501');
  if not has_function_privilege('authenticated', 'public.routero_guardar_personalizacion(uuid,jsonb)', 'execute') then raise exception '4a authenticated debe poder guardar (la función exige el permiso)'; end if;
  if has_function_privilege('anon', 'public.routero_guardar_personalizacion(uuid,jsonb)', 'execute') or has_function_privilege('anon', 'public.routero_personalizacion(uuid)', 'execute')
     or has_function_privilege('anon', 'routero_private.guardar_personalizacion(uuid,jsonb)', 'execute') then raise exception '4b anon no ejecuta nada de esto'; end if;
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'routero_private' and p.proname in ('guardar_personalizacion','validar_personalizacion')
      and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)
           or p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'));
  if n <> 0 then raise exception '4c funciones sin permisos cerrados o sin search_path fijo'; end if;
end $$;
rollback;
