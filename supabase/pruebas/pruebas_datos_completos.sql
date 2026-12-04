-- Every attribute of clientes, productos and config is accepted by routero_aplicar (migration 20261203000900, contract
-- docs/SYNC_CAMPOS_2026-12-03.md). Any failure raises and stops the script; everything runs in one rolled-back transaction.
--   1. A full customer (every key of the contract) is stored and read back whole; estado_cliente is validated; unknown keys,
--      bad types and oversized strings are rejected with 22023; precios_especiales still needs catalogo:editar.
--   2. A product keeps notas and aplica_soda_tax; a non-string foto is now rejected.
--   3. config accepts the nested groups and lists with their ranges; a later partial change keeps the other keys (shallow merge).
--   4. The old validator chain is gone and the new helpers are not executable by authenticated/anon.
begin;
insert into auth.users(id,email,email_confirmed_at) values
  ('a9000000-0000-0000-0000-000000000001','dc1@p.com',now()),
  ('a9000000-0000-0000-0000-000000000002','dc2@p.com',now()),
  ('a9000000-0000-0000-0000-000000000003','dc3@p.com',now());
insert into public.empresas(id,nombre,creador_id) values ('e9000000-0000-0000-0000-000000000001','Datos completos','a9000000-0000-0000-0000-000000000001');
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 ('e9000000-0000-0000-0000-000000000001','a9000000-0000-0000-0000-000000000001','dueno',true),
 ('e9000000-0000-0000-0000-000000000001','a9000000-0000-0000-0000-000000000002','vendedor',true),
 ('e9000000-0000-0000-0000-000000000001','a9000000-0000-0000-0000-000000000003','chofer',true);
insert into public.config(empresa_id,id,datos) values ('e9000000-0000-0000-0000-000000000001','e9000000-0000-0000-0000-000000000001','{"moneda":"USD"}');
insert into public.productos(empresa_id,id,datos) values ('e9000000-0000-0000-0000-000000000001','b9000000-0000-0000-0000-000000000001','{"nombre":"Cola"}');
insert into public.variantes(empresa_id,id,producto_id,datos,precio_centavos) values ('e9000000-0000-0000-0000-000000000001','d9000000-0000-0000-0000-000000000001','b9000000-0000-0000-0000-000000000001','{"tamano":"12 oz"}',1000);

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
create function pg_temp.aplicar(ent text, id uuid, ver integer, cambios jsonb) returns jsonb language sql as
  $$ select public.routero_aplicar('e9000000-0000-0000-0000-000000000001', gen_random_uuid(), ent, id, ver, cambios) $$;
create function pg_temp.version(ent text, id uuid) returns integer language plpgsql as
  $$ begin return pg_temp.q(format('select version from public.%I where empresa_id = %L and id = %L', ent, 'e9000000-0000-0000-0000-000000000001', id))::integer; end $$;
create function pg_temp.datos(ent text, id uuid) returns jsonb language plpgsql as
  $$ begin return pg_temp.q(format('select datos::text from public.%I where empresa_id = %L and id = %L', ent, 'e9000000-0000-0000-0000-000000000001', id))::jsonb; end $$;

-- ===== 1. clientes
do $$
declare c uuid := 'c9000000-0000-0000-0000-000000000001'; r jsonb; d jsonb; completo jsonb;
begin
  perform pg_temp.como('a9000000-0000-0000-0000-000000000001');
  completo := jsonb_build_object(
    'nombre','Pizzeria Completa','direccion','5 Broad St','telefono','973-555-0303','telefono_2','973-555-0304','email','ana@example.com',
    'contacto','Ana Contacto','cargo_contacto','Owner','forma_contacto','WhatsApp','hora_llamar','10–11 a.m.','ciudad','Newark','estado','NJ',
    'cp','07102','zona','Centro','tipo','Pizzería','estado_cliente','En Pausa','vendedor','Pedro','dias_fijos',jsonb_build_array(1,3),
    'frecuencia','Dos veces por semana','forma_pago','Crédito','hora_recibir','before 11','aviso_chofer','use the back door','notas','Back door',
    'activo',true,'chofer_preferido','a9000000-0000-0000-0000-000000000003',
    'precios_especiales',jsonb_build_object('d9000000-0000-0000-0000-000000000001',950));
  r := pg_temp.aplicar('clientes', c, 0, completo);
  if r->>'estado' <> 'aplicada' then raise exception '1a alta con todos los campos: %', r; end if;
  d := pg_temp.datos('clientes', c);
  if d <> completo then raise exception '1b la fila guarda exactamente lo enviado: %', d; end if;
  -- a partial edit keeps everything else (shallow merge)
  r := pg_temp.aplicar('clientes', c, pg_temp.version('clientes', c), '{"estado_cliente":"Activo","dias_fijos":[2,4,6]}');
  if r->>'estado' <> 'aplicada' then raise exception '1c edición parcial: %', r; end if;
  d := pg_temp.datos('clientes', c);
  if d->>'estado_cliente' <> 'Activo' or d->'dias_fijos' <> '[2,4,6]' or d->>'email' <> 'ana@example.com' or d->>'tipo' <> 'Pizzería' then raise exception '1d la edición parcial conserva el resto: %', d; end if;
  -- rejected: unknown key, bad enum, bad type, oversized, duplicated/invalid days, control characters
  perform pg_temp.falla(format('select pg_temp.aplicar(''clientes'', %L, %s, %L::jsonb)', c, pg_temp.version('clientes', c), '{"saldo":1}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''clientes'', %L, %s, %L::jsonb)', c, pg_temp.version('clientes', c), '{"estado_cliente":"Dormido"}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''clientes'', %L, %s, %L::jsonb)', c, pg_temp.version('clientes', c), '{"email":5}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''clientes'', %L, %s, %L::jsonb)', c, pg_temp.version('clientes', c), jsonb_build_object('notas', repeat('x', 2001))::text), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''clientes'', %L, %s, %L::jsonb)', c, pg_temp.version('clientes', c), '{"dias_fijos":[1,1]}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''clientes'', %L, %s, %L::jsonb)', c, pg_temp.version('clientes', c), '{"dias_fijos":[0]}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''clientes'', %L, %s, %L::jsonb)', c, pg_temp.version('clientes', c), '{"dias_fijos":"lunes"}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''clientes'', %L, %s, %L::jsonb)', c, pg_temp.version('clientes', c), '{"contacto":"Ana\u0007"}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''clientes'', %L, %s, %L::jsonb)', c, pg_temp.version('clientes', c), '{"chofer_preferido":"a9000000-0000-0000-0000-000000000002"}'), '22023');
  -- a salesperson may edit customers only with clientes:editar; the seller template has it, but special prices still need catalogo:editar
  perform pg_temp.como('a9000000-0000-0000-0000-000000000002');
  perform pg_temp.falla(format('select pg_temp.aplicar(''clientes'', %L, %s, %L::jsonb)', c, pg_temp.version('clientes', c), '{"precios_especiales":{"d9000000-0000-0000-0000-000000000001":900}}'), '42501');
  raise notice 'DATOS COMPLETOS 1 clientes: OK';
end $$;

-- ===== 2. productos
do $$
declare p uuid := 'b9000000-0000-0000-0000-000000000001'; r jsonb; d jsonb;
begin
  perform pg_temp.como('a9000000-0000-0000-0000-000000000001');
  r := pg_temp.aplicar('productos', p, pg_temp.version('productos', p), '{"notas":"Keep cold","aplica_soda_tax":true,"categoria":"Soft drinks","foto_url":"","foto":""}');
  if r->>'estado' <> 'aplicada' then raise exception '2a producto con notas y soda tax: %', r; end if;
  d := pg_temp.datos('productos', p);
  if d->>'notas' <> 'Keep cold' or (d->>'aplica_soda_tax')::boolean is not true or d->>'nombre' <> 'Cola' then raise exception '2b la fila conserva nombre y guarda notas/soda: %', d; end if;
  perform pg_temp.falla(format('select pg_temp.aplicar(''productos'', %L, %s, %L::jsonb)', p, pg_temp.version('productos', p), '{"aplica_soda_tax":"yes"}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''productos'', %L, %s, %L::jsonb)', p, pg_temp.version('productos', p), '{"foto":123}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''productos'', %L, %s, %L::jsonb)', p, pg_temp.version('productos', p), jsonb_build_object('notas', repeat('n', 501))::text), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''productos'', %L, %s, %L::jsonb)', p, pg_temp.version('productos', p), '{"precio":1}'), '22023');
  raise notice 'DATOS COMPLETOS 2 productos: OK';
end $$;

-- ===== 3. config
do $$
declare e uuid := 'e9000000-0000-0000-0000-000000000001'; r jsonb; d jsonb; cfg jsonb;
begin
  perform pg_temp.como('a9000000-0000-0000-0000-000000000001');
  cfg := jsonb_build_object(
    'empresa', jsonb_build_object('aviso_legal','Legal','linea_soda','Soda tax included','pie_1','Thanks','pie_2','Come back','telefono','201-555-0100','email','x@y.com'),
    'recibo', jsonb_build_object('copias',2,'corte','partial','mostrar_firma',true,'columnas',jsonb_build_object('3',42,'4',60),'puntos',jsonb_build_object('3',576,'4',832)),
    'impuestos', jsonb_build_object('iva_pct',6.625,'iva_activo',true,'soda_centavos_oz',1.5,'soda_activo',false,'soda_nombre','Soda Tax'),
    'controlar_inventario', false, 'vendedores', jsonb_build_array('Pedro','Ana'), 'zonas', jsonb_build_array('Centro','Norte'),
    'dias_por_zona', jsonb_build_object('Centro', jsonb_build_array(1,3,5)), 'dias_reparto', jsonb_build_array(1,2,3,4,5),
    'margen_por_caja_centavos', 250, 'pedido_minimo_cajas', 5, 'tipos_cliente', jsonb_build_array('Pizzería','Store'), 'categorias', jsonb_build_array('General','Soft drinks'));
  r := pg_temp.aplicar('config', e, pg_temp.version('config', e), cfg);
  if r->>'estado' <> 'aplicada' then raise exception '3a configuración completa: %', r; end if;
  d := pg_temp.datos('config', e);
  if d - 'moneda' <> cfg or d->>'moneda' <> 'USD' then raise exception '3b la fila guarda lo enviado y conserva la moneda: %', d; end if;
  -- a nested group travels whole: sending impuestos again replaces the group, the rest stays
  r := pg_temp.aplicar('config', e, pg_temp.version('config', e), '{"impuestos":{"iva_pct":0,"iva_activo":false,"soda_centavos_oz":0,"soda_activo":false}}');
  if r->>'estado' <> 'aplicada' then raise exception '3c cambio de un grupo: %', r; end if;
  d := pg_temp.datos('config', e);
  if (d #>> '{impuestos,iva_pct}')::numeric <> 0 or d #>> '{impuestos,soda_nombre}' is not null or d->'vendedores' <> '["Pedro","Ana"]' then raise exception '3d el grupo se reemplaza entero y el resto sigue: %', d; end if;
  -- ranges and shapes
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"impuestos":{"iva_pct":31}}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"impuestos":{"otro":1}}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"recibo":{"copias":6}}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"recibo":{"metodo":"sistema"}}'), '22023');   -- per person, never the company
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"impresion":{"copias":1}}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"recibo":{"columnas":{"3":10}}}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"dias_reparto":[1,2,8]}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"dias_por_zona":{"Centro":[1,1]}}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"vendedores":["Pedro","Pedro"]}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"vendedores":"Pedro"}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"margen_por_caja_centavos":-1}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"pedido_minimo_cajas":1.5}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"numeracion":{"proximo_ticket":5}}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"modo_toque_pos":"tradicional"}'), '22023');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"controlar_inventario":"no"}'), '22023');
  -- config still needs config:empresa (the seller has no such permission)
  perform pg_temp.como('a9000000-0000-0000-0000-000000000002');
  perform pg_temp.falla(format('select pg_temp.aplicar(''config'', %L, %s, %L::jsonb)', e, pg_temp.version('config', e), '{"zonas":["X"]}'), '42501');
  raise notice 'DATOS COMPLETOS 3 config: OK';
end $$;

-- ===== 3b. every company is born with its config row; companies created before the migration got one too
do $$
declare r jsonb; n text;
begin
  perform pg_temp.como('a9000000-0000-0000-0000-000000000002');
  r := public.routero_crear_empresa('Nacida con config');
  n := pg_temp.q(format('select count(*)::text from public.config c where c.empresa_id = %L and c.id = c.empresa_id and c.version = 1', r->>'empresa_id'));
  if n <> '1' then raise exception '3b-1 crear_empresa debe crear la fila de config (hay %)', n; end if;
  n := pg_temp.q('select count(*)::text from public.empresas e where not exists (select 1 from public.config c where c.empresa_id = e.id and c.id = e.id)');
  if n <> '0' then raise exception '3b-2 toda empresa debe tener su fila de config (faltan %)', n; end if;
  raise notice 'DATOS COMPLETOS 3b fila de config: OK';
end $$;

-- ===== 4. the old chain is gone; the validator and helpers stay closed
do $$
begin
  if pg_temp.q('select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = ''routero_private'' and p.proname like ''validar_cambios_sin_%''') <> '0' then
    raise exception '4a la cadena validar_cambios_sin_* debe haber desaparecido';
  end if;
  if pg_temp.q('select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = ''routero_private'' and p.proname in (''validar_cambios'',''v_cadena'',''v_booleano'',''v_decimal'',''v_lista_textos'',''v_dias'',''v_solo_claves'') and (has_function_privilege(''authenticated'', p.oid, ''execute'') or has_function_privilege(''anon'', p.oid, ''execute''))') <> '0' then
    raise exception '4b el validador y sus ayudantes no deben ser ejecutables por authenticated/anon';
  end if;
  raise notice 'DATOS COMPLETOS 4 cierre: OK';
end $$;
rollback;
