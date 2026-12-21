-- Tests for customer and product CUSTOM FIELDS on the server (20261123000500 and 20261123000600). Runs on the consolidated schema.
-- Any failure raises an exception and stops the script. Everything inside a transaction that's rolled back.
--   1. The definition travels in the customization: only config:empresa saves it; structure, types and sizes are validated
--   2. The values live in the row's datos.campos: clientes:editar / catalogo:editar still rule; key, type and size are validated
--   4. PRODUCT fields also require catalogo:editar when saving the customization (20261123000600); customers still use config:empresa
--   3. A later edit (another customer field) keeps the values; the earlier rows without "campos" stay the same; closed functions
begin;
insert into auth.users(id,email,email_confirmed_at)
  select ('a3000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid, 'cp' || n || '@p.com', now() from generate_series(1, 6) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a3000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
-- Company A: u1 owner, u2 dispatch, u3 seller, u4 driver. Company B: u5 owner.
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e3',1),'Campos A',pg_temp.u(1)),(pg_temp.id('e3',2),'Campos B',pg_temp.u(5));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e3',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e3',1),pg_temp.u(2),'despacho',true),(pg_temp.id('e3',1),pg_temp.u(3),'vendedor',true),
 (pg_temp.id('e3',1),pg_temp.u(4),'chofer',true),(pg_temp.id('e3',2),pg_temp.u(5),'dueno',true);
insert into public.clientes(empresa_id,id,datos) values (pg_temp.id('e3',1),pg_temp.id('c3',1),'{"nombre":"Cliente uno"}'),(pg_temp.id('e3',2),pg_temp.id('c3',2),'{"nombre":"De otra empresa"}');
insert into public.productos(empresa_id,id,datos) values (pg_temp.id('e3',1),pg_temp.id('b3',1),'{"nombre":"Producto uno"}');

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
  $$ select public.routero_guardar_personalizacion('e3000000-0000-0000-0000-000000000001', p) $$;
create function pg_temp.campo(id text, etq text, tipo text default 'texto', extra jsonb default '{}') returns jsonb language sql as
  $$ select jsonb_build_object('id', id, 'etiqueta', etq, 'tipo', tipo, 'requerido', false, 'activo', true) || extra $$;
-- applies some changes to a row with whatever version it has now (as the client does)
create function pg_temp.aplicar(ent text, id uuid, cambios jsonb, op integer) returns jsonb language plpgsql as $$
declare ver integer;
begin
  ver := pg_temp.q(format('select version from public.%I where empresa_id = %L and id = %L', ent, pg_temp.id('e3',1), id));
  return public.routero_aplicar(pg_temp.id('e3',1), pg_temp.id('0c', op), ent, id, ver, cambios);
end $$;

-- ===== 1. Field definition (personalizacion.campos)
do $$
declare r jsonb; v0 integer; malo jsonb;
  casos jsonb[] := array[
    '{"campos":[]}'::jsonb, '{"campos":"x"}'::jsonb, '{"campos":{"otros":[]}}'::jsonb, '{"campos":{"clientes":{}}}'::jsonb, '{"campos":{"clientes":["x"]}}'::jsonb,
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fabcd', 'Ok') - 'id'))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('Fabcd', 'Mayuscula')))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fab', 'Corto')))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fabcd', 'Uno'), pg_temp.campo('fabcd', 'Repetido')))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fabcd', '')))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fabcd', '   ')))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fabcd', '<b>x</b>')))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fabcd', repeat('a', 41))))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fabcd', 'Tipo', 'fecha')))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fabcd', 'Req', 'texto', '{"requerido":"si"}')))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fabcd', 'Act', 'texto', '{"activo":1}')))),
    jsonb_build_object('campos', jsonb_build_object('clientes', jsonb_build_array(pg_temp.campo('fabcd', 'Extra', 'texto', '{"orden":1}')))),
    jsonb_build_object('campos', jsonb_build_object('productos', (select jsonb_agg(pg_temp.campo('f' || lpad(n::text, 4, '0'), 'Campo ' || n)) from generate_series(1, 21) n)))
  ];
begin
  perform pg_temp.como(pg_temp.u(3));    -- seller: without config:empresa
  perform pg_temp.falla($f$select pg_temp.guardar('{"campos":{"clientes":[]}}')$f$, '42501');
  perform pg_temp.como(pg_temp.u(5));    -- owner of ANOTHER company
  perform pg_temp.falla($f$select pg_temp.guardar('{"campos":{"clientes":[]}}')$f$, '42501');
  perform pg_temp.como(pg_temp.u(1));
  v0 := (public.routero_personalizacion(pg_temp.id('e3',1))->>'version')::int;
  foreach malo in array casos loop
    perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', malo::text), '22023');
  end loop;
  if (public.routero_personalizacion(pg_temp.id('e3',1))->>'version')::int <> v0 then raise exception '1a un rechazo no cambia la versión'; end if;
  -- what's valid: two lists, three types, deactivated and required, and next to the other customization keys
  r := pg_temp.guardar(jsonb_build_object('v', 1, 'aspecto', jsonb_build_object('tema', 'oscuro'), 'campos', jsonb_build_object(
    'clientes', jsonb_build_array(pg_temp.campo('fabcd1', 'Birthday', 'texto'), pg_temp.campo('fabcd2', 'Credit limit', 'numero', '{"requerido":true}'), pg_temp.campo('fabcd3', 'Tax exempt', 'sino', '{"activo":false}')),
    'productos', jsonb_build_array(pg_temp.campo('fprod1', 'Shelf life (days)', 'numero')))));
  if r->>'estado' <> 'aplicada' then raise exception '1b no guardó: %', r; end if;
  r := public.routero_personalizacion(pg_temp.id('e3',1));
  if jsonb_array_length(r #> '{datos,campos,clientes}') <> 3 or r #>> '{datos,campos,clientes,1,etiqueta}' <> 'Credit limit' or r #>> '{datos,campos,productos,0,id}' <> 'fprod1' then raise exception '1c se lee igual: %', r; end if;
  -- a company without fields keeps saving the same as always (without the key)
  r := pg_temp.guardar('{"v":1}');
  if (r->>'estado') <> 'aplicada' then raise exception '1d sin campos sigue valiendo'; end if;
  -- Restore definitions used by the value tests, including inactive historical values.
  perform pg_temp.guardar(jsonb_build_object('campos', jsonb_build_object(
    'clientes', jsonb_build_array(pg_temp.campo('fabcd1', 'Birthday', 'texto'), pg_temp.campo('fabcd2', 'Credit limit', 'numero', '{"requerido":true}'), pg_temp.campo('fabcd3', 'Tax exempt', 'sino', '{"activo":false}')),
    'productos', jsonb_build_array(pg_temp.campo('fprod1', 'Shelf life (days)', 'numero')))));
end $$;

-- ===== 2. Values in the customer's and the product's row
do $$
declare e uuid := pg_temp.id('e3',1); c uuid := pg_temp.id('c3',1); b uuid := pg_temp.id('b3',1); r jsonb; malo jsonb;
  malos jsonb[] := array[
    '{"campos":[]}'::jsonb, '{"campos":"x"}'::jsonb, '{"campos":null}'::jsonb, '{"campos":{"Birthday":"x"}}'::jsonb, '{"campos":{"f1":"x"}}'::jsonb,
    '{"campos":{"fabcd1":null}}'::jsonb, '{"campos":{"fabcd1":["a"]}}'::jsonb, '{"campos":{"fabcd1":{"a":1}}}'::jsonb,
    jsonb_build_object('campos', jsonb_build_object('fabcd1', repeat('a', 201))),
    jsonb_build_object('campos', jsonb_build_object('fabcd1', E'linea\nnueva')),
    '{"campos":{"fabcd2":1000000000000}}'::jsonb, '{"campos":{"fabcd2":-1000000000000}}'::jsonb,
    jsonb_build_object('campos', (select jsonb_object_agg('f' || lpad(n::text, 4, '0'), 'x') from generate_series(1, 61) n))
  ];
begin
  perform pg_temp.como(pg_temp.u(1));
  r := pg_temp.aplicar('clientes', c, '{"campos":{"fabcd1":"May 3","fabcd2":2500.5,"fabcd3":true}}', 1);
  if r->>'estado' <> 'aplicada' then raise exception '2a el dueño guarda valores: %', r; end if;
  if pg_temp.q(format($q$select count(*) from public.clientes where id = %L and datos #>> '{campos,fabcd1}' = 'May 3' and (datos #>> '{campos,fabcd2}')::numeric = 2500.5 and (datos #> '{campos,fabcd3}') = 'true'::jsonb and datos->>'nombre' = 'Cliente uno'$q$, c)) <> 1 then raise exception '2b valores por id en la fila'; end if;
  perform pg_temp.como(pg_temp.u(3));    -- vendedor: tiene clientes:editar
  r := pg_temp.aplicar('clientes', c, '{"campos":{"fabcd1":"May 4","fabcd2":0,"fabcd3":false}}', 2);
  if r->>'estado' <> 'aplicada' then raise exception '2c el vendedor edita valores del cliente: %', r; end if;
  perform pg_temp.como(pg_temp.u(1));
  foreach malo in array malos loop
    perform pg_temp.falla(format('select pg_temp.aplicar(%L, %L, %L::jsonb, 900)', 'clientes', c, malo::text), '22023');
    perform pg_temp.falla(format('select pg_temp.aplicar(%L, %L, %L::jsonb, 901)', 'productos', b, malo::text), '22023');
  end loop;
  if pg_temp.q(format($q$select count(*) from public.clientes where id = %L and datos #>> '{campos,fabcd1}' = 'May 4'$q$, c)) <> 1 then raise exception '2d un rechazo no cambia la fila'; end if;
  -- products: only catalogo:editar (the owner yes; dispatch and the seller no)
  r := pg_temp.aplicar('productos', b, '{"campos":{"fprod1":30}}', 3);
  if r->>'estado' <> 'aplicada' then raise exception '2e el dueño guarda valores del producto: %', r; end if;
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format('select pg_temp.aplicar(%L, %L, %L::jsonb, 902)', 'productos', b, '{"campos":{"fprod1":99}}'), '42501');
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format('select pg_temp.aplicar(%L, %L, %L::jsonb, 903)', 'productos', b, '{"campos":{"fprod1":99}}'), '42501');
  -- the driver doesn't edit customers; a foreign owner doesn't touch another company's row
  perform pg_temp.como(pg_temp.u(4));
  perform pg_temp.falla(format('select pg_temp.aplicar(%L, %L, %L::jsonb, 904)', 'clientes', c, '{"campos":{"fabcd1":"x"}}'), '42501');
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format('select public.routero_aplicar(%L, %L, %L, %L, 1, %L::jsonb)', e, pg_temp.id('0c', 905), 'clientes', c, '{"campos":{"fabcd1":"x"}}'), '42501');
  if pg_temp.q(format($q$select count(*) from public.productos where id = %L and (datos #>> '{campos,fprod1}')::int = 30$q$, b)) <> 1 then raise exception '2f el producto conserva el valor del dueño'; end if;
end $$;

-- ===== 3. An edit of another field keeps the values; the earlier rows without "campos" stay the same; closed functions
do $$
declare c uuid := pg_temp.id('c3',1); r jsonb;
begin
  perform pg_temp.como(pg_temp.u(3));
  r := pg_temp.aplicar('clientes', c, '{"telefono":"215-555-0100"}', 10);
  if r->>'estado' <> 'aplicada' then raise exception '3a editar el teléfono: %', r; end if;
  if pg_temp.q(format($q$select count(*) from public.clientes where id = %L and datos #>> '{campos,fabcd1}' = 'May 4' and datos->>'telefono' = '215-555-0100'$q$, c)) <> 1 then raise exception '3b los valores se conservan'; end if;
  perform pg_temp.falla(format('select pg_temp.aplicar(%L, %L, %L::jsonb, 911)', 'clientes', c, '{"otra":1}'), '22023');
  if has_function_privilege('authenticated', 'routero_private.validar_cambios(uuid,text,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'routero_private.v_solo_claves(jsonb,text[],text)', 'execute')
     or has_function_privilege('anon', 'routero_private.validar_personalizacion_sin_campos(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'routero_private.validar_personalizacion(jsonb)', 'execute') then raise exception '3c las funciones del validador siguen cerradas'; end if;
end $$;

-- ===== 4. Product fields: changing the list requires catalogo:editar besides config:empresa (20261123000600)
do $$
declare e uuid := pg_temp.id('e3',1); r jsonb; prod jsonb; cli jsonb; v0 integer;
begin
  prod := jsonb_build_array(pg_temp.campo('fprod1', 'Shelf life (days)', 'numero'));
  cli  := jsonb_build_array(pg_temp.campo('fabcd1', 'Birthday'));
  -- we start from a company without product fields
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.guardar(jsonb_build_object('campos', jsonb_build_object('clientes', cli)));
  -- dispatch (config:empresa, without catalogo:editar)
  perform pg_temp.como(pg_temp.u(2));
  r := pg_temp.guardar(jsonb_build_object('campos', jsonb_build_object('clientes', cli || jsonb_build_array(pg_temp.campo('fabcd2', 'Nickname')))));
  if r->>'estado' <> 'aplicada' then raise exception '4a el despacho guarda campos de clientes sin tocar productos: %', r; end if;
  r := pg_temp.guardar(jsonb_build_object('campos', jsonb_build_object('clientes', cli, 'productos', '[]'::jsonb)));
  if r->>'estado' <> 'aplicada' then raise exception '4b productos vacío = ausente: %', r; end if;
  v0 := (public.routero_personalizacion(e)->>'version')::int;
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', jsonb_build_object('campos', jsonb_build_object('clientes', cli, 'productos', prod))::text), '42501');  -- agregar
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', jsonb_build_object('campos', jsonb_build_object('productos', prod))::text), '42501');
  if (public.routero_personalizacion(e)->>'version')::int <> v0 then raise exception '4c un rechazo no cambia la versión'; end if;
  -- the owner (catalogo:editar) can
  perform pg_temp.como(pg_temp.u(1));
  r := pg_temp.guardar(jsonb_build_object('campos', jsonb_build_object('clientes', cli, 'productos', prod)));
  if r->>'estado' <> 'aplicada' then raise exception '4d el dueño agrega un campo de producto: %', r; end if;
  -- already saved: dispatch can repeat it as is (together with customer changes), but not rename, reorder, deactivate or remove
  perform pg_temp.como(pg_temp.u(2));
  r := pg_temp.guardar(jsonb_build_object('campos', jsonb_build_object('clientes', cli || jsonb_build_array(pg_temp.campo('fabcd3', 'Otro')), 'productos', prod)));
  if r->>'estado' <> 'aplicada' then raise exception '4e repetir productos igual vale: %', r; end if;
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', jsonb_build_object('campos', jsonb_build_object('productos', jsonb_build_array(pg_temp.campo('fprod1', 'Renombrado', 'numero'))))::text), '42501');
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', jsonb_build_object('campos', jsonb_build_object('productos', jsonb_build_array(pg_temp.campo('fprod1', 'Shelf life (days)', 'numero', '{"activo":false}'))))::text), '42501');
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', jsonb_build_object('campos', jsonb_build_object('productos', jsonb_build_array(prod->0, pg_temp.campo('fprod2', 'Otro'))))::text), '42501');
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', jsonb_build_object('campos', jsonb_build_object('productos', '[]'::jsonb))::text), '42501');   -- quitar todos
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', '{"v":1}'), '42501');                                                                           -- without the key = empty it
  -- reordering requires the permission; the owner can
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.guardar(jsonb_build_object('campos', jsonb_build_object('productos', jsonb_build_array(prod->0, pg_temp.campo('fprod2', 'Segundo')))));
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', jsonb_build_object('campos', jsonb_build_object('productos', jsonb_build_array(pg_temp.campo('fprod2', 'Segundo'), prod->0)))::text), '42501');
  -- the rest stay as before: the seller (without config:empresa) and a foreign owner, 42501; the owner, validation 22023
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', jsonb_build_object('campos', jsonb_build_object('clientes', cli))::text), '42501');
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', jsonb_build_object('campos', jsonb_build_object('productos', prod))::text), '42501');
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format('select pg_temp.guardar(%L::jsonb)', jsonb_build_object('campos', jsonb_build_object('productos', '"x"'::jsonb))::text), '22023');
  if has_function_privilege('authenticated', 'routero_private.guardar_personalizacion_sin_catalogo(uuid,jsonb)', 'execute') then raise exception '4f la función interna sigue cerrada'; end if;
  if not has_function_privilege('authenticated', 'routero_private.guardar_personalizacion(uuid,jsonb)', 'execute') then raise exception '4g el envoltorio sigue abierto a authenticated'; end if;
end $$;
rollback;
