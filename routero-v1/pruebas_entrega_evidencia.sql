-- Entrega/evidencia (20261123000200). Corre sobre todas las migraciones de Routero.
-- Cubre permisos por empresa/ruta, versionado, replay idempotente, legado sin evidencia,
-- validacion de PNG/nombres y el gate de suscripcion. Sin servicio externo ni almacenamiento.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('a8000000-0000-0000-0000-000000000001','ev-dueno-a@x.com',now()),
 ('a8000000-0000-0000-0000-000000000002','ev-despacho-a@x.com',now()),
 ('a8000000-0000-0000-0000-000000000003','ev-chofer-a@x.com',now()),
 ('a8000000-0000-0000-0000-000000000004','ev-chofer-otro@x.com',now()),
 ('a8000000-0000-0000-0000-000000000005','ev-chofer-b@x.com',now());
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a8000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
insert into public.empresas(id,nombre,creador_id) values
 (pg_temp.id('e8',1),'Entrega A',pg_temp.u(1)),(pg_temp.id('e8',2),'Entrega B',pg_temp.u(5));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e8',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e8',1),pg_temp.u(2),'despacho',true),
 (pg_temp.id('e8',1),pg_temp.u(3),'chofer',true),(pg_temp.id('e8',1),pg_temp.u(4),'chofer',true),
 (pg_temp.id('e8',2),pg_temp.u(5),'dueno',true);
insert into public.clientes(empresa_id,id,datos) values (pg_temp.id('e8',1),pg_temp.id('c8',1),'{"activo":true}');
insert into public.productos(empresa_id,id,datos) values (pg_temp.id('e8',1),pg_temp.id('b8',1),'{"nombre":"Producto"}');
insert into public.variantes(empresa_id,id,producto_id,datos) values (pg_temp.id('e8',1),pg_temp.id('d8',1),pg_temp.id('b8',1),'{"tamano":"Caja"}');
insert into public.camiones(empresa_id,id,datos) values (pg_temp.id('e8',1),pg_temp.id('f8',1),'{"nombre":"Ruta 1","activo":true}');

set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as
  $$ select set_config('request.jwt.claim.sub',u::text,true) $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', left(sql,200);
  exception when others then
    if sqlstate='P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate<>codigo then raise exception 'codigo % esperado %, mensaje: % (%)',sqlstate,codigo,sqlerrm,left(sql,200); end if;
  end;
end $$;
create function pg_temp.q(sql text) returns bigint language plpgsql as $$
declare r bigint; begin reset role; execute sql into r; set local role authenticated; return r; end $$;
create function pg_temp.venta() returns jsonb language sql as $$
  select jsonb_build_object('id',pg_temp.id('e8',1),'cliente_id',pg_temp.id('c8',1),
    'lineas',jsonb_build_array(jsonb_build_object('id',pg_temp.id('1a',1),'variante_id',pg_temp.id('d8',1),'cantidad',1,'precio_centavos',1000)))
$$;

do $$
declare
  ea uuid := pg_temp.id('e8',1); eb uuid := pg_temp.id('e8',2);
  venta uuid := pg_temp.id('e8',1); ruta uuid := pg_temp.id('f8',1); parada uuid := pg_temp.id('f8',2);
  op uuid := pg_temp.id('0e',1); x jsonb; y jsonb; png text := 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/4VkAAAAASUVORK5CYII=';
  entrega jsonb; r jsonb;
begin
  -- Venta y ruta válidas de A; se crea como dueña y se asigna por despacho.
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_venta_confirmar(ea,pg_temp.id('0f',1),pg_temp.venta());
  perform pg_temp.como(pg_temp.u(2));
  perform public.routero_ruta_guardar(ea,pg_temp.id('0d',1),0,jsonb_build_object('id',ruta,'camion_id',pg_temp.id('f8',1),
    'chofer_id',pg_temp.u(3),'fecha','2026-11-23','paradas',jsonb_build_array(jsonb_build_object('id',parada,'venta_id',venta))));

  -- Chofer de otra ruta de A no puede escribir la parada ajena; no hay cambios laterales.
  perform pg_temp.como(pg_temp.u(4));
  r := public.routero_cambios_desde(ea,0,500);
  if exists (select 1 from jsonb_array_elements(r->'cambios') e where e->>'entidad'='paradas' and e->>'id'=parada::text) then
    raise exception 'chofer de otra ruta leyó evidencia ajena: %',r;
  end if;
  x := public.routero_aplicar(ea,pg_temp.id('0e',2),'paradas',parada,1,'{"estado":"entregada"}');
  if x->>'estado'<>'conflicto_o_inaccesible' or pg_temp.q('select version from public.paradas where id='''||parada||'''')<>1 then
    raise exception 'chofer ajeno a ruta pudo escribir: %',x;
  end if;
  -- El chofer de B no puede usar ni el permiso de miembro ni los UUID para cruzar a A.
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'paradas',%L,1,'{"estado":"entregada"}')$f$,ea,pg_temp.id('0e',3),parada),'42501');

  -- Los campos extra, las firmas inválidas, los nombres largos y el timestamp imposible se rechazan antes del UPDATE.
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'paradas',%L,1,%L)$f$,ea,pg_temp.id('0e',4),parada,
    jsonb_build_object('estado','entregada','firma','data:image/png;base64,iVBORw0KGgoAAAA')),'22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'paradas',%L,1,%L)$f$,ea,pg_temp.id('0e',5),parada,
    jsonb_build_object('estado','entregada','firma',repeat('A',200023))),'22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'paradas',%L,1,%L)$f$,ea,pg_temp.id('0e',6),parada,
    jsonb_build_object('estado','entregada','firma_nombre',repeat('N',121),'firma',png)),'22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'paradas',%L,1,%L)$f$,ea,pg_temp.id('0e',7),parada,
    jsonb_build_object('estado','entregada','recibido_por',repeat('R',121))),'22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'paradas',%L,1,%L)$f$,ea,pg_temp.id('0e',8),parada,
    jsonb_build_object('estado','entregada','entregado_en','2026-02-30T12:00:00.000Z')),'22023');
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'paradas',%L,1,%L)$f$,ea,pg_temp.id('0e',9),parada,
    jsonb_build_object('estado','entregada','firma',null)),'22023');
  if pg_temp.q('select version from public.paradas where id='''||parada||'''')<>1 then raise exception 'rechazo inválido cambió versión'; end if;

  -- Una firma válida se guarda con receptor y timestamp, y op_id repetido devuelve la misma respuesta sin duplicar efectos.
  x := public.routero_aplicar(ea,op,'paradas',parada,1,jsonb_build_object('estado','entregada','recibido_por','Ana',
    'entregado_en','2026-11-23T12:34:56.000Z','firma',png,'firma_nombre','Ana'));
  if x->>'estado'<>'aplicada' or (x->>'version')::integer<>2 then raise exception 'entrega con evidencia: %',x; end if;
  y := public.routero_aplicar(ea,op,'paradas',parada,1,jsonb_build_object('estado','entregada','recibido_por','Ana',
    'entregado_en','2026-11-23T12:34:56.000Z','firma',png,'firma_nombre','Ana'));
  if y is distinct from x or pg_temp.q('select version from public.paradas where id='''||parada||'''')<>2 then raise exception 'replay no idempotente'; end if;
  perform pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'paradas',%L,1,%L)$f$,ea,op,parada,
    jsonb_build_object('estado','entregada','recibido_por','Otra persona','entregado_en','2026-11-23T12:34:56.000Z','firma',png,'firma_nombre','Ana')),'22023');
  if pg_temp.q('select count(*) from public.paradas where id='''||parada||''' and datos->>''firma''='''||png||''' and datos->>''firma_nombre''=''Ana'' and datos->>''recibido_por''=''Ana''')<>1 then
    raise exception 'evidencia completa no quedó guardada';
  end if;
  r := public.routero_cambios_desde(ea,0,500);
  if not exists (select 1 from jsonb_array_elements(r->'cambios') e where e->>'entidad'='paradas'
      and e->>'id'=parada::text and e->'fila'->'datos'->>'firma'=png and e->'fila'->'datos'->>'recibido_por'='Ana'
      and e->'fila'->'datos'->>'registrado_en_servidor' is not null) then
    raise exception 'cambios_desde no expone la evidencia de la ruta propia: %',r;
  end if;

  -- Resetear y reenviar la operación legacy {estado} conserva la evidencia, firma y nombre guardados.
  perform pg_temp.como(pg_temp.u(1));
  x := public.routero_aplicar(ea,pg_temp.id('0e',10),'paradas',parada,2,'{"estado":"pendiente"}');
  if x->>'estado'<>'aplicada' then raise exception 'reset de ruta: %',x; end if;
  perform pg_temp.como(pg_temp.u(3));
  x := public.routero_aplicar(ea,pg_temp.id('0e',11),'paradas',parada,3,'{"estado":"entregada"}');
  if x->>'estado'<>'aplicada' or pg_temp.q('select count(*) from public.paradas where id='''||parada||''' and datos->>''firma''='''||png||''' and datos->>''firma_nombre''=''Ana'' and datos->>''recibido_por''=''Ana''')<>1 then
    raise exception 'actualización legacy borró evidencia: %',x;
  end if;
  -- Versión antigua es conflicto sin sobrescribir lo que ya se guardó.
  x := public.routero_aplicar(ea,pg_temp.id('0e',12),'paradas',parada,2,'{"estado":"incidencia"}');
  if x->>'estado'<>'conflicto_o_inaccesible' or pg_temp.q('select version from public.paradas where id='''||parada||'''')<>4 then raise exception 'no detectó versión vieja: %',x; end if;
  y := public.routero_aplicar(ea,pg_temp.id('0e',12),'paradas',parada,2,'{"estado":"incidencia"}');
  if y is distinct from x then raise exception 'replay del conflicto cambió respuesta'; end if;
end $$;

-- La actualización directa de la fila está detrás del guard de suscripción (incluida la RPC security definer).
reset role;
update routero_private.suscripciones set estado='suspendida' where empresa_id=pg_temp.id('e8',1);
set local role authenticated;
select pg_temp.como(pg_temp.u(3));
select pg_temp.falla(format($f$select public.routero_aplicar(%L,%L,'paradas',%L,4,'{"estado":"incidencia"}')$f$,
  pg_temp.id('e8',1),pg_temp.id('0e',13),pg_temp.id('f8',2)),'P0402');
reset role;
update routero_private.suscripciones set estado='prueba' where empresa_id=pg_temp.id('e8',1);
do $$ begin
  if (select version from public.paradas where id=pg_temp.id('f8',2))<>4 then raise exception 'la suscripción suspendida permitió mutar la parada'; end if;
end $$;
rollback;
