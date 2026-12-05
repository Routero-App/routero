-- Plan in the read and "read these rows again" (migration 20261205000500). Any failure raises and stops the script; rolled back.
--   1. routero_cambios_desde carries "plan" (the same JSON routero_acceso_plan returns, for every role) and empresa.personalizacion_version.
--   2. routero_filas(p_empresa, p_entidad, p_ids, p_revision): only the asked ids, with EXACTLY the visibility of cambios_desde (for each
--      role the rows it returns for the ids that cambios_desde shows are identical; what cambios_desde hides it hides), tombstones included,
--      children of the root (productos -> variantes, rutas -> paradas), no plan key, strict arguments, another company refused, anon closed.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('a8600000-0000-0000-0000-000000000001','sp-dueno@x.com',now()),
 ('a8600000-0000-0000-0000-000000000002','sp-despacho@x.com',now()),
 ('a8600000-0000-0000-0000-000000000003','sp-vendedor@x.com',now()),
 ('a8600000-0000-0000-0000-000000000004','sp-chofer@x.com',now()),
 ('a8600000-0000-0000-0000-000000000005','sp-chofer2@x.com',now()),
 ('a8600000-0000-0000-0000-000000000006','sp-otro@x.com',now());
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a8600000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e6',1),'Sync plan',pg_temp.u(1)),(pg_temp.id('e6',2),'Otra',pg_temp.u(6));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e6',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e6',1),pg_temp.u(2),'despacho',true),(pg_temp.id('e6',1),pg_temp.u(3),'vendedor',true),
 (pg_temp.id('e6',1),pg_temp.u(4),'chofer',true),(pg_temp.id('e6',1),pg_temp.u(5),'chofer',true),(pg_temp.id('e6',2),pg_temp.u(6),'dueno',true);
insert into public.clientes(empresa_id,id,datos) values (pg_temp.id('e6',1),pg_temp.id('c6',1),'{"activo":true,"nombre":"Uno"}'),
  (pg_temp.id('e6',1),pg_temp.id('c6',2),'{"activo":true,"nombre":"Dos"}');
insert into public.productos(empresa_id,id,datos) values (pg_temp.id('e6',1),pg_temp.id('b6',1),'{"nombre":"Producto"}'),
  (pg_temp.id('e6',1),pg_temp.id('b6',2),'{"nombre":"Otro producto"}');
insert into public.variantes(empresa_id,id,producto_id,datos) values (pg_temp.id('e6',1),pg_temp.id('d6',1),pg_temp.id('b6',1),'{"tamano":"Caja"}'),
  (pg_temp.id('e6',1),pg_temp.id('d6',2),pg_temp.id('b6',1),'{"tamano":"Media"}'),(pg_temp.id('e6',1),pg_temp.id('d6',3),pg_temp.id('b6',2),'{"tamano":"Caja"}');
insert into public.camiones(empresa_id,id,datos) values (pg_temp.id('e6',1),pg_temp.id('f6',1),'{"nombre":"Camión 1","activo":true}'),
  (pg_temp.id('e6',1),pg_temp.id('f6',2),'{"nombre":"Camión 2","activo":true}');

set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub',u::text,true) $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', left(sql,200);
  exception when others then
    if sqlstate='P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate<>codigo then raise exception 'codigo % esperado %, mensaje: % (%)',sqlstate,codigo,sqlerrm,left(sql,200); end if;
  end;
end $$;
create function pg_temp.q(sql text) returns text language plpgsql as $$
declare r text; begin reset role; execute sql into r; set local role authenticated; return r; end $$;
create function pg_temp.exec(sql text) returns void language plpgsql as $$
begin reset role; execute sql; set local role authenticated; end $$;
create function pg_temp.fila(c jsonb, entidad text, id uuid) returns jsonb language sql as
  $$ select e->'fila' from jsonb_array_elements(c->'cambios') e where e->>'entidad' = entidad and e->>'id' = id::text order by (e->>'revision')::bigint desc limit 1 $$;
-- (entidad,id,revision,baja) of a response, as a sorted text
create function pg_temp.claves(c jsonb, entidad text default null, ids uuid[] default null, sin_bajas boolean default false) returns text language sql as
  $$ select coalesce(string_agg((e->>'entidad')||':'||(e->>'id')||':'||(e->>'revision')||':'||(e->>'baja'), ',' order by e->>'entidad', e->>'id'), '')
       from jsonb_array_elements(c->'cambios') e
      where (entidad is null or e->>'entidad' = entidad) and (ids is null or (e->>'id')::uuid = any (ids)) and not (sin_bajas and (e->>'baja')::boolean) $$;

do $$
declare
  ea uuid := pg_temp.id('e6',1); eb uuid := pg_temp.id('e6',2); c jsonb; f jsonb; r jsonb; x text; i integer; rol integer;
  venta uuid := pg_temp.id('e6',1); ruta uuid := pg_temp.id('f6',1); parada uuid := pg_temp.id('f6',2); hoy text;
  ents text[] := array['config','clientes','productos','variantes','camiones','rutas','paradas','movimientos'];
  ids uuid[]; ent text;
begin
  hoy := pg_temp.q('select routero_private.hoy_empresa('''||ea||''')::text');
  -- a sale, a route for chofer 1 (stop), so that rutas/paradas exist
  perform pg_temp.como(pg_temp.u(1));
  r := public.routero_venta_confirmar(ea,pg_temp.id('0f',1),jsonb_build_object('id',venta,'cliente_id',pg_temp.id('c6',1),
    'lineas',jsonb_build_array(jsonb_build_object('id',pg_temp.id('1a',1),'variante_id',pg_temp.id('d6',1),'cantidad',1,'precio_centavos',1000))));
  if r->>'estado' <> 'aplicada' then raise exception 'venta: %', r; end if;
  perform pg_temp.como(pg_temp.u(2));
  r := public.routero_ruta_guardar(ea,pg_temp.id('0d',1),0,jsonb_build_object('id',ruta,'camion_id',pg_temp.id('f6',1),
    'chofer_id',pg_temp.u(4),'fecha',hoy,'paradas',jsonb_build_array(jsonb_build_object('id',parada,'venta_id',venta))));
  if r->>'estado' <> 'aplicada' then raise exception 'ruta: %', r; end if;

  -- 1. plan and personalizacion_version travel with the read
  for rol in 1..5 loop
    perform pg_temp.como(pg_temp.u(rol));
    c := public.routero_cambios_desde(ea, 0, 500);
    if c->'plan' is null or jsonb_typeof(c->'plan') <> 'object' then raise exception '1a rol %: sin plan: %', rol, left(c::text,300); end if;
    if c->'plan' is distinct from public.routero_acceso_plan(ea) then raise exception '1b rol %: el plan de la lectura no es el de routero_acceso_plan: % / %', rol, c->'plan', public.routero_acceso_plan(ea); end if;
    if jsonb_typeof(c->'plan'->'solo_lectura') <> 'boolean' then raise exception '1c rol %: solo_lectura no es booleano: %', rol, c->'plan'; end if;
    if c->'plan' ? 'mensual_centavos' or c->'plan' ? 'contacto' then raise exception '1d rol %: el plan trae precios o contacto', rol; end if;
    if (c->'empresa'->>'personalizacion_version')::integer <> 0 then raise exception '1e rol %: versión %', rol, c->'empresa'; end if;
  end loop;
  -- a later page and an empty read also carry it; a cursor ahead of the server is an error without plan (nothing to apply)
  c := public.routero_cambios_desde(ea, (c->>'revision')::bigint, 500);
  if c->'plan' is null or c->>'estado' <> 'ok' then raise exception '1f lectura vacía sin plan: %', c; end if;
  perform pg_temp.exec('update public.empresas set personalizacion_version = 7 where id = '''||ea||'''');
  perform pg_temp.como(pg_temp.u(3));
  c := public.routero_cambios_desde(ea, 0, 500);
  if (c->'empresa'->>'personalizacion_version')::integer <> 7 then raise exception '1g la versión no viaja: %', c->'empresa'; end if;
  perform pg_temp.como(pg_temp.u(6));
  c := public.routero_cambios_desde(eb, 0, 500);
  if (c->'empresa'->>'personalizacion_version')::integer <> 0 then raise exception '1h otra empresa: %', c->'empresa'; end if;
  perform pg_temp.falla(format('select public.routero_cambios_desde(%L, 0, 500)', ea), '42501');
  -- the plan follows the subscription: a suspended company reads as read-only in the same answer
  x := pg_temp.q('select estado from routero_private.suscripciones where empresa_id = '''||ea||'''');
  perform pg_temp.exec('update routero_private.suscripciones set estado = ''suspendida'' where empresa_id = '''||ea||'''');
  perform pg_temp.como(pg_temp.u(3));
  c := public.routero_cambios_desde(ea, 0, 500);
  if c->'plan' is distinct from public.routero_acceso_plan(ea) or (c->'plan'->>'solo_lectura')::boolean is not true then raise exception '1i plan suspendido: %', c->'plan'; end if;
  perform pg_temp.exec('update routero_private.suscripciones set estado = '''||x||''' where empresa_id = '''||ea||'''');
  raise notice 'SYNC PLAN 1 plan y versión en la lectura: OK';

  -- 2. routero_filas: only the asked ids
  perform pg_temp.como(pg_temp.u(1));
  f := public.routero_filas(ea, 'clientes', array[pg_temp.id('c6',1)]);
  if f->>'estado' <> 'ok' or f ? 'plan' or jsonb_array_length(f->'cambios') <> 1 or f->'cambios'->0->>'id' <> pg_temp.id('c6',1)::text then raise exception '2a un cliente: %', f; end if;
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.claves(f) <> pg_temp.claves(c, 'clientes', array[pg_temp.id('c6',1)]) then raise exception '2b distinta fila que cambios_desde: % / %', pg_temp.claves(f), pg_temp.claves(c,'clientes'); end if;
  if f->'cambios'->0 is distinct from (select e from jsonb_array_elements(c->'cambios') e where e->>'entidad'='clientes' and e->>'id'=pg_temp.id('c6',1)::text) then raise exception '2c la fila no es idéntica'; end if;
  f := public.routero_filas(ea, 'clientes', array[pg_temp.id('c6',1), pg_temp.id('c6',2)]);
  if jsonb_array_length(f->'cambios') <> 2 then raise exception '2d dos clientes: %', f; end if;
  f := public.routero_filas(ea, 'clientes', array[pg_temp.id('c6',9)]);          -- unknown id: nothing
  if f->>'estado' <> 'ok' or jsonb_array_length(f->'cambios') <> 0 then raise exception '2e id desconocido: %', f; end if;
  -- the root brings its children: productos -> variantes, rutas -> paradas
  f := public.routero_filas(ea, 'productos', array[pg_temp.id('b6',1)]);
  if pg_temp.claves(f, 'variantes') <> pg_temp.claves(c, 'variantes', array[pg_temp.id('d6',1), pg_temp.id('d6',2)]) or (select count(*) from jsonb_array_elements(f->'cambios') e where e->>'entidad'='variantes') <> 2 then raise exception '2f producto sin sus variantes: %', f; end if;
  if (select count(*) from jsonb_array_elements(f->'cambios') e where e->>'entidad'='productos') <> 1
     or exists (select 1 from jsonb_array_elements(f->'cambios') e where e->>'id' in (pg_temp.id('d6',3)::text, pg_temp.id('b6',2)::text)) then raise exception '2g trae filas de otro producto: %', f; end if;
  f := public.routero_filas(ea, 'variantes', array[pg_temp.id('d6',2)]);
  if jsonb_array_length(f->'cambios') <> 1 or f->'cambios'->0->>'entidad' <> 'variantes' then raise exception '2h una variante: %', f; end if;
  -- movements travel with their variant / product (a refused deletion gives them back too)
  perform public.routero_inventario_registrar(ea, pg_temp.id('0b',1), jsonb_build_object('tipo','entrada','lineas',
    jsonb_build_array(jsonb_build_object('id', pg_temp.id('1c',1), 'variante_id', pg_temp.id('d6',1), 'unidades', 5),
                      jsonb_build_object('id', pg_temp.id('1c',2), 'variante_id', pg_temp.id('d6',3), 'unidades', 7))));
  f := public.routero_filas(ea, 'variantes', array[pg_temp.id('d6',1)]);
  if (select count(*) from jsonb_array_elements(f->'cambios') e where e->>'entidad'='movimientos' and e->>'id' = pg_temp.id('1c',1)::text) <> 1
     or exists (select 1 from jsonb_array_elements(f->'cambios') e where e->>'id' = pg_temp.id('1c',2)::text) then raise exception '2f2 movimientos de la variante: %', f; end if;
  f := public.routero_filas(ea, 'productos', array[pg_temp.id('b6',1)]);
  if (select count(*) from jsonb_array_elements(f->'cambios') e where e->>'entidad'='movimientos' and e->>'id' = pg_temp.id('1c',1)::text) <> 1
     or exists (select 1 from jsonb_array_elements(f->'cambios') e where e->>'id' = pg_temp.id('1c',2)::text) then raise exception '2f3 movimientos del producto: %', f; end if;
  f := public.routero_filas(ea, 'movimientos', array[pg_temp.id('1c',2)]);
  if jsonb_array_length(f->'cambios') <> 1 then raise exception '2f4 un movimiento: %', f; end if;
  f := public.routero_filas(ea, 'rutas', array[ruta]);
  if (select count(*) from jsonb_array_elements(f->'cambios') e where e->>'entidad'='rutas') <> 1 or (select count(*) from jsonb_array_elements(f->'cambios') e where e->>'entidad'='paradas' and e->>'id'=parada::text) <> 1 then raise exception '2i ruta y su parada: %', f; end if;
  f := public.routero_filas(ea, 'config', array[ea]);
  if jsonb_array_length(f->'cambios') > 1 or (jsonb_array_length(f->'cambios') = 1 and f->'cambios'->0->>'entidad' <> 'config') then raise exception '2j config: %', f; end if;
  -- a tombstone for a deleted row
  perform public.routero_variante_borrar(ea, pg_temp.id('0e',1), pg_temp.id('d6',2));
  f := public.routero_filas(ea, 'variantes', array[pg_temp.id('d6',2)]);
  if jsonb_array_length(f->'cambios') <> 1 or (f->'cambios'->0->>'baja')::boolean is not true then raise exception '2k lápida: %', f; end if;
  -- the revision cursor pages like cambios_desde: nothing newer than the current revision
  f := public.routero_filas(ea, 'clientes', array[pg_temp.id('c6',1)], (public.routero_cambios_desde(ea,0,500)->>'revision')::bigint);
  if f->>'estado' <> 'ok' or jsonb_array_length(f->'cambios') <> 0 then raise exception '2l cursor al día: %', f; end if;
  f := public.routero_filas(ea, 'clientes', array[pg_temp.id('c6',1)], 999999999);
  if f->>'estado' <> 'cursor_invalido' then raise exception '2m cursor adelantado: %', f; end if;
  raise notice 'SYNC PLAN 2 filas pedidas: OK';

  -- 3. SAME visibility as cambios_desde for every role: ask for every id that cambios_desde could show (all of the company's ids for the
  --    entity); the result must be exactly what cambios_desde shows for those ids; and what cambios_desde hides stays hidden
  for rol in 1..5 loop
    perform pg_temp.como(pg_temp.u(rol));
    c := public.routero_cambios_desde(ea, 0, 500);
    foreach ent in array ents loop
      ids := array(select (x.id)::uuid from (
        select pg_temp.id('c6',1) as id where ent = 'clientes' union all select pg_temp.id('c6',2) where ent = 'clientes'
        union all select pg_temp.id('b6',1) where ent = 'productos' union all select pg_temp.id('b6',2) where ent = 'productos'
        union all select pg_temp.id('d6',1) where ent = 'variantes' union all select pg_temp.id('d6',2) where ent = 'variantes' union all select pg_temp.id('d6',3) where ent = 'variantes'
        union all select pg_temp.id('f6',1) where ent = 'camiones' union all select pg_temp.id('f6',2) where ent = 'camiones'
        union all select pg_temp.id('1c',1) where ent = 'movimientos' union all select pg_temp.id('1c',2) where ent = 'movimientos'
        union all select ruta where ent = 'rutas' union all select parada where ent = 'paradas' union all select ea where ent = 'config') x);
      f := public.routero_filas(ea, ent, ids);
      if pg_temp.claves(f, ent) <> pg_temp.claves(c, ent, ids) then
        raise exception '3a rol % entidad %: filas % / cambios_desde %', rol, ent, pg_temp.claves(f, ent), pg_temp.claves(c, ent, ids); end if;
      -- children never add rows the role cannot see: variantes / paradas of the root follow the same rule
      if ent = 'productos' and pg_temp.claves(f, 'variantes') <> pg_temp.claves(c, 'variantes', array[pg_temp.id('d6',1), pg_temp.id('d6',2), pg_temp.id('d6',3)]) then
        raise exception '3b rol %: variantes de producto: % / %', rol, pg_temp.claves(f,'variantes'), pg_temp.claves(c,'variantes'); end if;
      if ent = 'productos' and pg_temp.claves(f, 'movimientos') <> pg_temp.claves(c, 'movimientos') then
        raise exception '3b2 rol %: movimientos de producto: % / %', rol, pg_temp.claves(f,'movimientos'), pg_temp.claves(c,'movimientos'); end if;
      if ent = 'rutas' and pg_temp.claves(f, 'paradas') <> pg_temp.claves(c, 'paradas', array[parada]) then
        raise exception '3c rol %: paradas de la ruta: % / %', rol, pg_temp.claves(f,'paradas'), pg_temp.claves(c,'paradas'); end if;
    end loop;
  end loop;
  -- explicit cases of the role matrix
  perform pg_temp.como(pg_temp.u(5));                                              -- chofer 2: not the route's driver, no catalogue
  if jsonb_array_length(public.routero_filas(ea, 'rutas', array[ruta])->'cambios') <> 0 or jsonb_array_length(public.routero_filas(ea, 'productos', array[pg_temp.id('b6',1)])->'cambios') <> 0 then raise exception '3d chofer ajeno ve filas'; end if;
  perform pg_temp.como(pg_temp.u(4));                                              -- chofer 1: his route and stop
  if jsonb_array_length(public.routero_filas(ea, 'rutas', array[ruta])->'cambios') <> 2 then raise exception '3e el chofer no ve su ruta: %', public.routero_filas(ea, 'rutas', array[ruta]); end if;
  perform pg_temp.como(pg_temp.u(3));                                              -- seller: costs stay out
  perform pg_temp.como(pg_temp.u(1));
  r := public.routero_variante_guardar(ea, pg_temp.id('0c',31), pg_temp.q('select version from public.variantes where id='''||pg_temp.id('d6',1)||'''')::integer, jsonb_build_object('id', pg_temp.id('d6',1), 'costo_centavos', 700));
  if r->>'estado' <> 'aplicada' then raise exception '3f0 costo: %', r; end if;
  if pg_temp.fila(public.routero_filas(ea, 'variantes', array[pg_temp.id('d6',1)]), 'variantes', pg_temp.id('d6',1))->>'costo_centavos' is null then raise exception '3f el dueño no ve el costo'; end if;
  perform pg_temp.como(pg_temp.u(3));
  if pg_temp.fila(public.routero_filas(ea, 'variantes', array[pg_temp.id('d6',1)]), 'variantes', pg_temp.id('d6',1)) ? 'costo_centavos' then raise exception '3g el vendedor ve el costo'; end if;
  raise notice 'SYNC PLAN 3 misma visibilidad que cambios_desde: OK';

  -- 4. strict arguments, other company, anon
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format('select public.routero_filas(%L, ''ventas'', array[%L]::uuid[])', ea, venta), '22023');
  perform pg_temp.falla(format('select public.routero_filas(%L, null, array[%L]::uuid[])', ea, venta), '22023');
  perform pg_temp.falla(format('select public.routero_filas(%L, ''clientes'', array[]::uuid[])', ea), '22023');
  perform pg_temp.falla(format('select public.routero_filas(%L, ''clientes'', null)', ea), '22023');
  perform pg_temp.falla(format('select public.routero_filas(%L, ''clientes'', array[%L, null]::uuid[])', ea, venta), '22023');
  perform pg_temp.falla(format('select public.routero_filas(%L, ''clientes'', (select array_agg(gen_random_uuid()) from generate_series(1,101)))', ea), '22023');
  if jsonb_array_length(public.routero_filas(ea, 'clientes', (select array_agg(gen_random_uuid()) from generate_series(1,100)))->'cambios') <> 0 then raise exception '4a 100 ids'; end if;
  perform pg_temp.falla(format('select public.routero_filas(%L, ''clientes'', array[%L]::uuid[])', eb, pg_temp.id('c6',1)), '42501');
  perform pg_temp.como(pg_temp.u(6));
  perform pg_temp.falla(format('select public.routero_filas(%L, ''clientes'', array[%L]::uuid[])', ea, pg_temp.id('c6',1)), '42501');
  f := public.routero_filas(eb, 'clientes', array[pg_temp.id('c6',1)]);            -- another company's id through my own company: nothing
  if jsonb_array_length(f->'cambios') <> 0 then raise exception '4b id ajeno: %', f; end if;
  reset role; set local role anon;
  perform pg_temp.falla(format('select public.routero_filas(%L, ''clientes'', array[%L]::uuid[])', ea, pg_temp.id('c6',1)), '42501');
  reset role; set local role authenticated;
  -- functions: the private ones are closed to clients, the plan helper too
  if has_function_privilege('authenticated', 'routero_private.cambios_desde_sin_bases(uuid,bigint,integer,text,uuid[])', 'execute')
     or has_function_privilege('authenticated', 'routero_private.plan_acceso(uuid)', 'execute')
     or has_function_privilege('anon', 'public.routero_filas(uuid,text,uuid[],bigint)', 'execute')
     or not has_function_privilege('authenticated', 'public.routero_filas(uuid,text,uuid[],bigint)', 'execute') then raise exception '4c privilegios'; end if;
  raise notice 'SYNC PLAN 4 argumentos, empresa ajena y anon: OK';

  -- 5. tombstones (review of 5 Dec): catalogue-wide tombstones reach every role that sees the rows; route tombstones keep the driver scoping;
  --    routero_filas on a root also returns the tombstones of its children
  perform pg_temp.como(pg_temp.u(1));
  r := public.routero_producto_borrar(ea, pg_temp.id('0e',51), pg_temp.id('b6',2));
  if r->>'estado' <> 'aplicada' or (r->>'borrado')::boolean is not true then raise exception '5a borrar producto: %', r; end if;
  for rol in 1..5 loop
    perform pg_temp.como(pg_temp.u(rol));
    c := public.routero_cambios_desde(ea, 0, 500);
    x := case when exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad'='productos' and e->>'id'=pg_temp.id('b6',1)::text and not (e->>'baja')::boolean) then 've' else 'no' end;
    if x = 've' and (select count(*) from jsonb_array_elements(c->'cambios') e where (e->>'baja')::boolean and
         ((e->>'entidad'='productos' and e->>'id'=pg_temp.id('b6',2)::text) or (e->>'entidad'='variantes' and e->>'id'=pg_temp.id('d6',3)::text))) <> 2 then
      raise exception '5b rol % ve el catalogo pero no recibe las lapidas del producto y la variante: %', rol, pg_temp.claves(c); end if;
    if x = 'no' and exists (select 1 from jsonb_array_elements(c->'cambios') e where (e->>'baja')::boolean and e->>'entidad' in ('productos','variantes')) then
      raise exception '5c rol % no ve el catalogo pero recibe lapidas: %', rol, pg_temp.claves(c); end if;
    if rol in (1,3) and x <> 've' then raise exception '5d rol % (dueno / vendedor) debe ver el catalogo', rol; end if;
    if rol in (4,5) and x <> 'no' then raise exception '5e rol % (chofer) no ve el catalogo', rol; end if;
  end loop;
  -- the same through routero_filas, as the seller and the owner: the root brings the tombstone of its deleted pack (padre_id), the removed product its own
  perform pg_temp.como(pg_temp.u(3));
  f := public.routero_filas(ea, 'productos', array[pg_temp.id('b6',1), pg_temp.id('b6',2)]);
  if (select count(*) from jsonb_array_elements(f->'cambios') e where (e->>'baja')::boolean and e->>'entidad'='variantes' and e->>'id'=pg_temp.id('d6',2)::text) <> 1
     or (select count(*) from jsonb_array_elements(f->'cambios') e where (e->>'baja')::boolean and e->>'entidad'='variantes' and e->>'id'=pg_temp.id('d6',3)::text) <> 1
     or (select count(*) from jsonb_array_elements(f->'cambios') e where (e->>'baja')::boolean and e->>'entidad'='productos' and e->>'id'=pg_temp.id('b6',2)::text) <> 1 then
    raise exception '5f filas de productos sin las lapidas de sus variantes: %', pg_temp.claves(f); end if;
  if exists (select 1 from jsonb_array_elements(f->'cambios') e where e->>'entidad'='variantes' and e->>'id'=pg_temp.id('d6',2)::text and not (e->>'baja')::boolean) then raise exception '5g'; end if;
  f := public.routero_filas(ea, 'productos', array[pg_temp.id('b6',1)]);        -- only the asked root: the other product's pack tombstone stays out
  if exists (select 1 from jsonb_array_elements(f->'cambios') e where e->>'id' in (pg_temp.id('d6',3)::text, pg_temp.id('b6',2)::text)) then raise exception '5h trae lapidas de otro producto: %', pg_temp.claves(f); end if;
  if (select count(*) from jsonb_array_elements(f->'cambios') e where (e->>'baja')::boolean and e->>'id'=pg_temp.id('d6',2)::text) <> 1 then raise exception '5i'; end if;
  perform pg_temp.como(pg_temp.u(4));
  if exists (select 1 from jsonb_array_elements(public.routero_filas(ea, 'productos', array[pg_temp.id('b6',1), pg_temp.id('b6',2)])->'cambios') e) then raise exception '5j el chofer recibe lapidas del catalogo'; end if;
  -- routes: remove the stop; the dispatcher and the route's driver get the stop tombstone through the route root, another driver gets nothing
  perform pg_temp.como(pg_temp.u(2));
  r := public.routero_ruta_guardar(ea, pg_temp.id('0d',52), (select version from public.rutas where id = ruta), jsonb_build_object('id',ruta,'camion_id',pg_temp.id('f6',1),
    'chofer_id',pg_temp.u(4),'fecha',hoy,'paradas','[]'::jsonb));
  if r->>'estado' <> 'aplicada' then raise exception '5k quitar parada: %', r; end if;
  for rol in 1..5 loop
    perform pg_temp.como(pg_temp.u(rol));
    f := public.routero_filas(ea, 'rutas', array[ruta]);
    c := public.routero_cambios_desde(ea, 0, 500);
    x := (select count(*) from jsonb_array_elements(f->'cambios') e where (e->>'baja')::boolean and e->>'entidad'='paradas' and e->>'id'=parada::text)::text;
    if x <> (select count(*) from jsonb_array_elements(c->'cambios') e where (e->>'baja')::boolean and e->>'entidad'='paradas' and e->>'id'=parada::text)::text then
      raise exception '5l rol %: filas de la ruta y cambios_desde difieren en la lapida de la parada: % / %', rol, x, pg_temp.claves(c, 'paradas'); end if;
    if rol in (1,2,4) and x <> '1' then raise exception '5m rol % debe recibir la lapida de la parada', rol; end if;
    if rol in (3,5) and x <> '0' then raise exception '5n rol % no debe recibir la lapida de la parada', rol; end if;
  end loop;
  -- padre_id is filled
  if pg_temp.q('select count(*) from routero_private.bajas where entidad = ''variantes'' and padre_id is null') <> '0'
     or pg_temp.q('select count(*) from routero_private.bajas where entidad = ''paradas'' and id = '''||parada||''' and padre_id = '''||ruta||'''') <> '1' then raise exception '5o padre_id vacio'; end if;
  raise notice 'SYNC PLAN 5 lapidas por visibilidad y de los hijos: OK';
end $$;
rollback;
