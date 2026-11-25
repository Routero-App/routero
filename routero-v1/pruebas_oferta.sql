-- Oferta de clientes nuevos de Distribución (20261125000300). Todo se deshace al final.
begin;
create function pg_temp.check_(ok boolean,msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%',msg; end if; end $$;
create function pg_temp.fail(sql text,code text) returns void language plpgsql as $$ begin begin execute sql; raise exception 'Expected failure'; exception when others then if sqlstate<>code then raise exception 'Expected %, got %: %',code,sqlstate,sqlerrm; end if; end; end $$;
create function pg_temp.actor(n integer) returns void language sql as $$ select set_config('request.jwt.claim.sub','ad000000-0000-0000-0000-'||lpad(n::text,12,'0'),true) $$;
create function pg_temp.cat(e uuid) returns jsonb language sql as $$ select public.routero_catalogo_planes(e) $$;
create function pg_temp.plan(i text) returns jsonb language sql as $$ select p from jsonb_array_elements(public.routero_operador_planes()) p where p->>'id'=i $$;
create function pg_temp.elegible(e uuid) returns boolean language sql security definer as $$ select routero_private.oferta_elegible(e) $$;
create function pg_temp.huellas() returns bigint language sql security definer as $$ select count(*) from routero_private.ofertas_usadas $$;
create function pg_temp.fin(n integer) returns text language sql as $$ select '{"terminos":true,"privacidad":true,"recurrente":true}' $$;

-- Usuarios: 1 dueño de A (creador), 2 operador, 3 dueño de C (otra persona), 4 mismo correo que 1 en otra cuenta, 5 dueño de E, 6 dueño de F
insert into auth.users(id,email) values
 ('ad000000-0000-0000-0000-000000000001','Owner@Oferta.test'),
 ('ad000000-0000-0000-0000-000000000002','operator@oferta.test'),
 ('ad000000-0000-0000-0000-000000000003','other@oferta.test'),
 ('ad000000-0000-0000-0000-000000000004','owner@oferta.test'),
 ('ad000000-0000-0000-0000-000000000005','five@oferta.test'),
 ('ad000000-0000-0000-0000-000000000006','six@oferta.test');
insert into public.empresas(id,nombre,creador_id) values
 ('ed000000-0000-0000-0000-00000000000a','Offer A','ad000000-0000-0000-0000-000000000001'),
 ('ed000000-0000-0000-0000-00000000000c','Offer C','ad000000-0000-0000-0000-000000000003'),
 ('ed000000-0000-0000-0000-00000000000e','Offer E','ad000000-0000-0000-0000-000000000005'),
 ('ed000000-0000-0000-0000-00000000000f','Offer F','ad000000-0000-0000-0000-000000000006');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('ed000000-0000-0000-0000-00000000000a','ad000000-0000-0000-0000-000000000001','dueno'),
 ('ed000000-0000-0000-0000-00000000000c','ad000000-0000-0000-0000-000000000003','dueno'),
 ('ed000000-0000-0000-0000-00000000000e','ad000000-0000-0000-0000-000000000005','dueno'),
 ('ed000000-0000-0000-0000-00000000000f','ad000000-0000-0000-0000-000000000006','dueno');
insert into routero_private.operadores(usuario_id) values('ad000000-0000-0000-0000-000000000002');

-- Estructura: oferta apagada por defecto, tabla cerrada, función vieja reemplazada
select pg_temp.check_(not exists(select 1 from routero_private.pagos where oferta_activa) and (select oferta_precio from routero_private.pagos) is null,'Offer starts off with no price');
select pg_temp.check_((select count(*) from pg_proc where proname='routero_checkout_datos' and pronamespace='public'::regnamespace)=1,'Only one checkout function (the old 5-argument one was dropped)');
select pg_temp.check_((select count(*) from pg_proc where proname='routero_operador_pagos' and pronamespace='public'::regnamespace)=1,'Only one operator payments function');
select pg_temp.check_((select relrowsecurity from pg_class where oid='routero_private.ofertas_usadas'::regclass),'ofertas_usadas has RLS');
select pg_temp.check_(not exists(select 1 from pg_constraint where conrelid='routero_private.ofertas_usadas'::regclass and contype='f'),'ofertas_usadas has no foreign keys (survives deletion)');

set local role authenticated;
select pg_temp.fail('select * from routero_private.ofertas_usadas','42501');
select pg_temp.fail($q$select routero_private.oferta_elegible('ed000000-0000-0000-0000-00000000000a')$q$,'42501');
reset role; set local role service_role;
select pg_temp.fail('select * from routero_private.ofertas_usadas','42501');
reset role;

-- Operador: precios de Stripe del plan y encendido del cobro en línea (la oferta sigue apagada)
set local role authenticated; select pg_temp.actor(2);
select public.routero_operador_pagos(true);
select public.routero_operador_guardar_plan(pg_temp.plan('distribucion')-'version'||'{"stripe_mensual":"price_distM","stripe_anual":"price_distY","stripe_extra_mensual":"price_extraM"}',(pg_temp.plan('distribucion')->>'version')::integer);
select public.routero_operador_guardar_plan(pg_temp.plan('esencial')-'version'||'{"stripe_mensual":"price_essM"}',(pg_temp.plan('esencial')->>'version')::integer);
select public.routero_operador_guardar_plan(pg_temp.plan('distribucion-fundador')-'version'||'{"stripe_mensual":"price_fundM"}',(pg_temp.plan('distribucion-fundador')->>'version')::integer);
select pg_temp.check_((public.routero_operador_pagos()->>'habilitado')='true' and (public.routero_operador_pagos()->>'oferta_activa')='false','Operator reads the switches');

-- Oferta apagada: no disponible y no se puede pedir
select pg_temp.actor(1);
select pg_temp.check_((pg_temp.cat('ed000000-0000-0000-0000-00000000000a')->>'oferta_disponible')='false','Offer off: not in the catalog');
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000a','distribucion','mensual',false,pg_temp.fin(1)::jsonb,true)$q$,'22023');
select pg_temp.check_((public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000a','distribucion','mensual',false,pg_temp.fin(1)::jsonb)->'oferta')='null'::jsonb,'Normal checkout carries no offer');

-- Operador enciende la oferta: exige un precio válido; nadie más puede
select pg_temp.fail('select public.routero_operador_pagos(null,true,null)','42501');
select pg_temp.actor(2);
select pg_temp.fail('select public.routero_operador_pagos(null,true,null)','22023');
select pg_temp.fail($q$select public.routero_operador_pagos(null,null,'not-a-price')$q$,'22023');
select pg_temp.check_((public.routero_operador_pagos(null,null,'price_intro69')->>'oferta_precio')='price_intro69','Operator saves the one-time price');
select pg_temp.check_((public.routero_operador_pagos(null,true,null)->>'oferta_activa')='true','Operator turns the offer on');
select pg_temp.check_((public.routero_operador_pagos(false)->>'oferta_activa')='true' and (public.routero_operador_pagos(true)->>'habilitado')='true','Payments switch leaves the offer settings alone');
select pg_temp.check_((public.routero_operador_pagos()->>'oferta_precio')='price_intro69','Omitted parameters keep the price');

-- Elegible: solo Distribución mensual
select pg_temp.actor(1);
select pg_temp.check_((pg_temp.cat('ed000000-0000-0000-0000-00000000000a')->>'oferta_disponible')='true','Offer on: eligible business sees it in the catalog');
select pg_temp.check_((select d->'oferta'->>'precio'='price_intro69' and d->>'precio'='price_distM'
   and (d->'oferta'->>'hasta')::bigint between extract(epoch from now()+interval '2 months')::bigint-60 and extract(epoch from now()+interval '2 months')::bigint
   and (d->'oferta'->>'hasta')::bigint % 60 = 0
 from public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000a','distribucion','mensual',false,pg_temp.fin(1)::jsonb,true) d),'Offer data: one-time price and trial end two months out (server clock, whole minute)');
select pg_temp.check_((public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000a','distribucion','mensual',false,pg_temp.fin(1)::jsonb,false)->'oferta')='null'::jsonb,'p_oferta=false: no offer even if eligible');
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000a','distribucion','anual',false,pg_temp.fin(1)::jsonb,true)$q$,'22023');
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000a','esencial','mensual',false,pg_temp.fin(1)::jsonb,true)$q$,'22023');
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000a','distribucion-fundador','mensual',false,pg_temp.fin(1)::jsonb,true)$q$,'22023');
-- Un empleado sin permiso de gestión no la pide; otra empresa no se toca
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000c','distribucion','mensual',false,pg_temp.fin(1)::jsonb,true)$q$,'42501');
-- Empresa con plan fundador asignado: tampoco (el plan propio no es 'distribucion')
reset role;
update routero_private.suscripciones set plan_id='distribucion-fundador' where empresa_id='ed000000-0000-0000-0000-00000000000f';
set local role authenticated; select pg_temp.actor(6);
select pg_temp.check_((select count(*) from jsonb_array_elements(pg_temp.cat('ed000000-0000-0000-0000-00000000000f')->'planes') p where p->>'id'='distribucion-fundador')=1,'Founding plan visible as own plan');
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000f','distribucion-fundador','mensual',false,pg_temp.fin(1)::jsonb,true)$q$,'22023');
reset role;
update routero_private.suscripciones set plan_id='prueba' where empresa_id='ed000000-0000-0000-0000-00000000000f';

-- Una empresa con cualquier pago registrado no es elegible; la prueba gratis no gasta la oferta
select pg_temp.check_(pg_temp.elegible('ed000000-0000-0000-0000-00000000000e'),'Business in free trial is still eligible');
insert into routero_private.suscripcion_pagos(empresa_id,id,monto_centavos,moneda,fecha,referencia) values ('ed000000-0000-0000-0000-00000000000e','ae000000-0000-0000-0000-000000000001',9900,'USD',now(),'Manual payment');
select pg_temp.check_(not pg_temp.elegible('ed000000-0000-0000-0000-00000000000e'),'A recorded payment makes the business ineligible');
set local role authenticated; select pg_temp.actor(5);
select pg_temp.check_((pg_temp.cat('ed000000-0000-0000-0000-00000000000e')->>'oferta_disponible')='false','Catalog hides the offer after a payment');
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000e','distribucion','mensual',false,pg_temp.fin(1)::jsonb,true)$q$,'22023');
reset role;
-- Una empresa ya ligada a una suscripción de Stripe tampoco
update routero_private.suscripciones set stripe_suscripcion='sub_F0' where empresa_id='ed000000-0000-0000-0000-00000000000f';
select pg_temp.check_(not pg_temp.elegible('ed000000-0000-0000-0000-00000000000f'),'A Stripe subscription makes the business ineligible');
update routero_private.suscripciones set stripe_suscripcion=null where empresa_id='ed000000-0000-0000-0000-00000000000f';
select pg_temp.check_(pg_temp.elegible('ed000000-0000-0000-0000-00000000000f'),'Back to eligible');

select pg_temp.check_(pg_temp.huellas()=3,'The manual payment for E above spent E''s offer (business, creator, email)');
delete from routero_private.ofertas_usadas;
-- Webhook: a $0 invoice doesn't spend the offer; ANY real payment does (with or without the offer, Terms: "never had a paid subscription")
set local role service_role;
select public.routero_stripe_evento(jsonb_build_object('id','evt_f1','tipo','checkout.session.completed','empresa_id','ed000000-0000-0000-0000-00000000000f','cliente','cus_F','suscripcion','sub_F','ciclo','mensual','plan_id','distribucion','oferta','nuevo'));
select public.routero_stripe_evento(jsonb_build_object('id','evt_f3','tipo','invoice.paid','cliente','cus_F','suscripcion','sub_F','plan_id','distribucion','ciclo','mensual','oferta','nuevo','periodo_fin',extract(epoch from now()+interval '30 days')::bigint,'monto_centavos',0,'moneda','USD','factura','in_f3'));
select pg_temp.check_(pg_temp.huellas()=0,'A $0 invoice does not spend the offer');
select public.routero_stripe_evento(jsonb_build_object('id','evt_f2','tipo','invoice.paid','cliente','cus_F','suscripcion','sub_F','plan_id','distribucion','ciclo','mensual','periodo_fin',extract(epoch from now()+interval '30 days')::bigint,'monto_centavos',9900,'moneda','USD','factura','in_f2'));
select pg_temp.check_(pg_temp.huellas()=3,'A normal paid invoice spends the offer for the business, its creator and email');
reset role;
select pg_temp.check_(not pg_temp.elegible('ed000000-0000-0000-0000-00000000000f'),'Paid once: not eligible');
-- Manual payments count too
select pg_temp.check_(pg_temp.elegible('ed000000-0000-0000-0000-00000000000c'),'C eligible before a manual payment');
insert into routero_private.suscripcion_pagos(empresa_id,id,monto_centavos,moneda,fecha,referencia) values ('ed000000-0000-0000-0000-00000000000c',gen_random_uuid(),5000,'USD',now(),'Zelle test');
select pg_temp.check_(not pg_temp.elegible('ed000000-0000-0000-0000-00000000000c'),'A manual payment spends the offer');
delete from routero_private.suscripcion_pagos where empresa_id in ('ed000000-0000-0000-0000-00000000000c','ed000000-0000-0000-0000-00000000000f');
delete from routero_private.ofertas_usadas;   -- reset for the A flow below
update routero_private.suscripciones set stripe_suscripcion=null, stripe_cliente=null where empresa_id='ed000000-0000-0000-0000-00000000000f';

-- Webhook: el primer pago con oferta='nuevo' (US$69, el periodo termina al acabar los 2 meses) la gasta
set local role service_role;
select pg_temp.check_((public.routero_stripe_evento(jsonb_build_object('id','evt_a1','tipo','checkout.session.completed','empresa_id','ed000000-0000-0000-0000-00000000000a','cliente','cus_A','suscripcion','sub_A','ciclo','mensual','plan_id','distribucion','oferta','nuevo'))->>'accion')='stripe_checkout','Checkout completed with offer');
select pg_temp.check_(pg_temp.huellas()=0,'Checkout alone does not spend the offer');
select pg_temp.check_((public.routero_stripe_evento(jsonb_build_object('id','evt_a2','tipo','invoice.paid','cliente','cus_A','suscripcion','sub_A','plan_id','distribucion','ciclo','mensual','oferta','nuevo',
  'periodo_fin',extract(epoch from now()+interval '2 months')::bigint,'monto_centavos',6900,'moneda','usd','factura','in_a2'))->>'accion')='stripe_payment','First offer invoice paid');
select pg_temp.check_(pg_temp.huellas()=3,'Three fingerprints recorded (business, creator, creator email)');
-- Idempotencia: el mismo evento no repite nada; una renovación posterior con la marca tampoco agrega huellas
select pg_temp.check_((public.routero_stripe_evento(jsonb_build_object('id','evt_a2','tipo','invoice.paid','suscripcion','sub_A','plan_id','distribucion','oferta','nuevo','periodo_fin',1,'monto_centavos',6900,'moneda','USD','factura','in_a2'))->>'duplicado')='true','Repeated event ignored');
select public.routero_stripe_evento(jsonb_build_object('id','evt_a3','tipo','invoice.paid','cliente','cus_A','suscripcion','sub_A','plan_id','distribucion','ciclo','mensual','oferta','nuevo',
  'periodo_fin',extract(epoch from now()+interval '3 months')::bigint,'monto_centavos',9900,'moneda','USD','factura','in_a3'));
select pg_temp.check_(pg_temp.huellas()=3,'Renewals do not add fingerprints');
reset role;
select pg_temp.check_((select count(*) from routero_private.suscripcion_pagos where empresa_id='ed000000-0000-0000-0000-00000000000a')=2,'Both payments recorded once');
select pg_temp.check_((select estado='activa' and proximo_cobro>now()+interval '2 months'+interval '28 days' from routero_private.suscripciones where empresa_id='ed000000-0000-0000-0000-00000000000a'),'Active until the end of the paid period');
select pg_temp.check_((select bool_and(huella ~ '^[0-9a-f]{64}$') and count(distinct huella)=3 from routero_private.ofertas_usadas),'Fingerprints are distinct 64-hex values');
select pg_temp.check_(not exists(select 1 from routero_private.ofertas_usadas where huella in (encode(sha256('ed000000-0000-0000-0000-00000000000a'::bytea),'hex'),'ed000000-0000-0000-0000-00000000000a')),'No plain ids stored');
select pg_temp.check_(not pg_temp.elegible('ed000000-0000-0000-0000-00000000000a'),'Redeemed business is no longer eligible');
set local role authenticated; select pg_temp.actor(1);
select pg_temp.check_((pg_temp.cat('ed000000-0000-0000-0000-00000000000a')->>'oferta_disponible')='false','Catalog hides the offer after redeeming');
-- (ya está suscrita y activa: el servidor la manda al portal antes de mirar la oferta)
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000a','distribucion','mensual',false,pg_temp.fin(1)::jsonb,true)$q$,'55000');
reset role;

-- Eliminar la empresa y crearla de nuevo (misma persona, o el mismo correo en otra cuenta) no devuelve la oferta
-- (la eliminación real la hace routero_borrado_datos; aquí se repite lo esencial sin sus autorizaciones)
alter table public.membresias disable trigger user;
delete from public.membresias where empresa_id='ed000000-0000-0000-0000-00000000000a';
alter table public.membresias enable trigger user;
delete from public.perfiles where empresa_id='ed000000-0000-0000-0000-00000000000a';
delete from public.routero_senal where empresa_id='ed000000-0000-0000-0000-00000000000a';
delete from public.empresas where id='ed000000-0000-0000-0000-00000000000a';
select pg_temp.check_(pg_temp.huellas()=3,'Fingerprints survive deleting the business');
insert into public.empresas(id,nombre,creador_id) values
 ('ed000000-0000-0000-0000-0000000000a2','Offer A again','ad000000-0000-0000-0000-000000000001'),
 ('ed000000-0000-0000-0000-0000000000a3','Offer A, new account same email','ad000000-0000-0000-0000-000000000004');
insert into public.membresias(empresa_id,usuario_id,rol) values
 ('ed000000-0000-0000-0000-0000000000a2','ad000000-0000-0000-0000-000000000001','dueno'),
 ('ed000000-0000-0000-0000-0000000000a3','ad000000-0000-0000-0000-000000000004','dueno');
select pg_temp.check_(not pg_temp.elegible('ed000000-0000-0000-0000-0000000000a2'),'Recreated business, same creator: not eligible');
select pg_temp.check_(not pg_temp.elegible('ed000000-0000-0000-0000-0000000000a3'),'New account with the same (normalized) email: not eligible');
set local role authenticated; select pg_temp.actor(1);
select pg_temp.check_((pg_temp.cat('ed000000-0000-0000-0000-0000000000a2')->>'oferta_disponible')='false','Catalog hides the offer for the recreated business');
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-0000000000a2','distribucion','mensual',false,pg_temp.fin(1)::jsonb,true)$q$,'22023');
select pg_temp.actor(4);
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-0000000000a3','distribucion','mensual',false,pg_temp.fin(1)::jsonb,true)$q$,'22023');
-- Una persona distinta sí conserva su oferta
select pg_temp.actor(3);
select pg_temp.check_((pg_temp.cat('ed000000-0000-0000-0000-00000000000c')->>'oferta_disponible')='true','Another eligible business still sees the offer');
select pg_temp.check_((public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000c','distribucion','mensual',false,pg_temp.fin(1)::jsonb,true)->'oferta'->>'precio')='price_intro69','...and can start the offer checkout');
reset role;

-- Apagar la oferta (o borrar su precio) la quita para todos
set local role authenticated; select pg_temp.actor(2);
select public.routero_operador_pagos(null,false,null);
select pg_temp.actor(3);
select pg_temp.check_((pg_temp.cat('ed000000-0000-0000-0000-00000000000c')->>'oferta_disponible')='false','Switching the offer off removes it');
select pg_temp.fail($q$select public.routero_checkout_datos('ed000000-0000-0000-0000-00000000000c','distribucion','mensual',false,pg_temp.fin(1)::jsonb,true)$q$,'22023');
select pg_temp.actor(2);
select public.routero_operador_pagos(null,true,null);
select pg_temp.check_((public.routero_operador_pagos(null,null,'')->>'oferta_precio') is null and (public.routero_operador_pagos()->>'oferta_activa')='false','Clearing the price also switches the offer off');
select pg_temp.fail('select public.routero_operador_pagos(null,true,null)','22023');
select pg_temp.actor(3);
-- Cobro en línea apagado: no hay oferta aunque esté encendida
select pg_temp.actor(2);
select public.routero_operador_pagos(null,null,'price_intro69');
select public.routero_operador_pagos(null,true,null);
select public.routero_operador_pagos(false);
select pg_temp.actor(3);
select pg_temp.check_((pg_temp.cat('ed000000-0000-0000-0000-00000000000c')->>'oferta_disponible')='false','Payments off: no offer in the catalog');
rollback;
