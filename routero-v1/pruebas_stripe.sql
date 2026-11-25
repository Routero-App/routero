-- Cobro con Stripe (20261125000100 precios + fundadores, 20261125000200 Stripe). Todo se deshace al final.
begin;
create function pg_temp.check_(ok boolean,msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%',msg; end if; end $$;
create function pg_temp.fail(sql text,code text) returns void language plpgsql as $$ begin begin execute sql; raise exception 'Expected failure'; exception when others then if sqlstate<>code then raise exception 'Expected %, got %: %',code,sqlstate,sqlerrm; end if; end; end $$;
create function pg_temp.actor(n integer) returns void language sql as $$ select set_config('request.jwt.claim.sub','ac000000-0000-0000-0000-'||lpad(n::text,12,'0'),true) $$;
create function pg_temp.plan(i text) returns jsonb language sql as $$ select p from jsonb_array_elements(public.routero_operador_planes()) p where p->>'id'=i $$;
create function pg_temp.cat() returns jsonb language sql as $$ select public.routero_catalogo_planes('ec000000-0000-0000-0000-000000000001') $$;
create function pg_temp.sus() returns routero_private.suscripciones language sql security definer as $$ select * from routero_private.suscripciones where empresa_id='ec000000-0000-0000-0000-000000000001' $$;
create function pg_temp.ro() returns boolean language sql security definer as $$ select (routero_private.estado_suscripcion('ec000000-0000-0000-0000-000000000001')->>'solo_lectura')::boolean $$;

insert into auth.users(id,email) values
 ('ac000000-0000-0000-0000-000000000001','owner@stripe.test'),
 ('ac000000-0000-0000-0000-000000000002','seller@stripe.test'),
 ('ac000000-0000-0000-0000-000000000003','operator@stripe.test');
insert into auth.users(id,email) select ('ac000000-0000-0000-0000-0000000001'||lpad(i::text,2,'0'))::uuid, 'p'||i||'@stripe.test' from generate_series(1,6) i;
insert into public.empresas(id,nombre,creador_id) values
 ('ec000000-0000-0000-0000-000000000001','Stripe A','ac000000-0000-0000-0000-000000000001'),
 ('ec000000-0000-0000-0000-000000000002','Stripe B',null);
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('ec000000-0000-0000-0000-000000000001','ac000000-0000-0000-0000-000000000001','dueno'),
 ('ec000000-0000-0000-0000-000000000001','ac000000-0000-0000-0000-000000000002','vendedor');
insert into routero_private.operadores(usuario_id) values('ac000000-0000-0000-0000-000000000003');

-- Precios nuevos, anual = 10 meses, fundadores ocultos con los precios anteriores
select pg_temp.check_((select array_agg(mensual_centavos||'/'||anual_centavos||'/'||persona_extra_centavos order by mensual_centavos)
 from routero_private.planes where id in ('esencial','distribucion','business'))=array['4900/49000/1500','9900/99000/1500','17900/179000/1500'],'New prices');
select pg_temp.check_((select array_agg(id||':'||mensual_centavos||':'||persona_extra_centavos||':'||visible_en_web order by mensual_centavos)
 from routero_private.planes where id like '%-fundador')=array['esencial-fundador:3900:1000:false','distribucion-fundador:6900:1000:false','business-fundador:11900:1000:false'],'Founding plans keep old prices and stay hidden');
select pg_temp.check_((select usuarios from routero_private.planes where id='distribucion-fundador')=7,'Founding plan keeps the team size');
select pg_temp.check_(not routero_private.pagos_habilitados(),'Payments start disabled');

set local role authenticated;
-- Apagado: el catálogo lo dice y no se puede crear checkout
select pg_temp.actor(1);
select pg_temp.check_((pg_temp.cat()->>'pagos_habilitados')='false' and jsonb_array_length(pg_temp.cat()->'planes')=3,'Catalog: 3 public plans, payments off');
select pg_temp.check_(not exists(select 1 from jsonb_array_elements(pg_temp.cat()->'planes') p where (p->>'en_linea')::boolean),'Nothing payable online while off');
select pg_temp.check_(exists(select 1 from jsonb_array_elements(pg_temp.cat()->'planes') p where p->>'id'='distribucion' and p->>'anual_centavos'='99000' and p->>'persona_extra_centavos'='1500'),'Catalog shows yearly and extra person');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'55000');
-- Solo el operador enciende el cobro
select pg_temp.fail('select public.routero_operador_pagos(true)','42501');
select pg_temp.fail('select * from routero_private.stripe_eventos','42501');
select pg_temp.fail('select * from routero_private.pagos','42501');
select pg_temp.actor(3);
select pg_temp.check_((public.routero_operador_pagos(true)->>'habilitado')='true','Operator enables payments');
select pg_temp.fail($q$select public.routero_operador_guardar_plan(jsonb_set(pg_temp.plan('distribucion')-'version','{stripe_mensual}','"not-a-price"'),(pg_temp.plan('distribucion')->>'version')::integer)$q$,'23514');
select public.routero_operador_guardar_plan(pg_temp.plan('distribucion')-'version'||'{"stripe_mensual":"price_distM","stripe_anual":"price_distY","stripe_extra_mensual":"price_extraM"}',(pg_temp.plan('distribucion')->>'version')::integer);
select public.routero_operador_guardar_plan(pg_temp.plan('distribucion-fundador')-'version'||'{"stripe_mensual":"price_fundM"}',(pg_temp.plan('distribucion-fundador')->>'version')::integer);
select pg_temp.check_(pg_temp.plan('distribucion')->>'stripe_anual'='price_distY','Operator saves Stripe price ids');
-- Guardar sin los campos nuevos los conserva (clientes viejos del panel)
select public.routero_operador_guardar_plan(pg_temp.plan('distribucion')-'version'-'stripe_mensual'-'stripe_anual'-'anual_centavos',(pg_temp.plan('distribucion')->>'version')::integer);
select pg_temp.check_(pg_temp.plan('distribucion')->>'stripe_mensual'='price_distM' and pg_temp.plan('distribucion')->>'anual_centavos'='99000','Omitted fields are preserved');

-- Checkout: permiso, consentimiento, ciclo, plan y precios
select pg_temp.actor(2);
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'42501');
select pg_temp.actor(1);
select pg_temp.check_((pg_temp.cat()->>'pagos_habilitados')='true','Catalog says payments are on');
select pg_temp.check_(exists(select 1 from jsonb_array_elements(pg_temp.cat()->'planes') p where p->>'id'='distribucion' and (p->>'en_linea')::boolean and (p->>'en_linea_anual')::boolean),'Distribution payable online, monthly and yearly');
select pg_temp.check_(exists(select 1 from jsonb_array_elements(pg_temp.cat()->'planes') p where p->>'id'='esencial' and not (p->>'en_linea')::boolean),'Essential has no Stripe price yet');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000002','distribucion','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'42501');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','mensual',false,'{"terminos":true,"privacidad":true}')$q$,'22023');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','semanal',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'22023');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','esencial','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'22023');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion-fundador','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'22023');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','prueba','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'22023');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','mensual',true,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'22023');
select pg_temp.check_((select d->>'precio'='price_distM' and d->>'extras'='0' and d->>'precio_extra' is null and d->>'correo'='owner@stripe.test' and d->>'plan_id'='distribucion'
 from public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}') d),'Monthly checkout data');
select pg_temp.check_((public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','anual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')->>'precio')='price_distY','Yearly price');

-- Personas adicionales: 8 activas en un plan de 7 = 1 adicional, con su precio
reset role;
insert into public.membresias(empresa_id,usuario_id,rol) select 'ec000000-0000-0000-0000-000000000001',('ac000000-0000-0000-0000-0000000001'||lpad(i::text,2,'0'))::uuid,'vendedor' from generate_series(1,6) i;
set local role authenticated; select pg_temp.actor(1);
select pg_temp.check_((select d->>'extras'='1' and d->>'precio_extra'='price_extraM'
 from public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}') d),'One extra person billed');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','anual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'22023');
reset role;
update public.membresias set activa=false where empresa_id='ec000000-0000-0000-0000-000000000001' and usuario_id::text like 'ac000000-0000-0000-0000-0000000001%';

-- Fundador: el operador lo asigna; la empresa lo ve como plan propio y puede pagarlo
select public.routero_operador_cambiar('ec000000-0000-0000-0000-000000000001',(pg_temp.sus()).version,'5e000000-0000-0000-0000-000000000001','{"plan_id":"distribucion-fundador"}','Founding customer')
 from (select pg_temp.actor(3)) x;
set local role authenticated; select pg_temp.actor(1);
select pg_temp.check_(exists(select 1 from jsonb_array_elements(pg_temp.cat()->'planes') p where p->>'id'='distribucion-fundador' and (p->>'propio')::boolean and p->>'mensual_centavos'='6900'),'Own founding plan in catalog');
select pg_temp.check_(jsonb_array_length(pg_temp.cat()->'planes')=4,'Public plans plus the own plan');
select pg_temp.check_((public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion-fundador','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')->>'precio')='price_fundM','Founding price checkout');
select pg_temp.fail($q$select public.routero_portal_datos('ec000000-0000-0000-0000-000000000001')$q$,'55000');
select pg_temp.fail($q$select public.routero_stripe_evento('{"id":"evt_x","tipo":"invoice.paid"}')$q$,'42501');

-- Webhook (service role)
reset role; set local role service_role;
select pg_temp.fail($q$select public.routero_stripe_evento('{"id":"nope","tipo":"invoice.paid"}')$q$,'22023');
select pg_temp.fail($q$select public.routero_stripe_evento('{"id":"evt_1","tipo":"invoice.paid","cliente":"x"}')$q$,'22023');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_c1","tipo":"checkout.session.completed","empresa_id":"ec000000-0000-0000-0000-000000000001","cliente":"cus_A","suscripcion":"sub_A","ciclo":"mensual","plan_id":"distribucion-fundador"}')->>'accion')='stripe_checkout','Checkout completed');
select pg_temp.check_((pg_temp.sus()).stripe_cliente='cus_A' and (pg_temp.sus()).stripe_suscripcion='sub_A' and (pg_temp.sus()).estado='prueba','Checkout stores ids, does not activate');
select pg_temp.check_((public.routero_stripe_evento(jsonb_build_object('id','evt_p1','tipo','invoice.paid','cliente','cus_A','suscripcion','sub_A','plan_id','distribucion-fundador',
 'ciclo','mensual','periodo_fin',extract(epoch from now()+interval '30 days')::bigint,'monto_centavos',6900,'moneda','usd','factura','in_1'))->>'accion')='stripe_payment','Invoice paid');
select pg_temp.check_((pg_temp.sus()).estado='activa' and (pg_temp.sus()).plan_id='distribucion-fundador' and (pg_temp.sus()).proximo_cobro>now()+interval '29 days','Active until the paid period ends');
select pg_temp.check_((public.routero_stripe_evento(jsonb_build_object('id','evt_p1','tipo','invoice.paid','suscripcion','sub_A','plan_id','distribucion-fundador','periodo_fin',1,'monto_centavos',6900,'moneda','USD','factura','in_1'))->>'duplicado')='true','Repeated event ignored');
select public.routero_stripe_evento(jsonb_build_object('id','evt_p1b','tipo','invoice.paid','suscripcion','sub_A','plan_id','distribucion-fundador','periodo_fin',extract(epoch from now()+interval '30 days')::bigint,'monto_centavos',6900,'moneda','USD','factura','in_1'));
select pg_temp.check_(not pg_temp.ro(),'Writable while paid');
-- Otro cliente de Stripe no toca esta empresa; evento sin empresa se anota y se ignora
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_o1","tipo":"customer.subscription.deleted","empresa_id":"ec000000-0000-0000-0000-000000000001","cliente":"cus_OTHER","suscripcion":"sub_A"}')->>'accion')='cliente_distinto','Foreign customer ignored');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_n1","tipo":"invoice.paid","suscripcion":"sub_NOPE"}')->>'accion')='sin_empresa','Unknown subscription noted');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_n2","tipo":"customer.subscription.deleted","cliente":"cus_A","suscripcion":"sub_OLD"}')->>'accion')='otra_suscripcion','Old subscription ignored');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_i1","tipo":"charge.refunded","cliente":"cus_A"}')->>'accion')='ignorado','Other event types ignored');
select pg_temp.check_((pg_temp.sus()).estado='activa','Still active');
-- Ya suscrita: no se crea otro checkout; el portal sí
reset role; set local role authenticated; select pg_temp.actor(1);
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'55000');
select pg_temp.check_((public.routero_portal_datos('ec000000-0000-0000-0000-000000000001')->>'cliente')='cus_A','Portal customer');
select pg_temp.check_((pg_temp.cat()->>'facturacion')='true','Catalog knows billing exists');
select pg_temp.actor(2);
select pg_temp.fail($q$select public.routero_portal_datos('ec000000-0000-0000-0000-000000000001')$q$,'42501');
-- Cancelación al final del periodo: solo lectura, datos intactos
reset role; set local role service_role;
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_d1","tipo":"customer.subscription.deleted","cliente":"cus_A","suscripcion":"sub_A"}')->>'accion')='stripe_subscription_ended','Subscription ended');
select pg_temp.check_((pg_temp.sus()).estado='cancelada' and pg_temp.ro(),'Cancelled is read-only');
reset role;
select pg_temp.check_((select count(*) from routero_private.stripe_eventos)=8,'Every event recorded once');
select pg_temp.check_((select count(*) from routero_private.suscripcion_pagos where empresa_id='ec000000-0000-0000-0000-000000000001' and referencia='Stripe in_1' and monto_centavos=6900 and moneda='USD')=1,'Payment recorded once');
select pg_temp.check_(exists(select 1 from routero_private.suscripcion_historial where empresa_id='ec000000-0000-0000-0000-000000000001' and accion='stripe_payment' and actor is null),'Audit history');
rollback;
