-- Pruebas de PERFILES y permisos en el servidor (20261119000100). Corre sobre todas las migraciones de Routero.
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

do $$
declare e uuid:=pg_temp.id('e0',1); c uuid:=pg_temp.id('c1',1); v uuid:=pg_temp.id('d1',1); r jsonb; venta jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  r:=public.routero_aplicar(e,pg_temp.id('0a',900),'clientes',c,1,jsonb_build_object('precios_especiales',jsonb_build_object(v::text,600)));
  if r->>'estado'<>'aplicada' then raise exception 'no guardó el acuerdo'; end if;
  perform pg_temp.como(pg_temp.u(2)); -- despacho sin venta:cambiar_precio
  venta:=pg_temp.venta(900,c,v,2,600,'{"datos":{"cambio_manual_precio":true}}');
  r:=public.routero_venta_confirmar(e,pg_temp.id('0f',900),venta);
  if (r->>'total_centavos')::bigint<>1200 or not (r->>'bajo_lista')::boolean or not (r->>'precio_especial_aplicado')::boolean or (r->>'cambio_manual_precio')::boolean then raise exception 'auditoría incorrecta: %',r; end if;
  if public.routero_venta_confirmar(e,pg_temp.id('0f',900),venta)<>r then raise exception 'reintento no idempotente'; end if;
  if pg_temp.q(format($q$select count(*) from public.lineas_venta where venta_id=%L and precio_centavos=600 and precio_lista_centavos=1000 and datos->>'origen_precio'='especial'$q$,pg_temp.id('e1',900)))<>1 then raise exception 'línea no auditada'; end if;
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',901),pg_temp.venta(901,c,v,1,500)),'42501');
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',902),pg_temp.venta(902,pg_temp.id('c1',2),v,1,600)),'42501');
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',903),pg_temp.venta(903,c,v,1,600,'{"descuento_centavos":1}')),'42501');
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',909),pg_temp.venta(909,c,pg_temp.id('d1',3),1,777)),'42501');
  r:=public.routero_venta_confirmar(e,pg_temp.id('0f',904),pg_temp.venta(904,c,v,1,1000));
  if (r->>'total_centavos')::bigint<>1000 or (r->>'precio_especial_aplicado')::boolean then raise exception 'lista no respetada'; end if;
  perform pg_temp.falla(format('select public.routero_aplicar(%L,%L,''clientes'',%L,2,%L)',e,pg_temp.id('0a',901),c,jsonb_build_object('precios_especiales',jsonb_build_object(v::text,1))),'42501');
  r:=public.routero_aplicar(e,pg_temp.id('0a',902),'clientes',c,2,'{"telefono":"123"}');
  if r->>'estado'<>'aplicada' then raise exception 'editar teléfono debe funcionar'; end if;
  perform pg_temp.como(pg_temp.u(1));
  r:=public.routero_venta_confirmar(e,pg_temp.id('0f',905),pg_temp.venta(905,c,v,1,500));
  if not (r->>'cambio_manual_precio')::boolean or (r->>'precio_especial_aplicado')::boolean then raise exception 'manual confundido con especial'; end if;
  perform pg_temp.falla(format('select public.routero_aplicar(%L,%L,''clientes'',%L,3,%L)',e,pg_temp.id('0a',903),c,jsonb_build_object('precios_especiales',jsonb_build_object(v::text,'600'))),'22023');
  perform pg_temp.falla(format('select public.routero_aplicar(%L,%L,''clientes'',%L,3,%L)',e,pg_temp.id('0a',904),c,jsonb_build_object('precios_especiales',jsonb_build_object(v::text,-1))),'22023');
  perform pg_temp.falla(format('select public.routero_aplicar(%L,%L,''clientes'',%L,3,%L)',e,pg_temp.id('0a',905),c,'{"precios_especiales":{"no-uuid":600}}'),'22023');
  perform pg_temp.falla(format('select public.routero_aplicar(%L,%L,''clientes'',%L,3,%L)',e,pg_temp.id('0a',906),c,jsonb_build_object('precios_especiales',jsonb_build_object(pg_temp.id('d1',999)::text,600))),'22023');
  perform public.routero_aplicar(e,pg_temp.id('0a',907),'clientes',c,3,jsonb_build_object('precios_especiales',jsonb_build_object(v::text,1500)));
  perform pg_temp.como(pg_temp.u(2));
  r:=public.routero_venta_confirmar(e,pg_temp.id('0f',906),pg_temp.venta(906,c,v,1,1500));
  if (r->>'bajo_lista')::boolean or not (r->>'precio_especial_aplicado')::boolean then raise exception 'especial superior incorrecto'; end if;
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_aplicar(e,pg_temp.id('0a',908),'clientes',c,4,'{"precios_especiales":{}}');
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',907),pg_temp.venta(907,c,v,1,1500)),'42501');
  perform pg_temp.como(pg_temp.u(9));
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',908),pg_temp.venta(908,c,v,1,1000)),'42501');
end $$;
rollback;
