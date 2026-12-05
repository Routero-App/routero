-- Permanent delete of products and packs (migration 20261205000100). Any failure raises and stops the script; one rolled-back transaction.
--   1. desde / sugerido are no longer accepted in datos, and the migration's strip statement removes them from stored rows.
--   2. routero_producto_borrar: product, its packs, their movements and cost rows go; a tombstone per row reaches cambios_desde;
--      a second call with the same op id answers the same; a product that is already gone answers aplicada/borrado=false.
--   3. A product (or pack) that was ever sold is refused with 22023 and nothing changes; the pack can still be deactivated.
--   4. routero_variante_borrar deletes one pack (movements included) and leaves the others; permission and isolation: a seller
--      without catalogo:editar gets 42501, another company's owner gets 42501, anon cannot execute, helpers are closed.
begin;
insert into auth.users(id,email,email_confirmed_at) values
  ('a9500000-0000-0000-0000-000000000001','cb1@p.com',now()),
  ('a9500000-0000-0000-0000-000000000002','cb2@p.com',now()),
  ('a9500000-0000-0000-0000-000000000003','cb3@p.com',now());
insert into public.empresas(id,nombre,creador_id) values
  ('e9500000-0000-0000-0000-000000000001','Borrar A','a9500000-0000-0000-0000-000000000001'),
  ('e9500000-0000-0000-0000-000000000002','Borrar B','a9500000-0000-0000-0000-000000000003');
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 ('e9500000-0000-0000-0000-000000000001','a9500000-0000-0000-0000-000000000001','dueno',true),
 ('e9500000-0000-0000-0000-000000000001','a9500000-0000-0000-0000-000000000002','vendedor',true),
 ('e9500000-0000-0000-0000-000000000002','a9500000-0000-0000-0000-000000000003','dueno',true);
insert into public.clientes(empresa_id,id,datos) values ('e9500000-0000-0000-0000-000000000001','c9500000-0000-0000-0000-000000000001','{"nombre":"Uno"}');
-- product 1: two packs, stock movements, a cost; product 2: one pack that gets sold; product 3: one pack, deleted alone later
insert into public.productos(empresa_id,id,datos) values
 ('e9500000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000001','{"nombre":"Cola"}'),
 ('e9500000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000002','{"nombre":"Agua"}'),
 ('e9500000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000003','{"nombre":"Vieja"}'),
 ('e9500000-0000-0000-0000-000000000002','b9500000-0000-0000-0000-000000000009','{"nombre":"De B"}');
insert into public.variantes(empresa_id,id,producto_id,datos,precio_centavos) values
 ('e9500000-0000-0000-0000-000000000001','d9500000-0000-0000-0000-000000000001','b9500000-0000-0000-0000-000000000001','{"tamano":"12 oz"}',1000),
 ('e9500000-0000-0000-0000-000000000001','d9500000-0000-0000-0000-000000000002','b9500000-0000-0000-0000-000000000001','{"tamano":"20 oz"}',1500),
 ('e9500000-0000-0000-0000-000000000001','d9500000-0000-0000-0000-000000000003','b9500000-0000-0000-0000-000000000002','{"tamano":"1 L"}',800),
 ('e9500000-0000-0000-0000-000000000001','d9500000-0000-0000-0000-000000000004','b9500000-0000-0000-0000-000000000003','{"tamano":"x"}',900),
 ('e9500000-0000-0000-0000-000000000002','d9500000-0000-0000-0000-000000000009','b9500000-0000-0000-0000-000000000009','{"tamano":"B"}',100);
insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo) values
 ('e9500000-0000-0000-0000-000000000001','f9500000-0000-0000-0000-000000000001','d9500000-0000-0000-0000-000000000001',10,'entrada'),
 ('e9500000-0000-0000-0000-000000000001','f9500000-0000-0000-0000-000000000002','d9500000-0000-0000-0000-000000000002',5,'entrada'),
 ('e9500000-0000-0000-0000-000000000001','f9500000-0000-0000-0000-000000000003','d9500000-0000-0000-0000-000000000003',7,'entrada');
insert into routero_private.costos(empresa_id,variante_id,costo_centavos) values ('e9500000-0000-0000-0000-000000000001','d9500000-0000-0000-0000-000000000001',600);

-- 1. the contract refuses the flags, and the migration's strip statement removes them from a stored row (new revision)
do $$
declare rev0 bigint; rev1 bigint;
begin
  update public.variantes set datos = datos || '{"desde":true,"sugerido":true}' where id = 'd9500000-0000-0000-0000-000000000004';
  select revision into rev0 from public.variantes where id = 'd9500000-0000-0000-0000-000000000004';
  update public.variantes set datos = datos - 'desde' - 'sugerido' where datos ?| array['desde','sugerido'];   -- same statement as the migration
  select revision into rev1 from public.variantes where id = 'd9500000-0000-0000-0000-000000000004';
  if exists (select 1 from public.variantes where datos ?| array['desde','sugerido']) then raise exception '1a the strip left a flag'; end if;
  if (select datos from public.variantes where id = 'd9500000-0000-0000-0000-000000000004') <> '{"tamano":"x"}'::jsonb then raise exception '1a2 the strip touched other keys'; end if;
  if rev1 <= rev0 then raise exception '1a3 the stripped row did not get a new revision (% → %)', rev0, rev1; end if;
  begin
    perform routero_private.v_datos_variante_sin_fotos('{"datos":{"desde":true}}'::jsonb);
    raise exception '1b desde still accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform routero_private.v_datos_variante_sin_fotos('{"datos":{"sugerido":false}}'::jsonb);
    raise exception '1c sugerido still accepted';
  exception when sqlstate '22023' then null; end;
  if routero_private.v_datos_variante_sin_fotos('{"datos":{"tamano":"x","minimo":2}}'::jsonb) <> '{"tamano":"x","minimo":2}'::jsonb then raise exception '1d the rest still passes'; end if;
  raise notice 'CATALOGO BORRAR 1 flags: OK';
end $$;

set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, true) $$;
create function pg_temp.q(sql text) returns text language plpgsql as $$
declare r text; begin reset role; execute sql into r; set local role authenticated; return r; end $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', left(sql, 200);
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: % (%)', sqlstate, codigo, sqlerrm, left(sql, 200); end if;
  end;
end $$;
create function pg_temp.n(sql text) returns bigint language sql as $$ select pg_temp.q(sql)::bigint $$;
create function pg_temp.tiene_baja(c jsonb, entidad text, id uuid) returns boolean language sql as
  $$ select exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' = entidad and e->>'id' = id::text and (e->>'baja')::boolean) $$;

-- the sale that protects product 2
do $$
declare r jsonb;
begin
  perform pg_temp.como('a9500000-0000-0000-0000-000000000001');
  r := public.routero_venta_confirmar('e9500000-0000-0000-0000-000000000001','09500000-0000-0000-0000-000000000001', jsonb_build_object(
    'id','e9510000-0000-0000-0000-000000000001','cliente_id','c9500000-0000-0000-0000-000000000001',
    'lineas', jsonb_build_array(jsonb_build_object('id','19500000-0000-0000-0000-000000000001','variante_id','d9500000-0000-0000-0000-000000000003','cantidad',2,'precio_centavos',800)),
    'pago', jsonb_build_object('id','a9510000-0000-0000-0000-000000000001','monto_centavos',1600)));
  if r->>'estado' <> 'aplicada' then raise exception 'venta de apoyo: %', r; end if;
end $$;

-- 2. delete product 1 whole
do $$
declare r jsonb; r2 jsonb; c jsonb; rev0 bigint;
begin
  perform pg_temp.como('a9500000-0000-0000-0000-000000000001');
  rev0 := pg_temp.n('select revision from public.routero_senal where empresa_id=''e9500000-0000-0000-0000-000000000001''');
  r := public.routero_producto_borrar('e9500000-0000-0000-0000-000000000001','09500000-0000-0000-0000-000000000002','b9500000-0000-0000-0000-000000000001');
  if r->>'estado' <> 'aplicada' or (r->>'borrado')::boolean is not true or (r->>'variantes')::int <> 2 then raise exception '2a respuesta: %', r; end if;
  if pg_temp.n('select count(*) from public.productos where id=''b9500000-0000-0000-0000-000000000001''') <> 0 then raise exception '2b el producto sigue'; end if;
  if pg_temp.n('select count(*) from public.variantes where producto_id=''b9500000-0000-0000-0000-000000000001''') <> 0 then raise exception '2c sus presentaciones siguen'; end if;
  if pg_temp.n('select count(*) from public.movimientos where variante_id in (''d9500000-0000-0000-0000-000000000001'',''d9500000-0000-0000-0000-000000000002'')') <> 0 then raise exception '2d sus movimientos siguen'; end if;
  if pg_temp.n('select count(*) from routero_private.costos where variante_id=''d9500000-0000-0000-0000-000000000001''') <> 0 then raise exception '2e su costo sigue'; end if;
  if pg_temp.n('select count(*) from public.movimientos where variante_id=''d9500000-0000-0000-0000-000000000003''') <> 2 then raise exception '2f tocó movimientos de otro producto'; end if;
  -- tombstones reach the incremental feed
  c := public.routero_cambios_desde('e9500000-0000-0000-0000-000000000001', rev0, 500);
  if not pg_temp.tiene_baja(c,'productos','b9500000-0000-0000-0000-000000000001') or not pg_temp.tiene_baja(c,'variantes','d9500000-0000-0000-0000-000000000001')
     or not pg_temp.tiene_baja(c,'variantes','d9500000-0000-0000-0000-000000000002') then raise exception '2g faltan lápidas: %', c; end if;
  -- same op id → same answer; new op id on a product already gone → aplicada, borrado=false
  r2 := public.routero_producto_borrar('e9500000-0000-0000-0000-000000000001','09500000-0000-0000-0000-000000000002','b9500000-0000-0000-0000-000000000001');
  if r2 <> r then raise exception '2h idempotencia: % vs %', r2, r; end if;
  r2 := public.routero_producto_borrar('e9500000-0000-0000-0000-000000000001','09500000-0000-0000-0000-000000000003','b9500000-0000-0000-0000-000000000001');
  if r2->>'estado' <> 'aplicada' or (r2->>'borrado')::boolean is not false then raise exception '2i ya borrado: %', r2; end if;
  raise notice 'CATALOGO BORRAR 2 producto: OK';
end $$;

-- 3. a sold product/pack cannot be deleted; nothing changes
do $$
begin
  perform pg_temp.como('a9500000-0000-0000-0000-000000000001');
  perform pg_temp.falla('select public.routero_producto_borrar(''e9500000-0000-0000-0000-000000000001'',''09500000-0000-0000-0000-000000000004'',''b9500000-0000-0000-0000-000000000002'')', '22023');
  perform pg_temp.falla('select public.routero_variante_borrar(''e9500000-0000-0000-0000-000000000001'',''09500000-0000-0000-0000-000000000005'',''d9500000-0000-0000-0000-000000000003'')', '22023');
  if pg_temp.n('select count(*) from public.variantes where id=''d9500000-0000-0000-0000-000000000003''') <> 1
     or pg_temp.n('select count(*) from public.movimientos where variante_id=''d9500000-0000-0000-0000-000000000003''') <> 2 then raise exception '3a el rechazo cambió algo'; end if;
  if pg_temp.n('select count(*) from routero_private.bajas where empresa_id=''e9500000-0000-0000-0000-000000000001'' and id in (''b9500000-0000-0000-0000-000000000002'',''d9500000-0000-0000-0000-000000000003'')') <> 0 then raise exception '3b dejó lápida'; end if;
  -- deactivating it still works
  if (public.routero_variante_guardar('e9500000-0000-0000-0000-000000000001','09500000-0000-0000-0000-000000000006',1, '{"id":"d9500000-0000-0000-0000-000000000003","activo":false}'))->>'estado' <> 'aplicada' then raise exception '3c no se pudo desactivar'; end if;
  raise notice 'CATALOGO BORRAR 3 con ventas: OK';
end $$;

-- 4. one pack; permissions and isolation
do $$
declare r jsonb; c jsonb; rev0 bigint;
begin
  -- the seller template has no catalogo:editar
  perform pg_temp.como('a9500000-0000-0000-0000-000000000002');
  perform pg_temp.falla('select public.routero_variante_borrar(''e9500000-0000-0000-0000-000000000001'',''09500000-0000-0000-0000-000000000007'',''d9500000-0000-0000-0000-000000000004'')', '42501');
  perform pg_temp.falla('select public.routero_producto_borrar(''e9500000-0000-0000-0000-000000000001'',''09500000-0000-0000-0000-000000000008'',''b9500000-0000-0000-0000-000000000003'')', '42501');
  -- the owner of B cannot touch A
  perform pg_temp.como('a9500000-0000-0000-0000-000000000003');
  perform pg_temp.falla('select public.routero_variante_borrar(''e9500000-0000-0000-0000-000000000001'',''09500000-0000-0000-0000-000000000009'',''d9500000-0000-0000-0000-000000000004'')', '42501');
  if pg_temp.n('select count(*) from public.variantes where id=''d9500000-0000-0000-0000-000000000004''') <> 1 then raise exception '4a sin permiso borró'; end if;
  -- the owner of A deletes one pack of product 3: the product stays
  perform pg_temp.como('a9500000-0000-0000-0000-000000000001');
  rev0 := pg_temp.n('select revision from public.routero_senal where empresa_id=''e9500000-0000-0000-0000-000000000001''');
  r := public.routero_variante_borrar('e9500000-0000-0000-0000-000000000001','0950000a-0000-0000-0000-000000000001','d9500000-0000-0000-0000-000000000004');
  if r->>'estado' <> 'aplicada' or (r->>'borrado')::boolean is not true then raise exception '4b respuesta: %', r; end if;
  if pg_temp.n('select count(*) from public.variantes where id=''d9500000-0000-0000-0000-000000000004''') <> 0 then raise exception '4c la presentación sigue'; end if;
  if pg_temp.n('select count(*) from public.productos where id=''b9500000-0000-0000-0000-000000000003''') <> 1 then raise exception '4d borró el producto'; end if;
  c := public.routero_cambios_desde('e9500000-0000-0000-0000-000000000001', rev0, 500);
  if not pg_temp.tiene_baja(c,'variantes','d9500000-0000-0000-0000-000000000004') then raise exception '4e falta la lápida: %', c; end if;
  -- a pack id of another company: nothing to delete, nothing leaks (aplicada, borrado=false)
  r := public.routero_variante_borrar('e9500000-0000-0000-0000-000000000001','0950000a-0000-0000-0000-000000000002','d9500000-0000-0000-0000-000000000009');
  if (r->>'borrado')::boolean is not false or pg_temp.n('select count(*) from public.variantes where id=''d9500000-0000-0000-0000-000000000009''') <> 1 then raise exception '4f aislamiento: %', r; end if;
  -- closed helpers
  perform pg_temp.falla('select routero_private.borrar_variantes(''e9500000-0000-0000-0000-000000000001'', array[''d9500000-0000-0000-0000-000000000003'']::uuid[])', '42501');
  reset role; set local role anon;
  perform pg_temp.falla('select public.routero_producto_borrar(''e9500000-0000-0000-0000-000000000001'', gen_random_uuid(), ''b9500000-0000-0000-0000-000000000003'')', '42501');
  perform pg_temp.falla('select public.routero_variante_borrar(''e9500000-0000-0000-0000-000000000001'', gen_random_uuid(), ''d9500000-0000-0000-0000-000000000003'')', '42501');
  reset role; set local role authenticated;
  raise notice 'CATALOGO BORRAR 4 presentación, permisos y aislamiento: OK';
end $$;
rollback;
