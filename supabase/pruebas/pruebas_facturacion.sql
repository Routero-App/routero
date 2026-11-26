-- Disposable fixtures; all changes roll back.
begin;
insert into auth.users(id,email) values
 ('ab000000-0000-0000-0000-000000000001','owner@billing.test'),
 ('ab000000-0000-0000-0000-000000000002','seller@billing.test'),
 ('ab000000-0000-0000-0000-000000000003','operator@billing.test');
insert into public.empresas(id,nombre,creador_id) values
 ('eb000000-0000-0000-0000-000000000001','Billing A','ab000000-0000-0000-0000-000000000001'),
 ('eb000000-0000-0000-0000-000000000002','Billing B',null);
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('eb000000-0000-0000-0000-000000000001','ab000000-0000-0000-0000-000000000001','dueno'),
 ('eb000000-0000-0000-0000-000000000001','ab000000-0000-0000-0000-000000000002','vendedor');
insert into routero_private.operadores(usuario_id) values('ab000000-0000-0000-0000-000000000003');
create function pg_temp.check_(ok boolean,msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%',msg; end if; end $$;
create function pg_temp.fail(sql text,code text) returns void language plpgsql as $$ begin begin execute sql; raise exception 'Expected failure'; exception when others then if sqlstate<>code then raise exception 'Expected %, got %: %',code,sqlstate,sqlerrm; end if; end; end $$;
create function pg_temp.actor(n integer) returns void language sql as $$ select set_config('request.jwt.claim.sub','ab000000-0000-0000-0000-'||lpad(n::text,12,'0'),true) $$;
insert into routero_private.planes(id,nombre,mensual_centavos,alta_centavos,modulos) values('negotiated','Private rate',1234,0,'{}');
create temp table before_billing as select to_jsonb(s) datos from routero_private.suscripciones s where empresa_id='eb000000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.actor(2);
select pg_temp.fail($q$select public.routero_catalogo_planes('eb000000-0000-0000-0000-000000000001')$q$,'42501');
select pg_temp.actor(1);
select pg_temp.fail($q$select public.routero_catalogo_planes('eb000000-0000-0000-0000-000000000002')$q$,'42501');
select pg_temp.check_(jsonb_array_length(public.routero_catalogo_planes('eb000000-0000-0000-0000-000000000001')->'planes')=3,'Three published paid plans');
select pg_temp.check_((public.routero_catalogo_planes('eb000000-0000-0000-0000-000000000001')->>'pagos_habilitados')='false','Payments stay disabled');
select pg_temp.check_(not exists(select 1 from jsonb_array_elements(public.routero_catalogo_planes('eb000000-0000-0000-0000-000000000001')->'planes')p where p->>'id' in ('prueba','negotiated','basico','pro')),'Private, trial and retired plans stay hidden');
select pg_temp.fail('select * from routero_private.planes','42501');
select pg_temp.fail($q$select public.routero_operador_guardar_plan('{"id":"esencial","visible_en_web":false}',1)$q$,'42501');
select pg_temp.actor(3);
select public.routero_operador_guardar_plan((select jsonb_set(p-'version'-'visible_en_web'-'asistencia_centavos','{mensual_centavos}','4100') from jsonb_array_elements(public.routero_operador_planes())p where p->>'id'='esencial'),
 (select (p->>'version')::integer from jsonb_array_elements(public.routero_operador_planes())p where p->>'id'='esencial'));
select pg_temp.actor(1);
select pg_temp.check_(exists(select 1 from jsonb_array_elements(public.routero_catalogo_planes('eb000000-0000-0000-0000-000000000001')->'planes')p where p->>'id'='esencial' and p->>'mensual_centavos'='4100' and p->>'asistencia_centavos'='9900'),'Edited price and legacy setup preservation');
select pg_temp.actor(3);
select public.routero_operador_guardar_plan((select jsonb_set(p-'version','{visible_en_web}','false') from jsonb_array_elements(public.routero_operador_planes())p where p->>'id'='esencial'),
 (select (p->>'version')::integer from jsonb_array_elements(public.routero_operador_planes())p where p->>'id'='esencial'));
select pg_temp.actor(1);
select pg_temp.check_(jsonb_array_length(public.routero_catalogo_planes('eb000000-0000-0000-0000-000000000001')->'planes')=2,'Operator can hide a plan');
reset role;
select pg_temp.check_((select to_jsonb(s) from routero_private.suscripciones s where empresa_id='eb000000-0000-0000-0000-000000000001')=(select datos from before_billing),'Preview does not change subscription');
select pg_temp.check_((select count(*) from routero_private.suscripcion_pagos where empresa_id='eb000000-0000-0000-0000-000000000001')=0,'Preview creates no payment');
select pg_temp.check_((select count(*) from routero_private.plan_historial where plan_id='esencial' and actor='ab000000-0000-0000-0000-000000000003')=2,'Operator edits audited');
select pg_temp.check_(not has_function_privilege('anon','public.routero_catalogo_planes(uuid)','execute'),'Anonymous access denied');
rollback;
