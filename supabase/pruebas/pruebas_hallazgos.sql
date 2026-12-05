-- Hallazgos de la revisión del 19 nov (1 a 9, 12 y 13) como pruebas ejecutables.
-- Restored for the complete schema (sql.sh runs it once, on lp_final, and all findings must pass). The "before the fix" run
-- described below needs the intermediate stage databases that no longer exist, so it is not reproduced; finding 7 was updated for
-- 20261120000200 (see its comment).
-- Solo usan la API que existe ANTES y DESPUÉS de 20261119000100 (rutas, ventas y abonos por RPC; membresías por rol),
-- así que el MISMO archivo se corre dos veces desde supabase/pruebas/sql.sh:
--   * sobre la base SIN el arreglo (lp_cc): debe FALLAR en cada hallazgo (prueba de que la prueba detecta el defecto);
--   * sobre la base CON el arreglo (lp_perfiles): debe pasar completo.
-- Cada hallazgo corre en su propio bloque y deja una línea "HALLAZGO n: OK|FALLA ..." en la tabla de resultados.
-- (Hallazgos 8 -orden de bloqueos-, 10 y 11 necesitan sesiones paralelas o datos previos: los hace supabase/pruebas/sql.sh.
--  Hallazgos 4 y 5 son de la interfaz: pruebas/prueba_perfiles.js.)
begin;
create temp table resultados(h text, ok boolean, msg text);
grant all on resultados to public;
insert into auth.users(id,email,email_confirmed_at) values
 ('a1000000-0000-0000-0000-000000000001','dueno@h.com',now()),('a1000000-0000-0000-0000-000000000002','despacho@h.com',now()),
 ('a1000000-0000-0000-0000-000000000003','vend1@h.com',now()),('a1000000-0000-0000-0000-000000000004','vend2@h.com',now()),
 ('a1000000-0000-0000-0000-000000000005','chofer@h.com',now()),('a1000000-0000-0000-0000-000000000006','nuevo@h.com',null);
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a1000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
insert into public.empresas(id,nombre) values (pg_temp.id('e0',1),'Empresa H');
insert into public.membresias(empresa_id,usuario_id,rol) values
 (pg_temp.id('e0',1),pg_temp.u(1),'dueno'),(pg_temp.id('e0',1),pg_temp.u(2),'despacho'),(pg_temp.id('e0',1),pg_temp.u(3),'vendedor'),
 (pg_temp.id('e0',1),pg_temp.u(4),'vendedor'),(pg_temp.id('e0',1),pg_temp.u(5),'chofer');
insert into public.clientes(empresa_id,id) values (pg_temp.id('e0',1),pg_temp.id('c1',1)),(pg_temp.id('e0',1),pg_temp.id('c1',2));
insert into public.productos(empresa_id,id) values (pg_temp.id('e0',1),pg_temp.id('b1',1));
insert into public.variantes(empresa_id,id,producto_id,precio_centavos,activo) values
 (pg_temp.id('e0',1),pg_temp.id('d1',1),pg_temp.id('b1',1),1000,true),
 (pg_temp.id('e0',1),pg_temp.id('d1',2),pg_temp.id('b1',1),2000,false);
insert into public.camiones(empresa_id,id,datos) values (pg_temp.id('e0',1),pg_temp.id('f1',1),'{"activo":true}');

set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, true) $$;
create function pg_temp.reg(p_h text, p_ok boolean, p_msg text) returns void language sql as $$ insert into resultados values (p_h, p_ok, p_msg) $$;
create function pg_temp.q(sql text) returns bigint language plpgsql as $$
declare r bigint; begin reset role; execute sql into r; set local role authenticated; return r; end $$;
create function pg_temp.x(sql text) returns void language plpgsql as $$   -- ejecuta una sentencia como dueño de la base y vuelve al rol
begin reset role; execute sql; set local role authenticated; end $$;
create function pg_temp.venta(n integer, cli uuid, var uuid, cant integer, precio bigint, extra jsonb default '{}') returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('e1',n), 'cliente_id', cli,
       'lineas', jsonb_build_array(jsonb_build_object('id', pg_temp.id('1a',n), 'variante_id', var, 'cantidad', cant, 'precio_centavos', precio))) || extra $$;
create function pg_temp.ruta(n integer, fecha text, paradas jsonb) returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('a9',n), 'camion_id', pg_temp.id('f1',1), 'chofer_id', pg_temp.u(5), 'fecha', fecha, 'paradas', paradas) $$;
create function pg_temp.parada(n integer, venta uuid) returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('b9',n), 'venta_id', venta) $$;
-- ¿la sentencia falla con este código? (si no falla: excepción)
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', left(sql, 120);
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: %', sqlstate, codigo, sqlerrm; end if;
  end;
end $$;

-- ===== Hallazgo 1 (ALTO): anular o marcar "no entregado" deja la parada en incidencia; sacarla de la ruta (o reprogramar) no debe rechazarse
do $$
declare ea uuid := pg_temp.id('e0',1); x jsonb; r jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',1), pg_temp.venta(1, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000));
  x := public.routero_ruta_guardar(ea, pg_temp.id('0e',1), 0, pg_temp.ruta(1, '2026-11-20', jsonb_build_array(pg_temp.parada(1, pg_temp.id('e1',1)))));
  perform public.routero_venta_anular(ea, pg_temp.id('0b',1), pg_temp.id('e1',1), 'se anula la venta de la prueba');
  -- la parada quedó en incidencia; el cliente manda la ruta sin ella
  r := public.routero_ruta_guardar(ea, pg_temp.id('0e',2), (x->>'version')::int, pg_temp.ruta(1, '2026-11-20', '[]'));
  if r->>'estado' <> 'aplicada' then raise exception '1a anular y quitar la parada: %', r; end if;
  if pg_temp.q('select count(*) from public.paradas where id = '''||pg_temp.id('b9',1)||'''') <> 0 then raise exception '1a la parada sigue'; end if;
  -- "no entregado" y reprogramar a otro día: la ruta vieja suelta la parada en incidencia, la nueva la recibe
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',2), pg_temp.venta(2, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000));
  x := public.routero_ruta_guardar(ea, pg_temp.id('0e',3), 0, pg_temp.ruta(2, '2026-11-21', jsonb_build_array(pg_temp.parada(2, pg_temp.id('e1',2)))));
  perform public.routero_aplicar(ea, pg_temp.id('0d',1), 'paradas', pg_temp.id('b9',2), 1, '{"estado":"incidencia"}');
  r := public.routero_ruta_guardar(ea, pg_temp.id('0e',4), 0, pg_temp.ruta(3, '2026-11-22', jsonb_build_array(pg_temp.parada(3, pg_temp.id('e1',2)))));
  if r->>'estado' <> 'aplicada' then raise exception '1b ruta nueva: %', r; end if;
  r := public.routero_ruta_guardar(ea, pg_temp.id('0e',5), (x->>'version')::int, pg_temp.ruta(2, '2026-11-21', '[]'));
  if r->>'estado' <> 'aplicada' then raise exception '1b reprogramar: %', r; end if;
  perform pg_temp.reg('1', true, '');
exception when others then perform pg_temp.reg('1', false, sqlerrm);
end $$;

-- ===== Hallazgo 2 (ALTO): el despacho crea y edita clientes (y por tanto vende a un cliente nuevo)
do $$
declare ea uuid := pg_temp.id('e0',1); x jsonb;
begin
  perform pg_temp.como(pg_temp.u(2));
  x := public.routero_aplicar(ea, pg_temp.id('0d',10), 'clientes', pg_temp.id('c1',10), 0, '{"nombre":"Tienda nueva","direccion":"Calle 1","telefono":"555"}');
  if x->>'estado' <> 'aplicada' then raise exception '2a crear cliente: %', x; end if;
  x := public.routero_aplicar(ea, pg_temp.id('0d',11), 'clientes', pg_temp.id('c1',10), 1, '{"telefono":"556"}');
  if x->>'estado' <> 'aplicada' then raise exception '2b editar cliente: %', x; end if;
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',10), pg_temp.venta(10, pg_temp.id('c1',10), pg_temp.id('d1',1), 1, 1000));
  if x->>'estado' <> 'aplicada' then raise exception '2c vender al cliente nuevo: %', x; end if;
  perform pg_temp.reg('2', true, '');
exception when others then perform pg_temp.reg('2', false, sqlerrm);
end $$;

-- ===== Hallazgo 3 (MEDIO): el vendedor solo ve lo suyo EN EL SERVIDOR (por usuario, no por nombre ni equipo); propias_dia = hoy
do $$
declare ea uuid := pg_temp.id('e0',1); n bigint; viejo uuid := pg_temp.id('e1',31);
begin
  perform pg_temp.como(pg_temp.u(3));
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',30), pg_temp.venta(30, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000, jsonb_build_object('datos', jsonb_build_object('vendedor','Vendedor Dos'))));
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',31), pg_temp.venta(31, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000));
  perform pg_temp.x('update public.ventas set creada_en = now() - interval ''2 days'' where id = '''||viejo||'''');   -- una venta propia de hace dos días
  -- el mismo usuario en dos equipos (dos sesiones con la misma cuenta) ve lo mismo: hoy sí, antier no
  select count(*) into n from public.ventas where id in (pg_temp.id('e1',30), pg_temp.id('e1',31));
  if n <> 1 then raise exception '3a el vendedor 1 ve % de sus 2 ventas (debe ver solo la de hoy)', n; end if;
  perform pg_temp.como(pg_temp.u(4));      -- otro vendedor, aunque el nombre de la venta diga "Vendedor Dos"
  select count(*) into n from public.ventas where id in (pg_temp.id('e1',30), pg_temp.id('e1',31));
  if n <> 0 then raise exception '3b el vendedor 2 ve % ventas ajenas', n; end if;
  select count(*) into n from public.lineas_venta where venta_id in (pg_temp.id('e1',30), pg_temp.id('e1',31));
  if n <> 0 then raise exception '3c el vendedor 2 ve líneas ajenas'; end if;
  if exists (select 1 from jsonb_array_elements(public.routero_cambios_desde(ea, 0, 500)->'cambios') e
             where e->>'entidad' in ('ventas','lineas_venta','pagos') and e->'fila'->>'creada_por' = pg_temp.u(3)::text) then
    raise exception '3d cambios_desde entrega ventas ajenas';
  end if;
  perform pg_temp.como(pg_temp.u(3));
  if not exists (select 1 from jsonb_array_elements(public.routero_cambios_desde(ea, 0, 500)->'cambios') e
                 where e->>'entidad' = 'ventas' and e->>'id' = pg_temp.id('e1',30)::text) then raise exception '3e no recibe la suya'; end if;
  if exists (select 1 from jsonb_array_elements(public.routero_cambios_desde(ea, 0, 500)->'cambios') e
             where e->>'entidad' = 'ventas' and e->>'id' = viejo::text) then raise exception '3f recibe la de antier'; end if;
  perform pg_temp.como(pg_temp.u(1));      -- el dueño ve todo
  if (select count(*) from public.ventas where id in (pg_temp.id('e1',30), pg_temp.id('e1',31))) <> 2 then raise exception '3g el dueño no ve todo'; end if;
  perform pg_temp.reg('3', true, '');
exception when others then perform pg_temp.reg('3', false, sqlerrm);
end $$;

-- ===== Hallazgo 6 (MEDIO): el vendedor asigna camión en el POS y la parada llega al chofer (viaja dentro de la venta)
do $$
declare ea uuid := pg_temp.id('e0',1); x jsonb;
begin
  perform pg_temp.como(pg_temp.u(3));
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',60), pg_temp.venta(60, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000,
         jsonb_build_object('asignar', jsonb_build_object('ruta_id', pg_temp.id('a9',60), 'camion_id', pg_temp.id('f1',1), 'chofer_id', pg_temp.u(5),
                                                          'fecha', '2026-11-25', 'parada_id', pg_temp.id('b9',60)))));
  if x->>'estado' <> 'aplicada' then raise exception '6a venta con asignación: %', x; end if;
  perform pg_temp.como(pg_temp.u(5));      -- el chofer ve la parada y la venta
  if not exists (select 1 from jsonb_array_elements(public.routero_cambios_desde(ea, 0, 500)->'cambios') e
                 where e->>'entidad' = 'paradas' and e->'fila'->>'venta_id' = pg_temp.id('e1',60)::text) then raise exception '6b el chofer no recibe la parada'; end if;
  if not exists (select 1 from jsonb_array_elements(public.routero_cambios_desde(ea, 0, 500)->'cambios') e
                 where e->>'entidad' = 'ventas' and e->>'id' = pg_temp.id('e1',60)::text) then raise exception '6c el chofer no recibe la venta'; end if;
  perform pg_temp.reg('6', true, '');
exception when others then perform pg_temp.reg('6', false, sqlerrm);
end $$;

-- ===== Hallazgo 7 (MEDIO): el servidor manda en precio, variante activa y cargos
do $$
declare ea uuid := pg_temp.id('e0',1); x jsonb;
begin
  -- el despacho (sin permiso de cambiar precio) manda 1 centavo por una caja de lista 1000: el servidor cobra la lista
  -- Since 20261120000200 (pruebas_precio_especial.sql, 901) the server no longer silently replaces the typed price by the
  -- list price: a price that is neither the list price nor the customer's special price needs venta:cambiar_precio and is
  -- refused with 42501 (a manual price change). It still never accepts the client's price: nothing is saved, and the same
  -- sale sent at the list price is charged at the list price (1000).
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',70),
    pg_temp.venta(70, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1)), '42501');
  if pg_temp.q('select count(*) from public.ventas where id = '''||pg_temp.id('e1',70)||'''') <> 0 then raise exception '7a la venta con precio manual no autorizado dejó filas'; end if;
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',73), pg_temp.venta(70, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000));
  if (x->>'total_centavos')::bigint <> 1000 then raise exception '7a el servidor no cobró la lista: %', x; end if;
  -- variante inactiva
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',71),
    pg_temp.venta(71, pg_temp.id('c1',1), pg_temp.id('d1',2), 1, 2000)), '22023');
  -- cargos desproporcionados (tope por defecto: 100 % del subtotal)
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',72),
    pg_temp.venta(72, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000, '{"cargos_centavos":900000}')), '22023');
  perform pg_temp.reg('7', true, '');
exception when others then perform pg_temp.reg('7', false, sqlerrm);
end $$;

-- ===== Hallazgo 9 (BAJO): una venta no puede estar en paradas pendientes de dos rutas
do $$
declare ea uuid := pg_temp.id('e0',1);
begin
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',90), pg_temp.venta(90, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000));
  perform public.routero_ruta_guardar(ea, pg_temp.id('0e',90), 0, pg_temp.ruta(90, '2026-12-01', jsonb_build_array(pg_temp.parada(90, pg_temp.id('e1',90)))));
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0e',91),
    pg_temp.ruta(91, '2026-12-02', jsonb_build_array(pg_temp.parada(91, pg_temp.id('e1',90))))), '22023');
  perform pg_temp.reg('9', true, '');
exception when others then perform pg_temp.reg('9', false, sqlerrm);
end $$;

-- ===== Hallazgo 12 (BAJO): aceptar una invitación exige el correo CONFIRMADO
do $$
declare ea uuid := pg_temp.id('e0',1); inv jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  inv := public.routero_invitar_perfil(ea, 'nuevo@h.com', (select id from public.perfiles where empresa_id = ea and plantilla = 'vendedor'));
  perform pg_temp.como(pg_temp.u(6));      -- cuenta con ese correo pero sin confirmar
  perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, (inv->>'id')::uuid), '22023');
  if pg_temp.q('select count(*) from public.membresias where usuario_id = '''||pg_temp.u(6)||'''') <> 0 then raise exception '12b entró sin confirmar'; end if;
  perform pg_temp.x('update auth.users set email_confirmed_at = now() where id = '''||pg_temp.u(6)||'''');   -- ya confirmó: sí entra
  perform public.routero_aceptar_invitacion((inv->>'id')::uuid);
  perform pg_temp.reg('12', true, '');
exception when others then perform pg_temp.reg('12', false, sqlerrm);
end $$;

-- ===== Hallazgo 13 (BAJO): tipos y tamaños de texto en aplicar; borrar un usuario no destruye la historia (ON DELETE SET NULL)
do $$
declare ea uuid := pg_temp.id('e0',1);
begin
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'clientes',%L,0,%L)$f$, ea, pg_temp.id('0d',130), pg_temp.id('c1',130),
    jsonb_build_object('nombre', repeat('x', 5000))), '22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'clientes',%L,0,%L)$f$, ea, pg_temp.id('0d',131), pg_temp.id('c1',131),
    '{"nombre":{"a":1}}'), '22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'productos',%L,0,%L)$f$, ea, pg_temp.id('0d',132), pg_temp.id('b1',132),
    '{"activo":"si"}'), '22023');
  -- el vendedor 2 vendió, se le da de baja del equipo y se borra su cuenta: la venta se conserva sin autor
  perform pg_temp.como(pg_temp.u(4));
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',133), pg_temp.venta(133, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000));
  perform pg_temp.x('delete from public.membresias where usuario_id = '''||pg_temp.u(4)||'''');
  perform pg_temp.x('delete from auth.users where id = '''||pg_temp.u(4)||'''');
  if pg_temp.q('select count(*) from public.ventas where id = '''||pg_temp.id('e1',133)||''' and creada_por is null') <> 1 then raise exception '13d la venta perdió su autor o se borró'; end if;
  perform pg_temp.reg('13', true, '');
exception when others then perform pg_temp.reg('13', false, sqlerrm);
end $$;

-- ===== Resultado: una línea por hallazgo; si alguno falla, el script termina con error
reset role;
do $$
declare r record; malos integer := 0;
begin
  for r in select * from resultados order by h::integer loop
    raise notice 'HALLAZGO %: %', r.h, case when r.ok then 'OK' else 'FALLA ' || r.msg end;
    if not r.ok then malos := malos + 1; end if;
  end loop;
  if malos > 0 then raise exception 'HALLAZGOS CON FALLA: %', malos; end if;
end $$;
rollback;
