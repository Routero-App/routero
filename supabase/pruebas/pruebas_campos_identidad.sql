-- Regression tests for company-scoped custom-field values. Runs on a disposable database.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('a4000000-0000-0000-0000-000000000001','fields-a@example.test',now()),
 ('a4000000-0000-0000-0000-000000000002','fields-b@example.test',now());
insert into public.empresas(id,nombre,creador_id,personalizacion) values
 ('e4000000-0000-0000-0000-000000000001','Fields A','a4000000-0000-0000-0000-000000000001',
  '{"campos":{"clientes":[{"id":"ftext","etiqueta":"Text","tipo":"texto"},{"id":"fnum1","etiqueta":"Number","tipo":"numero"},{"id":"fbool","etiqueta":"Boolean","tipo":"sino"},{"id":"finact","etiqueta":"Inactive","tipo":"texto","activo":false},{"id":"fold1","etiqueta":"Old","tipo":"texto"},{"id":"ftype","etiqueta":"Type","tipo":"texto"},{"id":"freq1","etiqueta":"Required","tipo":"texto","requerido":true}],"productos":[{"id":"fprod","etiqueta":"Product","tipo":"numero"}]}}'),
 ('e4000000-0000-0000-0000-000000000002','Fields B','a4000000-0000-0000-0000-000000000002',
  '{"campos":{"clientes":[{"id":"fother","etiqueta":"Other company","tipo":"texto"}]}}');
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 ('e4000000-0000-0000-0000-000000000001','a4000000-0000-0000-0000-000000000001','dueno',true),
 ('e4000000-0000-0000-0000-000000000002','a4000000-0000-0000-0000-000000000002','dueno',true);
insert into public.clientes(empresa_id,id,datos) values
 ('e4000000-0000-0000-0000-000000000001','c4000000-0000-0000-0000-000000000001','{"nombre":"Legacy","campos":{"fold1":"keep","ftype":"old text","finact":"inactive"}}'),
 ('e4000000-0000-0000-0000-000000000001','c4000000-0000-0000-0000-000000000002','{"nombre":"Other row"}');
insert into public.productos(empresa_id,id,datos) values
 ('e4000000-0000-0000-0000-000000000001','b4000000-0000-0000-0000-000000000001','{"nombre":"Product"}');
-- Simulate an earlier definition being removed and another changing type.
update public.empresas set personalizacion = jsonb_set(personalizacion, '{campos,clientes}',
 '[{"id":"ftext","etiqueta":"Text","tipo":"texto"},{"id":"fnum1","etiqueta":"Number","tipo":"numero"},{"id":"fbool","etiqueta":"Boolean","tipo":"sino"},{"id":"finact","etiqueta":"Inactive","tipo":"texto","activo":false},{"id":"ftype","etiqueta":"Type","tipo":"numero"},{"id":"freq1","etiqueta":"Required","tipo":"texto","requerido":true}]')
 where id='e4000000-0000-0000-0000-000000000001';
-- A privileged row move must not carry grandfathered values into another identity or company.
do $$
begin
  begin
    update public.clientes set id='c4000000-0000-0000-0000-000000000099'
      where id='c4000000-0000-0000-0000-000000000001';
    raise exception 'A moved row carried historical fields to a new ID';
  exception when sqlstate '22023' then null;
  end;
  begin
    update public.clientes set empresa_id='e4000000-0000-0000-0000-000000000002'
      where id='c4000000-0000-0000-0000-000000000001';
    raise exception 'A moved row carried historical fields to another company';
  exception when sqlstate '22023' then null;
  end;
  if not exists (select 1 from public.clientes where id='c4000000-0000-0000-0000-000000000001'
    and empresa_id='e4000000-0000-0000-0000-000000000001' and datos #>> '{campos,fold1}'='keep') then
    raise exception 'A rejected row move changed the original';
  end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a4000000-0000-0000-0000-000000000001',true);
create function pg_temp.apply_fields(entity text, row_id uuid, patch jsonb, op integer) returns jsonb language plpgsql as $$
declare current_version integer;
begin
  execute format('select version from public.%I where empresa_id = $1 and id = $2',entity)
    into current_version using 'e4000000-0000-0000-0000-000000000001'::uuid,row_id;
  return public.routero_aplicar('e4000000-0000-0000-0000-000000000001',
    ('d4000000-0000-0000-0000-' || lpad(op::text,12,'0'))::uuid,entity,row_id,current_version,patch);
end $$;
create function pg_temp.expect_invalid(entity text, row_id uuid, patch jsonb, op integer) returns void language plpgsql as $$
begin
  begin
    perform pg_temp.apply_fields(entity,row_id,patch,op);
    raise exception 'Expected invalid custom field: %',patch;
  exception when sqlstate '22023' then null;
  end;
end $$;
do $$
declare
  c uuid := 'c4000000-0000-0000-0000-000000000001';
  other_c uuid := 'c4000000-0000-0000-0000-000000000002';
  p uuid := 'b4000000-0000-0000-0000-000000000001';
  r jsonb; old_data jsonb; old_version integer;
begin
  -- Real RPC: complete map with correct types, an inactive value and unchanged legacy baggage.
  r := pg_temp.apply_fields('clientes',c,'{"campos":{"ftext":"hello","fnum1":12.5,"fbool":false,"finact":"inactive","fold1":"keep","ftype":"old text"}}',1);
  if r->>'estado' <> 'aplicada' then raise exception 'Valid field map was not applied: %',r; end if;
  r := pg_temp.apply_fields('productos',p,'{"campos":{"fprod":3}}',2);
  if r->>'estado' <> 'aplicada' then raise exception 'Valid product field was not applied: %',r; end if;
  select datos,version into old_data,old_version from public.clientes where id=c;
  perform pg_temp.expect_invalid('clientes',c,'{"campos":{"funknown":"new"}}',3);
  perform pg_temp.expect_invalid('clientes',c,'{"campos":{"fother":"other company"}}',4);
  perform pg_temp.expect_invalid('clientes',c,'{"campos":{"fprod":3}}',5);
  perform pg_temp.expect_invalid('productos',p,'{"campos":{"ftext":"customer only"}}',6);
  perform pg_temp.expect_invalid('clientes',other_c,'{"campos":{"fold1":"keep"}}',7);
  perform pg_temp.expect_invalid('clientes',c,'{"campos":{"fold1":"changed"}}',8);
  perform pg_temp.expect_invalid('clientes',c,'{"campos":{"ftype":"changed text"}}',9);
  perform pg_temp.expect_invalid('clientes',c,'{"campos":{"ftext":4}}',10);
  perform pg_temp.expect_invalid('clientes',c,'{"campos":{"fnum1":"4"}}',11);
  perform pg_temp.expect_invalid('clientes',c,'{"campos":{"fbool":1}}',12);
  perform pg_temp.expect_invalid('productos',p,'{"campos":{"fprod":true}}',13);
  if exists(select 1 from public.clientes where id=c and (datos is distinct from old_data or version <> old_version)) then
    raise exception 'Rejected writes changed the customer';
  end if;
  -- Unrelated patches leave the entire stored map intact, including legacy values.
  r := pg_temp.apply_fields('clientes',c,'{"telefono":"215-555-0100"}',14);
  if r->>'estado' <> 'aplicada' or (select datos->'campos' from public.clientes where id=c) is distinct from old_data->'campos' then
    raise exception 'Unrelated patch did not preserve fields';
  end if;
  -- A submitted map replaces the old map; removing legacy keys and missing required is allowed.
  r := pg_temp.apply_fields('clientes',c,'{"campos":{"ftext":"updated","ftype":7}}',15);
  if r->>'estado' <> 'aplicada' or (select datos->'campos' from public.clientes where id=c) <> '{"ftext":"updated","ftype":7}'::jsonb then
    raise exception 'Replacement or legacy removal failed';
  end if;
  perform pg_temp.expect_invalid('clientes',c,'{"campos":{"fold1":"keep"}}',16);
  r := pg_temp.apply_fields('clientes',c,'{"campos":{}}',17);
  if r->>'estado' <> 'aplicada' then raise exception 'Empty map failed'; end if;
end $$;
-- Exercise the actual version-zero RPC path and the INSERT triggers.
create function pg_temp.create_customer(row_id uuid, patch jsonb, op integer) returns jsonb language sql as $$
  select public.routero_aplicar('e4000000-0000-0000-0000-000000000001',
    ('d4000000-0000-0000-0000-' || lpad(op::text,12,'0'))::uuid,'clientes',row_id,0,patch)
$$;
create function pg_temp.expect_create_invalid(row_id uuid, patch jsonb, op integer) returns void language plpgsql as $$
begin
  begin
    perform pg_temp.create_customer(row_id,patch,op);
    raise exception 'Expected create to reject invalid custom fields: %',patch;
  exception when sqlstate '22023' then null;
  end;
end $$;
create function pg_temp.count_operation(op integer) returns bigint language plpgsql as $$
declare n bigint;
begin
  reset role;
  select count(*) into n from routero_private.operaciones_aplicadas
   where empresa_id='e4000000-0000-0000-0000-000000000001'
     and op_id=('d4000000-0000-0000-0000-' || lpad(op::text,12,'0'))::uuid;
  set local role authenticated;
  return n;
end $$;
do $$
declare r jsonb;
begin
  r := pg_temp.create_customer('c4000000-0000-0000-0000-000000000021',
    '{"nombre":"New customer","campos":{"ftext":"valid","fnum1":2,"fbool":true}}',21);
  if r->>'estado' <> 'aplicada' or not exists (
    select 1 from public.clientes where id='c4000000-0000-0000-0000-000000000021' and datos #>> '{campos,ftext}'='valid'
  ) then raise exception 'Valid version-zero custom-field create failed'; end if;
  perform pg_temp.expect_create_invalid('c4000000-0000-0000-0000-000000000022',
    '{"nombre":"Unknown field","campos":{"funknown":"x"}}',22);
  perform pg_temp.expect_create_invalid('c4000000-0000-0000-0000-000000000023',
    '{"nombre":"Other company field","campos":{"fother":"x"}}',23);
  perform pg_temp.expect_create_invalid('c4000000-0000-0000-0000-000000000024',
    '{"nombre":"Wrong type","campos":{"fnum1":"2"}}',24);
  if exists (select 1 from public.clientes where id in
    ('c4000000-0000-0000-0000-000000000022','c4000000-0000-0000-0000-000000000023','c4000000-0000-0000-0000-000000000024'))
    or pg_temp.count_operation(22) <> 0 or pg_temp.count_operation(23) <> 0 or pg_temp.count_operation(24) <> 0 then
    raise exception 'Rejected create left a row or operation';
  end if;
  if has_function_privilege('anon','routero_private.validate_custom_field_record_values()','execute')
     or has_function_privilege('authenticated','routero_private.validate_custom_field_record_values()','execute') then
    raise exception 'Custom-field trigger helper is externally executable';
  end if;
end $$;
rollback;
