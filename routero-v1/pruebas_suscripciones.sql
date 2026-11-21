-- Disposable PostgreSQL only. Roll back all fixtures, including operator privileges.
begin;
insert into auth.users(id,email) values
 ('af000000-0000-0000-0000-000000000001','owner@subs.test'),
 ('af000000-0000-0000-0000-000000000002','operator@subs.test'),
 ('af000000-0000-0000-0000-000000000003','other@subs.test');
insert into public.empresas(id,nombre,creador_id) values
 ('ef000000-0000-0000-0000-000000000001','Subscriptions A','af000000-0000-0000-0000-000000000001'),
 ('ef000000-0000-0000-0000-000000000002','Subscriptions B','af000000-0000-0000-0000-000000000003');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('ef000000-0000-0000-0000-000000000001','af000000-0000-0000-0000-000000000001','dueno'),
 ('ef000000-0000-0000-0000-000000000002','af000000-0000-0000-0000-000000000003','dueno');
insert into routero_private.operadores(usuario_id) values('af000000-0000-0000-0000-000000000002');
create function pg_temp.check_(ok boolean, msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%',msg; end if; end $$;
create function pg_temp.falla(sql text,codigo text) returns void language plpgsql as $$
begin begin execute sql; raise exception 'NO FALLO: %',sql;
exception when others then if sqlstate<>codigo then raise exception 'Expected %, got %: %',codigo,sqlstate,sqlerrm; end if; end; end $$;
create function pg_temp.actor(u integer) returns void language sql as $$ select set_config('request.jwt.claim.sub','af000000-0000-0000-0000-'||lpad(u::text,12,'0'),true) $$;
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.check_(not public.routero_soy_operador(),'Owner is not the operator');
select pg_temp.falla('select public.routero_operador_empresas()','42501');
select pg_temp.falla('select public.routero_operador_planes()','42501');
select pg_temp.falla($q$select public.routero_mi_plan('ef000000-0000-0000-0000-000000000002')$q$,'42501');
select pg_temp.falla('select * from routero_private.suscripciones','42501');
select pg_temp.check_((public.routero_mi_plan('ef000000-0000-0000-0000-000000000001')->>'plan_id')='prueba','Backfill/default trial plan');
select pg_temp.actor(2);
select pg_temp.check_(public.routero_soy_operador(),'Explicit operator works');
select pg_temp.check_(jsonb_array_length(public.routero_operador_empresas('Subscriptions'))=2,'Operator lists companies');
select public.routero_operador_guardar_plan('{"id":"limited","nombre":"Limited test","alta_centavos":null,"mensual_centavos":3000,"moneda":"USD","usuarios":1,"dispositivos":1,"modulos":["cobros","fotos"],"gracia_dias":3,"contacto":"support","activo":true}',0);
select public.routero_operador_cambiar('ef000000-0000-0000-0000-000000000001',1,'0f000000-0000-0000-0000-000000000001','{"plan_id":"limited","estado":"suspendida"}','Test suspension');
-- Idempotency survives the original version becoming stale.
select public.routero_operador_cambiar('ef000000-0000-0000-0000-000000000001',1,'0f000000-0000-0000-0000-000000000001','{"plan_id":"limited","estado":"suspendida"}','Test suspension');
select pg_temp.check_(jsonb_array_length(public.routero_operador_historial('ef000000-0000-0000-0000-000000000001'))=1,'One audit event per operation');
select pg_temp.falla($q$select public.routero_operador_cambiar('ef000000-0000-0000-0000-000000000001',1,'0f000000-0000-0000-0000-000000000002','{"estado":"activa"}','Stale')$q$,'40001');
select public.routero_operador_pago('ef000000-0000-0000-0000-000000000001','0f000000-0000-0000-0000-000000000003',1234,'USD','2026-11-21T00:00:00Z','cash-test');
select public.routero_operador_pago('ef000000-0000-0000-0000-000000000001','0f000000-0000-0000-0000-000000000003',1234,'USD','2026-11-21T00:00:00Z','cash-test');
select pg_temp.falla($q$select public.routero_operador_pago('ef000000-0000-0000-0000-000000000001','0f000000-0000-0000-0000-000000000003',999,'USD','2026-11-21T00:00:00Z','cash-test')$q$,'22023');
select pg_temp.actor(1);
select pg_temp.check_((public.routero_acceso_plan('ef000000-0000-0000-0000-000000000001')->>'solo_lectura')::boolean,'Suspended immediately read-only');
select pg_temp.falla($q$select public.routero_guardar_personalizacion('ef000000-0000-0000-0000-000000000001','{}')$q$,'P0402');
select pg_temp.falla($q$select routero_private.exigir_alguno('ef000000-0000-0000-0000-000000000001',array['config:empresa','camiones:editar'])$q$,'P0402');
-- Existing read RPC and account deletion entry points remain accessible (without a retention policy deletion safely refuses).
select pg_temp.check_(jsonb_array_length(public.routero_mis_membresias())=1,'Read membership while suspended');
select pg_temp.falla($q$select public.routero_solicitar_borrado('cuenta','ELIMINAR MI CUENTA')$q$,'55000');
select pg_temp.actor(2);
select public.routero_operador_cambiar('ef000000-0000-0000-0000-000000000001',2,'0f000000-0000-0000-0000-000000000004',jsonb_build_object('estado','prueba','fin_prueba',now()-interval '1 day'),'Grace period test');
select pg_temp.actor(1);
select pg_temp.check_((public.routero_mi_plan('ef000000-0000-0000-0000-000000000001')->>'estado')='vencida','Expiry computed on server');
select pg_temp.check_(not (public.routero_mi_plan('ef000000-0000-0000-0000-000000000001')->>'solo_lectura')::boolean,'Grace period permits writes');
select set_config('request.jwt.claims','{"session_id":"df000000-0000-0000-0000-000000000001"}',true);
select public.routero_guardar_personalizacion('ef000000-0000-0000-0000-000000000001','{}');
select set_config('request.jwt.claims','{"session_id":"df000000-0000-0000-0000-000000000002"}',true);
select pg_temp.falla($q$select public.routero_guardar_personalizacion('ef000000-0000-0000-0000-000000000001','{}')$q$,'P0402');
select set_config('request.jwt.claims','{"session_id":"df000000-0000-0000-0000-000000000001"}',true);
select pg_temp.falla($q$select public.routero_guardar_personalizacion('ef000000-0000-0000-0000-000000000001','{"modulos":{"inventario":true}}')$q$,'P0402');
-- User limit is enforced by the trigger even inside a security-definer RPC.
reset role;
create function pg_temp.add_user() returns void language plpgsql security definer as $$ begin insert into public.membresias(empresa_id,usuario_id,rol) values('ef000000-0000-0000-0000-000000000001','af000000-0000-0000-0000-000000000003','vendedor'); end $$;
set local role authenticated;
select pg_temp.falla('select pg_temp.add_user()','P0402');
select pg_temp.actor(2);
select public.routero_operador_dispositivos('ef000000-0000-0000-0000-000000000001','df000000-0000-0000-0000-000000000001');
select pg_temp.actor(1);
select pg_temp.falla($q$select public.routero_guardar_personalizacion('ef000000-0000-0000-0000-000000000001','{}')$q$,'P0402');
select pg_temp.actor(2);
select public.routero_operador_cambiar('ef000000-0000-0000-0000-000000000001',3,'0f000000-0000-0000-0000-000000000005',jsonb_build_object('fin_prueba',now()-interval '4 days'),'Past grace');
select pg_temp.actor(1);
select pg_temp.check_((public.routero_acceso_plan('ef000000-0000-0000-0000-000000000001')->>'solo_lectura')::boolean,'Past grace is read-only');
select pg_temp.check_((select count(*) from public.empresas)=1,'RLS still isolates companies');
select pg_temp.actor(2);
select public.routero_operador_cambiar('ef000000-0000-0000-0000-000000000001',4,'0f000000-0000-0000-0000-000000000006','{"estado":"cancelada"}','Cancel');
select pg_temp.check_(jsonb_array_length(public.routero_operador_empresas('Subscriptions'))=2,'No deletion on cancellation/non-payment');
reset role;
select pg_temp.check_((select count(*) from routero_private.suscripcion_pagos)=1,'Manual payment idempotency');
select pg_temp.check_((select count(*) from routero_private.suscripciones)=2,'Both subscriptions retained');
select pg_temp.check_(not has_function_privilege('anon','public.routero_operador_empresas(text,integer)','execute'),'Anonymous RPC denied');
select pg_temp.check_(not has_table_privilege('authenticated','routero_private.operadores','select'),'Private operator list');
select pg_temp.check_((select count(*) from routero_private.plan_historial where plan_id='limited')=1,'Plan definitions are audited');
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.falla($q$select public.routero_panel('ef000000-0000-0000-0000-000000000001')$q$,'42501');
select pg_temp.actor(2);
select public.routero_operador_cambiar('ef000000-0000-0000-0000-000000000001',5,'0f000000-0000-0000-0000-000000000007','{"plan_id":"prueba"}','Reports plan');
reset role;
update routero_private.planes set modulos=array['reportes'] where id='prueba';
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.check_((public.routero_panel('ef000000-0000-0000-0000-000000000001')->'modulos'->>'cobros')='false','Server filters excluded collections module');
select pg_temp.check_(not (public.routero_panel('ef000000-0000-0000-0000-000000000001')->'resumen' ? 'saldo_centavos'),'Server omits excluded payment totals');
reset role;
delete from auth.users where id='af000000-0000-0000-0000-000000000002';
select pg_temp.check_(not exists(select 1 from routero_private.suscripcion_historial h where to_jsonb(h)::text like '%af000000-0000-0000-0000-000000000002%'),'Deleting operator Auth removes structured author identity from audit');
select pg_temp.check_(not exists(select 1 from routero_private.plan_historial h where to_jsonb(h)::text like '%af000000-0000-0000-0000-000000000002%'),'Plan audit has no leftover author copy');
-- Real deletion RPC + worker in this rolled-back disposable transaction, while subscription remains cancelled.
insert into routero_private.politica_borrado(unico,evidencia_dias,fundamento) values(true,0,'Disposable subscription test; no legal retention decision');
do $$ declare b jsonb; j jsonb; begin
 b:=public.routero_solicitar_borrado('empresa','ELIMINAR EMPRESA','ef000000-0000-0000-0000-000000000001');
 j:=public.routero_borrado_tomar((b->>'id')::uuid);
 perform public.routero_borrado_datos((j->>'id')::uuid,(j->>'lease')::uuid);
 perform public.routero_borrado_completar((j->>'id')::uuid,(j->>'lease')::uuid);
end $$;
select pg_temp.check_(not exists(select 1 from routero_private.suscripciones where empresa_id='ef000000-0000-0000-0000-000000000001'),'Deletion worker cascades subscription');
select pg_temp.check_(not exists(select 1 from routero_private.suscripcion_historial where empresa_id='ef000000-0000-0000-0000-000000000001'),'Deletion worker cascades subscription history');
select pg_temp.check_((select count(*) from routero_private.suscripcion_pagos)=0,'Deletion worker cascades manual payments');
select pg_temp.check_((select count(*) from routero_private.suscripcion_dispositivos)=0,'Deletion worker cascades device slots');
rollback;
