begin;
insert into auth.users(id) values ('a0000000-0000-0000-0000-000000000001'),('a0000000-0000-0000-0000-000000000002'),('a0000000-0000-0000-0000-000000000003'),('a0000000-0000-0000-0000-000000000004'),('a0000000-0000-0000-0000-000000000005');
insert into public.empresas(id,nombre) values ('b0000000-0000-0000-0000-00000000000a','A'),('b0000000-0000-0000-0000-00000000000b','B');
insert into public.membresias values
 ('b0000000-0000-0000-0000-00000000000a','a0000000-0000-0000-0000-000000000001','dueno',true),
 ('b0000000-0000-0000-0000-00000000000a','a0000000-0000-0000-0000-000000000002','despacho',true),
 ('b0000000-0000-0000-0000-00000000000a','a0000000-0000-0000-0000-000000000003','vendedor',true),
 ('b0000000-0000-0000-0000-00000000000a','a0000000-0000-0000-0000-000000000004','chofer',true),
 ('b0000000-0000-0000-0000-00000000000b','a0000000-0000-0000-0000-000000000005','dueno',true);
insert into public.config(empresa_id,id,datos) values ('b0000000-0000-0000-0000-00000000000a','b0000000-0000-0000-0000-00000000000a','{"moneda":"USD"}');
insert into public.clientes(empresa_id,id) values ('b0000000-0000-0000-0000-00000000000b','c0000000-0000-0000-0000-00000000000b');
insert into public.ventas(empresa_id,id,cliente_id) values ('b0000000-0000-0000-0000-00000000000b','d0000000-0000-0000-0000-00000000000b','c0000000-0000-0000-0000-00000000000b');
insert into public.camiones(empresa_id,id) values ('b0000000-0000-0000-0000-00000000000b','e0000000-0000-0000-0000-00000000000b');
insert into public.rutas(empresa_id,id,camion_id,chofer_id,fecha) values ('b0000000-0000-0000-0000-00000000000b','f0000000-0000-0000-0000-00000000000b','e0000000-0000-0000-0000-00000000000b','a0000000-0000-0000-0000-000000000005',current_date);
insert into public.paradas(empresa_id,id,ruta_id,venta_id,orden) values ('b0000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-00000000000b','f0000000-0000-0000-0000-00000000000b','d0000000-0000-0000-0000-00000000000b',1);
set local role authenticated;
create function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true) $$;
do $$
declare a uuid:='b0000000-0000-0000-0000-00000000000a'; b uuid:='b0000000-0000-0000-0000-00000000000b'; x jsonb; nuevo uuid:=gen_random_uuid();
begin
  -- owner A: creates customer (version 0), creating again gives a conflict, can't touch B's stop
  perform pg_temp.como('a0000000-0000-0000-0000-000000000001');
  x := public.routero_aplicar(a,gen_random_uuid(),'clientes',nuevo,0,'{"nombre":"Nuevo"}');
  if x->>'estado'<>'aplicada' then raise exception '1 crear cliente: %',x; end if;
  if public.routero_aplicar(a,gen_random_uuid(),'clientes',nuevo,0,'{"nombre":"Otra vez"}')->>'estado'<>'conflicto_o_inaccesible' then raise exception '2 doble creacion'; end if;
  begin perform public.routero_aplicar(b,gen_random_uuid(),'paradas','10000000-0000-0000-0000-00000000000b',1,'{"estado":"entregada"}'); raise exception '3 dueño A toco parada B';
  exception when insufficient_privilege then null; end;
  if public.routero_aplicar(a,gen_random_uuid(),'paradas','10000000-0000-0000-0000-00000000000b',1,'{"estado":"entregada"}')->>'estado'<>'conflicto_o_inaccesible' then raise exception '4 parada B via empresa A'; end if;
  begin perform public.routero_aplicar(a,gen_random_uuid(),'clientes',nuevo,1,'{"saldo":999}'); raise exception '5 campo no permitido aceptado';
  exception when invalid_parameter_value then null; end;
  begin perform public.routero_aplicar(a,gen_random_uuid(),'config',a,1,'{"margen":1}'); raise exception '6 config campo libre';
  exception when invalid_parameter_value then null; end;
  begin perform public.routero_aplicar(a,gen_random_uuid(),'ventas',gen_random_uuid(),0,'{}'); raise exception '7 entidad ventas por RPC';
  exception when insufficient_privilege then null; end;
  -- despacho: no edita clientes, no ve config
  perform pg_temp.como('a0000000-0000-0000-0000-000000000002');
  -- Since 20261119000100 (hallazgo 2, template 'despacho' holds clientes:editar) dispatch DOES edit clients; what it
  -- still cannot do is edit the catalogue (no catalogo:editar). The old "dispatch cannot edit a client" becomes
  -- "dispatch edits a client" plus the same refusal checked on a profile without clientes:editar (driver, below).
  if public.routero_aplicar(a,gen_random_uuid(),'clientes',nuevo,1,'{"nombre":"X"}')->>'estado'<>'aplicada' then raise exception '8 despacho no edito cliente'; end if;
  begin perform public.routero_aplicar(a,gen_random_uuid(),'productos',gen_random_uuid(),0,'{"nombre":"P"}'); raise exception '8b despacho creo producto';
  exception when insufficient_privilege then null; end;
  -- Since 20261119000100 reading config needs ver:config (policy "lectura", line 371), which the 'despacho' template
  -- includes: dispatch now reads its company config; profiles without ver:config (vendedor, chofer) still do not.
  if (select count(*) from public.config) <> 1 then raise exception '9 despacho no ve config'; end if;
  if exists(select from public.membresias where usuario_id<>'a0000000-0000-0000-0000-000000000002') then raise exception '10 despacho ve otros miembros'; end if;
  -- vendedor: edita clientes, no productos ni config
  perform pg_temp.como('a0000000-0000-0000-0000-000000000003');
  if exists(select from public.config) then raise exception '9b vendedor ve config'; end if;
  -- version 2: dispatch already edited this client above (8)
  if public.routero_aplicar(a,gen_random_uuid(),'clientes',nuevo,2,'{"telefono":"555"}')->>'estado'<>'aplicada' then raise exception '11 vendedor no edita cliente'; end if;
  begin perform public.routero_aplicar(a,gen_random_uuid(),'productos',gen_random_uuid(),0,'{"nombre":"P"}'); raise exception '12 vendedor creo producto';
  exception when insufficient_privilege then null; end;
  -- chofer: no puede volver a pendiente; no ve rutas de otros
  perform pg_temp.como('a0000000-0000-0000-0000-000000000004');
  begin perform public.routero_aplicar(a,gen_random_uuid(),'clientes',nuevo,3,'{"nombre":"X"}'); raise exception '12b chofer edito cliente';
  exception when insufficient_privilege then null; end;
  if exists(select from public.config) then raise exception '12c chofer ve config'; end if;
  begin perform public.routero_aplicar(a,gen_random_uuid(),'paradas',gen_random_uuid(),1,'{"estado":"pendiente"}'); raise exception '13 chofer a pendiente';
  exception when invalid_parameter_value then null; end;
  if exists(select from public.rutas) then raise exception '14 chofer ve rutas ajenas'; end if;
  -- B's user sees nothing of A
  perform pg_temp.como('a0000000-0000-0000-0000-000000000005');
  if exists(select from public.clientes where empresa_id=a) or exists(select from public.empresas where id=a) then raise exception '15 B ve A'; end if;
  -- no session
  perform pg_temp.como('');
  begin perform public.routero_aplicar(a,gen_random_uuid(),'clientes',nuevo,1,'{"nombre":"X"}'); raise exception '16 sin sesion';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.membresias set activa=false where usuario_id='a0000000-0000-0000-0000-000000000003';
set local role authenticated;
select pg_temp.como('a0000000-0000-0000-0000-000000000003');
do $$ begin
  begin perform public.routero_aplicar('b0000000-0000-0000-0000-00000000000a',gen_random_uuid(),'clientes',gen_random_uuid(),0,'{"nombre":"X"}'); raise exception '17 revocado escribe';
  exception when insufficient_privilege then null; end;
end $$;
select 'PRUEBAS CLAUDE OK' as resultado;
rollback;
