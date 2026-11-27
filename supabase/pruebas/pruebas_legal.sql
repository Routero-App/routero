-- Restored for the complete schema. The client timestamp is compared with an explicit UTC literal: the bare '2000-01-01' it used
-- before was read in the session time zone, so the "evidence is traceable" check failed whenever PGTZ was not UTC.
begin;
insert into auth.users(id,email) values('a9100000-0000-4000-8000-000000000001','legal1@test.invalid'),
 ('a9100000-0000-4000-8000-000000000002','legal2@test.invalid');
insert into public.empresas(id,nombre,creador_id) values
 ('e9100000-0000-4000-8000-000000000001','Legal A','a9100000-0000-4000-8000-000000000001'),
 ('e9100000-0000-4000-8000-000000000002','Legal B','a9100000-0000-4000-8000-000000000002');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('e9100000-0000-4000-8000-000000000001','a9100000-0000-4000-8000-000000000001','dueno'),
 ('e9100000-0000-4000-8000-000000000002','a9100000-0000-4000-8000-000000000002','dueno');
create function pg_temp.falla(q text,codigo text) returns void language plpgsql as $$
begin
 begin execute q;raise exception 'NO FALLO';
 exception when others then if sqlstate<>codigo then raise exception 'Esperado %, recibido %: %',codigo,sqlstate,sqlerrm;end if;end;
end $$;
-- No es posible activar los documentos incompletos entregados.
select pg_temp.falla($q$update routero_private.legal_vigencia set habilitado=true,
 terminos_id='terminos-2026-11-19-borrador-1',privacidad_id='privacidad-2026-11-19-borrador-1',
 cookies_id='cookies-2026-11-19-borrador-1',reembolsos_id='reembolsos-2026-11-19-borrador-1'$q$,'22023');
-- Versiones finales FICTICIAS, solo para pruebas, todo se revierte.
insert into public.legal_documentos(id,tipo,version,contenido,sha256,borrador)
 select k||'-prueba-1',k,'prueba-1','Texto de prueba '||k,encode(sha256(convert_to('Texto de prueba '||k,'UTF8')),'hex'),false
 from unnest(array['terminos','privacidad','cookies','reembolsos']) k;
select pg_temp.falla($q$update public.legal_documentos set contenido='otro' where id='terminos-prueba-1'$q$,'42501');
create function pg_temp.docs() returns jsonb language sql as $$
 select jsonb_object_agg(tipo,jsonb_build_object('id',id,'sha256',sha256)) from public.legal_documentos
 where id in ('terminos-prueba-1','privacidad-prueba-1','cookies-prueba-1','reembolsos-prueba-1')
$$;
create function pg_temp.aceptar(e uuid,em uuid,c text,d jsonb,t boolean,p boolean,f timestamptz default null) returns jsonb
language sql as $$ select public.routero_legal_aceptar(e,em,c,d,t,p,f,auth.uid()) $$;
update routero_private.legal_vigencia set habilitado=true,terminos_id='terminos-prueba-1',privacidad_id='privacidad-prueba-1',
 cookies_id='cookies-prueba-1',reembolsos_id='reembolsos-prueba-1';
select pg_temp.falla($q$insert into auth.users(id,email) values('a9100000-0000-4000-8000-000000000003','sin-decisiones@test.invalid')$q$,'22023');
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('a9100000-0000-4000-8000-000000000003','sin-confirmar@test.invalid',null,
 jsonb_build_object('routero_legal',jsonb_build_object('terminos',true,'privacidad',true,'documentos',pg_temp.docs())));
do $$begin
 if not exists(select 1 from public.legal_aceptaciones where usuario_id='a9100000-0000-4000-8000-000000000003'
   and not correo_confirmado and origen='alta_auth') then raise exception 'se atribuyó identidad verificada al alta';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a9100000-0000-4000-8000-000000000001',true);
select pg_temp.falla($q$select public.routero_crear_empresa('Sin aceptar')$q$,'42501');
select pg_temp.falla($q$select routero_private.crear_empresa('Bypass')$q$,'42501');
select pg_temp.falla($q$select pg_temp.aceptar(gen_random_uuid(),null,'login',pg_temp.docs(),true,false)$q$,'22023');
select pg_temp.falla($q$select pg_temp.aceptar(gen_random_uuid(),'e9100000-0000-4000-8000-000000000002','login',pg_temp.docs(),true,true)$q$,'42501');
select pg_temp.falla($q$select pg_temp.aceptar(gen_random_uuid(),null,'login',jsonb_set(pg_temp.docs(),'{terminos,sha256}','"mala"'),true,true)$q$,'22023');
select pg_temp.falla($q$select public.routero_legal_aceptar(gen_random_uuid(),null,'login',pg_temp.docs(),true,true,null,'a9100000-0000-4000-8000-000000000002')$q$,'PT401');
select pg_temp.aceptar('f9100000-0000-4000-8000-000000000001','e9100000-0000-4000-8000-000000000001','login',pg_temp.docs(),true,true,'2000-01-01T00:00:00Z');
select pg_temp.aceptar('f9100000-0000-4000-8000-000000000001','e9100000-0000-4000-8000-000000000001','login',pg_temp.docs(),true,true,'2000-01-01T00:00:00Z');
do $$begin
 if (select count(*) from public.legal_aceptaciones)<>1 then raise exception 'idempotencia/RLS';end if;
 if not exists(select 1 from public.legal_aceptaciones where fecha_servidor>='2026-01-01' and ocurrida_cliente='2000-01-01T00:00:00Z'
  and usuario_id=auth.uid() and correo_confirmado and metodo='dos_casillas_separadas_v1') then raise exception 'evidencia sin trazabilidad';end if;
 if (public.routero_legal_estado()->>'vigente')::boolean is distinct from true then raise exception 'aceptacion vigente no reconocida';end if;
 if jsonb_array_length(public.routero_legal_evidencias()->'eventos')<>1 then raise exception 'exportacion';end if;
end $$;
select pg_temp.falla($q$update public.legal_aceptaciones set fecha_servidor='2000-01-01'$q$,'42501');
select pg_temp.falla($q$delete from public.legal_aceptaciones$q$,'42501');
select pg_temp.falla($q$select pg_temp.aceptar('f9100000-0000-4000-8000-000000000001',null,'registro',pg_temp.docs(),true,true)$q$,'22023');
select set_config('request.jwt.claim.sub','a9100000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.legal_aceptaciones) then raise exception 'lee aceptacion de otra persona';end if;
 if jsonb_array_length(public.routero_legal_evidencias()->'eventos')<>0 then raise exception 'exporta evidencia ajena';end if;
end $$;
select pg_temp.falla($q$select public.routero_legal_evidencias('e9100000-0000-4000-8000-000000000001')$q$,'42501');
set local role anon;
select pg_temp.falla($q$select public.routero_legal_aceptar(gen_random_uuid(),null,'login','{}',true,true)$q$,'42501');
reset role;
rollback;
