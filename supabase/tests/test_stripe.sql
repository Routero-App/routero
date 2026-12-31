-- Stripe billing (20261125000100 prices + founders, 20261125000200 Stripe). Everything is undone at the end.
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

-- New prices, annual = 10 months, hidden founders with the earlier prices
select pg_temp.check_((select array_agg(mensual_centavos||'/'||anual_centavos||'/'||persona_extra_centavos order by mensual_centavos)
 from routero_private.planes where id in ('esencial','distribucion','business'))=array['4900/49000/1500','9900/99000/1500','17900/179000/1500'],'New prices');
select pg_temp.check_((select array_agg(id||':'||mensual_centavos||':'||persona_extra_centavos||':'||visible_en_web order by mensual_centavos)
 from routero_private.planes where id like '%-fundador')=array['esencial-fundador:3900:1000:false','distribucion-fundador:6900:1000:false','business-fundador:11900:1000:false'],'Founding plans keep old prices and stay hidden');
select pg_temp.check_((select usuarios from routero_private.planes where id='distribucion-fundador')=7,'Founding plan keeps the team size');
select pg_temp.check_(not routero_private.pagos_habilitados(),'Payments start disabled');

set local role authenticated;
-- Off: the catalog says so and a checkout can't be created
select pg_temp.actor(1);
select pg_temp.check_((pg_temp.cat()->>'pagos_habilitados')='false' and jsonb_array_length(pg_temp.cat()->'planes')=3,'Catalog: 3 public plans, payments off');
select pg_temp.check_(not exists(select 1 from jsonb_array_elements(pg_temp.cat()->'planes') p where (p->>'en_linea')::boolean),'Nothing payable online while off');
select pg_temp.check_(exists(select 1 from jsonb_array_elements(pg_temp.cat()->'planes') p where p->>'id'='distribucion' and p->>'anual_centavos'='99000' and p->>'persona_extra_centavos'='1500'),'Catalog shows yearly and extra person');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'55000');
-- Only the operator turns billing on
select pg_temp.fail('select public.routero_operador_pagos(true)','42501');
select pg_temp.fail('select * from routero_private.stripe_eventos','42501');
select pg_temp.fail('select * from routero_private.pagos','42501');
select pg_temp.actor(3);
select pg_temp.check_((public.routero_operador_pagos(true)->>'habilitado')='true','Operator enables payments');
select pg_temp.fail($q$select public.routero_operador_guardar_plan(jsonb_set(pg_temp.plan('distribucion')-'version','{stripe_mensual}','"not-a-price"'),(pg_temp.plan('distribucion')->>'version')::integer)$q$,'23514');
select public.routero_operador_guardar_plan(pg_temp.plan('distribucion')-'version'||'{"stripe_mensual":"price_distM","stripe_anual":"price_distY","stripe_extra_mensual":"price_extraM"}',(pg_temp.plan('distribucion')->>'version')::integer);
select public.routero_operador_guardar_plan(pg_temp.plan('distribucion-fundador')-'version'||'{"stripe_mensual":"price_fundM"}',(pg_temp.plan('distribucion-fundador')->>'version')::integer);
select pg_temp.check_(pg_temp.plan('distribucion')->>'stripe_anual'='price_distY','Operator saves Stripe price ids');
-- Saving without the new fields keeps them (old panel clients)
select public.routero_operador_guardar_plan(pg_temp.plan('distribucion')-'version'-'stripe_mensual'-'stripe_anual'-'anual_centavos',(pg_temp.plan('distribucion')->>'version')::integer);
select pg_temp.check_(pg_temp.plan('distribucion')->>'stripe_mensual'='price_distM' and pg_temp.plan('distribucion')->>'anual_centavos'='99000','Omitted fields are preserved');

-- Checkout: permission, consent, cycle, plan and prices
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

-- Additional people: 8 active on a plan of 7 = 1 additional, with its price
reset role;
insert into public.membresias(empresa_id,usuario_id,rol) select 'ec000000-0000-0000-0000-000000000001',('ac000000-0000-0000-0000-0000000001'||lpad(i::text,2,'0'))::uuid,'vendedor' from generate_series(1,6) i;
set local role authenticated; select pg_temp.actor(1);
select pg_temp.check_((public.routero_mi_plan('ec000000-0000-0000-0000-000000000001')->>'facturacion')='false','My plan: no Manage billing before any Stripe checkout (20261201000200)');
select pg_temp.check_((select d->>'extras'='1' and d->>'precio_extra'='price_extraM'
 from public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}') d),'One extra person billed');
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','anual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'22023');
reset role;
update public.membresias set activa=false where empresa_id='ec000000-0000-0000-0000-000000000001' and usuario_id::text like 'ac000000-0000-0000-0000-0000000001%';

-- Founder: the operator assigns it; the company sees it as its own plan and can pay it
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
-- Another Stripe customer doesn't touch this company; an event without a company is noted and ignored
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_o1","tipo":"customer.subscription.deleted","empresa_id":"ec000000-0000-0000-0000-000000000001","cliente":"cus_OTHER","suscripcion":"sub_A"}')->>'accion')='cliente_distinto','Foreign customer ignored');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_n1","tipo":"invoice.paid","suscripcion":"sub_NOPE"}')->>'accion')='sin_empresa','Unknown subscription noted');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_n2","tipo":"customer.subscription.deleted","cliente":"cus_A","suscripcion":"sub_OLD"}')->>'accion')='otra_suscripcion','Old subscription ignored');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_i1","tipo":"payment_intent.created","cliente":"cus_A"}')->>'accion')='ignorado','Other event types ignored');
-- 20261201000100: money-at-risk events go to the company's history without changing the plan
reset role; create temp table antes_riesgo on commit drop as select * from routero_private.suscripciones where empresa_id='ec000000-0000-0000-0000-000000000001';
set local role service_role;
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_rf1","tipo":"charge.refunded","cliente":"cus_A","cargo":"ch_1","monto_centavos":6900,"moneda":"USD"}')->>'accion')='stripe_refund','Refund recorded');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_rf1","tipo":"charge.refunded","cliente":"cus_A"}')->>'duplicado')='true','Repeated refund ignored');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_dp1","tipo":"charge.dispute.created","cargo":"ch_9"}')->>'accion')='riesgo_sin_empresa','Dispute without customer flagged');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_fw1","tipo":"radar.early_fraud_warning.created","cliente":"cus_A","cargo":"ch_1"}')->>'accion')='stripe_fraud_warning','Early fraud warning recorded');
-- Stripe ids win over metadata: an event for sub_A that names another company in metadata goes to sub_A's company
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_mp1","tipo":"invoice.payment_failed","empresa_id":"ec000000-0000-0000-0000-000000000002","cliente":"cus_A","suscripcion":"sub_A"}')->>'empresa_id')='ec000000-0000-0000-0000-000000000001','Subscription id beats metadata');
reset role;
select pg_temp.check_(exists(select 1 from routero_private.suscripcion_historial where empresa_id='ec000000-0000-0000-0000-000000000001' and accion='stripe_refund' and solicitud->>'cargo'='ch_1'),'Refund in history with its charge');
select pg_temp.check_(exists(select 1 from routero_private.suscripcion_historial where empresa_id='ec000000-0000-0000-0000-000000000001' and accion='stripe_fraud_warning'),'Fraud warning in history');
select pg_temp.check_((select resultado->>'accion' from routero_private.stripe_eventos where id='evt_dp1')='riesgo_sin_empresa','Flag stored on the event');
select pg_temp.check_((select (plan_id,estado,ciclo,proximo_cobro,version) from routero_private.suscripciones where empresa_id='ec000000-0000-0000-0000-000000000001')
 = (select (plan_id,estado,ciclo,proximo_cobro,version) from antes_riesgo),'Refund/dispute/warning do not change the subscription');
set local role service_role;
select pg_temp.check_((pg_temp.sus()).estado='activa','Still active');
-- 20261203000600: a dispute that arrives with the customer (the webhook looks it up from the payment) goes to the company
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_dp2","tipo":"charge.dispute.created","cliente":"cus_A","cargo":"ch_9","pago":"pi_9","monto_centavos":100,"moneda":"USD"}')->>'accion')='stripe_dispute','Dispute linked to the company');
-- Refund rules (Refund & Cancellation Policy): only a full refund of the latest Stripe payment ends the plan
select pg_temp.check_((public.routero_stripe_evento(jsonb_build_object('id','evt_p2','tipo','invoice.paid','cliente','cus_A','suscripcion','sub_A','plan_id','distribucion-fundador',
 'ciclo','mensual','periodo_fin',extract(epoch from now()+interval '60 days')::bigint,'monto_centavos',6900,'moneda','usd','factura','in_2'))->>'accion')='stripe_payment','Second invoice paid');
reset role; update routero_private.suscripcion_pagos set fecha=now()-interval '30 days' where empresa_id='ec000000-0000-0000-0000-000000000001' and referencia='Stripe in_1';
set local role service_role;
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_rfo","tipo":"charge.refunded","cliente":"cus_A","cargo":"ch_1","factura":"in_1","reembolso_total":true,"monto_centavos":6900,"moneda":"USD"}')
 - 'empresa_id') = '{"accion":"stripe_refund"}','Full refund of an older invoice (billing error): history only, no cancellation');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_rfp","tipo":"charge.refunded","cliente":"cus_A","cargo":"ch_2","factura":"in_2","reembolso_total":false,"monto_centavos":500,"moneda":"USD"}')
 - 'empresa_id') = '{"accion":"stripe_refund"}','Partial refund of the current invoice: history only');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_rft","tipo":"charge.refunded","cliente":"cus_A","cargo":"ch_2","factura":"in_2","reembolso_total":true,"monto_centavos":6900,"moneda":"USD"}')
 - 'empresa_id') = '{"accion":"stripe_refund_end","cancelar":"sub_A"}','Full refund of the current invoice: the webhook is told to cancel sub_A');
select pg_temp.check_(public.routero_stripe_evento('{"id":"evt_rft","tipo":"charge.refunded","cliente":"cus_A","cargo":"ch_2"}')
 = '{"accion":"stripe_refund_end","cancelar":"sub_A","duplicado":true}','A repeat answers with the first result, so a failed cancellation is retried');
select pg_temp.check_((pg_temp.sus()).estado='activa','The plan ends through Stripe''s subscription.deleted, not here');
-- Set to end in Stripe's portal: My plan learns the date; resuming clears it
select pg_temp.check_((public.routero_stripe_evento(jsonb_build_object('id','evt_u1','tipo','customer.subscription.updated','cliente','cus_A','suscripcion','sub_A','plan_id','distribucion-fundador','ciclo','mensual',
 'cancela_en',extract(epoch from timestamptz '2027-01-15 12:00+00')::bigint))->>'accion')='stripe_subscription_updated','Cancel at period end recorded');
select pg_temp.check_((pg_temp.sus()).cancela_en = timestamptz '2027-01-15 12:00+00' and (pg_temp.sus()).estado='activa','End date stored, still active');
-- Already subscribed: no other checkout is created; the portal is
reset role; set local role authenticated; select pg_temp.actor(1);
select pg_temp.fail($q$select public.routero_checkout_datos('ec000000-0000-0000-0000-000000000001','distribucion','mensual',false,'{"terminos":true,"privacidad":true,"recurrente":true}')$q$,'55000');
select pg_temp.check_((public.routero_portal_datos('ec000000-0000-0000-0000-000000000001')->>'cliente')='cus_A','Portal customer');
select pg_temp.check_((public.routero_portal_datos('ec000000-0000-0000-0000-000000000001')->>'suscripcion') like 'sub_%','Portal subscription, for the cancel button');
select pg_temp.check_((pg_temp.cat()->>'facturacion')='true','Catalog knows billing exists');
select pg_temp.check_((public.routero_mi_plan('ec000000-0000-0000-0000-000000000001')->>'facturacion')='true' and public.routero_mi_plan('ec000000-0000-0000-0000-000000000001')->>'estado'='activa','My plan shows Manage billing once the company has a Stripe customer, status unchanged (20261201000200)');
select pg_temp.check_((public.routero_mi_plan('ec000000-0000-0000-0000-000000000001')->>'cancela_en')::timestamptz = timestamptz '2027-01-15 12:00+00','My plan says when a cancelled subscription ends (20261203000600)');
reset role; set local role service_role;
select pg_temp.check_((public.routero_stripe_evento(jsonb_build_object('id','evt_u2','tipo','customer.subscription.updated','cliente','cus_A','suscripcion','sub_A','plan_id','distribucion-fundador','ciclo','mensual','cancela_en',null))->>'accion')='stripe_subscription_updated','Resumed');
select pg_temp.check_((pg_temp.sus()).cancela_en is null,'Resuming clears the end date');
select public.routero_stripe_evento(jsonb_build_object('id','evt_u3','tipo','customer.subscription.updated','cliente','cus_A','suscripcion','sub_A','cancela_en',extract(epoch from timestamptz '2027-01-15 12:00+00')::bigint));
reset role; set local role authenticated; select pg_temp.actor(1);
select pg_temp.actor(2);
select pg_temp.fail($q$select public.routero_portal_datos('ec000000-0000-0000-0000-000000000001')$q$,'42501');
-- Cancellation at the end of the period: read-only, data intact
reset role; set local role service_role;
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_d1","tipo":"customer.subscription.deleted","cliente":"cus_A","suscripcion":"sub_A"}')->>'accion')='stripe_subscription_ended','Subscription ended');
select pg_temp.check_((pg_temp.sus()).estado='cancelada' and pg_temp.ro(),'Cancelled is read-only');
select pg_temp.check_((pg_temp.sus()).cancela_en is null,'An ended subscription has no pending end date');
reset role;
select pg_temp.check_((select count(*) from routero_private.stripe_eventos)=20,'Every event recorded once'); -- 8 + 4 from 20261201000100 (rf1, dp1, fw1, mp1) + 8 from 20261203000600 (dp2, p2, rfo, rfp, rft, u1, u2, u3)
select pg_temp.check_((select count(*) from routero_private.suscripcion_pagos where empresa_id='ec000000-0000-0000-0000-000000000001' and referencia='Stripe in_1' and monto_centavos=6900 and moneda='USD')=1,'Payment recorded once');
select pg_temp.check_(exists(select 1 from routero_private.suscripcion_historial where empresa_id='ec000000-0000-0000-0000-000000000001' and accion='stripe_payment' and actor is null),'Audit history');

-- ===========================================================================
-- Distribution new-customer offer (20261125000300): US$69 for the first 2 months, then US$99/month
-- ===========================================================================
create function pg_temp.act(n integer) returns void language sql as $$ select set_config('request.jwt.claim.sub','ac000000-0000-0000-0000-'||lpad(n::text,12,'0'),true) $$;
create function pg_temp.disp(e text) returns jsonb language sql as $$ select public.routero_oferta_disponible(e::uuid) $$;
create function pg_temp.co(e text, plan text, ciclo text, oferta text) returns jsonb language sql as $$
 select public.routero_checkout_datos(e::uuid, plan, ciclo, false, '{"terminos":true,"privacidad":true,"recurrente":true}', oferta) $$;
create function pg_temp.canjes() returns bigint language sql security definer as $$ select count(*) from routero_private.ofertas_canjeadas where origen = 'canje' $$;
insert into auth.users(id,email) values
 ('ac000000-0000-0000-0000-000000000010','owner.offer@oferta.test'),
 ('ac000000-0000-0000-0000-000000000011','seller.offer@oferta.test'),
 ('ac000000-0000-0000-0000-000000000012','paid.offer@oferta.test'),
 ('ac000000-0000-0000-0000-000000000013','Owner.Offer+again@oferta.test'),
 ('ac000000-0000-0000-0000-000000000014','fresh.offer@oferta.test'),
 ('ac000000-0000-0000-0000-000000000015','two.offer@oferta.test'),
 ('ac000000-0000-0000-0000-000000000016','founder.offer@oferta.test'),
 ('ac000000-0000-0000-0000-000000000017','webhook.offer@oferta.test');
insert into public.empresas(id,nombre,creador_id) values
 ('ec000000-0000-0000-0000-0000000000a1','Offer O1','ac000000-0000-0000-0000-000000000010'),
 ('ec000000-0000-0000-0000-0000000000a2','Offer founder','ac000000-0000-0000-0000-000000000016'),
 ('ec000000-0000-0000-0000-0000000000a3','Offer paid','ac000000-0000-0000-0000-000000000012'),
 ('ec000000-0000-0000-0000-0000000000a6','Offer fresh','ac000000-0000-0000-0000-000000000014'),
 ('ec000000-0000-0000-0000-0000000000a7','Offer two A (paid)','ac000000-0000-0000-0000-000000000015'),
 ('ec000000-0000-0000-0000-0000000000a8','Offer two B (new)','ac000000-0000-0000-0000-000000000015'),
 ('ec000000-0000-0000-0000-0000000000a9','Offer webhook only','ac000000-0000-0000-0000-000000000017');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('ec000000-0000-0000-0000-0000000000a1','ac000000-0000-0000-0000-000000000010','dueno'),
 ('ec000000-0000-0000-0000-0000000000a1','ac000000-0000-0000-0000-000000000011','vendedor'),
 ('ec000000-0000-0000-0000-0000000000a2','ac000000-0000-0000-0000-000000000016','dueno'),
 ('ec000000-0000-0000-0000-0000000000a3','ac000000-0000-0000-0000-000000000012','dueno'),
 ('ec000000-0000-0000-0000-0000000000a6','ac000000-0000-0000-0000-000000000014','dueno'),
 ('ec000000-0000-0000-0000-0000000000a7','ac000000-0000-0000-0000-000000000015','dueno'),
 ('ec000000-0000-0000-0000-0000000000a8','ac000000-0000-0000-0000-000000000015','dueno');
select pg_temp.check_((select not activa and stripe_precio is null and monto_centavos=13800 and meses=2 and plan_id='distribucion' from routero_private.ofertas where id='distribucion-2m-69'),'Offer is seeded inactive');
select public.routero_operador_cambiar('ec000000-0000-0000-0000-0000000000a2',(select version from routero_private.suscripciones where empresa_id='ec000000-0000-0000-0000-0000000000a2'),'5e000000-0000-0000-0000-0000000000a2','{"plan_id":"distribucion-fundador"}','Founding customer')
 from (select pg_temp.act(3)) x;
insert into routero_private.suscripcion_pagos(empresa_id,id,monto_centavos,moneda,fecha,referencia) values
 ('ec000000-0000-0000-0000-0000000000a3',gen_random_uuid(),9900,'USD',now(),'Stripe in_old'),
 ('ec000000-0000-0000-0000-0000000000a7',gen_random_uuid(),9900,'USD',now(),'Stripe in_old2');

set local role authenticated; select pg_temp.act(10);
-- Inactive: not offered, and the checkout refuses it
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000a1')->>'disponible')='false','Inactive offer is not offered');
select pg_temp.fail($q$select pg_temp.co('ec000000-0000-0000-0000-0000000000a1','distribucion','mensual','distribucion-2m-69')$q$,'22023');
-- Only the operator configures it
select pg_temp.fail($q$select public.routero_operador_oferta('distribucion-2m-69','price_offer69',true)$q$,'42501');
select pg_temp.act(3);
select pg_temp.fail($q$select public.routero_operador_oferta('distribucion-2m-69',null,true)$q$,'22023');
select pg_temp.fail($q$select public.routero_operador_oferta('distribucion-2m-69','not-a-price',true)$q$,'22023');
select pg_temp.fail($q$select public.routero_operador_oferta('nope','price_offer69',true)$q$,'22023');
select pg_temp.check_((public.routero_operador_oferta('distribucion-2m-69','price_offer69',true)->>'activa')='true','Operator activates the offer');
select pg_temp.fail($q$select * from routero_private.ofertas$q$,'42501');
select pg_temp.fail($q$select * from routero_private.ofertas_canjeadas$q$,'42501');

-- Eligible new company (a free trial does not disqualify)
select pg_temp.act(10);
select pg_temp.check_((select (d->>'disponible')='true' and d->>'oferta_id'='distribucion-2m-69' and d->>'plan_id'='distribucion' and d->>'monto_centavos'='13800' and d->>'meses'='2'
 from pg_temp.disp('ec000000-0000-0000-0000-0000000000a1') d),'Offer available to a new company on a free trial');
select pg_temp.act(11);
select pg_temp.fail($q$select pg_temp.disp('ec000000-0000-0000-0000-0000000000a1')$q$,'42501');
select pg_temp.fail($q$select pg_temp.co('ec000000-0000-0000-0000-0000000000a1','distribucion','mensual','distribucion-2m-69')$q$,'42501');
select pg_temp.act(10);
select pg_temp.check_((select d->>'oferta_id'='distribucion-2m-69' and d->>'oferta_precio'='price_offer69' and d->>'precio'='price_distM' and d->>'extras'='0' and d->>'extra_centavos_promo' is null
  and (d->>'trial_end')::bigint between extract(epoch from now()+interval '2 months')::bigint-5 and extract(epoch from now()+interval '2 months')::bigint+5
 from pg_temp.co('ec000000-0000-0000-0000-0000000000a1','distribucion','mensual','distribucion-2m-69') d),'Checkout data carries the offer and trial_end = now + 2 months');
select pg_temp.check_((pg_temp.co('ec000000-0000-0000-0000-0000000000a1','distribucion','mensual',null)->>'oferta_id') is null,'Without p_oferta nothing changes');
select pg_temp.fail($q$select pg_temp.co('ec000000-0000-0000-0000-0000000000a1','distribucion','anual','distribucion-2m-69')$q$,'22023');
select pg_temp.fail($q$select pg_temp.co('ec000000-0000-0000-0000-0000000000a1','esencial','mensual','distribucion-2m-69')$q$,'22023');
select pg_temp.fail($q$select pg_temp.co('ec000000-0000-0000-0000-0000000000a1','distribucion','mensual','no-such-offer')$q$,'22023');
-- Extra people: promo cents = monthly extra x 2 months
reset role;
insert into public.membresias(empresa_id,usuario_id,rol) select 'ec000000-0000-0000-0000-0000000000a1',('ac000000-0000-0000-0000-0000000001'||lpad(i::text,2,'0'))::uuid,'vendedor' from generate_series(1,6) i;
set local role authenticated; select pg_temp.act(10);
select pg_temp.check_((select d->>'extras'='1' and d->>'precio_extra'='price_extraM' and d->>'extra_centavos_promo'='3000' from pg_temp.co('ec000000-0000-0000-0000-0000000000a1','distribucion','mensual','distribucion-2m-69') d),'Extra people: 2 months of extras');
reset role;
update public.membresias set activa=false where empresa_id='ec000000-0000-0000-0000-0000000000a1' and usuario_id::text like 'ac000000-0000-0000-0000-0000000001%';
set local role authenticated;

-- Ineligible: founding plan, a paid invoice, another business of the same creator that paid
select pg_temp.act(16);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000a2')->>'disponible')='false','Founding plan is not eligible');
select pg_temp.fail($q$select pg_temp.co('ec000000-0000-0000-0000-0000000000a2','distribucion','mensual','distribucion-2m-69')$q$,'22023');
select pg_temp.act(12);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000a3')->>'disponible')='false','A company with a paid invoice is not eligible');
select pg_temp.fail($q$select pg_temp.co('ec000000-0000-0000-0000-0000000000a3','distribucion','mensual','distribucion-2m-69')$q$,'22023');
select pg_temp.act(15);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000a8')->>'disponible')='false','A new company of someone whose other company paid is not eligible');
select pg_temp.act(14);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000a6')->>'disponible')='true','Unrelated new company is eligible');

-- Redemption through the webhook (service role)
reset role; set local role service_role;
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_of1","tipo":"checkout.session.completed","empresa_id":"ec000000-0000-0000-0000-0000000000a1","cliente":"cus_O1","suscripcion":"sub_O1","ciclo":"mensual","plan_id":"distribucion","oferta":"distribucion-2m-69","usuario_id":"ac000000-0000-0000-0000-000000000010"}')->>'accion')='stripe_checkout','Offer checkout completed');
select pg_temp.check_(pg_temp.canjes()=1,'One redemption recorded (creator and payer are the same person)');
select pg_temp.check_((public.routero_stripe_evento('{"id":"evt_of1","tipo":"checkout.session.completed","empresa_id":"ec000000-0000-0000-0000-0000000000a1","cliente":"cus_O1","suscripcion":"sub_O1","oferta":"distribucion-2m-69","usuario_id":"ac000000-0000-0000-0000-000000000010"}')->>'duplicado')='true','Repeated event ignored');
select public.routero_stripe_evento('{"id":"evt_of2","tipo":"checkout.session.completed","empresa_id":"ec000000-0000-0000-0000-0000000000a1","cliente":"cus_O1","suscripcion":"sub_O1","oferta":"distribucion-2m-69","usuario_id":"ac000000-0000-0000-0000-000000000010"}');
select pg_temp.check_(pg_temp.canjes()=1,'A second event for the same business adds no row');
select public.routero_stripe_evento('{"id":"evt_of3","tipo":"checkout.session.completed","empresa_id":"ec000000-0000-0000-0000-0000000000a9","cliente":"cus_O6","suscripcion":"sub_O6","oferta":"BAD offer!","usuario_id":"nope"}');
select pg_temp.check_(pg_temp.canjes()=1,'A malformed offer id or user id records nothing');
select public.routero_stripe_evento('{"id":"evt_of4","tipo":"checkout.session.completed","empresa_id":"ec000000-0000-0000-0000-0000000000a9","cliente":"cus_O6","suscripcion":"sub_O6"}');
select pg_temp.check_(pg_temp.canjes()=1,'Checkout without an offer records nothing');
-- The $69 invoice: one-time line + trialing recurring line ending at trial_end -> active until trial_end, 6900 recorded
select pg_temp.check_((public.routero_stripe_evento(jsonb_build_object('id','evt_of5','tipo','invoice.paid','cliente','cus_O1','suscripcion','sub_O1','plan_id','distribucion','ciclo','mensual',
 'periodo_fin',extract(epoch from now()+interval '2 months')::bigint,'monto_centavos',6900,'moneda','usd','factura','in_of1'))->>'accion')='stripe_payment','Offer invoice paid');
reset role;
select pg_temp.check_((select estado='activa' and proximo_cobro between now()+interval '2 months'-interval '5 seconds' and now()+interval '2 months'+interval '5 seconds' from routero_private.suscripciones where empresa_id='ec000000-0000-0000-0000-0000000000a1'),'Active until the trial end (2 months)');
select pg_temp.check_((select count(*) from routero_private.suscripcion_pagos where empresa_id='ec000000-0000-0000-0000-0000000000a1' and monto_centavos=6900)=1,'US$69 recorded once');

-- After redemption: same user, new company, and even after deleting the first company or using an e-mail alias
reset role;
insert into public.empresas(id,nombre,creador_id) values ('ec000000-0000-0000-0000-0000000000a4','Offer O4','ac000000-0000-0000-0000-000000000010'),
 ('ec000000-0000-0000-0000-0000000000a5','Offer O5','ac000000-0000-0000-0000-000000000013');
insert into public.membresias(empresa_id,usuario_id,rol) values ('ec000000-0000-0000-0000-0000000000a4','ac000000-0000-0000-0000-000000000010','dueno'),
 ('ec000000-0000-0000-0000-0000000000a5','ac000000-0000-0000-0000-000000000013','dueno');
set local role authenticated; select pg_temp.act(10);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000a4')->>'disponible')='false','Same user: a new company is not eligible');
select pg_temp.fail($q$select pg_temp.co('ec000000-0000-0000-0000-0000000000a4','distribucion','mensual','distribucion-2m-69')$q$,'22023');
reset role;
set local session_replication_role = replica;   -- skip the creator-keeps-management guard; the account-deletion job does its own cleanup
do $$ declare r record; begin
 for r in select c.conrelid::regclass t, a.attname col from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
  where c.confrelid='public.empresas'::regclass and c.contype='f' and c.conrelid<>'routero_private.ofertas_canjeadas'::regclass loop
  execute format('delete from %s where %I=%L', r.t, r.col, 'ec000000-0000-0000-0000-0000000000a1');
 end loop; end $$;
reset session_replication_role;
delete from public.empresas where id='ec000000-0000-0000-0000-0000000000a1';
select pg_temp.check_((select count(*) from routero_private.ofertas_canjeadas where empresa_id is null and origen = 'canje')=1,'Ledger row survives deleting the company');
set local role authenticated; select pg_temp.act(10);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000a4')->>'disponible')='false','Still not eligible after deleting the first company');
select pg_temp.act(13);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000a5')->>'disponible')='false','Same normalized e-mail (alias) is not eligible');
select pg_temp.act(14);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000a6')->>'disponible')='true','An unrelated user is still eligible');
-- Payments off: not offered
reset role; update routero_private.pagos set habilitado=false;
set local role authenticated; select pg_temp.act(14);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000a6')->>'disponible')='false','Not offered while payments are off');
reset role; update routero_private.pagos set habilitado=true;
-- ===========================================================================
-- Paid before (20261125000400): any paid subscription, at any price, blocks the offer even after the business is deleted
-- ===========================================================================
create function pg_temp.borrar_empresa(e uuid) returns void language plpgsql as $$
declare r record;
begin
 perform set_config('session_replication_role','replica',true);   -- same cleanup as above: skip the creator-keeps-management guard
 for r in select c.conrelid::regclass t, a.attname col from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
  where c.confrelid='public.empresas'::regclass and c.contype='f' and c.conrelid<>'routero_private.ofertas_canjeadas'::regclass loop
  execute format('delete from %s where %I=%L', r.t, r.col, e);
 end loop;
 perform set_config('session_replication_role','origin',true);
 delete from public.empresas where id = e;
end $$;
create function pg_temp.hay_fila(u text) returns bigint language sql security definer as $$
 select count(*) from routero_private.ofertas_canjeadas where origen = 'pago_previo' and usuario_huella = routero_private.huella('usuario', u) $$;
insert into auth.users(id,email) values
 ('ac000000-0000-0000-0000-000000000020','Normal.Payer@previo.test'),
 ('ac000000-0000-0000-0000-000000000021','normal.payer+again@previo.test'),
 ('ac000000-0000-0000-0000-000000000022','operator.paid@previo.test'),
 ('ac000000-0000-0000-0000-000000000023','zero.invoice@previo.test'),
 ('ac000000-0000-0000-0000-000000000024','unrelated@previo.test');
insert into public.empresas(id,nombre,creador_id) values
 ('ec000000-0000-0000-0000-0000000000b1','Normal payer','ac000000-0000-0000-0000-000000000020'),
 ('ec000000-0000-0000-0000-0000000000b3','Operator paid','ac000000-0000-0000-0000-000000000022'),
 ('ec000000-0000-0000-0000-0000000000b5','Zero invoice','ac000000-0000-0000-0000-000000000023'),
 ('ec000000-0000-0000-0000-0000000000b7','Unrelated','ac000000-0000-0000-0000-000000000024');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('ec000000-0000-0000-0000-0000000000b1','ac000000-0000-0000-0000-000000000020','dueno'),
 ('ec000000-0000-0000-0000-0000000000b3','ac000000-0000-0000-0000-000000000022','dueno'),
 ('ec000000-0000-0000-0000-0000000000b5','ac000000-0000-0000-0000-000000000023','dueno'),
 ('ec000000-0000-0000-0000-0000000000b7','ac000000-0000-0000-0000-000000000024','dueno');
select pg_temp.check_((select count(*) from routero_private.ofertas_canjeadas where origen = 'pago_previo')=3,'Setup: earlier payments (Stripe A, two direct inserts) left one paid-before row each; the offer-redeemed business left none');
set local role authenticated; select pg_temp.act(20);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000b1')->>'disponible')='true','Before paying, the business is eligible');

-- (a) normal price through the webhook, no offer
reset role; set local role service_role;
select public.routero_stripe_evento(jsonb_build_object('id','evt_pp1','tipo','invoice.paid','cliente','cus_PP1','suscripcion','sub_PP1','plan_id','distribucion','ciclo','mensual',
 'empresa_id','ec000000-0000-0000-0000-0000000000b1','periodo_fin',extract(epoch from now()+interval '30 days')::bigint,'monto_centavos',9900,'moneda','usd','factura','in_pp1'));
reset role;
select pg_temp.check_(pg_temp.canjes()=1,'A normal-price payment is not counted as an offer redemption');
select pg_temp.check_(pg_temp.hay_fila('ac000000-0000-0000-0000-000000000020')=1,'Normal-price payment leaves one paid-before row');
set local role service_role;
select public.routero_stripe_evento(jsonb_build_object('id','evt_pp2','tipo','invoice.paid','cliente','cus_PP1','suscripcion','sub_PP1','plan_id','distribucion','ciclo','mensual',
 'empresa_id','ec000000-0000-0000-0000-0000000000b1','periodo_fin',extract(epoch from now()+interval '60 days')::bigint,'monto_centavos',9900,'moneda','usd','factura','in_pp2'));
reset role;
select pg_temp.check_(pg_temp.hay_fila('ac000000-0000-0000-0000-000000000020')=1,'A renewal adds no extra row');
select pg_temp.borrar_empresa('ec000000-0000-0000-0000-0000000000b1');
select pg_temp.check_((select count(*) from routero_private.ofertas_canjeadas where origen='pago_previo' and empresa_id is null)=1,'Paid-before row survives deleting the business');
insert into public.empresas(id,nombre,creador_id) values
 ('ec000000-0000-0000-0000-0000000000b2','Recreated same account','ac000000-0000-0000-0000-000000000020'),
 ('ec000000-0000-0000-0000-0000000000b4','Recreated same e-mail','ac000000-0000-0000-0000-000000000021');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('ec000000-0000-0000-0000-0000000000b2','ac000000-0000-0000-0000-000000000020','dueno'),
 ('ec000000-0000-0000-0000-0000000000b4','ac000000-0000-0000-0000-000000000021','dueno');
set local role authenticated; select pg_temp.act(20);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000b2')->>'disponible')='false','Same creator recreates after paying the normal price: no offer');
select pg_temp.fail($q$select pg_temp.co('ec000000-0000-0000-0000-0000000000b2','distribucion','mensual','distribucion-2m-69')$q$,'22023');
select pg_temp.act(21);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000b4')->>'disponible')='false','New account with the same normalized e-mail: no offer');
select pg_temp.fail($q$select pg_temp.co('ec000000-0000-0000-0000-0000000000b4','distribucion','mensual','distribucion-2m-69')$q$,'22023');

-- (b) manual payment recorded by the operator
select pg_temp.act(22);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000b3')->>'disponible')='true','Before the manual payment, eligible');
select pg_temp.act(3);
select public.routero_operador_pago('ec000000-0000-0000-0000-0000000000b3','0f000000-0000-0000-0000-0000000000b3',9900,'USD',now(),'cash-previo');
reset role;
select pg_temp.check_(pg_temp.hay_fila('ac000000-0000-0000-0000-000000000022')=1,'Operator payment leaves a paid-before row');
select pg_temp.borrar_empresa('ec000000-0000-0000-0000-0000000000b3');
insert into public.empresas(id,nombre,creador_id) values ('ec000000-0000-0000-0000-0000000000b6','Recreated after manual payment','ac000000-0000-0000-0000-000000000022');
insert into public.membresias(empresa_id,usuario_id,rol) values ('ec000000-0000-0000-0000-0000000000b6','ac000000-0000-0000-0000-000000000022','dueno');
set local role authenticated; select pg_temp.act(22);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000b6')->>'disponible')='false','Operator-paid business deleted and recreated: no offer');

-- (c) a US$0 invoice does not count
reset role; set local role service_role;
select pg_temp.check_((public.routero_stripe_evento(jsonb_build_object('id','evt_pp3','tipo','invoice.paid','cliente','cus_PP3','suscripcion','sub_PP3','plan_id','distribucion','ciclo','mensual',
 'empresa_id','ec000000-0000-0000-0000-0000000000b5','periodo_fin',extract(epoch from now()+interval '30 days')::bigint,'monto_centavos',0,'moneda','usd','factura','in_pp3'))->>'accion')='stripe_payment','US$0 invoice processed');
reset role;
select pg_temp.check_(pg_temp.hay_fila('ac000000-0000-0000-0000-000000000023')=0 and not exists (select 1 from routero_private.suscripcion_pagos where empresa_id='ec000000-0000-0000-0000-0000000000b5'),'US$0 invoice records no payment and no row');
select pg_temp.borrar_empresa('ec000000-0000-0000-0000-0000000000b5');
insert into public.empresas(id,nombre,creador_id) values ('ec000000-0000-0000-0000-0000000000b8','Recreated after $0','ac000000-0000-0000-0000-000000000023');
insert into public.membresias(empresa_id,usuario_id,rol) values ('ec000000-0000-0000-0000-0000000000b8','ac000000-0000-0000-0000-000000000023','dueno');
set local role authenticated; select pg_temp.act(23);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000b8')->>'disponible')='true','Recreated after a US$0 invoice only: still eligible');

-- (d) unrelated person
select pg_temp.act(24);
select pg_temp.check_((pg_temp.disp('ec000000-0000-0000-0000-0000000000b7')->>'disponible')='true','Unrelated person is still eligible');

-- Event order: invoice.paid BEFORE checkout.session.completed still ends as one redemption (promoted to 'canje'), counted once
reset role; set local role service_role;
select public.routero_stripe_evento(jsonb_build_object('id','evt_pp4','tipo','invoice.paid','cliente','cus_PP4','suscripcion','sub_PP4','plan_id','distribucion','ciclo','mensual',
 'empresa_id','ec000000-0000-0000-0000-0000000000b7','periodo_fin',extract(epoch from now()+interval '60 days')::bigint,'monto_centavos',6900,'moneda','usd','factura','in_pp4'));
reset role;
select pg_temp.check_(pg_temp.hay_fila('ac000000-0000-0000-0000-000000000024')=1 and pg_temp.canjes()=1,'Paid before the checkout event: not yet a redemption');
set local role service_role;
select public.routero_stripe_evento('{"id":"evt_pp5","tipo":"checkout.session.completed","empresa_id":"ec000000-0000-0000-0000-0000000000b7","cliente":"cus_PP4","suscripcion":"sub_PP4","oferta":"distribucion-2m-69","usuario_id":"ac000000-0000-0000-0000-000000000024"}');
reset role;
select pg_temp.check_(pg_temp.canjes()=2 and pg_temp.hay_fila('ac000000-0000-0000-0000-000000000024')=0,'Late checkout event promotes the row to a redemption (counted once)');
rollback;
