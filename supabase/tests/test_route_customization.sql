-- Tests for the driver view inside the CUSTOMIZATION (20261121000100): vistas.ruta.
-- Runs on the consolidated schema. Everything inside a transaction that's rolled back.
--   1. the validator accepts vistas.ruta (complete, partial and empty) and what's saved comes back the same
--   2. rejects mode, fields, keys and types that don't fit (22023) without changing anything
--   3. the earlier settings still apply (pos, inicio) and only config:empresa saves
begin;
insert into auth.users(id,email,email_confirmed_at)
  select ('a2000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid, 'pz' || n || '@p.com', now() from generate_series(1, 6) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a2000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
-- Company A: u1 owner, u2 dispatch (has config:empresa), u3 seller (doesn't). Company B: u4 owner.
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


-- ===== 1. It's accepted and saved
do $$
declare r jsonb; ruta jsonb := '{"modo":"zona","campos":{"direccion":true,"telefono":false,"saldo":true,"productos":true,"notas":false}}';
begin
  perform pg_temp.como(pg_temp.u(2));
  r := pg_temp.guardar(jsonb_build_object('v', 1, 'vistas', jsonb_build_object('ruta', ruta)));
  if r->>'estado' <> 'aplicada' then raise exception '1a debe aplicarse: %', r; end if;
  if public.routero_personalizacion(pg_temp.id('e2',1)) #> '{datos,vistas,ruta}' <> ruta then raise exception '1b lo guardado vuelve igual'; end if;
  perform pg_temp.guardar(jsonb_build_object('vistas', jsonb_build_object('ruta', '{}'::jsonb)));
  perform pg_temp.guardar(jsonb_build_object('vistas', jsonb_build_object('ruta', '{"modo":"lista"}'::jsonb)));
  perform pg_temp.guardar(jsonb_build_object('vistas', jsonb_build_object('ruta', '{"campos":{"telefono":false}}'::jsonb)));
  perform pg_temp.guardar(jsonb_build_object('vistas', jsonb_build_object('ruta', '{"campos":{}}'::jsonb)));
  perform pg_temp.guardar(pg_temp.valido() || jsonb_build_object('vistas', (pg_temp.valido()->'vistas') || jsonb_build_object('ruta', ruta)));
end $$;

-- ===== 2. What doesn't fit is rejected
do $$
declare ver0 integer; ver1 integer; malo text;
begin
  perform pg_temp.como(pg_temp.u(2));
  ver0 := (public.routero_personalizacion(pg_temp.id('e2',1))->>'version')::int;
  foreach malo in array array[
    '{"modo":"mapa"}', '{"modo":"Zona"}', '{"modo":null}', '{"modo":1}', '{"modo":["zona"]}',
    '{"campos":{"direccion":"true"}}', '{"campos":{"telefono":1}}', '{"campos":{"saldo":null}}', '{"campos":{"precio":true}}', '{"campos":{"productos":{"a":1}}}',
    '{"campos":[]}', '{"campos":"todo"}', '{"campos":null}', '{"extra":true}', '{"modo":"lista","orden":"az"}', '[]', '"zona"', 'null', '5', 'true'
  ] loop
    perform pg_temp.falla(format($f$select pg_temp.guardar(jsonb_build_object('vistas', jsonb_build_object('ruta', %L::jsonb)))$f$, malo), '22023');
  end loop;
  perform pg_temp.falla($f$select pg_temp.guardar('{"vistas":{"ruta":{"campos":{"telefono":false}},"otra":{}}}')$f$, '22023');
  perform pg_temp.falla($f$select pg_temp.guardar('{"vistas":{"chofer":{"modo":"zona"}}}')$f$, '22023');
  ver1 := (public.routero_personalizacion(pg_temp.id('e2',1))->>'version')::int;
  if ver1 <> ver0 then raise exception '2a un rechazo no cambia la versión (% -> %)', ver0, ver1; end if;
end $$;

-- ===== 3. The earlier settings stay the same and who can save
do $$
begin
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla($f$select pg_temp.guardar('{"vistas":{"pos":{"vista":"galaxia"}}}')$f$, '22023');
  perform pg_temp.falla($f$select pg_temp.guardar('{"vistas":{"inicio":["nada"]}}')$f$, '22023');
  perform pg_temp.guardar(pg_temp.valido());
  perform pg_temp.como(pg_temp.u(3));     -- seller: without config:empresa
  perform pg_temp.falla($f$select pg_temp.guardar('{"vistas":{"ruta":{"modo":"zona"}}}')$f$, '42501');
  perform pg_temp.como(pg_temp.u(4));     -- another company's owner
  perform pg_temp.falla($f$select pg_temp.guardar('{"vistas":{"ruta":{"modo":"zona"}}}')$f$, '42501');
  if not has_function_privilege('authenticated', 'public.routero_guardar_personalizacion(uuid,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'routero_private.validar_personalizacion(jsonb)', 'execute')
     or has_function_privilege('anon', 'routero_private.validar_personalizacion(jsonb)', 'execute') then raise exception '3a permisos del validador siguen cerrados'; end if;
end $$;
rollback;
