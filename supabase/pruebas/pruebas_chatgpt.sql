begin;
insert into auth.users(id) values
 ('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000003'),('10000000-0000-0000-0000-000000000004');
insert into public.empresas(id,nombre) values
 ('20000000-0000-0000-0000-000000000001','A'),('20000000-0000-0000-0000-000000000002','B');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','dueno'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','dueno'),
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003','chofer'),
 -- second owner: the last-manager guard (since 20261116000200) refuses to deactivate the only owner of a company
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','dueno');
insert into public.clientes(empresa_id,id) values
 ('20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001'),
 ('20000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002');
do $$ begin
  begin
    insert into public.ventas(empresa_id,id,cliente_id) values
      ('20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002');
    raise exception 'FK acepto cliente externo';
  exception when foreign_key_violation then null; end;
end $$;
insert into public.ventas(empresa_id,id,cliente_id) values
 ('20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001');
insert into public.ventas(empresa_id,id,cliente_id) values
 ('20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001');
insert into public.camiones(empresa_id,id) values
 ('20000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001');
insert into public.rutas(empresa_id,id,camion_id,chofer_id,fecha) values
 ('20000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003',current_date),
 ('20000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',current_date);
insert into public.paradas(empresa_id,id,ruta_id,venta_id,orden) values
 ('20000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',1),
 ('20000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000002','60000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002',1);

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
do $$
declare
  a uuid := '20000000-0000-0000-0000-000000000001';
  b uuid := '20000000-0000-0000-0000-000000000002';
  ca uuid := '30000000-0000-0000-0000-000000000001';
  op uuid := gen_random_uuid();
  x jsonb;
  rev0 bigint;
begin
  if (select count(*) from public.clientes) <> 1
    or exists(select 1 from public.clientes where empresa_id=b)
    or exists(select 1 from public.routero_senal where empresa_id=b)
    or exists(select 1 from public.membresias where empresa_id=b) then
    raise exception 'fuga entre empresas';
  end if;
  begin
    perform public.routero_aplicar(b,op,'clientes',ca,1,'{"nombre":"Intruso"}');
    raise exception 'RPC externa permitida';
  exception when insufficient_privilege then null; end;
  begin
    update public.clientes set datos='{}';
    raise exception 'escritura directa permitida';
  exception when insufficient_privilege then null; end;
  -- Since 20261118000100 every row change takes the next company revision through a trigger, so the signal is no
  -- longer the constant 2 after the first change: it must move by exactly one and match the revision in the answer.
  rev0 := (select revision from public.routero_senal where empresa_id=a);
  x := public.routero_aplicar(a,op,'clientes',ca,1,'{"nombre":"Prueba"}');
  if x->>'estado' <> 'aplicada' or x->>'version' <> '2'
    or public.routero_aplicar(a,op,'clientes',ca,1,'{"nombre":"Prueba"}') <> x
    or (select revision from public.routero_senal where empresa_id=a) <> rev0 + 1
    or (x->>'revision')::bigint <> rev0 + 1 then
    raise exception 'version o reintento incorrecto';
  end if;
  if public.routero_aplicar(a,gen_random_uuid(),'clientes',ca,1,'{"nombre":"Viejo"}')->>'estado'
     <> 'conflicto_o_inaccesible' then raise exception 'fallo prueba conflicto'; end if;
  begin
    perform public.routero_aplicar(a,op,'clientes',ca,1,'{"nombre":"Distinto"}');
    raise exception 'ID duplicado aceptado';
  exception when invalid_parameter_value then null; end;
end $$;

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
do $$
declare a uuid := '20000000-0000-0000-0000-000000000001';
begin
  -- Since 20261118000200 a driver also reads the sale and the client of the stops of HIS routes (nothing else), and since
  -- 20261119000100 any active member reads the company signal row (the app listens to it over Realtime): the old
  -- "sees no clients, no sales, no signal" becomes "sees exactly his own stop, its sale and its client, and the signal".
  if (select count(*) from public.paradas) <> 1
    or (select count(*) from public.clientes) <> 1
    or not exists(select from public.clientes where id='30000000-0000-0000-0000-000000000001')
    or (select count(*) from public.ventas) <> 1
    or not exists(select from public.ventas where id='40000000-0000-0000-0000-000000000001')
    or (select count(*) from public.routero_senal) <> 1
    or exists(select from public.routero_senal where empresa_id<>a) then raise exception 'chofer ve datos de mas'; end if;
  if public.routero_aplicar(a,gen_random_uuid(),'paradas',
    '70000000-0000-0000-0000-000000000002',1,'{"estado":"entregada"}')->>'estado'
    <> 'conflicto_o_inaccesible' then raise exception 'chofer modifico parada ajena'; end if;
  if public.routero_aplicar(a,gen_random_uuid(),'paradas',
    '70000000-0000-0000-0000-000000000001',1,'{"estado":"entregada"}')->>'estado'
    <> 'aplicada' then raise exception 'chofer no pudo confirmar entrega propia'; end if;
end $$;

reset role;
update public.membresias set activa=false where usuario_id='10000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
do $$ begin
  if exists(select from public.clientes) or exists(select from public.routero_senal)
    then raise exception 'revocacion ineficaz'; end if;
end $$;
set local role anon;
do $$ begin
  begin
    perform * from public.clientes;
    raise exception 'lectura anonima permitida';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  if (select count(*) from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='routero_senal') <> 1 then
    raise exception 'tabla de avisos ausente de la publicacion';
  end if;
end $$;
select 'PRUEBAS CHATGPT OK' as resultado;
rollback;
