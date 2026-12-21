-- Tests for the catalog and the driver (consolidated schema, section "Routero core"; originally migration 20261118000200_routero_catalogo_chofer): variants, inventory, trucks, initial counters and
-- driver visibility (RLS and cambios_desde, with tombstones). Runs on the consolidated schema.
-- Any failure raises an exception and stops the script (psql -v ON_ERROR_STOP=1).
begin;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
grant usage on schema public to service_role;
insert into auth.users(id,email) values
 ('a1000000-0000-0000-0000-000000000001','dueno.a@x.com'),('a1000000-0000-0000-0000-000000000002','despacho.a@x.com'),
 ('a1000000-0000-0000-0000-000000000003','vendedor.a@x.com'),('a1000000-0000-0000-0000-000000000005','chofer1.a@x.com'),
 ('a1000000-0000-0000-0000-000000000006','chofer2.a@x.com'),('a1000000-0000-0000-0000-000000000007','dueno.b@x.com'),
 ('a1000000-0000-0000-0000-000000000008','chofer.b@x.com'),('a1000000-0000-0000-0000-000000000009','chofer.baja@x.com');
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns text language sql immutable as
  $$ select 'a1000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0') $$;
insert into public.empresas(id,nombre) values (pg_temp.id('e0',1),'Empresa A'),(pg_temp.id('e0',2),'Empresa B'),(pg_temp.id('e0',3),'Empresa C');
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e0',1),pg_temp.u(1)::uuid,'dueno',true),(pg_temp.id('e0',1),pg_temp.u(2)::uuid,'despacho',true),
 (pg_temp.id('e0',1),pg_temp.u(3)::uuid,'vendedor',true),(pg_temp.id('e0',1),pg_temp.u(5)::uuid,'chofer',true),
 (pg_temp.id('e0',1),pg_temp.u(6)::uuid,'chofer',true),(pg_temp.id('e0',1),pg_temp.u(9)::uuid,'chofer',false),
 (pg_temp.id('e0',2),pg_temp.u(7)::uuid,'dueno',true),(pg_temp.id('e0',2),pg_temp.u(8)::uuid,'chofer',true),
 (pg_temp.id('e0',3),pg_temp.u(7)::uuid,'dueno',true);
-- company A: 4 customers, 1 product of B, products and variants the owner creates through RPC in the tests
insert into public.clientes(empresa_id,id,datos) values
 (pg_temp.id('e0',1),pg_temp.id('c2',1),'{"nombre":"Uno"}'),(pg_temp.id('e0',1),pg_temp.id('c2',2),'{"nombre":"Dos"}'),
 (pg_temp.id('e0',1),pg_temp.id('c2',3),'{"nombre":"Tres"}'),(pg_temp.id('e0',1),pg_temp.id('c2',4),'{"nombre":"Cuatro"}');
insert into public.productos(empresa_id,id) values (pg_temp.id('e0',1),pg_temp.id('b2',1)),(pg_temp.id('e0',2),pg_temp.id('b2',2));
insert into public.variantes(empresa_id,id,producto_id) values (pg_temp.id('e0',2),pg_temp.id('d2',90),pg_temp.id('b2',2));

set local role authenticated;
create function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true) $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', sql;
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: % (%)', sqlstate, codigo, sqlerrm, sql; end if;
  end;
end $$;
create function pg_temp.q(sql text) returns bigint language plpgsql as $$   -- counts/sums as the database owner and goes back to the role
declare r bigint; rol text := current_setting('role');
begin
  reset role; execute sql into r; execute 'set local role ' || rol; return r;
end $$;
-- rows of one entity in a cambios_desde response
create function pg_temp.n(c jsonb, entidad text, baja boolean default false) returns bigint language sql as
  $$ select count(*) from jsonb_array_elements(c->'cambios') e where e->>'entidad' = entidad and (e->>'baja')::boolean = baja $$;
create function pg_temp.tiene(c jsonb, entidad text, id uuid, baja boolean default false) returns boolean language sql as
  $$ select exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' = entidad and e->>'id' = id::text and (e->>'baja')::boolean = baja) $$;
create function pg_temp.entidades(c jsonb) returns text language sql as
  $$ select coalesce(string_agg(distinct e->>'entidad', ',' order by e->>'entidad'), '') from jsonb_array_elements(c->'cambios') e where not (e->>'baja')::boolean $$;
create function pg_temp.l(nl integer, var uuid, cant integer, precio bigint) returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('1b',nl), 'variante_id', var, 'cantidad', cant, 'precio_centavos', precio) $$;
create function pg_temp.v(nv integer, cli uuid, lineas jsonb, extra jsonb default '{}') returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('e2',nv), 'cliente_id', cli, 'lineas', lineas) || extra $$;
create function pg_temp.fx(ea uuid, n integer, p jsonb) returns jsonb language sql as   -- variante_guardar version 0 with op n
  $$ select public.routero_variante_guardar(ea, pg_temp.id('0c',n), 0, p) $$;
create function pg_temp.mov(tipo text, lineas jsonb, nota text default null) returns jsonb language sql as
  $$ select jsonb_build_object('tipo', tipo, 'lineas', lineas) || case when nota is null then '{}' else jsonb_build_object('nota', nota) end $$;
create function pg_temp.ml(n integer, var uuid, uni integer) returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('b3',n), 'variante_id', var, 'unidades', uni) $$;

-- ===== 1. VARIANTES =====
do $$
declare
  ea uuid := pg_temp.id('e0',1); eb uuid := pg_temp.id('e0',2); p1 uuid := pg_temp.id('b2',1);
  d1 uuid := pg_temp.id('d2',1); d2 uuid := pg_temp.id('d2',2);
  x jsonb; y jsonb; rev0 bigint; c jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  x := pg_temp.fx(ea, 1, jsonb_build_object('id', d1, 'producto_id', p1, 'precio_centavos', 1250, 'costo_centavos', 900,
         'datos', jsonb_build_object('tamano','Latas 12 oz','sabor','Original','unidades',24,'oz',12,'sku','CC12','minimo',5)));
  if x->>'estado' <> 'aplicada' or (x->>'version')::int <> 1 or (x->>'revision')::bigint is null or x->>'variante_id' <> d1::text then raise exception '1a alta: %', x; end if;
  if pg_temp.q('select precio_centavos from public.variantes where id='''||d1||'''') <> 1250
     or pg_temp.q('select count(*) from public.variantes where id='''||d1||''' and activo and datos->>''sabor''=''Original'' and (datos->>''unidades'')::int=24') <> 1
     or pg_temp.q('select costo_centavos from routero_private.costos where variante_id='''||d1||'''') <> 900 then raise exception '1b fila de la variante'; end if;
  -- idempotency: same op_id and request returns the same without touching anything; another request with that op_id fails
  y := public.routero_variante_guardar(ea, pg_temp.id('0c',1), 0, jsonb_build_object('id', d1, 'producto_id', p1, 'precio_centavos', 1250, 'costo_centavos', 900,
         'datos', jsonb_build_object('tamano','Latas 12 oz','sabor','Original','unidades',24,'oz',12,'sku','CC12','minimo',5)));
  if y is distinct from x or pg_temp.q('select version from public.variantes where id='''||d1||'''') <> 1 then raise exception '1c idempotencia: %', y; end if;
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',1),
    jsonb_build_object('id', d1, 'producto_id', p1, 'precio_centavos', 1)), '22023');
  -- create another variant without a price (to be set)
  x := pg_temp.fx(ea, 2, jsonb_build_object('id', d2, 'producto_id', p1, 'datos', jsonb_build_object('tamano','Latas 12 oz','sabor','Cherry')));
  if pg_temp.q('select count(*) from public.variantes where id='''||d2||''' and precio_centavos is null and activo') <> 1 then raise exception '1d sin precio'; end if;
  -- the same id again with another op_id: conflict, no error and no changes
  x := pg_temp.fx(ea, 3, jsonb_build_object('id', d1, 'producto_id', p1, 'precio_centavos', 1));
  if x->>'estado' <> 'conflicto' or pg_temp.q('select precio_centavos from public.variantes where id='''||d1||'''') <> 1250 then raise exception '1e alta repetida: %', x; end if;
  -- edit: price, merged data, version
  rev0 := pg_temp.q('select revision from public.variantes where id='''||d1||'''');
  x := public.routero_variante_guardar(ea, pg_temp.id('0c',4), 1, jsonb_build_object('id', d1, 'precio_centavos', 1400, 'datos', jsonb_build_object('minimo', 8)));
  if x->>'estado' <> 'aplicada' or (x->>'version')::int <> 2 then raise exception '1f edicion: %', x; end if;
  if pg_temp.q('select count(*) from public.variantes where id='''||d1||''' and precio_centavos=1400 and datos->>''sabor''=''Original'' and (datos->>''minimo'')::int=8 and revision>'||rev0) <> 1
     or pg_temp.q('select costo_centavos from routero_private.costos where variante_id='''||d1||'''') <> 900 then raise exception '1g fusion de datos'; end if;
  -- old version: conflict without changes
  x := public.routero_variante_guardar(ea, pg_temp.id('0c',5), 1, jsonb_build_object('id', d1, 'precio_centavos', 7));
  if x->>'estado' <> 'conflicto' or pg_temp.q('select precio_centavos from public.variantes where id='''||d1||'''') <> 1400 then raise exception '1h version vieja'; end if;
  -- borrar precio (null), cambiar costo, desactivar
  x := public.routero_variante_guardar(ea, pg_temp.id('0c',6), 2, jsonb_build_object('id', d1, 'precio_centavos', null, 'costo_centavos', 950, 'activo', false));
  if pg_temp.q('select count(*) from public.variantes where id='''||d1||''' and precio_centavos is null and not activo and version=3') <> 1
     or pg_temp.q('select costo_centavos from routero_private.costos where variante_id='''||d1||'''') <> 950 then raise exception '1i null y desactivar: %', x; end if;
  x := public.routero_variante_guardar(ea, pg_temp.id('0c',7), 3, jsonb_build_object('id', d1, 'activo', true, 'costo_centavos', null));
  if pg_temp.q('select count(*) from routero_private.costos where variante_id='''||d1||'''') <> 0 or pg_temp.q('select count(*) from public.variantes where id='''||d1||''' and activo') <> 1 then raise exception '1j costo borrado'; end if;
  -- validaciones
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,4,%L)$f$, ea, pg_temp.id('0c',8), jsonb_build_object('id', d1, 'producto_id', pg_temp.id('b2',2))), '22023');   -- doesn't change product
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',9), jsonb_build_object('id', pg_temp.id('d2',3), 'producto_id', pg_temp.id('b2',2))), '22023');   -- another company's product
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',10), jsonb_build_object('id', pg_temp.id('d2',3))), '22023');   -- the product is missing
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',11), jsonb_build_object('id', pg_temp.id('d2',3), 'producto_id', p1, 'precio_centavos', -1)), '22023');
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',12), jsonb_build_object('id', pg_temp.id('d2',3), 'producto_id', p1, 'precio_centavos', '12')), '22023');
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',13), jsonb_build_object('id', pg_temp.id('d2',3), 'producto_id', p1, 'datos', jsonb_build_object('secreto','x'))), '22023');
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',14), jsonb_build_object('id', pg_temp.id('d2',3), 'producto_id', p1, 'datos', jsonb_build_object('unidades', 1.5))), '22023');
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',15), jsonb_build_object('id', pg_temp.id('d2',3), 'producto_id', p1, 'empresa_id', ea)), '22023');
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',16), jsonb_build_object('id', pg_temp.id('d2',3), 'producto_id', p1, 'activo', 'si')), '22023');
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,-1,%L)$f$, ea, pg_temp.id('0c',17), jsonb_build_object('id', d1)), '22023');
  if pg_temp.q('select count(*) from public.variantes where empresa_id='''||ea||'''') <> 2 then raise exception '1k una validacion dejo filas'; end if;
  -- permissions: dispatch, seller, driver and another company's owner don't write variants; B can't touch A's variant
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',20), jsonb_build_object('id', pg_temp.id('d2',4), 'producto_id', p1)), '42501');
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',21), jsonb_build_object('id', pg_temp.id('d2',4), 'producto_id', p1)), '42501');
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',22), jsonb_build_object('id', pg_temp.id('d2',4), 'producto_id', p1)), '42501');
  perform pg_temp.como(pg_temp.u(7));
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,4,%L)$f$, ea, pg_temp.id('0c',23), jsonb_build_object('id', d1, 'precio_centavos', 1)), '42501');
  -- ...and in its own company it can't edit someone else's variant (another company => conflict, the row isn't theirs)
  x := public.routero_variante_guardar(eb, pg_temp.id('0c',24), 1, jsonb_build_object('id', d1, 'precio_centavos', 1));
  if x->>'estado' <> 'conflicto' or pg_temp.q('select count(*) from public.variantes where id='''||d1||''' and precio_centavos is null') <> 1 then raise exception '1l aislamiento: %', x; end if;
  -- cambios_desde: the owner receives price, active and cost; dispatch and seller without cost; the driver receives no variants
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_variante_guardar(ea, pg_temp.id('0c',25), 4, jsonb_build_object('id', d1, 'precio_centavos', 1500, 'costo_centavos', 1000));
  c := public.routero_cambios_desde(ea, 0, 500);
  if c->'plan' is distinct from public.routero_acceso_plan(ea) then raise exception '1m0 la lectura trae el plan (routero_acceso_plan): %', c->'plan'; end if;
  if (select (e->'fila'->>'precio_centavos')::int from jsonb_array_elements(c->'cambios') e where e->>'entidad'='variantes' and e->>'id'=d1::text) <> 1500
     or (select (e->'fila'->>'costo_centavos')::int from jsonb_array_elements(c->'cambios') e where e->>'entidad'='variantes' and e->>'id'=d1::text) <> 1000
     or (select (e->'fila'->>'activo')::boolean from jsonb_array_elements(c->'cambios') e where e->>'entidad'='variantes' and e->>'id'=d1::text) is not true then raise exception '1m dueno recibe: %', c; end if;
  perform pg_temp.como(pg_temp.u(2));
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.n(c,'variantes') <> 2 or exists (select 1 from jsonb_array_elements(c->'cambios') e where e->'fila' ? 'costo_centavos') then raise exception '1n despacho sin costo'; end if;
  perform pg_temp.como(pg_temp.u(3));
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.n(c,'variantes') <> 2 or exists (select 1 from jsonb_array_elements(c->'cambios') e where e->'fila' ? 'costo_centavos') then raise exception '1o vendedor sin costo'; end if;
  perform pg_temp.como(pg_temp.u(5));
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.n(c,'variantes') <> 0 then raise exception '1p chofer sin variantes'; end if;
  -- no session: no execute permission
  reset role; set local role anon;
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',26), jsonb_build_object('id', d1)), '42501');
  reset role; set local role authenticated;
end $$;

-- ===== 2. INVENTORY (receipts, adjustments and returns as movements; derived stock) =====
do $$
declare
  ea uuid := pg_temp.id('e0',1); eb uuid := pg_temp.id('e0',2);
  d1 uuid := pg_temp.id('d2',1); d2 uuid := pg_temp.id('d2',2);
  x jsonb; y jsonb; c jsonb; cur bigint; n0 bigint;
begin
  -- dispatch: receipt of two variants in a single operation
  perform pg_temp.como(pg_temp.u(2));
  x := public.routero_inventario_registrar(ea, pg_temp.id('0d',1), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(1,d1,100), pg_temp.ml(2,d2,40)), 'Camión de Coca-Cola'));
  if x->>'estado' <> 'aplicada' or (x->>'movimientos')::int <> 2 or jsonb_array_length(x->'existencias') <> 2
     or (select (e->>'existencias')::int from jsonb_array_elements(x->'existencias') e where e->>'variante_id' = d1::text) <> 100 then raise exception '2a entrada: %', x; end if;
  if pg_temp.q('select count(*) from public.movimientos where tipo=''entrada'' and usuario_id='''||pg_temp.u(2)||''' and venta_id is null and datos->>''nota''=''Camión de Coca-Cola''') <> 2 then raise exception '2b movimientos'; end if;
  -- idempotency: the same op_id doesn't duplicate and returns the same; other content with that op_id fails
  y := public.routero_inventario_registrar(ea, pg_temp.id('0d',1), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(1,d1,100), pg_temp.ml(2,d2,40)), 'Camión de Coca-Cola'));
  if y is distinct from x or pg_temp.q('select count(*) from public.movimientos where tipo=''entrada''') <> 2 then raise exception '2c idempotencia: %', y; end if;
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',1), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(1,d1,101)))), '22023');
  -- owner: negative adjustment from a physical count; leaves an audit; the stock stays derived
  perform pg_temp.como(pg_temp.u(1));
  x := public.routero_inventario_registrar(ea, pg_temp.id('0d',2), pg_temp.mov('ajuste', jsonb_build_array(jsonb_build_object('id', pg_temp.id('b3',3), 'variante_id', d1, 'unidades', -7, 'conteo', 93)), 'Conteo'));
  if (x->'existencias'->0->>'existencias')::int <> 93 or pg_temp.q('select sum(unidades) from public.movimientos where variante_id='''||d1||'''') <> 93 then raise exception '2d ajuste: %', x; end if;
  if pg_temp.q('select count(*) from routero_private.auditoria where accion=''inventario.ajuste'' and usuario_id='''||pg_temp.u(1)||'''') <> 1
     or pg_temp.q('select count(*) from public.movimientos where id='''||pg_temp.id('b3',3)||''' and tipo=''ajuste'' and (datos->>''conteo'')::int=93') <> 1 then raise exception '2e auditoria del ajuste'; end if;
  x := public.routero_inventario_registrar(ea, pg_temp.id('0d',3), pg_temp.mov('ajuste', jsonb_build_array(pg_temp.ml(4,d1,5))));
  x := public.routero_inventario_registrar(ea, pg_temp.id('0d',4), pg_temp.mov('devolucion', jsonb_build_array(pg_temp.ml(5,d1,2))));
  if pg_temp.q('select sum(unidades) from public.movimientos where variante_id='''||d1||'''') <> 100 then raise exception '2f ajuste positivo y devolucion'; end if;
  -- consistent with the sale and its void (v2): the stock is the sum of all movements
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',1), pg_temp.v(1, pg_temp.id('c2',1), jsonb_build_array(pg_temp.l(1,d1,10,1000))));
  if pg_temp.q('select sum(unidades) from public.movimientos where variante_id='''||d1||'''') <> 90 then raise exception '2g venta resta'; end if;
  perform public.routero_venta_anular(ea, pg_temp.id('0e',1), pg_temp.id('e2',1), 'Cliente cancelo el pedido');
  if pg_temp.q('select sum(unidades) from public.movimientos where variante_id='''||d1||'''') <> 100 then raise exception '2h anulacion devuelve'; end if;
  -- validations: nothing half-done (one bad line undoes everything, including the op_id)
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',5),
    pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(6,d1,3), pg_temp.ml(7,pg_temp.id('d2',90),3)))), '22023');          -- another company's variant
  if pg_temp.q('select count(*) from public.movimientos where id='''||pg_temp.id('b3',6)||'''') <> 0 or pg_temp.q('select count(*) from routero_private.operaciones_aplicadas where op_id='''||pg_temp.id('0d',5)||'''') <> 0 then raise exception '2i parcial'; end if;
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',6), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(8,d1,0)))), '22023');
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',7), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(8,d1,-3)))), '22023');
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',8), pg_temp.mov('ajuste', jsonb_build_array(pg_temp.ml(8,d1,0)))), '22023');
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',9), pg_temp.mov('venta', jsonb_build_array(pg_temp.ml(8,d1,3)))), '22023');
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',10), pg_temp.mov('entrada', '[]')), '22023');
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',11), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(9,d1,3), pg_temp.ml(9,d2,3)))), '22023');   -- linea repetida
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',12), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(1,d1,3)))), '22023');   -- movement id already exists
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',13), pg_temp.mov('entrada', jsonb_build_array(jsonb_build_object('id', pg_temp.id('b3',10), 'variante_id', d1, 'unidades', 1, 'unidades_extra', 1)))), '22023');
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',14), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(11,d1,2000000)))), '22023');
  -- permisos
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',20), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(12,d1,1)))), '42501');
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',21), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(12,d1,1)))), '42501');
  perform pg_temp.como(pg_temp.u(7));
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',22), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(12,d1,1)))), '42501');
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, eb, pg_temp.id('0d',23), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(12,d1,1)))), '22023');   -- su empresa, variante ajena
  reset role; set local role anon;
  perform pg_temp.falla(format($f$select public.routero_inventario_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0d',24), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(12,d1,1)))), '42501');
  reset role; set local role authenticated;
  -- movements travel through cambios_desde (owner, dispatch and seller); the driver doesn't receive them
  perform pg_temp.como(pg_temp.u(3));
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.n(c,'movimientos') < 6 or not pg_temp.tiene(c,'movimientos',pg_temp.id('b3',3)) then raise exception '2j vendedor recibe movimientos'; end if;
  cur := (c->>'revision')::bigint;
  perform pg_temp.como(pg_temp.u(2));
  perform public.routero_inventario_registrar(ea, pg_temp.id('0d',30), pg_temp.mov('entrada', jsonb_build_array(pg_temp.ml(30,d2,6))));
  perform pg_temp.como(pg_temp.u(3));
  c := public.routero_cambios_desde(ea, cur, 500);
  if pg_temp.n(c,'movimientos') <> 1 or not pg_temp.tiene(c,'movimientos',pg_temp.id('b3',30)) then raise exception '2k incremental: %', c; end if;
  perform pg_temp.como(pg_temp.u(5));
  if pg_temp.n(public.routero_cambios_desde(ea, 0, 500),'movimientos') <> 0 then raise exception '2l chofer sin movimientos'; end if;
end $$;

-- ===== 3. CAMIONES =====
do $$
declare
  ea uuid := pg_temp.id('e0',1); eb uuid := pg_temp.id('e0',2); cam uuid := pg_temp.id('f4',1); x jsonb; y jsonb; c jsonb; cur bigint;
begin
  perform pg_temp.como(pg_temp.u(1));
  x := public.routero_camion_guardar(ea, pg_temp.id('0a',1), 0, jsonb_build_object('id', cam, 'nombre', 'Camión 1', 'capacidad', 450));
  if x->>'estado' <> 'aplicada' or (x->>'version')::int <> 1 then raise exception '3a alta: %', x; end if;
  y := public.routero_camion_guardar(ea, pg_temp.id('0a',1), 0, jsonb_build_object('id', cam, 'nombre', 'Camión 1', 'capacidad', 450));
  if y is distinct from x or pg_temp.q('select count(*) from public.camiones where empresa_id='''||ea||'''') <> 1 then raise exception '3b idempotencia'; end if;
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',1), jsonb_build_object('id', cam, 'nombre', 'Otro', 'capacidad', 1)), '22023');
  -- assign a driver (only the company's active drivers)
  x := public.routero_camion_guardar(ea, pg_temp.id('0a',2), 1, jsonb_build_object('id', cam, 'chofer_id', pg_temp.u(5)));
  if (x->>'version')::int <> 2 or pg_temp.q('select count(*) from public.camiones where id='''||cam||''' and datos->>''chofer_id''='''||pg_temp.u(5)||''' and datos->>''nombre''=''Camión 1''') <> 1 then raise exception '3c chofer: %', x; end if;
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,2,%L)$f$, ea, pg_temp.id('0a',3), jsonb_build_object('id', cam, 'chofer_id', pg_temp.u(3))), '22023');   -- vendedor
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,2,%L)$f$, ea, pg_temp.id('0a',4), jsonb_build_object('id', cam, 'chofer_id', pg_temp.u(9))), '22023');   -- removed driver
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,2,%L)$f$, ea, pg_temp.id('0a',5), jsonb_build_object('id', cam, 'chofer_id', pg_temp.u(8))), '22023');   -- another company's driver
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',6), jsonb_build_object('id', pg_temp.id('f4',2))), '22023');                  -- name and capacity missing
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',7), jsonb_build_object('id', pg_temp.id('f4',2), 'nombre', '  ', 'capacidad', 5)), '22023');
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',8), jsonb_build_object('id', pg_temp.id('f4',2), 'nombre', 'X', 'capacidad', 0)), '22023');
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',9), jsonb_build_object('id', pg_temp.id('f4',2), 'nombre', 'X', 'capacidad', 5, 'extra', 1)), '22023');
  -- old version: conflict; remove driver (null); deactivate
  x := public.routero_camion_guardar(ea, pg_temp.id('0a',10), 1, jsonb_build_object('id', cam, 'nombre', 'Viejo'));
  if x->>'estado' <> 'conflicto' or pg_temp.q('select count(*) from public.camiones where id='''||cam||''' and datos->>''nombre''=''Camión 1''') <> 1 then raise exception '3d conflicto'; end if;
  x := public.routero_camion_guardar(ea, pg_temp.id('0a',11), 2, jsonb_build_object('id', cam, 'chofer_id', null, 'capacidad', 500));
  if pg_temp.q('select count(*) from public.camiones where id='''||cam||''' and jsonb_typeof(datos->''chofer_id'')=''null'' and (datos->>''capacidad'')::int=500') <> 1 then raise exception '3e sin chofer'; end if;
  -- dispatch can too; seller and driver can't; B's owner can't
  perform pg_temp.como(pg_temp.u(2));
  x := public.routero_camion_guardar(ea, pg_temp.id('0a',12), 3, jsonb_build_object('id', cam, 'chofer_id', pg_temp.u(6)));
  if x->>'estado' <> 'aplicada' then raise exception '3f despacho: %', x; end if;
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,4,%L)$f$, ea, pg_temp.id('0a',13), jsonb_build_object('id', cam, 'capacidad', 1)), '42501');
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,4,%L)$f$, ea, pg_temp.id('0a',14), jsonb_build_object('id', cam, 'capacidad', 1)), '42501');
  perform pg_temp.como(pg_temp.u(7));
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,4,%L)$f$, ea, pg_temp.id('0a',15), jsonb_build_object('id', cam, 'capacidad', 1)), '42501');
  x := public.routero_camion_guardar(eb, pg_temp.id('0a',16), 4, jsonb_build_object('id', cam, 'capacidad', 1));
  if x->>'estado' <> 'conflicto' then raise exception '3g camion de otra empresa: %', x; end if;
  reset role; set local role anon;
  perform pg_temp.falla(format($f$select public.routero_camion_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',17), jsonb_build_object('id', cam)), '42501');
  reset role; set local role authenticated;
  -- driver list: owner and dispatch; seller and driver no; only that company's active ones
  perform pg_temp.como(pg_temp.u(1));
  c := public.routero_choferes(ea);
  if jsonb_array_length(c) <> 2 or exists (select 1 from jsonb_array_elements(c) e where e->>'usuario_id' in (pg_temp.u(9), pg_temp.u(8), pg_temp.u(3))) then raise exception '3h choferes: %', c; end if;
  perform pg_temp.como(pg_temp.u(2));
  if jsonb_array_length(public.routero_choferes(ea)) <> 2 then raise exception '3i despacho ve choferes'; end if;
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_choferes(%L)$f$, ea), '42501');
  perform pg_temp.como(pg_temp.u(7));
  perform pg_temp.falla(format($f$select public.routero_choferes(%L)$f$, ea), '42501');
  -- the truck reaches dispatch and the seller through cambios_desde, not the driver
  perform pg_temp.como(pg_temp.u(3));
  c := public.routero_cambios_desde(ea, 0, 500);
  if not pg_temp.tiene(c,'camiones',cam) then raise exception '3j vendedor ve camion'; end if;
  perform pg_temp.como(pg_temp.u(5));
  if pg_temp.n(public.routero_cambios_desde(ea, 0, 500),'camiones') <> 0 then raise exception '3k chofer sin camiones'; end if;
end $$;

-- ===== 4. CONTADORES INICIALES (ticket 25370, recibo 1001) =====
do $$
declare
  ea uuid := pg_temp.id('e0',1); eb uuid := pg_temp.id('e0',2); ec uuid := pg_temp.id('e0',3);
  x jsonb; d1 uuid := pg_temp.id('d2',1);
begin
  -- company C: no sales or counters. The owner sets the initial ones and the first sale comes out with 25370 / 1001
  perform pg_temp.como(pg_temp.u(7));
  reset role;                                        -- company C's data is created by the database owner
  insert into public.clientes(empresa_id,id) values (ec, pg_temp.id('c2',50));
  insert into public.productos(empresa_id,id) values (ec, pg_temp.id('b2',50));
  insert into public.variantes(empresa_id,id,producto_id) values (ec, pg_temp.id('d2',50), pg_temp.id('b2',50));
  set local role authenticated;
  perform pg_temp.como(pg_temp.u(7));
  x := public.routero_contadores_iniciar(ec, 25370, 1001);
  if x->>'estado' <> 'aplicada' or (x->>'proximo_ticket')::bigint <> 25370 or (x->>'proximo_recibo')::bigint <> 1001 then raise exception '4a: %', x; end if;
  x := public.routero_venta_confirmar(ec, pg_temp.id('0f',50), jsonb_build_object('id', pg_temp.id('e2',50), 'cliente_id', pg_temp.id('c2',50),
         'lineas', jsonb_build_array(pg_temp.l(50, pg_temp.id('d2',50), 1, 1000)), 'pago', jsonb_build_object('id', pg_temp.id('a4',50), 'monto_centavos', 500)));
  if (x->>'ticket')::bigint <> 25370 or (x->'pago'->>'recibo')::bigint <> 1001 or x#>>'{pago,recibo_texto}' <> 'REC-01001' then raise exception '4b primera venta: %', x; end if;
  -- repeating the same with values already below what's been used fails; it never goes down
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,25370,null)$f$, ec), '22023');    -- 25370 was already used
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,null,1001)$f$, ec), '22023');
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,100,100)$f$, ec), '22023');
  if (public.routero_contadores_iniciar(ec, 25371, null)->>'proximo_ticket')::bigint <> 25371 then raise exception '4c igual a lo usado + 1 es válido (idempotente)'; end if;
  x := public.routero_contadores_iniciar(ec, 30000, 2000);
  x := public.routero_venta_confirmar(ec, pg_temp.id('0f',51), jsonb_build_object('id', pg_temp.id('e2',51), 'cliente_id', pg_temp.id('c2',50),
         'lineas', jsonb_build_array(pg_temp.l(51, pg_temp.id('d2',50), 1, 1000)), 'pago', jsonb_build_object('id', pg_temp.id('a4',51), 'monto_centavos', 500)));
  if (x->>'ticket')::bigint <> 30000 or (x->'pago'->>'recibo')::bigint <> 2000 then raise exception '4d salto hacia arriba: %', x; end if;
  -- the counter doesn't go below the highest ticket/receipt already saved even if the counter itself was behind
  reset role; update routero_private.contadores set ultimo = 0 where empresa_id = ec; set local role authenticated; perform pg_temp.como(pg_temp.u(7));
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,500,null)$f$, ec), '22023');
  if pg_temp.q('select ultimo from routero_private.contadores where tipo=''ticket'' and empresa_id='''||ec||'''') <> 0 then raise exception '4e fallo cambio algo'; end if;
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,null,null)$f$, ec), '22023');
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,0,null)$f$, ec), '22023');
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,null,-5)$f$, ec), '22023');
  -- audit of the owner's successful calls
  if pg_temp.q('select count(*) from routero_private.auditoria where accion=''contadores.iniciar'' and empresa_id='''||ec||'''') <> 3 then raise exception '4f auditoria'; end if;
  -- isolation and permissions: B's owner doesn't touch A; dispatch, seller and driver touch nothing; without a session it's not possible
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,9000,9000)$f$, ea), '42501');
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,9000,9000)$f$, ea), '42501');
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,9000,9000)$f$, ea), '42501');
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,9000,9000)$f$, ea), '42501');
  reset role; set local role anon;
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,9000,9000)$f$, ea), '42501');
  reset role;
  if pg_temp.q('select count(*) from routero_private.contadores where empresa_id='''||ea||''' and ultimo >= 9000') <> 0 then raise exception '4g alguien movio el contador de A'; end if;
  -- service_role (the administrator): can set it in any company, also without a user session, and it doesn't go down either
  set local role service_role;
  perform set_config('request.jwt.claim.sub', '', true);
  x := public.routero_contadores_iniciar(eb, 5000, 70);
  if (x->>'proximo_ticket')::bigint <> 5000 or (x->>'proximo_recibo')::bigint <> 70 then raise exception '4h service_role: %', x; end if;
  x := public.routero_contadores_iniciar(ec, 31000, null);
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,10,null)$f$, ec), '22023');
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,null,null)$f$, ec), '22023');
  perform pg_temp.falla(format($f$select public.routero_contadores_iniciar(%L,10,null)$f$, gen_random_uuid()), '22023');   -- empresa inexistente
  perform pg_temp.falla($f$select * from routero_private.contadores$f$, '42501');
  reset role;
  if pg_temp.q('select count(*) from routero_private.auditoria where accion=''contadores.iniciar'' and empresa_id in ('''||eb||''','''||ec||''') and usuario_id is null') <> 0 then raise exception '4i'; end if;
  -- B's next sales start from the service's counter
  set local role authenticated; perform pg_temp.como(pg_temp.u(7));
  reset role;
  insert into public.clientes(empresa_id,id) values (eb, pg_temp.id('c2',60));
  insert into public.variantes(empresa_id,id,producto_id) values (eb, pg_temp.id('d2',91), pg_temp.id('b2',2));
  set local role authenticated; perform pg_temp.como(pg_temp.u(7));
  x := public.routero_venta_confirmar(eb, pg_temp.id('0f',60), jsonb_build_object('id', pg_temp.id('e2',60), 'cliente_id', pg_temp.id('c2',60),
         'lineas', jsonb_build_array(pg_temp.l(60, pg_temp.id('d2',91), 1, 100)), 'pago', jsonb_build_object('id', pg_temp.id('a4',60), 'monto_centavos', 50)));
  if (x->>'ticket')::bigint <> 5000 or (x->'pago'->>'recibo')::bigint <> 70 then raise exception '4j venta tras service_role: %', x; end if;
end $$;

-- ===== 5. DRIVER: sees the sales (with lines and collections) and the customers of the stops on THEIR routes, and nothing else =====
do $$
declare
  ea uuid := pg_temp.id('e0',1); eb uuid := pg_temp.id('e0',2);
  d1 uuid := pg_temp.id('d2',1); cam uuid := pg_temp.id('f4',1);
  c1 uuid := pg_temp.id('c2',1); c2 uuid := pg_temp.id('c2',2); c3 uuid := pg_temp.id('c2',3); c4 uuid := pg_temp.id('c2',4);
  va uuid := pg_temp.id('e2',11); vb uuid := pg_temp.id('e2',12); vc uuid := pg_temp.id('e2',13); vd uuid := pg_temp.id('e2',14);
  r1 uuid := pg_temp.id('f5',1); r2 uuid := pg_temp.id('f5',2);
  pa uuid := pg_temp.id('f6',1); pb uuid := pg_temp.id('f6',2); pc uuid := pg_temp.id('f6',3); pd uuid := pg_temp.id('f6',4);
  x jsonb; c jsonb; cur1 bigint; cur2 bigint; todo jsonb; pagina jsonb; n integer; cur bigint; vistos text[]; fila jsonb; v_ruta integer;
begin
  -- sales made by the owner: VA (customer 1, with collection), VB (customer 2), VC (customer 3), VD (customer 1 again, no route yet)
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',11), pg_temp.v(11, c1, jsonb_build_array(pg_temp.l(11,d1,2,1000), pg_temp.l(12,d1,1,500)),
            jsonb_build_object('pago', jsonb_build_object('id', pg_temp.id('a4',11), 'monto_centavos', 700))));
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',12), pg_temp.v(12, c2, jsonb_build_array(pg_temp.l(13,d1,1,800))));
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',13), pg_temp.v(13, c3, jsonb_build_array(pg_temp.l(14,d1,1,900))));
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',14), pg_temp.v(14, c1, jsonb_build_array(pg_temp.l(15,d1,3,100)),
            jsonb_build_object('pago', jsonb_build_object('id', pg_temp.id('a4',14), 'monto_centavos', 100))));
  -- dispatch builds the routes: driver 1 -> VA and VB; driver 2 -> VC
  perform pg_temp.como(pg_temp.u(2));
  perform public.routero_ruta_guardar(ea, pg_temp.id('0b',1), 0, jsonb_build_object('id', r1, 'camion_id', cam, 'chofer_id', pg_temp.u(5), 'fecha', '2026-11-20',
            'paradas', jsonb_build_array(jsonb_build_object('id', pa, 'venta_id', va), jsonb_build_object('id', pb, 'venta_id', vb))));
  perform public.routero_ruta_guardar(ea, pg_temp.id('0b',2), 0, jsonb_build_object('id', r2, 'camion_id', cam, 'chofer_id', pg_temp.u(6), 'fecha', '2026-11-20',
            'paradas', jsonb_build_array(jsonb_build_object('id', pc, 'venta_id', vc))));

  -- 5a. driver 1: their routes/stops, sales VA and VB with lines and collections, customers 1 and 2; NOTHING of VC, VD, customer 3, inventory or catalog
  perform pg_temp.como(pg_temp.u(5));
  c := public.routero_cambios_desde(ea, 0, 500);
  -- 'camiones' joined this list with 20261121000500 (bases): the driver also receives the truck of HIS routes (and no other
  -- truck; test_bases.sql 5m-5p), so the list is the old one plus 'camiones' and exactly that one truck is checked below.
  if pg_temp.entidades(c) <> 'camiones,clientes,lineas_venta,pagos,paradas,rutas,ventas' then raise exception '5a entidades: %', pg_temp.entidades(c); end if;
  if pg_temp.n(c,'camiones') <> 1 or not pg_temp.tiene(c,'camiones',cam) then raise exception '5a camion de su ruta: %', c; end if;
  if pg_temp.n(c,'ventas') <> 2 or not pg_temp.tiene(c,'ventas',va) or not pg_temp.tiene(c,'ventas',vb)
     or pg_temp.n(c,'lineas_venta') <> 3 or pg_temp.n(c,'pagos') <> 1 or pg_temp.n(c,'clientes') <> 2
     or not pg_temp.tiene(c,'clientes',c1) or not pg_temp.tiene(c,'clientes',c2)
     or pg_temp.n(c,'rutas') <> 1 or pg_temp.n(c,'paradas') <> 2 then raise exception '5a contenido: %', c; end if;
  if exists (select 1 from jsonb_array_elements(c->'cambios') e where e->'fila' ? 'empresa_id') then raise exception '5b empresa_id expuesto'; end if;
  if (c->>'revision')::bigint <> pg_temp.q('select revision from public.routero_senal where empresa_id='''||ea||''''::text) then raise exception '5c cursor'; end if;
  cur1 := (c->>'revision')::bigint;
  -- direct RLS (the same they see through the table API): their sales, lines, collections and customers; nothing else
  if (select count(*) from public.ventas) <> 2 or (select count(*) from public.lineas_venta) <> 3 or (select count(*) from public.pagos) <> 1
     or (select count(*) from public.clientes) <> 2 or (select count(*) from public.rutas) <> 1 or (select count(*) from public.paradas) <> 2 then raise exception '5d RLS del chofer 1'; end if;
  if (select count(*) from public.movimientos) <> 0 or (select count(*) from public.productos) <> 0 or (select count(*) from public.variantes) <> 0
     or (select count(*) from public.camiones) <> 0 or (select count(*) from public.config) <> 0 then raise exception '5e RLS: el chofer no ve catalogo ni inventario'; end if;
  -- driver 2: only VC and customer 3
  perform pg_temp.como(pg_temp.u(6));
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.n(c,'ventas') <> 1 or not pg_temp.tiene(c,'ventas',vc) or pg_temp.n(c,'clientes') <> 1 or not pg_temp.tiene(c,'clientes',c3)
     or pg_temp.n(c,'lineas_venta') <> 1 or pg_temp.n(c,'pagos') <> 0 then raise exception '5f chofer 2: %', c; end if;
  cur2 := (c->>'revision')::bigint;
  if (select count(*) from public.ventas) <> 1 or (select count(*) from public.clientes) <> 1 then raise exception '5g RLS chofer 2'; end if;
  -- driver without a route / from another company / removed: nothing or no permission
  perform pg_temp.como(pg_temp.u(8));
  perform pg_temp.falla(format($f$select public.routero_cambios_desde(%L,0,10)$f$, ea), '42501');
  if (select count(*) from public.ventas) <> 0 then raise exception '5h chofer de B ve ventas de A'; end if;
  perform pg_temp.como(pg_temp.u(9));
  perform pg_temp.falla(format($f$select public.routero_cambios_desde(%L,0,10)$f$, ea), '42501');
  if (select count(*) from public.ventas) <> 0 then raise exception '5i chofer dado de baja ve ventas'; end if;
  -- seller and B's owner don't change: B's sees nothing of A
  perform pg_temp.como(pg_temp.u(7));
  if (select count(*) from public.ventas where empresa_id = ea) <> 0 then raise exception '5j dueno de B ve ventas de A'; end if;

  -- 5k. the driver's cursor already passed: the owner adds an OLD sale VD to THEIR route (and its customer 1, already known). It arrives whole.
  perform pg_temp.como(pg_temp.u(2));
  x := public.routero_ruta_guardar(ea, pg_temp.id('0b',3), pg_temp.q('select version from public.rutas where id='''||r1||'''')::integer,
         jsonb_build_object('id', r1, 'camion_id', cam, 'chofer_id', pg_temp.u(5), 'fecha', '2026-11-20',
           'paradas', jsonb_build_array(jsonb_build_object('id', pa, 'venta_id', va), jsonb_build_object('id', pb, 'venta_id', vb), jsonb_build_object('id', pd, 'venta_id', vd))));
  if x->>'estado' <> 'aplicada' then raise exception '5k ruta: %', x; end if;
  perform pg_temp.como(pg_temp.u(5));
  c := public.routero_cambios_desde(ea, cur1, 500);
  if not pg_temp.tiene(c,'ventas',vd) or not pg_temp.tiene(c,'lineas_venta',pg_temp.id('1b',15)) or not pg_temp.tiene(c,'pagos',pg_temp.id('a4',14))
     or not pg_temp.tiene(c,'paradas',pd) or not pg_temp.tiene(c,'rutas',r1) then raise exception '5l venta vieja nueva en su ruta: %', c; end if;
  if pg_temp.tiene(c,'ventas',vc) or pg_temp.tiene(c,'clientes',c3) then raise exception '5m'; end if;
  cur1 := (c->>'revision')::bigint;
  -- up to date: no new changes
  if jsonb_array_length(public.routero_cambios_desde(ea, cur1, 500)->'cambios') <> 0 then raise exception '5n al dia'; end if;

  -- 5o. a collection by the driver themselves on VA: it comes back (payment, sale with new balance) and also reaches the owner
  x := public.routero_abono_registrar(ea, pg_temp.id('0e',20), jsonb_build_object('id', pg_temp.id('a4',20), 'venta_id', va, 'monto_centavos', 300));
  c := public.routero_cambios_desde(ea, cur1, 500);
  if not pg_temp.tiene(c,'pagos',pg_temp.id('a4',20)) or not pg_temp.tiene(c,'ventas',va)
     or (select (e->'fila'->>'pagado_centavos')::int from jsonb_array_elements(c->'cambios') e where e->>'entidad'='ventas' and e->>'id'=va::text) <> 1000 then raise exception '5o cobro del chofer: %', c; end if;
  cur1 := (c->>'revision')::bigint;
  -- 5p. the owner voids VD (pending stops become incidents): the driver receives the voided sale and the stop
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_venta_anular(ea, pg_temp.id('0e',21), vd, 'Cliente cancelo el pedido');
  perform pg_temp.como(pg_temp.u(5));
  c := public.routero_cambios_desde(ea, cur1, 500);
  if (select e->'fila'->>'estado' from jsonb_array_elements(c->'cambios') e where e->>'entidad'='ventas' and e->>'id'=vd::text) <> 'anulada'
     or (select e->'fila'->>'estado' from jsonb_array_elements(c->'cambios') e where e->>'entidad'='paradas' and e->>'id'=pd::text) <> 'incidencia' then raise exception '5p anulacion llega al chofer: %', c; end if;
  cur1 := (c->>'revision')::bigint;

  -- 5q. VB's stop is REMOVED: the driver receives the tombstone of the stop, of VB, its line and customer 2 (nobody else on their route uses them);
  --     VA and VD stay and customer 1 remains (VA and VD use it)
  perform pg_temp.como(pg_temp.u(2));
  perform public.routero_ruta_guardar(ea, pg_temp.id('0b',4), pg_temp.q('select version from public.rutas where id='''||r1||'''')::integer,
         jsonb_build_object('id', r1, 'camion_id', cam, 'chofer_id', pg_temp.u(5), 'fecha', '2026-11-20',
           'paradas', jsonb_build_array(jsonb_build_object('id', pa, 'venta_id', va), jsonb_build_object('id', pd, 'venta_id', vd))));
  perform pg_temp.como(pg_temp.u(5));
  c := public.routero_cambios_desde(ea, cur1, 500);
  if not pg_temp.tiene(c,'paradas',pb,true) or not pg_temp.tiene(c,'ventas',vb,true) or not pg_temp.tiene(c,'lineas_venta',pg_temp.id('1b',13),true)
     or not pg_temp.tiene(c,'clientes',c2,true) then raise exception '5q lapidas: %', c; end if;
  if pg_temp.tiene(c,'ventas',va,true) or pg_temp.tiene(c,'ventas',vd,true) or pg_temp.tiene(c,'clientes',c1,true) or pg_temp.tiene(c,'pagos',pg_temp.id('a4',11),true) then raise exception '5r no debe dar de baja lo que sigue: %', c; end if;
  if (select count(*) from public.ventas) <> 2 or (select count(*) from public.clientes) <> 1 then raise exception '5s RLS tras quitar la parada'; end if;
  cur1 := (c->>'revision')::bigint;
  -- the owner and dispatch do NOT receive those sale tombstones (only the stop's): they still see VB
  perform pg_temp.como(pg_temp.u(2));
  c := public.routero_cambios_desde(ea, 0, 500);
  if pg_temp.tiene(c,'ventas',vb,true) or pg_temp.tiene(c,'clientes',c2,true) or not pg_temp.tiene(c,'ventas',vb) or not pg_temp.tiene(c,'paradas',pb,true) then raise exception '5t lapidas solo del chofer: %', c; end if;
  perform pg_temp.como(pg_temp.u(2));

  -- 5u. the route goes from driver 1 to driver 2 (dispatch reassigns): driver 1 receives tombstones of EVERYTHING on that route; driver 2 receives stops, sales and customers
  --     aunque esas filas sean viejas
  perform pg_temp.como(pg_temp.u(6));
  cur2 := (public.routero_cambios_desde(ea, 0, 500)->>'revision')::bigint;
  perform pg_temp.como(pg_temp.u(2));
  x := public.routero_ruta_guardar(ea, pg_temp.id('0b',5), pg_temp.q('select version from public.rutas where id='''||r1||'''')::integer,
         jsonb_build_object('id', r1, 'camion_id', cam, 'chofer_id', pg_temp.u(6), 'fecha', '2026-11-20',
           'paradas', jsonb_build_array(jsonb_build_object('id', pa, 'venta_id', va), jsonb_build_object('id', pd, 'venta_id', vd))));
  if x->>'estado' <> 'aplicada' then raise exception '5u reasignar: %', x; end if;
  perform pg_temp.como(pg_temp.u(5));
  c := public.routero_cambios_desde(ea, cur1, 500);
  if not pg_temp.tiene(c,'rutas',r1,true) or not pg_temp.tiene(c,'paradas',pa,true) or not pg_temp.tiene(c,'paradas',pd,true)
     or not pg_temp.tiene(c,'ventas',va,true) or not pg_temp.tiene(c,'ventas',vd,true) or not pg_temp.tiene(c,'clientes',c1,true)
     or not pg_temp.tiene(c,'pagos',pg_temp.id('a4',11),true) or not pg_temp.tiene(c,'pagos',pg_temp.id('a4',20),true) or not pg_temp.tiene(c,'lineas_venta',pg_temp.id('1b',11),true) then raise exception '5v chofer anterior: %', c; end if;
  if pg_temp.entidades(c) <> '' then raise exception '5w el chofer anterior no recibe filas nuevas: %', pg_temp.entidades(c); end if;
  if (select count(*) from public.ventas) <> 0 or (select count(*) from public.clientes) <> 0 or (select count(*) from public.rutas) <> 0 then raise exception '5x RLS del chofer anterior'; end if;
  perform pg_temp.como(pg_temp.u(6));
  c := public.routero_cambios_desde(ea, cur2, 500);
  if not pg_temp.tiene(c,'rutas',r1) or not pg_temp.tiene(c,'paradas',pa) or not pg_temp.tiene(c,'paradas',pd) or not pg_temp.tiene(c,'ventas',va)
     or not pg_temp.tiene(c,'ventas',vd) or not pg_temp.tiene(c,'clientes',c1) or not pg_temp.tiene(c,'pagos',pg_temp.id('a4',20)) or not pg_temp.tiene(c,'lineas_venta',pg_temp.id('1b',11)) then raise exception '5y chofer nuevo: %', c; end if;
  if pg_temp.tiene(c,'ventas',vb) or pg_temp.tiene(c,'clientes',c4) then raise exception '5z'; end if;
  -- with pages of 3 exactly the same is rebuilt (rows with the same revision aren't split)
  todo := public.routero_cambios_desde(ea, 0, 500);
  vistos := '{}'; n := 0; cur := 0;
  loop
    pagina := public.routero_cambios_desde(ea, cur, 3);
    for fila in select * from jsonb_array_elements(pagina->'cambios') loop
      if ((fila->>'entidad') || (fila->>'id') || (fila->>'baja')) = any (vistos) then raise exception '5za fila repetida entre paginas %', fila->>'entidad'; end if;
      vistos := vistos || ((fila->>'entidad') || (fila->>'id') || (fila->>'baja')); n := n + 1;
    end loop;
    exit when not (pagina->>'hay_mas')::boolean;
    if (pagina->>'revision')::bigint <= cur then raise exception '5zb sin avance'; end if;
    cur := (pagina->>'revision')::bigint;
  end loop;
  if n <> jsonb_array_length(todo->'cambios') or (pagina->>'revision')::bigint <> (todo->>'revision')::bigint then raise exception '5zc paginacion: % de %', n, jsonb_array_length(todo->'cambios'); end if;
  -- driver 1's tombstone doesn't exist for driver 2 (each one receives only their own)
  if exists (select 1 from jsonb_array_elements(todo->'cambios') e where (e->>'baja')::boolean and e->>'entidad' = 'ventas' and e->>'id' = vb::text) then raise exception '5zd lapida de otro chofer'; end if;
  -- driver 2 now sees their 3 sales (VA, VC, VD) through RLS
  if (select count(*) from public.ventas) <> 3 or (select count(*) from public.clientes) <> 2 then raise exception '5ze RLS chofer 2 final'; end if;
  -- and a driver can't collect a sale that isn't on their routes (a v2 rule, still standing)
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',22), jsonb_build_object('id', pg_temp.id('a4',22), 'venta_id', vb, 'monto_centavos', 1)), '42501');
end $$;

-- ===== 6. DISPATCH: sells (20261118000300) but doesn't edit the catalog =====
do $$
declare
  ea uuid := pg_temp.id('e0',1); p1 uuid := pg_temp.id('b2',1); dv uuid := pg_temp.id('d2',95);
  t0 bigint; r0 bigint; x jsonb; y jsonb; c jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  x := pg_temp.fx(ea, 95, jsonb_build_object('id', dv, 'producto_id', p1, 'precio_centavos', 2000, 'datos', jsonb_build_object('tamano','Caja despacho')));
  if x->>'estado' <> 'aplicada' then raise exception '6a variante del dueño: %', x; end if;
  t0 := pg_temp.q('select max(ticket) from public.ventas where empresa_id='''||ea||'''');
  r0 := pg_temp.q('select coalesce(max(recibo),0) from public.pagos where empresa_id='''||ea||'''');
  perform pg_temp.como(pg_temp.u(2));
  -- sells with an initial collection: the company's consecutive ticket and receipt
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',95), pg_temp.v(95, pg_temp.id('c2',1), jsonb_build_array(pg_temp.l(95,dv,3,2000)),
         jsonb_build_object('pago', jsonb_build_object('id', pg_temp.id('a4',95), 'monto_centavos', 1000))));
  if x->>'estado' <> 'aplicada' or (x->>'ticket')::bigint <> t0 + 1 or (x#>>'{pago,recibo}')::bigint <> r0 + 1
     or (x->>'total_centavos')::int <> 6000 or (x->>'saldo_centavos')::int <> 5000 then raise exception '6b despacho vende: %', x; end if;
  y := public.routero_venta_confirmar(ea, pg_temp.id('0f',95), pg_temp.v(95, pg_temp.id('c2',1), jsonb_build_array(pg_temp.l(95,dv,3,2000)),
         jsonb_build_object('pago', jsonb_build_object('id', pg_temp.id('a4',95), 'monto_centavos', 1000))));
  if y <> x then raise exception '6c reintento idempotente'; end if;
  -- the next ticket (by another user) continues the sequence
  perform pg_temp.como(pg_temp.u(3));
  y := public.routero_venta_confirmar(ea, pg_temp.id('0f',96), pg_temp.v(96, pg_temp.id('c2',2), jsonb_build_array(pg_temp.l(96,dv,1,2000))));
  if (y->>'ticket')::bigint <> t0 + 2 then raise exception '6d ticket consecutivo: %', y; end if;
  -- dispatch sees their sale, its lines, its collection and the inventory deduction through cambios_desde
  perform pg_temp.como(pg_temp.u(2));
  c := public.routero_cambios_desde(ea, 0, 1000);
  if not pg_temp.tiene(c,'ventas',pg_temp.id('e2',95)) or not pg_temp.tiene(c,'lineas_venta',pg_temp.id('1b',95)) or not pg_temp.tiene(c,'pagos',pg_temp.id('a4',95))
     or exists (select 1 from jsonb_array_elements(c->'cambios') e where e->'fila' ? 'costo_centavos') then raise exception '6e el despacho ve su venta (sin costos)'; end if;
  -- ...but does NOT edit the catalog: no create, edit or removal of variants
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',97), jsonb_build_object('id', pg_temp.id('d2',96), 'producto_id', p1)), '42501');
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,1,%L)$f$, ea, pg_temp.id('0c',98), jsonb_build_object('id', dv, 'precio_centavos', 1)), '42501');
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,1,%L)$f$, ea, pg_temp.id('0c',99), jsonb_build_object('id', dv, 'activo', false)), '42501');
  if pg_temp.q('select count(*) from public.variantes where id='''||dv||''' and precio_centavos = 2000') <> 1
     or pg_temp.q('select count(*) from public.variantes where id='''||pg_temp.id('d2',96)||'''') <> 0 then raise exception '6f el despacho altero el catalogo'; end if;
  -- the product isn't written through routero_aplicar either (v2: owner only)
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'productos',%L,0,%L)$f$, ea, pg_temp.id('0c',100), p1, jsonb_build_object('nombre','x')), '42501');
  -- dispatch collects later payments, besides the initial payment (20261118000400)
  x := public.routero_abono_registrar(ea, pg_temp.id('0e',95), jsonb_build_object('id', pg_temp.id('a4',96), 'venta_id', pg_temp.id('e2',95), 'monto_centavos', 1));
  if x->>'estado' <> 'aplicada' or (x->>'saldo_centavos')::int <> 4999 then raise exception '6g despacho cobra abono: %', x; end if;
end $$;
rollback;

