-- "On the way" (en_camino) is a real stop state (migration 20261205000200). Any failure raises and stops the script; rolled back.
--   1. The driver of the route sets en_camino with routero_aplicar('paradas'); the row says so and cambios_desde sends it;
--      from en_camino the driver still delivers (entregada) or reports an incidence; only ruta:editar goes back to pendiente.
--   2. An "on the way" stop is OPEN: the same sale cannot be put in a second route (one open stop per sale), the stop can still be
--      taken out of its route, the first sync (routero_sync_compacto) sends the route and the sale, and the panel counts it as pending.
--   3. Evidence (recibido_por…) is still refused with any state but entregada; an unknown state is refused.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('a8500000-0000-0000-0000-000000000001','ec-dueno@x.com',now()),
 ('a8500000-0000-0000-0000-000000000002','ec-despacho@x.com',now()),
 ('a8500000-0000-0000-0000-000000000003','ec-chofer@x.com',now());
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a8500000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e5',1),'En camino',pg_temp.u(1));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e5',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e5',1),pg_temp.u(2),'despacho',true),(pg_temp.id('e5',1),pg_temp.u(3),'chofer',true);
insert into public.clientes(empresa_id,id,datos) values (pg_temp.id('e5',1),pg_temp.id('c5',1),'{"activo":true}');
insert into public.productos(empresa_id,id,datos) values (pg_temp.id('e5',1),pg_temp.id('b5',1),'{"nombre":"Producto"}');
insert into public.variantes(empresa_id,id,producto_id,datos) values (pg_temp.id('e5',1),pg_temp.id('d5',1),pg_temp.id('b5',1),'{"tamano":"Caja"}');
insert into public.camiones(empresa_id,id,datos) values (pg_temp.id('e5',1),pg_temp.id('f5',1),'{"nombre":"Camión 1","activo":true}'),
  (pg_temp.id('e5',1),pg_temp.id('f5',2),'{"nombre":"Camión 2","activo":true}');

-- moves the test company's route, sale, payments and movements 200 days back (first-sync cut-off checks); superuser only
create function routero_private.ajustar_fechas_prueba_en_camino() returns void language sql security definer set search_path to '' as $$
  update public.rutas set fecha = fecha - 200 where empresa_id = 'e5000000-0000-0000-0000-000000000001' and fecha > current_date - 100;
  update public.ventas set creada_en = creada_en - interval '200 days' where empresa_id = 'e5000000-0000-0000-0000-000000000001' and creada_en > now() - interval '100 days';
  update public.pagos set creado_en = creado_en - interval '200 days' where empresa_id = 'e5000000-0000-0000-0000-000000000001' and creado_en > now() - interval '100 days';
  update public.movimientos set creado_en = creado_en - interval '200 days' where empresa_id = 'e5000000-0000-0000-0000-000000000001' and creado_en > now() - interval '100 days';
$$;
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
create function pg_temp.estado(p uuid) returns text language sql as $$ select pg_temp.q('select estado from public.paradas where id='''||p||'''') $$;
create function pg_temp.version(p uuid) returns integer language sql as $$ select pg_temp.q('select version from public.paradas where id='''||p||'''')::integer $$;
create function pg_temp.fila(c jsonb, entidad text, id uuid) returns jsonb language sql as
  $$ select e->'fila' from jsonb_array_elements(c->'cambios') e where e->>'entidad' = entidad and e->>'id' = id::text order by (e->>'revision')::bigint desc limit 1 $$;

do $$
declare
  ea uuid := pg_temp.id('e5',1); venta uuid := pg_temp.id('e5',1); ruta uuid := pg_temp.id('f5',1); parada uuid := pg_temp.id('f5',2);
  r jsonb; c jsonb; rev bigint; v integer; hoy text;
begin
  hoy := pg_temp.q('select routero_private.hoy_empresa('''||ea||''')::text');   -- the company's today (its time zone), as the panel counts
  -- a sale, a route for the driver with its stop
  perform pg_temp.como(pg_temp.u(1));
  r := public.routero_venta_confirmar(ea,pg_temp.id('0f',1),jsonb_build_object('id',venta,'cliente_id',pg_temp.id('c5',1),
    'lineas',jsonb_build_array(jsonb_build_object('id',pg_temp.id('1a',1),'variante_id',pg_temp.id('d5',1),'cantidad',1,'precio_centavos',1000))));
  if r->>'estado' <> 'aplicada' then raise exception 'venta: %', r; end if;
  perform pg_temp.como(pg_temp.u(2));
  r := public.routero_ruta_guardar(ea,pg_temp.id('0d',1),0,jsonb_build_object('id',ruta,'camion_id',pg_temp.id('f5',1),
    'chofer_id',pg_temp.u(3),'fecha',hoy,'paradas',jsonb_build_array(jsonb_build_object('id',parada,'venta_id',venta))));
  if r->>'estado' <> 'aplicada' then raise exception 'ruta: %', r; end if;
  rev := pg_temp.q('select revision from public.routero_senal where empresa_id='''||ea||'''')::bigint;

  -- 1. the driver goes "on the way"
  perform pg_temp.como(pg_temp.u(3));
  r := public.routero_aplicar(ea,pg_temp.id('0a',1),'paradas',parada,pg_temp.version(parada),'{"estado":"en_camino"}');
  if r->>'estado' <> 'aplicada' then raise exception '1a en_camino: %', r; end if;
  if pg_temp.estado(parada) <> 'en_camino' then raise exception '1b la fila no quedó en camino: %', pg_temp.estado(parada); end if;
  c := public.routero_cambios_desde(ea,rev,500);
  if pg_temp.fila(c,'paradas',parada)->>'estado' <> 'en_camino' then raise exception '1c cambios_desde no la trae en camino: %', c; end if;
  -- the driver cannot go back to pending (no ruta:editar); dispatch can
  perform pg_temp.falla(format('select public.routero_aplicar(%L,%L,''paradas'',%L,%s,''{"estado":"pendiente"}'')', ea, pg_temp.id('0a',2), parada, pg_temp.version(parada)), '22023');
  perform pg_temp.como(pg_temp.u(2));
  r := public.routero_aplicar(ea,pg_temp.id('0a',3),'paradas',parada,pg_temp.version(parada),'{"estado":"pendiente"}');
  if r->>'estado' <> 'aplicada' or pg_temp.estado(parada) <> 'pendiente' then raise exception '1d despacho no pudo volver a pendiente: %', r; end if;
  perform pg_temp.como(pg_temp.u(3));
  r := public.routero_aplicar(ea,pg_temp.id('0a',4),'paradas',parada,pg_temp.version(parada),'{"estado":"en_camino"}');
  if r->>'estado' <> 'aplicada' then raise exception '1e en_camino otra vez: %', r; end if;
  raise notice 'EN CAMINO 1 estado del chofer: OK';

  -- 2. an "on the way" stop is open
  perform pg_temp.como(pg_temp.u(2));
  -- the same sale in a second route is refused while this stop is open (hallazgo 9)
  perform pg_temp.falla(format('select public.routero_ruta_guardar(%L,%L,0,%L::jsonb)', ea, pg_temp.id('0d',2),
    jsonb_build_object('id',pg_temp.id('f5',3),'camion_id',pg_temp.id('f5',2),'chofer_id',pg_temp.u(3),'fecha',hoy,
      'paradas',jsonb_build_array(jsonb_build_object('id',pg_temp.id('f5',4),'venta_id',venta)))::text), '22023');
  -- the panel counts it as pending
  perform pg_temp.como(pg_temp.u(1));
  r := public.routero_panel(ea,'hoy');
  if (r#>>'{resumen,pendientes}')::int <> 1 or (r#>>'{resumen,entregadas}')::int <> 0 then raise exception '2a panel: %', r->'resumen'; end if;
  -- the first sync sends the route and the sale ONLY because the stop is open: the route and the sale are moved behind the
  -- cut-off, the sale is paid in full, and the snapshot is taken at the current revision (nothing "changed after" it)
  r := public.routero_abono_registrar(ea,pg_temp.id('0b',1),jsonb_build_object('id',pg_temp.id('a3',1),'venta_id',venta,'monto_centavos',1000));
  if r->>'estado' <> 'aplicada' then raise exception '2b0 abono: %', r; end if;
  perform pg_temp.q('select routero_private.ajustar_fechas_prueba_en_camino()::text');
  rev := pg_temp.q('select revision from public.routero_senal where empresa_id='''||ea||'''')::bigint;
  r := public.routero_sync_compacto(ea,'inicial',rev,(hoy::date - 100)::date,100);
  if not exists (select 1 from jsonb_array_elements(r->'cambios') e where e->>'entidad'='rutas' and e->>'id'=ruta::text)
     or not exists (select 1 from jsonb_array_elements(r->'cambios') e where e->>'entidad'='paradas' and e->>'id'=parada::text and e->'fila'->>'estado'='en_camino') then
    raise exception '2b sync compacto sin la ruta/parada en camino: %', r; end if;
  -- control: once delivered (and still old, paid, unchanged) the same call leaves the route out
  perform pg_temp.como(pg_temp.u(3));
  r := public.routero_aplicar(ea,pg_temp.id('0a',9),'paradas',parada,pg_temp.version(parada),'{"estado":"entregada"}');
  if r->>'estado' <> 'aplicada' then raise exception '2b1 entrega: %', r; end if;
  perform pg_temp.q('select routero_private.ajustar_fechas_prueba_en_camino()::text');
  rev := pg_temp.q('select revision from public.routero_senal where empresa_id='''||ea||'''')::bigint;
  perform pg_temp.como(pg_temp.u(1));
  r := public.routero_sync_compacto(ea,'inicial',rev,(hoy::date - 100)::date,100);
  if exists (select 1 from jsonb_array_elements(r->'cambios') e where e->>'entidad'='rutas' and e->>'id'=ruta::text) then
    raise exception '2b2 una parada entregada y vieja no debería traer la ruta: %', r; end if;
  perform pg_temp.como(pg_temp.u(2));
  r := public.routero_aplicar(ea,pg_temp.id('0a',10),'paradas',parada,pg_temp.version(parada),'{"estado":"en_camino"}');
  if r->>'estado' <> 'aplicada' then raise exception '2b3 de vuelta a en camino: %', r; end if;
  -- it can still be taken out of its route
  perform pg_temp.como(pg_temp.u(2));
  r := public.routero_ruta_guardar(ea,pg_temp.id('0d',3),pg_temp.q('select version from public.rutas where id='''||ruta||'''')::int,
    jsonb_build_object('id',ruta,'camion_id',pg_temp.id('f5',1),'chofer_id',pg_temp.u(3),'fecha',hoy,'paradas','[]'::jsonb));
  if r->>'estado' <> 'aplicada' or pg_temp.q('select count(*) from public.paradas where id='''||parada||'''')::int <> 0 then raise exception '2c no se pudo quitar de la ruta: %', r; end if;
  raise notice 'EN CAMINO 2 parada abierta: OK';

  -- 3. evidence and unknown states; delivery from en_camino
  r := public.routero_ruta_guardar(ea,pg_temp.id('0d',4),pg_temp.q('select version from public.rutas where id='''||ruta||'''')::int,
    jsonb_build_object('id',ruta,'camion_id',pg_temp.id('f5',1),'chofer_id',pg_temp.u(3),'fecha',hoy,
      'paradas',jsonb_build_array(jsonb_build_object('id',pg_temp.id('f5',5),'venta_id',venta))));
  if r->>'estado' <> 'aplicada' then raise exception '3a ruta de nuevo: %', r; end if;
  parada := pg_temp.id('f5',5);
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format('select public.routero_aplicar(%L,%L,''paradas'',%L,%s,''{"estado":"en_camino","recibido_por":"Ana"}'')', ea, pg_temp.id('0a',5), parada, pg_temp.version(parada)), '22023');
  perform pg_temp.falla(format('select public.routero_aplicar(%L,%L,''paradas'',%L,%s,''{"estado":"volando"}'')', ea, pg_temp.id('0a',6), parada, pg_temp.version(parada)), '22023');
  r := public.routero_aplicar(ea,pg_temp.id('0a',7),'paradas',parada,pg_temp.version(parada),'{"estado":"en_camino"}');
  r := public.routero_aplicar(ea,pg_temp.id('0a',8),'paradas',parada,pg_temp.version(parada),'{"estado":"entregada","recibido_por":"Ana","entregado_en":"2026-12-04T20:00:00Z"}');
  if r->>'estado' <> 'aplicada' or pg_temp.estado(parada) <> 'entregada' then raise exception '3b entrega desde en camino: %', r; end if;
  raise notice 'EN CAMINO 3 evidencia y entrega: OK';

  -- 4. voiding a sale closes an "on the way" stop too (incidencia, motivo "venta anulada")
  perform pg_temp.como(pg_temp.u(1));
  r := public.routero_venta_confirmar(ea,pg_temp.id('0f',3),jsonb_build_object('id',pg_temp.id('e5',2),'cliente_id',pg_temp.id('c5',1),
    'lineas',jsonb_build_array(jsonb_build_object('id',pg_temp.id('1a',2),'variante_id',pg_temp.id('d5',1),'cantidad',1,'precio_centavos',500))));
  if r->>'estado' <> 'aplicada' then raise exception '4a venta 2: %', r; end if;
  perform pg_temp.como(pg_temp.u(2));
  r := public.routero_ruta_guardar(ea,pg_temp.id('0d',5),0,jsonb_build_object('id',pg_temp.id('f5',6),'camion_id',pg_temp.id('f5',2),'chofer_id',pg_temp.u(3),'fecha',hoy,
    'paradas',jsonb_build_array(jsonb_build_object('id',pg_temp.id('f5',7),'venta_id',pg_temp.id('e5',2)))));
  if r->>'estado' <> 'aplicada' then raise exception '4b ruta 2: %', r; end if;
  perform pg_temp.como(pg_temp.u(3));
  r := public.routero_aplicar(ea,pg_temp.id('0a',11),'paradas',pg_temp.id('f5',7),pg_temp.version(pg_temp.id('f5',7)),'{"estado":"en_camino"}');
  if r->>'estado' <> 'aplicada' then raise exception '4c en camino: %', r; end if;
  perform pg_temp.como(pg_temp.u(1));
  r := public.routero_venta_anular(ea,pg_temp.id('0c',1),pg_temp.id('e5',2),'prueba: anular con parada en camino');
  if r->>'estado' <> 'aplicada' then raise exception '4d anular: %', r; end if;
  if pg_temp.estado(pg_temp.id('f5',7)) <> 'incidencia' or pg_temp.q('select datos->>''motivo'' from public.paradas where id='''||pg_temp.id('f5',7)||'''') <> 'venta anulada' then
    raise exception '4e la parada en camino no pasó a incidencia: %', pg_temp.estado(pg_temp.id('f5',7)); end if;
  if (r#>>'{paradas_en_incidencia}') is distinct from '1' and pg_temp.q('select (detalle->>''paradas_en_incidencia'') from routero_private.auditoria where empresa_id='''||ea||''' and accion=''venta.anular'' and entidad_id='''||pg_temp.id('e5',2)||'''') <> '1' then
    raise exception '4f la auditoría no cuenta la parada: %', r; end if;
  raise notice 'EN CAMINO 4 anular con parada en camino: OK';
end $$;
rollback;
