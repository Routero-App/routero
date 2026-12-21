-- Pruebas de PERFILES y permisos en el servidor (20261119000100). Corre sobre el esquema consolidado.
-- Cualquier fallo lanza una excepción y detiene el script. Todo dentro de una transacción que se revierte.
begin;
insert into auth.users(id,email,email_confirmed_at)
  select ('a1000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid, 'u' || n || '@p.com', now() from generate_series(1, 16) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a1000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
-- Empresa A: u1 dueño (creador), u2 despacho, u3 y u4 vendedores, u5 chofer. Empresa B: u9 dueño (creador) y u10 vendedor. Empresa C: u11 dueño sin creador.
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e0',1),'Empresa A',pg_temp.u(1)),(pg_temp.id('e0',2),'Empresa B',pg_temp.u(9)),(pg_temp.id('e0',3),'Empresa C',null);
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e0',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e0',1),pg_temp.u(2),'despacho',true),(pg_temp.id('e0',1),pg_temp.u(3),'vendedor',true),
 (pg_temp.id('e0',1),pg_temp.u(4),'vendedor',true),(pg_temp.id('e0',1),pg_temp.u(5),'chofer',true),
 (pg_temp.id('e0',2),pg_temp.u(9),'dueno',true),(pg_temp.id('e0',2),pg_temp.u(10),'vendedor',true),
 (pg_temp.id('e0',3),pg_temp.u(11),'dueno',true);
insert into public.clientes(empresa_id,id) values (pg_temp.id('e0',1),pg_temp.id('c1',1)),(pg_temp.id('e0',1),pg_temp.id('c1',2));
insert into public.productos(empresa_id,id) values (pg_temp.id('e0',1),pg_temp.id('b1',1));
insert into public.variantes(empresa_id,id,producto_id,precio_centavos) values
 (pg_temp.id('e0',1),pg_temp.id('d1',1),pg_temp.id('b1',1),1000),(pg_temp.id('e0',1),pg_temp.id('d1',3),pg_temp.id('b1',1),null);
insert into public.camiones(empresa_id,id,datos) values (pg_temp.id('e0',1),pg_temp.id('f1',1),'{"activo":true}');

set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, true) $$;
create function pg_temp.q(sql text) returns bigint language plpgsql as $$
declare r bigint; begin reset role; execute sql into r; set local role authenticated; return r; end $$;
create function pg_temp.x(sql text) returns void language plpgsql as $$ begin reset role; execute sql; set local role authenticated; end $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', left(sql, 160);
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: % (%)', sqlstate, codigo, sqlerrm, left(sql, 160); end if;
  end;
end $$;
create function pg_temp.venta(n integer, cli uuid, var uuid, cant integer, precio bigint, extra jsonb default '{}') returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('e1',n), 'cliente_id', cli,
       'lineas', jsonb_build_array(jsonb_build_object('id', pg_temp.id('1a',n), 'variante_id', var, 'cantidad', cant, 'precio_centavos', precio))) || extra $$;
create function pg_temp.perfil(nombre text, permisos text[], alcance text default 'propias_dia', pantalla text default 'inicio', extra jsonb default '{}') returns jsonb language sql as
  $$ select jsonb_build_object('nombre', nombre, 'permisos', to_jsonb(permisos), 'alcance_ventas', alcance, 'pantalla_inicial', pantalla) || extra $$;
-- ids de ventas que ve la persona de la sesión: por RLS y por cambios_desde (deben coincidir)
create function pg_temp.ventas_rls(e uuid) returns text language sql as
  $$ select coalesce(string_agg(id::text, ',' order by id), '') from public.ventas where empresa_id = e $$;
create function pg_temp.ventas_cambios(e uuid) returns text language sql as
  $$ select coalesce(string_agg(distinct x->>'id', ',' order by x->>'id'), '') from jsonb_array_elements(public.routero_cambios_desde(e, 0, 500)->'cambios') x where x->>'entidad' = 'ventas' $$;

-- ===== 1. Los 4 perfiles de ejemplo de cada empresa y la migración de los roles existentes
do $$
declare ea uuid := pg_temp.id('e0',1); p text[];
begin
  if pg_temp.q('select count(*) from public.perfiles where empresa_id = '''||ea||'''') <> 4 then raise exception '1a cuatro perfiles de ejemplo'; end if;
  if pg_temp.q('select count(*) from public.membresias where perfil_id is null') <> 0 then raise exception '1b toda membresía tiene perfil'; end if;
  if pg_temp.q('select count(*) from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id where p.plantilla is distinct from m.rol') <> 0 then
    raise exception '1c cada rol quedó con el perfil de su plantilla'; end if;
  reset role;
  select permisos into p from public.perfiles where empresa_id = ea and plantilla = 'dueno';
  if p @> array['ruta:ver_propias'] or array_length(p, 1) <> (select count(*) - 1 from routero_private.permisos_catalogo) then raise exception '1d dueño: todo menos la restricción de chofer'; end if;
  select permisos into p from public.perfiles where empresa_id = ea and plantilla = 'despacho';
  if not (p @> array['venta:crear','cobro:registrar','clientes:editar','ruta:editar','inventario:registrar','camiones:editar'])
     or p && array['catalogo:editar','venta:anular','costos:ver','equipo:gestionar','perfiles:editar','venta:cambiar_precio'] then raise exception '1e despacho: %', p; end if;
  if (select alcance_ventas from public.perfiles where empresa_id = ea and plantilla = 'despacho') <> 'todas' then raise exception '1f alcance despacho'; end if;
  select permisos into p from public.perfiles where empresa_id = ea and plantilla = 'vendedor';
  if not (p @> array['venta:crear','venta:cambiar_precio','cobro:registrar','clientes:editar']) or p && array['venta:anular','catalogo:editar','ruta:editar'] then raise exception '1g vendedor: %', p; end if;
  if (select alcance_ventas from public.perfiles where empresa_id = ea and plantilla = 'vendedor') <> 'propias_dia' then raise exception '1h alcance vendedor'; end if;
  select permisos into p from public.perfiles where empresa_id = ea and plantilla = 'chofer';
  if not (p @> array['ruta:ver_propias','cobro:registrar','ver:entregas']) or p && array['venta:crear','ruta:editar'] then raise exception '1i chofer: %', p; end if;
  -- una empresa nueva por RPC también nace con los 4 perfiles y su creador queda como dueño legal
  set local role authenticated; perform pg_temp.como(pg_temp.u(12));
  perform public.routero_crear_empresa('Empresa por RPC');
  if pg_temp.q('select count(*) from public.perfiles p join public.empresas e on e.id = p.empresa_id where e.nombre = ''Empresa por RPC''') <> 4 then raise exception '1j empresa nueva sin perfiles'; end if;
  if pg_temp.q('select count(*) from public.empresas where nombre = ''Empresa por RPC'' and creador_id = '''||pg_temp.u(12)||'''') <> 1 then raise exception '1k creador'; end if;
end $$;

-- ===== 2. Permisos que se cruzan: perfiles propios con partes de otros
do $$
declare ea uuid := pg_temp.id('e0',1); x jsonb; cajero uuid; catalogador uuid; n bigint;
begin
  perform pg_temp.como(pg_temp.u(1));
  x := public.routero_perfil_guardar(ea, pg_temp.perfil('Cajero', array['ver:inicio','ver:pagos','ver:clientes','cobro:registrar'], 'todas', 'pagos'));
  cajero := (x->>'perfil_id')::uuid;
  x := public.routero_perfil_guardar(ea, pg_temp.perfil('Catalogador', array['ver:inicio','ver:catalogo','catalogo:editar','ver:inventario','inventario:registrar'], 'propias'));
  catalogador := (x->>'perfil_id')::uuid;
  perform pg_temp.x(format($f$insert into public.membresias(empresa_id,usuario_id,perfil_id) values (%L,%L,%L),(%L,%L,%L)$f$,
    ea, pg_temp.u(6), cajero, ea, pg_temp.u(7), catalogador));
  -- una venta de despacho para que el cajero la cobre
  perform pg_temp.como(pg_temp.u(2));
  perform public.routero_venta_confirmar(ea, pg_temp.id('0f',201), pg_temp.venta(201, pg_temp.id('c1',1), pg_temp.id('d1',1), 2, 1000));
  -- Cajero: ve clientes y TODAS las ventas, cobra cualquiera, pero no vende, no ve catálogo ni inventario
  perform pg_temp.como(pg_temp.u(6));
  if (select count(*) from public.clientes) < 2 then raise exception '2a el cajero ve clientes'; end if;
  if (select count(*) from public.ventas where id = pg_temp.id('e1',201)) <> 1 then raise exception '2b el cajero ve la venta del despacho'; end if;
  x := public.routero_abono_registrar(ea, pg_temp.id('0e',201), jsonb_build_object('id', pg_temp.id('a2',201), 'venta_id', pg_temp.id('e1',201), 'monto_centavos', 500));
  if x->>'estado' <> 'aplicada' then raise exception '2c cobro del cajero: %', x; end if;
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',202), pg_temp.venta(202, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000)), '42501');
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'el cajero no anula')$f$, ea, pg_temp.id('0b',201), pg_temp.id('e1',201)), '42501');
  if (select count(*) from public.productos) <> 0 or (select count(*) from public.movimientos) <> 0 then raise exception '2d el cajero ve catálogo o inventario'; end if;
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'clientes',%L,0,'{"nombre":"x"}')$f$, ea, pg_temp.id('0d',201), pg_temp.id('c1',201)), '42501');
  -- Catalogador: edita variantes (precio) pero no costos, ve catálogo e inventario, no ve clientes ni ventas
  perform pg_temp.como(pg_temp.u(7));
  if (select count(*) from public.productos) <> 1 or (select count(*) from public.variantes) < 2 then raise exception '2e el catalogador ve el catálogo'; end if;
  if (select count(*) from public.clientes) <> 0 or (select count(*) from public.ventas) <> 0 then raise exception '2f el catalogador ve clientes o ventas'; end if;
  x := public.routero_variante_guardar(ea, pg_temp.id('0c',201), 0, jsonb_build_object('id', pg_temp.id('d1',201), 'producto_id', pg_temp.id('b1',1), 'precio_centavos', 1500));
  if x->>'estado' <> 'aplicada' then raise exception '2g variante del catalogador: %', x; end if;
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',202),
    jsonb_build_object('id', pg_temp.id('d1',202), 'producto_id', pg_temp.id('b1',1), 'costo_centavos', 700)), '42501');   -- sin costos:ver
  x := public.routero_inventario_registrar(ea, pg_temp.id('0c',203), jsonb_build_object('tipo','entrada','lineas', jsonb_build_array(jsonb_build_object('id', pg_temp.id('1b',201), 'variante_id', pg_temp.id('d1',1), 'unidades', 5))));
  if x->>'estado' <> 'aplicada' then raise exception '2h inventario del catalogador: %', x; end if;
  -- el Despacho del ejemplo ve catálogo Y clientes Y ventas (cruce entre perfiles)
  perform pg_temp.como(pg_temp.u(2));
  if (select count(*) from public.productos) <> 1 or (select count(*) from public.clientes) < 2 then raise exception '2i despacho ve catálogo y clientes'; end if;
  -- el despacho NO edita catálogo
  perform pg_temp.falla(format($f$select public.routero_variante_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0c',204),
    jsonb_build_object('id', pg_temp.id('d1',204), 'producto_id', pg_temp.id('b1',1), 'precio_centavos', 1)), '42501');
end $$;

-- ===== 3. Editor de perfiles: validaciones, permisos, versión, duplicar, eliminar
do $$
declare ea uuid := pg_temp.id('e0',1); x jsonb; y jsonb; id1 uuid; lista jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, ea, pg_temp.perfil('X1', array['ver:inicio','no:existe'])), '22023');
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, ea, pg_temp.perfil('cajero', array['ver:inicio'])), '22023');        -- nombre repetido (sin mayúsculas)
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, ea, pg_temp.perfil('X2', array['ver:inicio'], 'todas', 'pagos')), '22023');   -- pantalla sin permiso de verla
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, ea, pg_temp.perfil('X3', array['ver:inicio'], 'nadie')), '22023');
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, ea, pg_temp.perfil('X4', array['ver:inicio'], 'todas', 'inicio', '{"color":"rojo"}')), '22023');
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, ea, pg_temp.perfil('   ', array['ver:inicio'])), '22023');
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, ea, '{"nombre":"Y","permisos":[],"extra":1}'), '22023');
  -- duplicar el Vendedor (copia con otro nombre) y editarlo con control de versión
  select (e->>'id')::uuid into id1 from jsonb_array_elements(public.routero_perfiles(ea)) e where e->>'plantilla' = 'vendedor';
  x := public.routero_perfil_guardar(ea, (select (to_jsonb(p) - 'empresa_id' - 'revision' - 'plantilla' - 'version') || jsonb_build_object('nombre', 'Vendedor de ruta', 'id', null)
                                            from public.perfiles p where p.id = id1));
  y := public.routero_perfil_guardar(ea, pg_temp.perfil('Vendedor de ruta', array['ver:inicio'], 'todas', 'inicio', jsonb_build_object('id', x->>'perfil_id', 'version', 1)) || '{"nombre":"Vendedor de ruta 2"}');
  if y->>'estado' <> 'aplicada' or (y->>'version')::int <> 2 then raise exception '3a edición: %', y; end if;
  y := public.routero_perfil_guardar(ea, pg_temp.perfil('Otro nombre', array['ver:inicio'], 'todas', 'inicio', jsonb_build_object('id', x->>'perfil_id', 'version', 1)));
  if y->>'estado' <> 'conflicto' then raise exception '3b versión vieja: %', y; end if;
  -- lista con cuántas personas lo usan
  lista := public.routero_perfiles(ea);
  if (select (e->>'en_uso')::int from jsonb_array_elements(lista) e where e->>'plantilla' = 'vendedor') <> 2 then raise exception '3c en_uso del vendedor: %', lista; end if;
  -- eliminar: el que está en uso no; el libre sí
  perform pg_temp.falla(format($f$select public.routero_perfil_eliminar(%L,%L)$f$, ea, id1), '22023');
  y := public.routero_perfil_eliminar(ea, (x->>'perfil_id')::uuid);
  if y->>'estado' <> 'aplicada' then raise exception '3d eliminar libre'; end if;
  -- quien no tiene perfiles:editar no edita ni elimina; el despacho no ve la lista de perfiles ni el equipo
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, ea, pg_temp.perfil('Z', array['ver:inicio'])), '42501');
  perform pg_temp.falla(format($f$select public.routero_perfil_eliminar(%L,%L)$f$, ea, id1), '42501');
  perform pg_temp.falla(format($f$select public.routero_perfiles(%L)$f$, ea), '42501');
  perform pg_temp.falla(format($f$select public.routero_equipo(%L)$f$, ea), '42501');
  -- RLS de perfiles y membresías: el vendedor solo ve el suyo y su fila; el dueño todo
  perform pg_temp.como(pg_temp.u(3));
  if (select count(*) from public.perfiles) <> 1 or (select count(*) from public.membresias) <> 1 then raise exception '3e el vendedor ve perfiles o equipo ajenos'; end if;
  perform pg_temp.como(pg_temp.u(1));
  if (select count(*) from public.perfiles where empresa_id = ea) < 6 or (select count(*) from public.membresias where empresa_id = ea) < 7 then raise exception '3f el dueño no ve todo'; end if;
  -- otra empresa no se toca
  perform pg_temp.falla(format($f$select public.routero_perfiles(%L)$f$, pg_temp.id('e0',2)), '42501');
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, pg_temp.id('e0',2), pg_temp.perfil('W', array['ver:inicio'])), '42501');
end $$;

-- ===== 4. Nadie se da (ni da) más permisos de los que tiene si no puede editar perfiles
do $$
declare ea uuid := pg_temp.id('e0',1); x jsonb; gestor uuid; solo uuid; duenio uuid; inv jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  gestor := (public.routero_perfil_guardar(ea, pg_temp.perfil('Gestor de equipo', array['ver:inicio','equipo:gestionar'])))->>'perfil_id';
  solo := (public.routero_perfil_guardar(ea, pg_temp.perfil('Solo inicio', array['ver:inicio'])))->>'perfil_id';
  select p.id into duenio from public.perfiles p where p.empresa_id = ea and p.plantilla = 'dueno';
  perform pg_temp.x(format($f$insert into public.membresias(empresa_id,usuario_id,perfil_id) values (%L,%L,%L)$f$, ea, pg_temp.u(8), gestor));
  perform pg_temp.como(pg_temp.u(8));      -- puede gestionar equipo pero no editar perfiles
  perform pg_temp.falla(format($f$select public.routero_asignar_perfil(%L,%L,%L,true)$f$, ea, pg_temp.u(8), duenio), '42501');            -- darse el Dueño
  perform pg_temp.falla(format($f$select public.routero_cambiar_miembro(%L,%L,'dueno',true)$f$, ea, pg_temp.u(8)), '42501');             -- lo mismo por la API de roles
  perform pg_temp.falla(format($f$select public.routero_asignar_perfil(%L,%L,%L,true)$f$, ea, pg_temp.u(4), duenio), '42501');            -- dárselo a otra persona
  perform pg_temp.falla(format($f$select public.routero_invitar_perfil(%L,'alguien@p.com',%L)$f$, ea, duenio), '42501');                 -- invitar con el Dueño
  perform pg_temp.falla(format($f$select public.routero_invitar_perfil(%L,'alguien@p.com',%L)$f$, ea, (select id from public.perfiles where empresa_id = ea and plantilla = 'despacho')), '42501');
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, ea, pg_temp.perfil('Mio', array['ver:inicio','equipo:gestionar','perfiles:editar'])), '42501');
  x := public.routero_asignar_perfil(ea, pg_temp.u(4), solo::uuid, true);                                                                  -- un perfil con menos permisos sí
  if x->>'estado' <> 'aplicada' then raise exception '4a asignar un perfil menor: %', x; end if;
  inv := public.routero_invitar_perfil(ea, 'nuevo@p.com', solo::uuid);
  if inv->>'correo' <> 'nuevo@p.com' or (inv->>'id') is null or inv ? 'codigo' then raise exception '4b respuesta de invitar: %', inv; end if;
  -- quien SÍ edita perfiles puede dar el Dueño (control)
  perform pg_temp.como(pg_temp.u(1));
  x := public.routero_asignar_perfil(ea, pg_temp.u(8), duenio, true);
  if x->>'estado' <> 'aplicada' then raise exception '4c el dueño asigna Dueño: %', x; end if;
  x := public.routero_asignar_perfil(ea, pg_temp.u(8), gestor::uuid, true);            -- vuelve al Gestor
  -- aceptar la invitación deja el perfil propio (rol de plantilla = null) y el correo ya estaba confirmado
  perform pg_temp.x(format('update auth.users set email = ''nuevo@p.com'' where id = %L', pg_temp.u(13)));
  perform pg_temp.como(pg_temp.u(13));
  if pg_temp.q(format('select count(*) from routero_private.invitaciones where id = %L and perfil_id = %L', inv->>'id', solo)) <> 1 then raise exception '4b la invitación guarda el perfil propio'; end if;
  x := public.routero_aceptar_invitacion((inv->>'id')::uuid);
  if (x->>'perfil_id')::uuid <> solo::uuid then raise exception '4d perfil de la invitación: %', x; end if;
  if (public.routero_mis_membresias()->0->'perfil'->>'nombre') <> 'Solo inicio' or (public.routero_mis_membresias()->0->>'rol') <> 'personalizado' then raise exception '4e mis_membresias: %', public.routero_mis_membresias(); end if;
end $$;

-- ===== 5. Siempre hay un miembro activo con equipo:gestionar y con perfiles:editar; el creador nunca los pierde
do $$
declare eb uuid := pg_temp.id('e0',2); ec uuid := pg_temp.id('e0',3); duenio uuid; vend uuid; x jsonb;
begin
  perform pg_temp.como(pg_temp.u(9));
  select p.id into duenio from public.perfiles p where p.empresa_id = eb and p.plantilla = 'dueno';
  select p.id into vend from public.perfiles p where p.empresa_id = eb and p.plantilla = 'vendedor';
  perform pg_temp.falla(format($f$select public.routero_asignar_perfil(%L,%L,%L,true)$f$, eb, pg_temp.u(9), vend), '23514');         -- el único gestor no se baja de perfil
  perform pg_temp.falla(format($f$select public.routero_asignar_perfil(%L,%L,%L,false)$f$, eb, pg_temp.u(9), duenio), '23514');    -- ni se da de baja
  perform pg_temp.falla(format($f$select public.routero_cambiar_miembro(%L,%L,'vendedor',true)$f$, eb, pg_temp.u(9)), '23514');
  -- quitar el permiso al único perfil que lo da
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, eb,
    (select (to_jsonb(p) - 'empresa_id' - 'revision' - 'plantilla' - 'permisos') || jsonb_build_object('permisos', to_jsonb(array['ver:inicio','perfiles:editar'])) from public.perfiles p where p.id = duenio)), '23514');
  perform pg_temp.falla(format($f$select public.routero_perfil_eliminar(%L,%L)$f$, eb, duenio), '22023');                           -- está en uso
  -- con un segundo gestor la empresa sigue protegida: el creador (dueño legal) nunca queda sin gestión
  x := public.routero_asignar_perfil(eb, pg_temp.u(10), duenio, true);
  perform pg_temp.falla(format($f$select public.routero_asignar_perfil(%L,%L,%L,true)$f$, eb, pg_temp.u(9), vend), '23514');
  perform pg_temp.falla(format($f$select public.routero_perfil_guardar(%L,%L)$f$, eb,
    (select (to_jsonb(p) - 'empresa_id' - 'revision' - 'plantilla' - 'permisos') || jsonb_build_object('permisos', to_jsonb(array['ver:inicio','perfiles:editar'])) from public.perfiles p where p.id = duenio)), '23514');
  -- el segundo gestor (no es el creador) sí puede bajarse mientras el creador conserve la gestión
  perform pg_temp.como(pg_temp.u(10));
  x := public.routero_asignar_perfil(eb, pg_temp.u(10), vend, true);
  if x->>'estado' <> 'aplicada' then raise exception '5a bajarse un gestor que no es el creador: %', x; end if;
  -- empresa sin creador registrado: el último gestor tampoco se quita
  perform pg_temp.como(pg_temp.u(11));
  perform pg_temp.falla(format($f$select public.routero_cambiar_miembro(%L,%L,'vendedor',true)$f$, ec, pg_temp.u(11)), '23514');
  perform pg_temp.falla(format($f$select public.routero_cambiar_miembro(%L,%L,'dueno',false)$f$, ec, pg_temp.u(11)), '23514');
end $$;

-- ===== 6. Alcance de ventas en el servidor: propias_dia | propias | todas, por usuario y en la zona horaria de la empresa
do $$
declare
  ea uuid := pg_temp.id('e0',1); zona text; n integer := 0; hoy0 text; ayer text; rls text; cam text; semana uuid; x jsonb; v_cfg_version integer := 0;
begin
  perform pg_temp.como(pg_temp.u(1));
  -- perfil "Vendedor de la semana" (propias) y "Supervisor" (todas) para probar los tres alcances con la misma base de ventas
  semana := (public.routero_perfil_guardar(ea, pg_temp.perfil('Vendedor semana', array['ver:inicio','ver:ventas','venta:crear'], 'propias')))->>'perfil_id';
  foreach zona in array array['America/New_York','Pacific/Kiritimati','Pacific/Pago_Pago'] loop
    n := n + 1;
    if n > 1 then      -- la zona de la empresa viene de config (por defecto America/New_York)
      x := public.routero_aplicar(ea, pg_temp.id('0d',600+n), 'config', ea, v_cfg_version, jsonb_build_object('zona_horaria', zona));
      v_cfg_version := (x->>'version')::int;
    end if;
    if pg_temp.q('select count(*) from routero_private.permisos_catalogo') < 1 then raise exception 'catálogo'; end if;
    -- tres ventas: u3 hoy (inicio del día local), u3 ayer (un segundo antes), u4 hoy
    perform pg_temp.x(format($f$
      insert into public.ventas(empresa_id,id,cliente_id,creada_por,creada_en,datos) values
        (%L,%L,%L,%L,(routero_private.hoy_empresa(%L))::timestamp at time zone routero_private.zona_empresa(%L),'{"vendedor":"Otra Persona"}'),
        (%L,%L,%L,%L,(routero_private.hoy_empresa(%L))::timestamp at time zone routero_private.zona_empresa(%L) - interval '1 second','{}'),
        (%L,%L,%L,%L,now(),'{}')$f$,
      ea, pg_temp.id('e1',610+n*3), pg_temp.id('c1',1), pg_temp.u(3), ea, ea,
      ea, pg_temp.id('e1',611+n*3), pg_temp.id('c1',1), pg_temp.u(3), ea, ea,
      ea, pg_temp.id('e1',612+n*3), pg_temp.id('c1',1), pg_temp.u(4)));
    perform pg_temp.como(pg_temp.u(3));          -- propias_dia: solo la de hoy de u3 (aunque el nombre guardado sea de otra persona)
    rls := pg_temp.ventas_rls(ea); cam := pg_temp.ventas_cambios(ea);
    if position(pg_temp.id('e1',610+n*3)::text in rls) = 0 or position(pg_temp.id('e1',611+n*3)::text in rls) > 0 or position(pg_temp.id('e1',612+n*3)::text in rls) > 0 then
      raise exception '6a propias_dia en %: %', zona, rls; end if;
    if rls <> cam then raise exception '6b RLS y cambios_desde difieren en %: % vs %', zona, rls, cam; end if;
    perform pg_temp.como(pg_temp.u(1));          -- u3 pasa a "propias": ve también la de ayer, nunca la de u4
    perform pg_temp.x(format('update public.membresias set perfil_id = %L, rol = null where usuario_id = %L', semana, pg_temp.u(3)));
    perform pg_temp.como(pg_temp.u(3));
    rls := pg_temp.ventas_rls(ea); cam := pg_temp.ventas_cambios(ea);
    if position(pg_temp.id('e1',611+n*3)::text in rls) = 0 or position(pg_temp.id('e1',612+n*3)::text in rls) > 0 then raise exception '6c propias en %: %', zona, rls; end if;
    if rls <> cam then raise exception '6d RLS y cambios_desde difieren (propias) en %', zona; end if;
    perform pg_temp.x(format('update public.membresias set perfil_id = (select id from public.perfiles where empresa_id = %L and plantilla = ''vendedor''), rol = ''vendedor'' where usuario_id = %L', ea, pg_temp.u(3)));
    perform pg_temp.como(pg_temp.u(2));          -- despacho: todas
    rls := pg_temp.ventas_rls(ea); cam := pg_temp.ventas_cambios(ea);
    if position(pg_temp.id('e1',612+n*3)::text in rls) = 0 or position(pg_temp.id('e1',611+n*3)::text in rls) = 0 or rls <> cam then raise exception '6e todas en %', zona; end if;
    perform pg_temp.como(pg_temp.u(1));
  end loop;
  -- el chofer ve solo las ventas de SUS paradas
  perform pg_temp.como(pg_temp.u(3));
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',650), pg_temp.venta(650, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000,
        jsonb_build_object('asignar', jsonb_build_object('ruta_id', pg_temp.id('a9',650), 'camion_id', pg_temp.id('f1',1), 'chofer_id', pg_temp.u(5), 'fecha', '2026-12-05', 'parada_id', pg_temp.id('b9',650)))));
  perform pg_temp.como(pg_temp.u(5));
  rls := pg_temp.ventas_rls(ea); cam := pg_temp.ventas_cambios(ea);
  if rls <> pg_temp.id('e1',650)::text or cam <> rls then raise exception '6f el chofer ve %', rls; end if;
  -- y puede cobrarla (y solo esa)
  x := public.routero_abono_registrar(ea, pg_temp.id('0e',650), jsonb_build_object('id', pg_temp.id('a2',650), 'venta_id', pg_temp.id('e1',650), 'monto_centavos', 100));
  if x->>'estado' <> 'aplicada' then raise exception '6g cobro del chofer: %', x; end if;
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',651),
    jsonb_build_object('id', pg_temp.id('a2',651), 'venta_id', pg_temp.id('e1',201), 'monto_centavos', 100)), '42501');
end $$;

-- ===== 7. Precio de lista vs precio usado, descuento, cargos y marca "bajo lista"
do $$
declare ea uuid := pg_temp.id('e0',1); x jsonb; n bigint;
begin
  perform pg_temp.como(pg_temp.u(3));    -- vendedor: SÍ cambia precio
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',700), pg_temp.venta(700, pg_temp.id('c1',1), pg_temp.id('d1',1), 2, 500));
  if (x->>'total_centavos')::bigint <> 1000 or (x->>'bajo_lista')::boolean is not true then raise exception '7a vendedor bajo lista: %', x; end if;
  if pg_temp.q('select count(*) from public.lineas_venta where venta_id = '''||pg_temp.id('e1',700)||''' and precio_centavos = 500 and precio_lista_centavos = 1000 and bajo_lista') <> 1 then raise exception '7b línea con precio de lista y usado'; end if;
  if pg_temp.q('select count(*) from public.ventas where id = '''||pg_temp.id('e1',700)||''' and bajo_lista') <> 1 then raise exception '7c venta marcada'; end if;
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',701), pg_temp.venta(701, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1500));     -- por encima de la lista: no es bajo lista
  if (x->>'total_centavos')::bigint <> 1500 or (x->>'bajo_lista')::boolean then raise exception '7d precio mayor: %', x; end if;
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',702), pg_temp.venta(702, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000, '{"descuento_centavos":100}'));
  if (x->>'total_centavos')::bigint <> 900 or (x->>'bajo_lista')::boolean is not true then raise exception '7e descuento marca la venta: %', x; end if;
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',703), pg_temp.venta(703, pg_temp.id('c1',1), pg_temp.id('d1',3), 1, 777));         -- sin precio de lista: se acepta el enviado
  if (x->>'total_centavos')::bigint <> 777 or (x->>'bajo_lista')::boolean then raise exception '7f sin precio de lista: %', x; end if;
  perform pg_temp.como(pg_temp.u(2));    -- despacho: NO cambia precio ni da descuento
  if pg_temp.q($q$select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='routero_private' and p.proname='precio_especial'$q$) = 0 then
    x := public.routero_venta_confirmar(ea, pg_temp.id('0f',704), pg_temp.venta(704, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 500));
    if (x->>'total_centavos')::bigint <> 1000 or (x->>'bajo_lista')::boolean then raise exception '7g despacho usa la lista: %', x; end if;
  else
    perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',704), pg_temp.venta(704, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 500)), '42501');
  end if;
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',705), pg_temp.venta(705, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000, '{"descuento_centavos":100}')), '42501');
  -- tope de cargos configurable por la empresa (config.cargos_max_pct); el dueño ve las ventas bajo lista
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_aplicar(ea, pg_temp.id('0d',700), 'config', ea, (select version from public.config where empresa_id = ea and id = ea), '{"cargos_max_pct":10}');
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',706), pg_temp.venta(706, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000, '{"cargos_centavos":101}')), '22023');
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',707), pg_temp.venta(707, pg_temp.id('c1',1), pg_temp.id('d1',1), 1, 1000, '{"cargos_centavos":100}'));
  if (x->>'total_centavos')::bigint <> 1100 then raise exception '7h cargos dentro del tope: %', x; end if;
  if (public.routero_cambios_desde(ea, 0, 10)->'empresa'->>'cargos_max_pct')::int <> 10 then raise exception '7i tope en cambios_desde'; end if;
  perform pg_temp.como(pg_temp.u(1));
  select count(*) into n from public.ventas where empresa_id = ea and bajo_lista;
  if n <> 2 then raise exception '7j lista de ventas bajo lista del dueño (700 y 702): %', n; end if;
end $$;

-- ===== 8. Opción de empresa: chofer por ruta diaria o fijo por cliente
do $$
declare ea uuid := pg_temp.id('e0',1); x jsonb; v integer;
begin
  perform pg_temp.como(pg_temp.u(1));
  if public.routero_cambios_desde(ea, 0, 1)->'empresa'->>'asignacion_chofer' <> 'ruta_diaria' then raise exception '8a por defecto ruta_diaria'; end if;
  select version into v from public.config where empresa_id = ea and id = ea;
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'config',%L,%s,'{"asignacion_chofer":"por_zona"}')$f$, ea, pg_temp.id('0d',800), ea, v), '22023');
  x := public.routero_aplicar(ea, pg_temp.id('0d',801), 'config', ea, v, '{"asignacion_chofer":"fijo_por_cliente"}');
  if x->>'estado' <> 'aplicada' or public.routero_cambios_desde(ea, 0, 1)->'empresa'->>'asignacion_chofer' <> 'fijo_por_cliente' then raise exception '8b cambiar la opción: %', x; end if;
  -- chofer preferido del cliente: solo un chofer activo de la empresa
  perform pg_temp.como(pg_temp.u(2));
  x := public.routero_aplicar(ea, pg_temp.id('0d',802), 'clientes', pg_temp.id('c1',802), 0, jsonb_build_object('nombre','Con chofer','chofer_preferido', pg_temp.u(5)));
  if x->>'estado' <> 'aplicada' then raise exception '8c chofer preferido: %', x; end if;
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'clientes',%L,0,%L)$f$, ea, pg_temp.id('0d',803), pg_temp.id('c1',803),
    jsonb_build_object('nombre','Con vendedor','chofer_preferido', pg_temp.u(3))), '22023');
  -- cambiar la configuración de empresa exige config:empresa
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'config',%L,1,'{"moneda":"USD"}')$f$, ea, pg_temp.id('0d',804), ea), '42501');
end $$;

-- ===== 9. Un cambio de perfil llega a todos los equipos y manda de inmediato
do $$
declare ea uuid := pg_temp.id('e0',1); x jsonb; v1 integer; perfil uuid; cr0 jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  select p.id, p.version into perfil, v1 from public.perfiles p where p.empresa_id = ea and p.nombre = 'Cajero';
  perform pg_temp.como(pg_temp.u(6));
  cr0 := public.routero_cambios_desde(ea, 0, 1)->'perfil';
  if cr0->>'nombre' <> 'Cajero' or (cr0->>'version')::int <> v1 or not (cr0->'permisos' ? 'cobro:registrar') then raise exception '9a perfil en cambios_desde: %', cr0; end if;
  perform pg_temp.como(pg_temp.u(1));      -- el dueño le quita "cobrar" y "ver clientes" al Cajero
  x := public.routero_perfil_guardar(ea, pg_temp.perfil('Cajero', array['ver:inicio','ver:pagos'], 'todas', 'pagos', jsonb_build_object('id', perfil, 'version', v1)));
  perform pg_temp.como(pg_temp.u(6));
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',900),
    jsonb_build_object('id', pg_temp.id('a2',900), 'venta_id', pg_temp.id('e1',201), 'monto_centavos', 10)), '42501');
  if (select count(*) from public.clientes) <> 0 then raise exception '9b ya no ve clientes'; end if;
  cr0 := public.routero_cambios_desde(ea, 0, 1)->'perfil';
  if (cr0->>'version')::int <> v1 + 1 or cr0->'permisos' ? 'cobro:registrar' then raise exception '9c el equipo se entera: %', cr0; end if;
  -- baja: sin acceso a nada
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_asignar_perfil(ea, pg_temp.u(6), perfil, false);
  perform pg_temp.como(pg_temp.u(6));
  perform pg_temp.falla(format($f$select public.routero_cambios_desde(%L,0,1)$f$, ea), '42501');
  if (select count(*) from public.ventas) <> 0 or jsonb_array_length(public.routero_mis_membresias()) <> 0 then raise exception '9d dado de baja ve algo'; end if;
end $$;

-- ===== 10. Las ayudas de permisos no son ejecutables por anon ni por PUBLIC; todo está con search_path fijo
do $$
declare n bigint;
begin
  perform pg_temp.como(pg_temp.u(1));
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'routero_private' and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0));
  if n <> 0 then raise exception '10a % funciones de routero_private ejecutables por PUBLIC', n; end if;
  if not has_function_privilege('authenticated', 'routero_private.puede(uuid,text)', 'execute') then raise exception '10b authenticated debe poder (RLS)'; end if;
  if has_function_privilege('anon', 'routero_private.puede(uuid,text)', 'execute') then raise exception '10c anon ejecuta puede()'; end if;
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname in ('routero_private','public') and p.prosecdef and p.proname = any (array['puede','puede_alguno','permisos_de','exigir_permiso','exigir_alguno','ve_venta','alcanza_venta','bloquear_senal'])
      and (p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'));
  if n <> 0 then raise exception '10d funciones security definer sin search_path fijo: %', n; end if;
  reset role; set local role anon;
  perform pg_temp.falla(format($f$select routero_private.puede(%L,'ver:inicio')$f$, pg_temp.id('e0',1)), '42501');
  perform pg_temp.falla(format($f$select public.routero_perfiles(%L)$f$, pg_temp.id('e0',1)), '42501');
  reset role;
end $$;
rollback;
