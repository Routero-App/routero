-- Pruebas de las bases (esquema consolidado, sección "Per-company customization"; originalmente la migración 20261121000500_routero_bases): bases de la empresa (salida y estacionamiento de los camiones).
-- Corre sobre el esquema consolidado. Todo dentro de una transacción que se revierte.
--   1. alta, edición, normalización, idempotencia, conflicto de versión, una sola predeterminada por tipo
--   2. validación estricta (nombre, dirección, notas, tipos, lat/lng, booleanos, campos desconocidos, predeterminada coherente)
--   3. permisos de escritura (config:empresa o camiones:editar) y aislamiento entre empresas; sin escritura directa
--   4. camiones: base de salida y de estacionamiento (misma empresa y del tipo que corresponde)
--   5. lectura: RLS y cambios_desde (quién recibe bases, un chofer solo los camiones de SUS rutas, paginación)
--   6. permisos de las funciones y borrado en cascada
begin;
insert into auth.users(id,email,email_confirmed_at)
  select ('a3000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid, 'bs' || n || '@b.com', now() from generate_series(1, 9) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a3000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
-- Empresa A: u1 dueño, u2 despacho, u3 vendedor, u5 y u6 choferes. Empresa B: u7 dueño, u8 chofer.
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e3',1),'Bases A',pg_temp.u(1)),(pg_temp.id('e3',2),'Bases B',pg_temp.u(7));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e3',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e3',1),pg_temp.u(2),'despacho',true),(pg_temp.id('e3',1),pg_temp.u(3),'vendedor',true),
 (pg_temp.id('e3',1),pg_temp.u(5),'chofer',true),(pg_temp.id('e3',1),pg_temp.u(6),'chofer',true),
 (pg_temp.id('e3',2),pg_temp.u(7),'dueno',true),(pg_temp.id('e3',2),pg_temp.u(8),'chofer',true);
insert into public.camiones(empresa_id,id,datos) values
 (pg_temp.id('e3',1),pg_temp.id('f3',1),'{"nombre":"Camion 1","capacidad":400,"activo":true}'),
 (pg_temp.id('e3',1),pg_temp.id('f3',2),'{"nombre":"Camion 2","capacidad":300,"activo":true}'),
 (pg_temp.id('e3',2),pg_temp.id('f3',9),'{"nombre":"Camion B","capacidad":300,"activo":true}');

set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, true) $$;
create function pg_temp.q(sql text) returns bigint language plpgsql as $$   -- cuenta como dueño de la base y vuelve al rol
declare r bigint; begin reset role; execute sql into r; set local role authenticated; return r; end $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', left(sql, 200);
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: % (%)', sqlstate, codigo, sqlerrm, left(sql, 200); end if;
  end;
end $$;
-- guardar una base como la persona actual, empresa A salvo que se diga otra; op n
create function pg_temp.bg(n integer, v integer, b jsonb, emp uuid default pg_temp.id('e3',1)) returns jsonb language sql as
  $$ select public.routero_base_guardar(emp, pg_temp.id('0d',n), v, b) $$;
create function pg_temp.cg(n integer, v integer, c jsonb, emp uuid default pg_temp.id('e3',1)) returns jsonb language sql as
  $$ select public.routero_camion_guardar(emp, pg_temp.id('0e',n), v, c) $$;
create function pg_temp.entidades(c jsonb) returns text language sql as
  $$ select coalesce(string_agg(distinct e->>'entidad', ',' order by e->>'entidad'), '') from jsonb_array_elements(c->'cambios') e where not (e->>'baja')::boolean $$;
create function pg_temp.tiene(c jsonb, entidad text, id uuid) returns boolean language sql as
  $$ select exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' = entidad and e->>'id' = id::text) $$;
create function pg_temp.nb(c jsonb) returns bigint language sql as
  $$ select count(*) from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'bases' $$;

-- ===== 1. Alta, edición, idempotencia, conflicto, predeterminada única
do $$
declare ea uuid := pg_temp.id('e3',1); b1 uuid := pg_temp.id('b3',1); b2 uuid := pg_temp.id('b3',2); b3 uuid := pg_temp.id('b3',3);
        x jsonb; y jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  x := pg_temp.bg(1, 0, jsonb_build_object('id', b1, 'nombre', '  Bodega Central ', 'tipos', jsonb_build_array('salida','estacionamiento'),
         'direccion', ' 100 Main St, Camden NJ ', 'notas', 'Portón azul, código 1234', 'lat', 39.9259463, 'lng', -75.1196199));
  if x->>'estado' <> 'aplicada' or (x->>'version')::int <> 1 or x->>'base_id' <> b1::text or (x->>'revision')::bigint is null then raise exception '1a alta: %', x; end if;
  if pg_temp.q('select count(*) from public.bases where id='''||b1||''' and empresa_id='''||ea||''' and datos->>''nombre''=''Bodega Central''
      and datos->>''direccion''=''100 Main St, Camden NJ'' and datos->''tipos'' = ''["salida","estacionamiento"]'' and (datos->>''lat'')::numeric=39.925946
      and (datos->>''lng'')::numeric=-75.11962 and (datos->>''activo'')::boolean and not (datos->>''defecto_salida'')::boolean') <> 1 then raise exception '1b lo guardado (con recorte y redondeo a 6 decimales)'; end if;
  y := pg_temp.bg(1, 0, jsonb_build_object('id', b1, 'nombre', '  Bodega Central ', 'tipos', jsonb_build_array('salida','estacionamiento'),
         'direccion', ' 100 Main St, Camden NJ ', 'notas', 'Portón azul, código 1234', 'lat', 39.9259463, 'lng', -75.1196199));
  if y is distinct from x or pg_temp.q('select count(*) from public.bases where empresa_id='''||ea||'''') <> 1 then raise exception '1c idempotencia'; end if;
  perform pg_temp.falla(format($f$select pg_temp.bg(1, 0, %L)$f$, jsonb_build_object('id', b1, 'nombre', 'Otro', 'tipos', jsonb_build_array('salida'), 'direccion', 'x')), '22023');   -- mismo op, otro contenido
  -- alta con el mismo id: conflicto, no pisa
  x := pg_temp.bg(2, 0, jsonb_build_object('id', b1, 'nombre', 'Repetida', 'tipos', jsonb_build_array('salida'), 'direccion', 'x'));
  if x->>'estado' <> 'conflicto' or pg_temp.q('select count(*) from public.bases where id='''||b1||''' and datos->>''nombre''=''Bodega Central''') <> 1 then raise exception '1d alta repetida: %', x; end if;
  -- cambio parcial con la versión correcta; notas null = vacías; coordenadas fuera (null,null)
  x := pg_temp.bg(3, 1, jsonb_build_object('id', b1, 'notas', null, 'lat', null, 'lng', null, 'defecto_salida', true));
  if x->>'estado' <> 'aplicada' or (x->>'version')::int <> 2
     or pg_temp.q('select count(*) from public.bases where id='''||b1||''' and datos->>''notas''='''' and jsonb_typeof(datos->''lat'')=''null'' and (datos->>''defecto_salida'')::boolean and datos->>''nombre''=''Bodega Central''') <> 1 then
    raise exception '1e cambio parcial: %', x; end if;
  -- versión vieja: conflicto sin cambios
  x := pg_temp.bg(4, 1, jsonb_build_object('id', b1, 'nombre', 'Viejo'));
  if x->>'estado' <> 'conflicto' or pg_temp.q('select count(*) from public.bases where id='''||b1||''' and datos->>''nombre''=''Bodega Central'' and version=2') <> 1 then raise exception '1f versión vieja: %', x; end if;
  -- id que no existe: conflicto
  x := pg_temp.bg(5, 1, jsonb_build_object('id', pg_temp.id('b3',77), 'nombre', 'Fantasma'));
  if x->>'estado' <> 'conflicto' then raise exception '1g id inexistente: %', x; end if;
  -- segunda base predeterminada de salida: la primera la pierde y su versión sube
  x := pg_temp.bg(6, 0, jsonb_build_object('id', b2, 'nombre', 'Patio Norte', 'tipos', jsonb_build_array('salida'), 'direccion', '5 North Ave', 'defecto_salida', true));
  if x->>'estado' <> 'aplicada' then raise exception '1h: %', x; end if;
  if pg_temp.q('select count(*) from public.bases where empresa_id='''||ea||''' and datos->>''defecto_salida''=''true''') <> 1
     or pg_temp.q('select count(*) from public.bases where id='''||b1||''' and not (datos->>''defecto_salida'')::boolean and version=3') <> 1
     or pg_temp.q('select count(*) from public.bases where id='''||b2||''' and (datos->>''defecto_salida'')::boolean') <> 1 then raise exception '1i una sola predeterminada de salida'; end if;
  -- predeterminada de estacionamiento es independiente de la de salida
  perform pg_temp.bg(7, 0, jsonb_build_object('id', b3, 'nombre', 'Lote Sur', 'tipos', jsonb_build_array('estacionamiento'), 'direccion', '9 South Rd', 'defecto_estacionamiento', true));
  if pg_temp.q('select count(*) from public.bases where empresa_id='''||ea||''' and datos->>''defecto_salida''=''true''') <> 1
     or pg_temp.q('select count(*) from public.bases where empresa_id='''||ea||''' and datos->>''defecto_estacionamiento''=''true''') <> 1 then raise exception '1j predeterminadas por tipo'; end if;
  -- desactivar (no hay borrado): la base sigue en la tabla
  x := pg_temp.bg(8, 1, jsonb_build_object('id', b3, 'activo', false, 'defecto_estacionamiento', false));
  if x->>'estado' <> 'aplicada' or pg_temp.q('select count(*) from public.bases where id='''||b3||''' and not (datos->>''activo'')::boolean') <> 1 then raise exception '1k desactivar: %', x; end if;
end $$;

-- ===== 2. Validación estricta (todo 22023; nada cambia)
do $$
declare ea uuid := pg_temp.id('e3',1); b uuid := pg_temp.id('b3',20); antes bigint; n integer := 100; malo jsonb;
        base jsonb := jsonb_build_object('id', pg_temp.id('b3',20), 'nombre', 'Prueba', 'tipos', jsonb_build_array('salida'), 'direccion', 'Calle 1');
begin
  perform pg_temp.como(pg_temp.u(1));
  antes := pg_temp.q('select count(*) from public.bases where empresa_id='''||ea||'''');
  foreach malo in array array[
    base - 'nombre', base - 'tipos', base - 'direccion',                                               -- el alta exige nombre, tipos y dirección
    base || '{"nombre":""}', base || '{"nombre":"   "}', base || jsonb_build_object('nombre', repeat('a', 81)), base || '{"nombre":5}',
    base || '{"direccion":""}', base || jsonb_build_object('direccion', repeat('d', 301)), base || '{"direccion":[1]}',
    base || jsonb_build_object('notas', repeat('n', 501)), base || '{"notas":7}',
    base || '{"tipos":[]}', base || '{"tipos":["bodega"]}', base || '{"tipos":["salida","salida"]}', base || '{"tipos":["salida","estacionamiento","salida"]}',
    base || '{"tipos":"salida"}', base || '{"tipos":[1]}',
    base || '{"lat":10}', base || '{"lng":10}', base || '{"lat":10,"lng":null}', base || '{"lat":91,"lng":0}', base || '{"lat":-91,"lng":0}',
    base || '{"lat":0,"lng":181}', base || '{"lat":0,"lng":-181}', base || '{"lat":"39.9","lng":"-75.1"}', base || '{"lat":true,"lng":false}',
    base || '{"activo":"si"}', base || '{"activo":null}', base || '{"defecto_salida":1}', base || '{"defecto_estacionamiento":"true"}',
    base || '{"defecto_estacionamiento":true}',                                                      -- predeterminada de un tipo que la base no tiene
    base || '{"defecto_salida":true,"activo":false}',                                                -- predeterminada inactiva
    base || '{"inventado":1}', base || '{"datos":{}}', base || '{"version":9}', base || '{"empresa_id":"x"}',
    base || jsonb_build_object('id', 'no-es-uuid'), base - 'id', '[]'::jsonb, '"texto"'::jsonb, 'null'::jsonb
  ] loop
    n := n + 1;
    perform pg_temp.falla(format($f$select pg_temp.bg(%s, 0, %L)$f$, n, malo), '22023');
  end loop;
  perform pg_temp.falla($f$select public.routero_base_guardar(null, gen_random_uuid(), 0, '{}')$f$, '22023');
  perform pg_temp.falla(format($f$select public.routero_base_guardar(%L, null, 0, %L)$f$, ea, base), '22023');
  perform pg_temp.falla(format($f$select public.routero_base_guardar(%L, gen_random_uuid(), -1, %L)$f$, ea, base), '22023');
  if pg_temp.q('select count(*) from public.bases where empresa_id='''||ea||'''') <> antes then raise exception '2a un rechazo no crea filas'; end if;
end $$;

-- ===== 2b. Un cambio parcial que deja la predeterminada incoherente se rechaza; y se pueden quitar tipos si no es la predeterminada
do $$
declare x jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  -- b2 (Patio Norte) es la predeterminada de salida: no se le puede quitar 'salida' ni desactivar sin soltar la marca
  perform pg_temp.falla(format($f$select pg_temp.bg(310, 1, %L)$f$, jsonb_build_object('id', pg_temp.id('b3',2), 'tipos', jsonb_build_array('estacionamiento'))), '22023');
  perform pg_temp.falla(format($f$select pg_temp.bg(311, 1, %L)$f$, jsonb_build_object('id', pg_temp.id('b3',2), 'activo', false)), '22023');
  x := pg_temp.bg(312, 1, jsonb_build_object('id', pg_temp.id('b3',2), 'activo', false, 'defecto_salida', false));
  if x->>'estado' <> 'aplicada' then raise exception '2b soltar la marca y desactivar: %', x; end if;
  x := pg_temp.bg(313, 2, jsonb_build_object('id', pg_temp.id('b3',2), 'activo', true, 'defecto_salida', true));
  if x->>'estado' <> 'aplicada' then raise exception '2c reactivar: %', x; end if;
end $$;

-- ===== 3. Quién puede escribir; aislamiento entre empresas; sin escritura directa
do $$
declare ea uuid := pg_temp.id('e3',1); eb uuid := pg_temp.id('e3',2); x jsonb; nuevo jsonb := jsonb_build_object('id', pg_temp.id('b3',30), 'nombre', 'Permisos', 'tipos', jsonb_build_array('salida'), 'direccion', 'X');
begin
  perform pg_temp.como(pg_temp.u(2));       -- despacho: camiones:editar y config:empresa
  x := pg_temp.bg(400, 0, nuevo);
  if x->>'estado' <> 'aplicada' then raise exception '3a despacho escribe: %', x; end if;
  perform pg_temp.como(pg_temp.u(3));       -- vendedor
  perform pg_temp.falla(format($f$select pg_temp.bg(401, 0, %L)$f$, nuevo || jsonb_build_object('id', pg_temp.id('b3',31))), '42501');
  perform pg_temp.como(pg_temp.u(5));       -- chofer
  perform pg_temp.falla(format($f$select pg_temp.bg(402, 0, %L)$f$, nuevo || jsonb_build_object('id', pg_temp.id('b3',31))), '42501');
  perform pg_temp.falla(format($f$select pg_temp.bg(403, 1, %L)$f$, jsonb_build_object('id', pg_temp.id('b3',30), 'nombre', 'Hackeo')), '42501');
  perform pg_temp.como(pg_temp.u(7));       -- dueño de OTRA empresa escribiendo en la A
  perform pg_temp.falla(format($f$select pg_temp.bg(404, 0, %L)$f$, nuevo || jsonb_build_object('id', pg_temp.id('b3',31))), '42501');
  perform pg_temp.falla(format($f$select pg_temp.bg(405, 1, %L)$f$, jsonb_build_object('id', pg_temp.id('b3',30), 'nombre', 'Hackeo')), '42501');
  -- la llave primaria es (id) sola (con (empresa_id, id) único): el dueño de B NO puede crear una base con un id que ya usa A.
  -- Se rechaza (conflicto), la fila de A queda idéntica, B no queda con fila y B no ve la de A.
  declare h bigint; n bigint; sqlh text := 'select (''x'' || substr(md5(b::text), 1, 15))::bit(60)::bigint from public.bases b where id=''' || pg_temp.id('b3',30) || ''' and empresa_id=''' || ea || '''';
  begin
    h := pg_temp.q(sqlh);
    x := pg_temp.bg(406, 0, jsonb_build_object('id', pg_temp.id('b3',30), 'nombre', 'Base de B', 'tipos', jsonb_build_array('salida'), 'direccion', 'Y'), eb);
    if x->>'estado' <> 'conflicto' then raise exception '3b alta en B con un id de A: %', x; end if;
    if pg_temp.q(sqlh) is distinct from h then raise exception '3c la fila de A cambió'; end if;
    if pg_temp.q('select count(*) from public.bases where empresa_id=''' || eb || ''' and id=''' || pg_temp.id('b3',30) || '''') <> 0 then raise exception '3c B quedó con una fila con el id de A'; end if;
    select count(*) into n from public.bases where id = pg_temp.id('b3',30);
    if n <> 0 then raise exception '3c B ve la fila de A'; end if;
    -- B sigue pudiendo crear SU base con un id propio (las pruebas de lectura de abajo cuentan con ella)
    x := pg_temp.bg(414, 0, jsonb_build_object('id', pg_temp.id('b3',33), 'nombre', 'Base de B', 'tipos', jsonb_build_array('salida'), 'direccion', 'Y'), eb);
    if x->>'estado' <> 'aplicada' then raise exception '3d alta en B con id propio: %', x; end if;
  end;
  perform pg_temp.como(pg_temp.u(1));
  -- sin escritura directa a la tabla
  perform pg_temp.falla(format($f$insert into public.bases(empresa_id,id,datos) values (%L,%L,'{}')$f$, ea, pg_temp.id('b3',40)), '42501');
  perform pg_temp.falla($f$update public.bases set datos = '{}'$f$, '42501');
  perform pg_temp.falla($f$delete from public.bases$f$, '42501');
  perform pg_temp.como(pg_temp.u(9));       -- usuario sin membresía
  perform pg_temp.falla(format($f$select pg_temp.bg(408, 0, %L)$f$, nuevo || jsonb_build_object('id', pg_temp.id('b3',32))), '42501');
end $$;

-- ===== 4. Camiones: base de salida y de estacionamiento
do $$
declare ea uuid := pg_temp.id('e3',1); cam uuid := pg_temp.id('f3',1); x jsonb;
        b_sal uuid := pg_temp.id('b3',2); b_par uuid := pg_temp.id('b3',3); b_los2 uuid := pg_temp.id('b3',1);
begin
  perform pg_temp.como(pg_temp.u(1));
  -- b_par (Lote Sur) quedó desactivada en 1k; se reactiva para asignarla
  perform pg_temp.bg(500, 2, jsonb_build_object('id', b_par, 'activo', true));
  perform pg_temp.falla(format($f$select pg_temp.cg(1, 0, %L)$f$, jsonb_build_object('id', cam, 'base_salida_id', b_sal)), '22023');                   -- el alta exige nombre y capacidad
  x := pg_temp.cg(2, 1, jsonb_build_object('id', cam, 'base_salida_id', b_sal, 'base_estacionamiento_id', b_par));
  if x->>'estado' <> 'aplicada' or pg_temp.q('select count(*) from public.camiones where id='''||cam||''' and datos->>''base_salida_id''='''||b_sal||''' and datos->>''base_estacionamiento_id''='''||b_par||''' and datos->>''nombre''=''Camion 1''') <> 1 then
    raise exception '4b asignar: %', x; end if;
  -- una base de los dos tipos sirve para los dos
  x := pg_temp.cg(3, 2, jsonb_build_object('id', cam, 'base_salida_id', b_los2, 'base_estacionamiento_id', b_los2));
  if x->>'estado' <> 'aplicada' then raise exception '4c base de los dos tipos: %', x; end if;
  -- tipo equivocado, base de otra empresa, inexistente, no-uuid
  perform pg_temp.falla(format($f$select pg_temp.cg(4, 3, %L)$f$, jsonb_build_object('id', cam, 'base_salida_id', b_par)), '22023');                 -- b_par es solo de estacionamiento
  perform pg_temp.falla(format($f$select pg_temp.cg(5, 3, %L)$f$, jsonb_build_object('id', cam, 'base_estacionamiento_id', b_sal)), '22023');           -- b_sal es solo de salida
  perform pg_temp.falla(format($f$select pg_temp.cg(6, 3, %L)$f$, jsonb_build_object('id', cam, 'base_salida_id', pg_temp.id('b3',99))), '22023');      -- no existe
  perform pg_temp.falla(format($f$select pg_temp.cg(7, 3, %L)$f$, jsonb_build_object('id', cam, 'base_salida_id', 'x')), '22023');
  perform pg_temp.falla(format($f$select pg_temp.cg(8, 3, %L)$f$, jsonb_build_object('id', cam, 'base_salida_id', 5)), '22023');
  perform pg_temp.como(pg_temp.u(7));
  perform pg_temp.bg(501, 0, jsonb_build_object('id', pg_temp.id('b3',60), 'nombre', 'Solo B', 'tipos', jsonb_build_array('salida'), 'direccion', 'Z'), pg_temp.id('e3',2));
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format($f$select pg_temp.cg(9, 3, %L)$f$, jsonb_build_object('id', cam, 'base_salida_id', pg_temp.id('b3',60))), '22023');      -- base de otra empresa
  -- null = usar la predeterminada
  x := pg_temp.cg(10, 3, jsonb_build_object('id', cam, 'base_salida_id', null, 'base_estacionamiento_id', null));
  if x->>'estado' <> 'aplicada' or pg_temp.q('select count(*) from public.camiones where id='''||cam||''' and jsonb_typeof(datos->''base_salida_id'')=''null'' and jsonb_typeof(datos->''base_estacionamiento_id'')=''null''') <> 1 then
    raise exception '4d null: %', x; end if;
  -- lo de antes de camiones sigue igual
  perform pg_temp.falla(format($f$select pg_temp.cg(11, 4, %L)$f$, jsonb_build_object('id', cam, 'inventado', 1)), '22023');
  perform pg_temp.falla(format($f$select pg_temp.cg(12, 4, %L)$f$, jsonb_build_object('id', cam, 'nombre', '')), '22023');
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select pg_temp.cg(13, 4, %L)$f$, jsonb_build_object('id', cam, 'base_salida_id', b_sal)), '42501');                    -- vendedor
  -- una base desactivada ya asignada no rompe nada: el camión sigue editable
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.cg(14, 4, jsonb_build_object('id', cam, 'base_salida_id', b_sal));
  perform pg_temp.bg(502, 3, jsonb_build_object('id', b_sal, 'activo', false, 'defecto_salida', false));
  x := pg_temp.cg(15, 5, jsonb_build_object('id', cam, 'capacidad', 410));
  if x->>'estado' <> 'aplicada' then raise exception '4e: %', x; end if;
end $$;

-- ===== 5. Lectura: RLS y cambios_desde
do $$
declare ea uuid := pg_temp.id('e3',1); eb uuid := pg_temp.id('e3',2); c jsonb; todas uuid[] := '{}'; vistas uuid[] := '{}'; r bigint := 0; pag integer := 0; x jsonb; el jsonb;
        cam1 uuid := pg_temp.id('f3',1); cam2 uuid := pg_temp.id('f3',2);
begin
  -- despacho arma una ruta del camión 1 para el chofer u5 (el camión 2 no tiene ruta de u5)
  perform pg_temp.como(pg_temp.u(2));
  perform public.routero_ruta_guardar(ea, pg_temp.id('0b',1), 0, jsonb_build_object('id', pg_temp.id('a3',1), 'camion_id', cam1, 'chofer_id', pg_temp.u(5), 'fecha', '2026-11-25', 'paradas', '[]'::jsonb));
  perform public.routero_ruta_guardar(ea, pg_temp.id('0b',2), 0, jsonb_build_object('id', pg_temp.id('a3',2), 'camion_id', cam2, 'chofer_id', pg_temp.u(6), 'fecha', '2026-11-25', 'paradas', '[]'::jsonb));
  todas := array(select id from public.bases where empresa_id = ea order by id);
  if cardinality(todas) < 4 then raise exception '5-0 se esperaban al menos 4 bases en A, hay %', cardinality(todas); end if;

  -- RLS de lectura: dueño, despacho y chofer ven las de SU empresa; el vendedor (sin ver:entregas) no; nadie ve las de otra
  perform pg_temp.como(pg_temp.u(1));
  if (select count(*) from public.bases) <> cardinality(todas) or exists (select 1 from public.bases where empresa_id = eb) then raise exception '5a dueño ve las de su empresa y no las de B'; end if;
  perform pg_temp.como(pg_temp.u(2));
  if (select count(*) from public.bases) <> cardinality(todas) then raise exception '5b despacho'; end if;
  perform pg_temp.como(pg_temp.u(5));
  if (select count(*) from public.bases) <> cardinality(todas) then raise exception '5c chofer lee las bases'; end if;
  perform pg_temp.como(pg_temp.u(3));
  if (select count(*) from public.bases) <> 0 then raise exception '5d vendedor no ve bases (no ve rutas)'; end if;
  perform pg_temp.como(pg_temp.u(7));
  if (select count(*) from public.bases where empresa_id = ea) <> 0 or (select count(*) from public.bases) <> 2 then raise exception '5e dueño de B solo ve las de B: %', (select count(*) from public.bases); end if;
  perform pg_temp.como(pg_temp.u(8));
  if (select count(*) from public.bases where empresa_id = ea) <> 0 then raise exception '5f chofer de B'; end if;
  perform pg_temp.como(pg_temp.u(9));
  if (select count(*) from public.bases) <> 0 then raise exception '5g sin membresía'; end if;

  -- cambios_desde desde cero
  perform pg_temp.como(pg_temp.u(1));
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.nb(c) <> cardinality(todas) or not pg_temp.tiene(c, 'bases', pg_temp.id('b3',1)) or not pg_temp.tiene(c, 'camiones', cam1) then raise exception '5h dueño recibe bases y camiones: %', pg_temp.entidades(c); end if;
  -- la fila de una base trae versión y datos
  select e into x from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'bases' and e->>'id' = pg_temp.id('b3',1)::text;
  if x #>> '{fila,datos,nombre}' <> 'Bodega Central' or (x #>> '{fila,version}')::int < 3 or x #> '{fila,empresa_id}' is not null then raise exception '5i forma de la fila: %', x; end if;
  -- en orden de revisión, mezcladas con las demás
  if exists (select 1 from (select (e->>'revision')::bigint as r, lag((e->>'revision')::bigint) over () as p from jsonb_array_elements(c->'cambios') e) z where z.p > z.r) then raise exception '5j orden por revisión'; end if;
  perform pg_temp.como(pg_temp.u(2));
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.nb(c) <> cardinality(todas) then raise exception '5k despacho'; end if;
  perform pg_temp.como(pg_temp.u(3));
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.nb(c) <> 0 then raise exception '5l vendedor no recibe bases'; end if;

  -- chofer u5: bases + SOLO el camión de su ruta (no el camión 2) + su ruta
  perform pg_temp.como(pg_temp.u(5));
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.nb(c) <> cardinality(todas) or not pg_temp.tiene(c, 'camiones', cam1) or pg_temp.tiene(c, 'camiones', cam2) or not pg_temp.tiene(c, 'rutas', pg_temp.id('a3',1)) then
    raise exception '5m chofer: %', pg_temp.entidades(c); end if;
  select e into x from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'camiones' and e->>'id' = cam1::text;
  if x #>> '{fila,datos,nombre}' <> 'Camion 1' then raise exception '5n camión del chofer: %', x; end if;
  perform pg_temp.como(pg_temp.u(6));
  c := public.routero_cambios_desde(ea, 0, 500);
  if not pg_temp.tiene(c, 'camiones', cam2) or pg_temp.tiene(c, 'camiones', cam1) then raise exception '5o chofer 2 solo su camión'; end if;
  perform pg_temp.como(pg_temp.u(8));
  c := public.routero_cambios_desde(eb, 0, 500);
  if pg_temp.tiene(c, 'camiones', cam1) or pg_temp.nb(c) <> 2 then raise exception '5p chofer de B no recibe lo de A'; end if;
  perform pg_temp.falla(format($f$select public.routero_cambios_desde(%L, 0, 500)$f$, ea), '42501');                                     -- chofer de B pidiendo la empresa A

  -- un chofer cuyo camión cambió DESPUÉS de que él ya leyó vuelve a recibirlo (revisión efectiva = la mayor entre camión y ruta)
  perform pg_temp.como(pg_temp.u(5));
  c := public.routero_cambios_desde(ea, 0, 500); r := (c->>'revision')::bigint;
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.cg(601, pg_temp.q('select version from public.camiones where id = ''' || cam1 || '''')::integer, jsonb_build_object('id', cam1, 'base_estacionamiento_id', pg_temp.id('b3',1)));
  perform pg_temp.como(pg_temp.u(5));
  c := public.routero_cambios_desde(ea, r, 500);
  if not pg_temp.tiene(c, 'camiones', cam1) then raise exception '5q el cambio del camión llega al chofer'; end if;
  c := public.routero_cambios_desde(ea, (c->>'revision')::bigint, 500);
  if pg_temp.nb(c) <> 0 or pg_temp.tiene(c, 'camiones', cam1) then raise exception '5r sin repetir lo ya leído'; end if;

  -- paginación con páginas de 2: se leen TODAS las bases (cursor por revisión, sin saltos ni repeticiones infinitas)
  perform pg_temp.como(pg_temp.u(1));
  r := 0; vistas := '{}'; pag := 0;
  loop
    c := public.routero_cambios_desde(ea, r, 2); pag := pag + 1;
    for el in select * from jsonb_array_elements(c->'cambios') loop
      if el->>'entidad' = 'bases' then vistas := vistas || (el->>'id')::uuid; end if;
    end loop;
    exit when not (c->>'hay_mas')::boolean or pag > 80;
    if (c->>'revision')::bigint <= r then raise exception '5s el cursor no avanza'; end if;
    r := (c->>'revision')::bigint;
  end loop;
  if pag > 80 or (select count(distinct vv) from unnest(vistas) vv) <> cardinality(todas) then raise exception '5t paginado: vistas % de % en % páginas', (select count(distinct vv) from unnest(vistas) vv), cardinality(todas), pag; end if;
  -- cursor inválido sigue igual
  c := public.routero_cambios_desde(ea, 999999999, 10);
  if c->>'estado' <> 'cursor_invalido' then raise exception '5u cursor inválido: %', c->>'estado'; end if;
end $$;

-- ===== 6. Funciones cerradas, FK en cascada y tabla cerrada a anon
do $$
declare ea uuid := pg_temp.id('e3',1);
begin
  if not has_function_privilege('authenticated', 'public.routero_base_guardar(uuid,uuid,integer,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.routero_base_guardar(uuid,uuid,integer,jsonb)', 'execute')
     or has_function_privilege('anon', 'routero_private.base_guardar(uuid,uuid,integer,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'routero_private.cambios_desde_sin_bases(uuid,bigint,integer,text,uuid[])', 'execute')
     or has_function_privilege('anon', 'routero_private.cambios_desde(uuid,bigint,integer,text,uuid[])', 'execute')
     or has_function_privilege('anon', 'public.routero_cambios_desde(uuid,bigint,integer)', 'execute') then raise exception '6a permisos de las funciones'; end if;
  if has_table_privilege('anon', 'public.bases', 'select') or has_table_privilege('authenticated', 'public.bases', 'insert')
     or has_table_privilege('authenticated', 'public.bases', 'update') or has_table_privilege('authenticated', 'public.bases', 'delete') then raise exception '6b tabla cerrada'; end if;
  if not has_table_privilege('authenticated', 'public.bases', 'select') then raise exception '6c authenticated lee (con RLS)'; end if;
  if pg_temp.q('select count(*) from pg_constraint where conrelid = ''public.bases''::regclass and contype = ''f'' and confdeltype = ''c''') <> 1 then raise exception '6d cascada con la empresa'; end if;
  if pg_temp.q('select relrowsecurity::int from pg_class where oid = ''public.bases''::regclass') <> 1 then raise exception '6e RLS encendida'; end if;
end $$;

-- ===== 7. Límite de 100 bases por empresa
do $$
declare ea uuid := pg_temp.id('e3',1); n integer;
begin
  reset role;
  select count(*) into n from public.bases where empresa_id = ea;
  insert into public.bases(empresa_id, id, datos)
    select ea, ('b4000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, '{"nombre":"x","tipos":["salida"],"direccion":"x","activo":true}'::jsonb from generate_series(1, 100 - n) g;
  set local role authenticated;
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format($f$select pg_temp.bg(900, 0, %L)$f$, jsonb_build_object('id', pg_temp.id('b3',90), 'nombre', 'La 101', 'tipos', jsonb_build_array('salida'), 'direccion', 'x')), '22023');
  -- editar una existente sigue funcionando con 100
  if (pg_temp.bg(901, 1, jsonb_build_object('id', ('b4000000-0000-0000-0000-' || lpad('1', 12, '0'))::uuid, 'nombre', 'Editable'))->>'estado') <> 'aplicada' then raise exception '7a editar con 100'; end if;
end $$;
rollback;
