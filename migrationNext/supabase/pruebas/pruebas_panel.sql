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


-- Las cifras se construyen con varias líneas, pagos y rutas para detectar productos cartesianos.
reset role;
insert into public.config(empresa_id,id,datos) values(pg_temp.id('e0',1),pg_temp.id('e0',1),'{"zona_horaria":"Pacific/Kiritimati"}');
update auth.users set raw_user_meta_data='{"nombre":"Persona <segura>"}' where id=pg_temp.u(3);
insert into public.ventas(empresa_id,id,cliente_id,creada_por,creada_en,total_centavos,pagado_centavos,bajo_lista,datos)
select pg_temp.id('e0',1),pg_temp.id('e1',n),pg_temp.id('c1',1),pg_temp.u(3),
  (routero_private.hoy_empresa(pg_temp.id('e0',1))::timestamp at time zone 'Pacific/Kiritimati') +
  case when n=3 then interval '-1 second' else interval '1 hour' end,
  3000,1000,true,case when n in (1,3) then '{"precio_especial_aplicado":true,"cambio_manual_precio":true,"precio_sin_lista":true}'::jsonb
                      else '{"precio_especial_aplicado":true,"cambio_manual_precio":true}'::jsonb end
from generate_series(1,3) n;
update public.ventas set estado='anulada',pagado_centavos=0 where id=pg_temp.id('e1',2);
insert into public.lineas_venta(empresa_id,id,venta_id,variante_id,cantidad,precio_centavos)
select pg_temp.id('e0',1),pg_temp.id('1a',n),pg_temp.id('e1',1),pg_temp.id('d1',1),n,1000 from generate_series(1,2)n;
insert into public.pagos(empresa_id,id,venta_id,monto_centavos,usuario_id,creado_en,estado)
select pg_temp.id('e0',1),pg_temp.id('aa',n),pg_temp.id('e1',case when n=3 then 3 else 1 end),500,pg_temp.u(5),
 now(),case when n=4 then 'anulado' else 'vigente' end from generate_series(1,4)n;
insert into public.rutas(empresa_id,id,camion_id,chofer_id,fecha)
select pg_temp.id('e0',1),pg_temp.id('bb',n),pg_temp.id('f1',1),pg_temp.u(5),routero_private.hoy_empresa(pg_temp.id('e0',1)) from generate_series(1,2)n;
insert into public.paradas(empresa_id,id,ruta_id,venta_id,orden,estado) values
(pg_temp.id('e0',1),pg_temp.id('cc',1),pg_temp.id('bb',1),pg_temp.id('e1',1),1,'entregada'),
(pg_temp.id('e0',1),pg_temp.id('cc',2),pg_temp.id('bb',2),pg_temp.id('e1',1),1,'pendiente'),
(pg_temp.id('e0',1),pg_temp.id('cc',3),pg_temp.id('bb',2),pg_temp.id('e1',3),2,'incidencia');
set local role authenticated;
select pg_temp.como(pg_temp.u(1));
do $$
declare x jsonb; ea uuid:=pg_temp.id('e0',1); rev bigint;
begin
  rev:=pg_temp.q('select revision from public.routero_senal where empresa_id='''||ea||'''');
  x:=public.routero_panel(ea,'hoy');
  if x#>>'{resumen,ventas}' <> '1' or x#>>'{resumen,total_centavos}'<>'3000' or x#>>'{resumen,unidades}'<>'3'
    or x#>>'{resumen,cobrado_centavos}'<>'1000' or x#>>'{resumen,saldo_centavos}'<>'2000'
    or x#>>'{resumen,cobros_periodo_centavos}'<>'1500' then raise exception 'Totales duplicados/fechas/anuladas: %',x; end if;
  if x#>>'{resumen,entregadas}'<>'0' or x#>>'{resumen,pendientes}'<>'1' or x#>>'{resumen,incidencias}'<>'1'
    or x#>>'{choferes,0,total_centavos}'<>'6000' then raise exception 'Rutas deduplicadas: %',x; end if;
  if x#>>'{vendedores,0,nombre}'<>'Persona <segura>' or x#>>'{vendedores,0,precio_especial}'<>'1'
    or x#>>'{vendedores,0,cambio_manual}'<>'1' or x#>>'{vendedores,0,pendientes}'<>'1'
    or x#>>'{choferes,0,precio_especial}'<>'2' or x#>>'{choferes,0,cambio_manual}'<>'2' or x::text like '%@p.com%' then raise exception 'Nombre/precios/correos: %',x; end if;
  -- 20261126000200: sales with a line the seller priced themselves (no list price): counted per seller / driver and in the summary
  -- (same rules as the other figures: active sales, today, each sale once)
  if x#>>'{resumen,precio_sin_lista}' is distinct from '1' or x#>>'{vendedores,0,precio_sin_lista}' is distinct from '1' or x#>>'{choferes,0,precio_sin_lista}' is distinct from '2' then
    raise exception 'Ventas con precio sin lista: %',x; end if;
  if rev <> pg_temp.q('select revision from public.routero_senal where empresa_id='''||ea||'''') then raise exception 'Panel escribió datos'; end if;
  if x->>'zona'<>'Pacific/Kiritimati' then raise exception 'Zona'; end if;
  -- two more active sales today (one marked, one not) by the same seller: the count is of MARKED sales only, in the summary and per seller
  perform pg_temp.x(format($q$insert into public.ventas(empresa_id,id,cliente_id,creada_por,creada_en,total_centavos,pagado_centavos,bajo_lista,datos)
    select %L,pg_temp.id('e1',n),pg_temp.id('c1',1),pg_temp.u(3),routero_private.hoy_empresa(%L)::timestamp at time zone 'Pacific/Kiritimati' + interval '2 hours',100,0,false,
      case when n=7 then '{"precio_sin_lista":true}'::jsonb else '{"precio_sin_lista":false}'::jsonb end from generate_series(7,8) n$q$,ea,ea));
  x:=public.routero_panel(ea,'hoy');
  if x#>>'{resumen,ventas}' is distinct from '3' or x#>>'{resumen,precio_sin_lista}' is distinct from '2' or x#>>'{vendedores,0,ventas}' is distinct from '3'
     or x#>>'{vendedores,0,precio_sin_lista}' is distinct from '2' then raise exception 'Solo las marcadas cuentan: %',x; end if;
  perform pg_temp.x(format('delete from public.ventas where id in (%L,%L)',pg_temp.id('e1',7),pg_temp.id('e1',8)));
  x:=public.routero_panel(ea,'semana');
  if (x->>'desde')::date<>date_trunc('week',(now() at time zone 'Pacific/Kiritimati'))::date then raise exception 'Inicio semana'; end if;
  x:=public.routero_panel(ea,'mes');
  if (x->>'desde')::date<>date_trunc('month',(now() at time zone 'Pacific/Kiritimati'))::date then raise exception 'Inicio mes'; end if;
  perform pg_temp.falla(format('select public.routero_panel(%L,''ano'')',ea),'22023');
  perform pg_temp.falla(format('select public.routero_panel(%L)',pg_temp.id('e0',2)),'42501');
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format('select public.routero_panel(%L)',ea),'42501');
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format('select public.routero_panel(%L)',ea),'42501');
  perform pg_temp.como(pg_temp.u(2)); -- despacho tiene alcance completo; no depende del nombre del perfil
  x:=public.routero_panel(ea);
  if x#>>'{resumen,ventas}'<>'1' then raise exception 'Despacho'; end if;
  perform pg_temp.x(format('update public.membresias set activa=false where empresa_id=%L and usuario_id=%L',ea,pg_temp.u(2)));
  perform pg_temp.falla(format('select public.routero_panel(%L)',ea),'42501');
  perform pg_temp.como(pg_temp.u(9));
  x:=public.routero_panel(pg_temp.id('e0',2));
  if x#>>'{resumen,ventas}'<>'0' or jsonb_array_length(x->'vendedores')<>0 then raise exception 'Aislamiento: %',x; end if;
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.x(format('update public.empresas set personalizacion=%L where id=%L','{"modulos":{"cobros":false,"entregas":false}}',ea));
  x:=public.routero_panel(ea);
  if x#>'{resumen,cobrado_centavos}'<>'null'::jsonb or x#>'{resumen,saldo_centavos}'<>'null'::jsonb
    or x#>'{vendedores,0,cobrado_centavos}'<>'null'::jsonb or x->'choferes'<>'[]'::jsonb
    or x#>'{resumen,pendientes}'<>'null'::jsonb or x#>'{vendedores,0,pendientes}'<>'null'::jsonb then raise exception 'Módulos filtran datos en servidor: %',x; end if;
  perform pg_temp.x(format('update public.empresas set personalizacion=%L where id=%L','{"modulos":{"reportes":false}}',ea));
  perform pg_temp.falla(format('select public.routero_panel(%L)',ea),'42501');
  perform pg_temp.falla(format('select routero_private.panel(%L,''hoy'')',ea),'42501');
end $$;
reset role;
set local role anon;
select pg_temp.falla(format('select public.routero_panel(%L)',pg_temp.id('e0',1)),'42501');
rollback;
