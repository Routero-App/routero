-- Tests for SPECIAL PRICES (per-customer agreements) on the server. Runs on the consolidated schema.
-- Any failure raises an exception and stops the script. Everything inside a transaction that's rolled back.
begin;
insert into auth.users(id,email,email_confirmed_at)
  select ('a1000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid, 'u' || n || '@p.com', now() from generate_series(1, 16) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a1000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
-- Company A: u1 owner (creator), u2 dispatch, u3 and u4 sellers, u5 driver. Company B: u9 owner (creator) and u10 seller. Company C: u11 owner without a creator.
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
create function pg_temp.l(nl integer, var uuid, cant integer, precio bigint) returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('1a',nl), 'variante_id', var, 'cantidad', cant, 'precio_centavos', precio) $$;
create function pg_temp.perfil(nombre text, permisos text[], alcance text default 'propias_dia', pantalla text default 'inicio', extra jsonb default '{}') returns jsonb language sql as
  $$ select jsonb_build_object('nombre', nombre, 'permisos', to_jsonb(permisos), 'alcance_ventas', alcance, 'pantalla_inicial', pantalla) || extra $$;
-- ids of the sales the session's person sees: through RLS and through cambios_desde (they must match)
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
  perform pg_temp.como(pg_temp.u(2)); -- dispatch without venta:cambiar_precio
  venta:=pg_temp.venta(900,c,v,2,600,'{"datos":{"cambio_manual_precio":true}}');
  r:=public.routero_venta_confirmar(e,pg_temp.id('0f',900),venta);
  if (r->>'total_centavos')::bigint<>1200 or not (r->>'bajo_lista')::boolean or not (r->>'precio_especial_aplicado')::boolean or (r->>'cambio_manual_precio')::boolean then raise exception 'auditoría incorrecta: %',r; end if;
  if public.routero_venta_confirmar(e,pg_temp.id('0f',900),venta)<>r then raise exception 'reintento no idempotente'; end if;
  if pg_temp.q(format($q$select count(*) from public.lineas_venta where venta_id=%L and precio_centavos=600 and precio_lista_centavos=1000 and datos->>'origen_precio'='especial'$q$,pg_temp.id('e1',900)))<>1 then raise exception 'línea no auditada'; end if;
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',901),pg_temp.venta(901,c,v,1,500)),'42501');
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',902),pg_temp.venta(902,pg_temp.id('c1',2),v,1,600)),'42501');
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',903),pg_temp.venta(903,c,v,1,600,'{"descuento_centavos":1}')),'42501');
  -- Since 20261126000200: d1/3 has NO list price and this customer has NO special price for it, so a person without
  -- venta:cambiar_precio may type the price (it used to be refused with 42501). The line is marked 'sin_lista', not 'manual'.
  r:=public.routero_venta_confirmar(e,pg_temp.id('0f',909),pg_temp.venta(909,c,pg_temp.id('d1',3),1,777));
  if (r->>'total_centavos')::bigint<>777 or (r->>'bajo_lista')::boolean or (r->>'cambio_manual_precio')::boolean then raise exception 'sin lista: %',r; end if;
  if pg_temp.q(format($q$select count(*) from public.lineas_venta where venta_id=%L and precio_centavos=777 and precio_lista_centavos is null and datos->>'origen_precio'='sin_lista'$q$,pg_temp.id('e1',909)))<>1 then raise exception 'línea sin lista no marcada'; end if;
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

-- ===== 20261126000200: no list price + no special price -> a person without venta:cambiar_precio may type the price.
-- The sale is marked ('sin_lista' on the line, precio_sin_lista on the sale) so the owner can see it. Everything else stays refused.
do $$
declare
  e uuid:=pg_temp.id('e0',1); c1 uuid:=pg_temp.id('c1',1); c2 uuid:=pg_temp.id('c1',2); d1 uuid:=pg_temp.id('d1',1); d3 uuid:=pg_temp.id('d1',3);
  r jsonb; r2 jsonb;
begin
  perform pg_temp.como(pg_temp.u(2));    -- despacho: no venta:cambiar_precio, alcance todas
  r:=public.routero_venta_confirmar(e,pg_temp.id('0f',920),pg_temp.venta(920,c2,d3,2,777));
  if r->>'estado'<>'aplicada' or (r->>'total_centavos')::bigint<>1554 then raise exception '20a total = precio escrito x cantidad: %',r; end if;
  if (r->>'bajo_lista')::boolean or (r->>'cambio_manual_precio')::boolean or (r->>'precio_especial_aplicado')::boolean or (r->>'precio_sin_lista') is distinct from 'true' then
    raise exception '20b banderas de la venta: %',r; end if;
  if r#>>'{precios_lineas,0,origen}' is distinct from 'sin_lista' or (r#>>'{precios_lineas,0,lista}') is not null then raise exception '20c origen en la respuesta: %',r; end if;
  if public.routero_venta_confirmar(e,pg_temp.id('0f',920),pg_temp.venta(920,c2,d3,2,777))<>r then raise exception '20d reintento no idempotente'; end if;
  if pg_temp.q(format($q$select count(*) from public.lineas_venta where venta_id=%L and precio_centavos=777 and precio_lista_centavos is null and not bajo_lista and datos->>'origen_precio'='sin_lista' and datos->>'especial'='false'$q$,pg_temp.id('e1',920)))<>1 then
    raise exception '20e línea marcada sin_lista'; end if;
  if pg_temp.q(format($q$select count(*) from public.ventas where id=%L and datos->>'precio_sin_lista'='true' and datos->>'cambio_manual_precio'='false' and total_centavos=1554 and not bajo_lista$q$,pg_temp.id('e1',920)))<>1 then
    raise exception '20f venta marcada'; end if;
  -- what stays refused
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',921),pg_temp.venta(921,c2,d3,1,0)),'42501');                          -- price 0
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',922),pg_temp.venta(922,c2,d1,1,999)),'42501');                         -- list price exists, other price
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',923),pg_temp.venta(923,c2,d3,1,777,'{"descuento_centavos":1}')),'42501'); -- typed price + discount
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',924),pg_temp.venta(924,c2,d3,1,777,'{"cargos_centavos":900000}')),'22023'); -- charge cap unchanged
  -- one line at list price + one without list: allowed; a second no-list line at 0 spoils the whole sale
  r2:=public.routero_venta_confirmar(e,pg_temp.id('0f',925),jsonb_build_object('id',pg_temp.id('e1',925),'cliente_id',c2,'lineas',jsonb_build_array(
        pg_temp.l(925,d1,1,1000),pg_temp.l(926,d3,1,50))));
  if (r2->>'total_centavos')::bigint<>1050 or (r2->>'bajo_lista')::boolean or (r2->>'precio_sin_lista') is distinct from 'true' then raise exception '20g dos líneas: %',r2; end if;
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',927),jsonb_build_object('id',pg_temp.id('e1',927),'cliente_id',c2,'lineas',jsonb_build_array(
        pg_temp.l(927,d1,1,1000),pg_temp.l(928,d3,1,0)))),'42501');
  if pg_temp.q(format($q$select count(*) from public.ventas where id=%L$q$,pg_temp.id('e1',927)))<>0 then raise exception '20h la venta rechazada dejó filas'; end if;
  -- a special price for this customer on d3: only that price (it is not 'sin_lista'); any other price needs the permission
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_aplicar(e,pg_temp.id('0a',920),'clientes',c2,(select version from public.clientes where id=c2),jsonb_build_object('precios_especiales',jsonb_build_object(d3::text,500)));
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',929),pg_temp.venta(929,c2,d3,1,777)),'42501');
  r2:=public.routero_venta_confirmar(e,pg_temp.id('0f',930),pg_temp.venta(930,c2,d3,1,500));
  if r2#>>'{precios_lineas,0,origen}' is distinct from 'especial' or (r2->>'precio_sin_lista') is distinct from 'false' then raise exception '20i el especial manda: %',r2; end if;
  -- the list price arrives later: the same typed price is refused again
  perform pg_temp.como(pg_temp.u(1));
  perform public.routero_aplicar(e,pg_temp.id('0a',921),'clientes',c2,(select version from public.clientes where id=c2),'{"precios_especiales":{}}');
  perform pg_temp.x(format('update public.variantes set precio_centavos=900 where id=%L',d3));
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format('select public.routero_venta_confirmar(%L,%L,%L)',e,pg_temp.id('0f',931),pg_temp.venta(931,c2,d3,1,777)),'42501');
  perform pg_temp.x(format('update public.variantes set precio_centavos=null where id=%L',d3));
  -- a person WITH the permission is unaffected: 'manual', not 'sin_lista'
  perform pg_temp.como(pg_temp.u(3));
  r2:=public.routero_venta_confirmar(e,pg_temp.id('0f',932),pg_temp.venta(932,c2,d3,1,888));
  if r2#>>'{precios_lineas,0,origen}' is distinct from 'manual' or (r2->>'precio_sin_lista') is distinct from 'false' or not (r2->>'cambio_manual_precio')::boolean then raise exception '20j con permiso: %',r2; end if;
  -- visibility: whoever may see the sale gets the marked line; a seller limited to own sales does not see another person's
  perform pg_temp.como(pg_temp.u(3));
  if position(pg_temp.id('e1',920)::text in pg_temp.ventas_rls(e))>0 or position(pg_temp.id('e1',920)::text in pg_temp.ventas_cambios(e))>0 then raise exception '20k el vendedor ve la venta marcada de otra persona'; end if;
  if (select count(*) from jsonb_array_elements(public.routero_cambios_desde(e,0,500)->'cambios') x where x->>'entidad'='lineas_venta' and x->>'id'=pg_temp.id('1a',920)::text)<>0 then raise exception '20l el vendedor recibe la línea marcada ajena'; end if;
  perform pg_temp.como(pg_temp.u(2));
  if position(pg_temp.id('e1',920)::text in pg_temp.ventas_rls(e))=0 then raise exception '20m quien vende ve su venta'; end if;
  perform pg_temp.como(pg_temp.u(1));
  if (select count(*) from jsonb_array_elements(public.routero_cambios_desde(e,0,500)->'cambios') x
      where x->>'entidad'='lineas_venta' and x->>'id'=pg_temp.id('1a',920)::text and x#>>'{fila,datos,origen_precio}'='sin_lista')<>1 then raise exception '20n el dueño no recibe la línea marcada'; end if;
  if (select count(*) from jsonb_array_elements(public.routero_cambios_desde(e,0,500)->'cambios') x
      where x->>'entidad'='ventas' and x->>'id'=pg_temp.id('e1',920)::text and x#>>'{fila,datos,precio_sin_lista}'='true')<>1 then raise exception '20o el dueño no recibe la venta marcada'; end if;
end $$;
rollback;
