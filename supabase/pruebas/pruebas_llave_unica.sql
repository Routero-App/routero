-- Llave primaria de una sola columna (id) en las tablas por empresa, con (empresa_id, id) único.
-- Un id que ya usa la empresa A NO se puede reutilizar desde la empresa B: la RPC no lo aplica (conflicto o error), las filas de A quedan
-- idénticas, B no queda con ninguna fila con ese id y B no ve nada de A. Corre sobre el esquema consolidado; todo dentro de una transacción que se revierte.
--   clientes y productos (routero_aplicar), variantes, camiones, rutas, ventas (con línea y pago), abonos y perfiles, por sus RPC reales.
begin;
insert into auth.users(id,email,email_confirmed_at)
  select ('a5000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid, 'lu' || n || '@b.com', now() from generate_series(1, 4) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a5000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
-- Empresa A: u1 dueño, u3 chofer. Empresa B: u2 dueño, u4 chofer.
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e5',1),'Llave A',pg_temp.u(1)),(pg_temp.id('e5',2),'Llave B',pg_temp.u(2));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e5',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e5',1),pg_temp.u(3),'chofer',true),
 (pg_temp.id('e5',2),pg_temp.u(2),'dueno',true),(pg_temp.id('e5',2),pg_temp.u(4),'chofer',true);
-- Filas propias de cada empresa (ids distintos), para poder vender y asignar rutas
insert into public.clientes(empresa_id,id) values (pg_temp.id('e5',1),pg_temp.id('c5',1)),(pg_temp.id('e5',2),pg_temp.id('c5',2));
insert into public.productos(empresa_id,id) values (pg_temp.id('e5',1),pg_temp.id('b5',1)),(pg_temp.id('e5',2),pg_temp.id('b5',2));
insert into public.variantes(empresa_id,id,producto_id) values (pg_temp.id('e5',1),pg_temp.id('d5',1),pg_temp.id('b5',1)),(pg_temp.id('e5',2),pg_temp.id('d5',2),pg_temp.id('b5',2));
insert into public.camiones(empresa_id,id,datos) values
 (pg_temp.id('e5',1),pg_temp.id('f5',1),'{"nombre":"Camion A","activo":true}'),(pg_temp.id('e5',2),pg_temp.id('f5',2),'{"nombre":"Camion B","activo":true}');

set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, true) $$;
create function pg_temp.q(sql text) returns bigint language plpgsql as $$   -- cuenta como dueño de la base y vuelve al rol
declare r bigint; begin reset role; execute sql into r; set local role authenticated; return r; end $$;
-- huella de TODAS las filas de una empresa en las tablas con id (cualquier cambio, hasta de versión o revisión, la cambia)
create function pg_temp.huella(emp uuid) returns bigint language sql as $$
  select pg_temp.q(format($q$select ('x' || substr(md5(coalesce(string_agg(r, '|' order by r), '')), 1, 15))::bit(60)::bigint from (
      select t::text r from public.clientes t where empresa_id = %1$L union all select t::text from public.productos t where empresa_id = %1$L
      union all select t::text from public.variantes t where empresa_id = %1$L union all select t::text from public.camiones t where empresa_id = %1$L
      union all select t::text from public.ventas t where empresa_id = %1$L union all select t::text from public.lineas_venta t where empresa_id = %1$L
      union all select t::text from public.pagos t where empresa_id = %1$L union all select t::text from public.movimientos t where empresa_id = %1$L
      union all select t::text from public.rutas t where empresa_id = %1$L union all select t::text from public.paradas t where empresa_id = %1$L
      union all select t::text from public.perfiles t where empresa_id = %1$L) s$q$, emp)) $$;
-- la RPC no puede reportar "aplicada" (un error también es un rechazo válido)
create function pg_temp.no_aplica(que text, sql text) returns void language plpgsql as $$
declare r jsonb;
begin
  begin execute sql into r; exception when others then return; end;
  if r->>'estado' is distinct from 'conflicto' and r->>'estado' is distinct from 'conflicto_o_inaccesible' then raise exception 'SE APLICÓ o respondió algo inesperado (%): %', que, r; end if;
end $$;
create function pg_temp.ok(que text, sql text) returns void language plpgsql as $$
declare r jsonb;
begin
  execute sql into r;
  if r->>'estado' is distinct from 'aplicada' and not (r ? 'perfil') then raise exception 'esperaba aplicada (%): %', que, r; end if;
end $$;

do $$
declare ea uuid := pg_temp.id('e5',1); eb uuid := pg_temp.id('e5',2); n integer := 0; h bigint; ids uuid[];
  -- ids que usa A (y que B intentará reusar)
  i_cli uuid := pg_temp.id('c6',1); i_prod uuid := pg_temp.id('b6',1); i_var uuid := pg_temp.id('d6',1); i_cam uuid := pg_temp.id('f6',1); i_ruta uuid := pg_temp.id('a6',1);
  i_ven uuid := pg_temp.id('e6',1); i_lin uuid := pg_temp.id('1a',1); i_pag uuid := pg_temp.id('a7',1); i_abo uuid := pg_temp.id('a7',2); i_perf uuid := pg_temp.id('9f',1);
  t text; k integer; v uuid; vb jsonb;
  op uuid;
begin
  -- ===== 1. La empresa A crea sus filas con esos ids, por las RPC reales
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.ok('A cliente', format($f$select public.routero_aplicar(%L,%L,'clientes',%L,0,'{"nombre":"Cliente de A"}')$f$, ea, pg_temp.id('0a',1), i_cli));
  perform pg_temp.ok('A producto', format($f$select public.routero_aplicar(%L,%L,'productos',%L,0,'{"nombre":"Producto de A"}')$f$, ea, pg_temp.id('0a',2), i_prod));
  perform pg_temp.ok('A variante', format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',3),
    jsonb_build_object('id', i_var, 'producto_id', pg_temp.id('b5',1), 'precio_centavos', 100)));
  perform pg_temp.ok('A camion', format($f$select public.routero_camion_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',4), jsonb_build_object('id', i_cam, 'nombre', 'Camion A2', 'capacidad', 10)));
  perform pg_temp.ok('A venta', format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0a',5), jsonb_build_object('id', i_ven, 'cliente_id', pg_temp.id('c5',1),
    'lineas', jsonb_build_array(jsonb_build_object('id', i_lin, 'variante_id', pg_temp.id('d5',1), 'cantidad', 2, 'precio_centavos', 1000)),
    'pago', jsonb_build_object('id', i_pag, 'monto_centavos', 500))));
  perform pg_temp.ok('A abono', format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0a',6), jsonb_build_object('id', i_abo, 'venta_id', i_ven, 'monto_centavos', 100)));
  perform pg_temp.ok('A ruta', format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',7), jsonb_build_object('id', i_ruta, 'camion_id', pg_temp.id('f5',1),
    'chofer_id', pg_temp.u(3), 'fecha', '2026-11-26', 'paradas', '[]'::jsonb)));
  perform pg_temp.ok('A perfil', format($f$select public.routero_perfil_guardar(%L,%L)$f$, ea, jsonb_build_object('id', i_perf, 'nombre', 'Perfil de A', 'permisos', jsonb_build_array('ver:inicio'),
    'alcance_ventas', 'propias', 'pantalla_inicial', 'inicio')));
  ids := array[i_cli, i_prod, i_var, i_cam, i_ruta, i_ven, i_lin, i_pag, i_abo, i_perf];
  h := pg_temp.huella(ea);
  if pg_temp.q('select count(*) from public.clientes where id = ''' || i_cli || '''') <> 1 then raise exception '1 la fila de A no se creó'; end if;

  -- ===== 2. B reusa cada id de A: no se aplica
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.no_aplica('cliente', format($f$select public.routero_aplicar(%L,%L,'clientes',%L,0,'{"nombre":"Cliente de B"}')$f$, eb, pg_temp.id('0b',1), i_cli));
  perform pg_temp.no_aplica('producto', format($f$select public.routero_aplicar(%L,%L,'productos',%L,0,'{"nombre":"Producto de B"}')$f$, eb, pg_temp.id('0b',2), i_prod));
  perform pg_temp.no_aplica('variante', format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, eb, pg_temp.id('0b',3),
    jsonb_build_object('id', i_var, 'producto_id', pg_temp.id('b5',2), 'precio_centavos', 7)));
  perform pg_temp.no_aplica('camion', format($f$select public.routero_camion_guardar(%L,%L,0,%L)$f$, eb, pg_temp.id('0b',4), jsonb_build_object('id', i_cam, 'nombre', 'Camion de B', 'capacidad', 5)));
  perform pg_temp.no_aplica('ruta', format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, eb, pg_temp.id('0b',5), jsonb_build_object('id', i_ruta, 'camion_id', pg_temp.id('f5',2),
    'chofer_id', pg_temp.u(4), 'fecha', '2026-11-27', 'paradas', '[]'::jsonb)));
  -- venta con el id de la venta de A
  perform pg_temp.no_aplica('venta', format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, eb, pg_temp.id('0b',6), jsonb_build_object('id', i_ven, 'cliente_id', pg_temp.id('c5',2),
    'lineas', jsonb_build_array(jsonb_build_object('id', pg_temp.id('1b',9), 'variante_id', pg_temp.id('d5',2), 'cantidad', 1, 'precio_centavos', 10)))));
  -- venta nueva pero con el id de la línea de A
  perform pg_temp.no_aplica('linea de venta', format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, eb, pg_temp.id('0b',7), jsonb_build_object('id', pg_temp.id('e6',7), 'cliente_id', pg_temp.id('c5',2),
    'lineas', jsonb_build_array(jsonb_build_object('id', i_lin, 'variante_id', pg_temp.id('d5',2), 'cantidad', 1, 'precio_centavos', 10)))));
  -- venta nueva pero con el id del pago de A
  perform pg_temp.no_aplica('pago de venta', format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, eb, pg_temp.id('0b',8), jsonb_build_object('id', pg_temp.id('e6',8), 'cliente_id', pg_temp.id('c5',2),
    'lineas', jsonb_build_array(jsonb_build_object('id', pg_temp.id('1b',8), 'variante_id', pg_temp.id('d5',2), 'cantidad', 1, 'precio_centavos', 100)),
    'pago', jsonb_build_object('id', i_pag, 'monto_centavos', 10))));
  -- una venta propia de B (con id propio) y un abono con el id del abono de A
  perform pg_temp.ok('B venta propia', format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, eb, pg_temp.id('0b',9), jsonb_build_object('id', pg_temp.id('e6',9), 'cliente_id', pg_temp.id('c5',2),
    'lineas', jsonb_build_array(jsonb_build_object('id', pg_temp.id('1b',9), 'variante_id', pg_temp.id('d5',2), 'cantidad', 1, 'precio_centavos', 1000)))));
  perform pg_temp.no_aplica('abono', format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, eb, pg_temp.id('0b',10), jsonb_build_object('id', i_abo, 'venta_id', pg_temp.id('e6',9), 'monto_centavos', 10)));
  perform pg_temp.no_aplica('perfil', format($f$select public.routero_perfil_guardar(%L,%L)$f$, eb, jsonb_build_object('id', i_perf, 'nombre', 'Perfil de B', 'permisos', jsonb_build_array('ver:inicio'),
    'alcance_ventas', 'propias', 'pantalla_inicial', 'inicio')));

  -- ===== 3. Nada de A cambió, B no tiene filas con esos ids y no ve nada de A
  perform pg_temp.como(pg_temp.u(1));
  if pg_temp.huella(ea) is distinct from h then raise exception '3a las filas de A cambiaron'; end if;
  foreach t in array array['clientes','productos','variantes','camiones','rutas','ventas','lineas_venta','pagos','perfiles'] loop
    if pg_temp.q(format('select count(*) from public.%I where empresa_id = %L and id = any(%L)', t, eb, ids)) <> 0 then raise exception '3b B quedó con una fila de % con un id de A', t; end if;
  end loop;
  perform pg_temp.como(pg_temp.u(2));
  foreach t in array array['clientes','productos','variantes','camiones','rutas','ventas','lineas_venta','pagos','perfiles'] loop
    execute format('select count(*) from public.%I where id = any($1)', t) into k using ids;
    if k <> 0 then raise exception '3c B ve % filas de A en %', k, t; end if;
  end loop;

  -- ===== 4. Control: B con ids propios sí aplica, y A sigue pudiendo editar lo suyo
  perform pg_temp.ok('B cliente propio', format($f$select public.routero_aplicar(%L,%L,'clientes',%L,0,'{"nombre":"Cliente de B"}')$f$, eb, pg_temp.id('0b',11), pg_temp.id('c6',2)));
  perform pg_temp.ok('B camion propio', format($f$select public.routero_camion_guardar(%L,%L,0,%L)$f$, eb, pg_temp.id('0b',12), jsonb_build_object('id', pg_temp.id('f6',2), 'nombre', 'Camion B2', 'capacidad', 5)));
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.ok('A edita su cliente', format($f$select public.routero_aplicar(%L,%L,'clientes',%L,1,'{"nombre":"Cliente de A editado"}')$f$, ea, pg_temp.id('0a',8), i_cli));
end $$;
rollback;
