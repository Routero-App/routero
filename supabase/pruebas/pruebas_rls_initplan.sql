-- Policy evidencia_propia on public.legal_aceptaciones evaluates auth.uid() once per statement (migration 20261203000200, Supabase
-- advisor auth_rls_initplan) and still shows each user only their own rows. Everything is rolled back.
begin;
do $$
declare q text; p record;
begin
  select * into p from pg_policies where schemaname='public' and tablename='legal_aceptaciones' and policyname='evidencia_propia';
  if not found then raise exception 'policy evidencia_propia not found'; end if;
  q := p.qual;
  if q not like '%( SELECT auth.uid()%' then raise exception 'qual does not use a subselect: %', q; end if;
  -- remove every subselected call; any auth.uid() left over would be evaluated per row
  if replace(q, '( SELECT auth.uid() AS uid)', '') like '%auth.uid()%' then raise exception 'bare auth.uid() outside a subselect: %', q; end if;
  if p.cmd <> 'SELECT' or p.with_check is not null then raise exception 'unexpected cmd/with_check: % / %', p.cmd, p.with_check; end if;
end $$;

insert into auth.users(id,email) values('a9200000-0000-4000-8000-000000000001','initplan1@test.invalid'),
 ('a9200000-0000-4000-8000-000000000002','initplan2@test.invalid');
insert into public.empresas(id,nombre,creador_id) values
 ('e9200000-0000-4000-8000-000000000001','Initplan A','a9200000-0000-4000-8000-000000000001');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('e9200000-0000-4000-8000-000000000001','a9200000-0000-4000-8000-000000000001','dueno');
create function pg_temp.falla(q text,codigo text) returns void language plpgsql as $$
begin
 begin execute q;raise exception 'NO FALLO';
 exception when others then if sqlstate<>codigo then raise exception 'Esperado %, recibido %: %',codigo,sqlstate,sqlerrm;end if;end;
end $$;
-- Fictitious final legal texts, only for tests (same setup as pruebas_legal.sql).
insert into public.legal_documentos(id,tipo,version,contenido,sha256,borrador)
 select k||'-prueba-2',k,'prueba-2','Texto de prueba '||k,encode(sha256(convert_to('Texto de prueba '||k,'UTF8')),'hex'),false
 from unnest(array['terminos','privacidad','cookies','reembolsos']) k;
create function pg_temp.docs() returns jsonb language sql as $$
 select jsonb_object_agg(tipo,jsonb_build_object('id',id,'sha256',sha256)) from public.legal_documentos
 where id in ('terminos-prueba-2','privacidad-prueba-2','cookies-prueba-2','reembolsos-prueba-2')
$$;
update routero_private.legal_vigencia set habilitado=true,terminos_id='terminos-prueba-2',privacidad_id='privacidad-prueba-2',
 cookies_id='cookies-prueba-2',reembolsos_id='reembolsos-prueba-2';

set local role authenticated;
select set_config('request.jwt.claim.sub','a9200000-0000-4000-8000-000000000001',true);
select public.routero_legal_aceptar('f9200000-0000-4000-8000-000000000001','e9200000-0000-4000-8000-000000000001','login',pg_temp.docs(),true,true,'2000-01-01T00:00:00Z',auth.uid());
do $$begin
 if (select count(*) from public.legal_aceptaciones)<>1 then raise exception 'owner does not see exactly their own row';end if;
 if exists(select 1 from public.legal_aceptaciones where usuario_id is distinct from auth.uid()) then raise exception 'row of another user visible';end if;
end $$;
select set_config('request.jwt.claim.sub','a9200000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.legal_aceptaciones) then raise exception 'another user reads acceptance evidence';end if;
end $$;
select set_config('request.jwt.claim.sub','',true);
do $$begin
 if exists(select 1 from public.legal_aceptaciones) then raise exception 'no session reads acceptance evidence';end if;
end $$;
set local role anon;
select pg_temp.falla($q$select count(*) from public.legal_aceptaciones$q$,'42501');
reset role;
rollback;
