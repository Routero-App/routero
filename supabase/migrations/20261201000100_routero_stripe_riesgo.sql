-- Stripe webhook, Dec 1 2026 (claude/stripe-tax-webhooks):
-- 1) events are matched to a company by Stripe subscription id, then customer id; metadata/client_reference_id only as fallback
--    (Stripe best practice: resolve through Stripe's object graph, metadata last);
-- 2) charge.refunded, charge.dispute.created and radar.early_fraud_warning.created are recorded in the company's history
--    ('stripe_refund' / 'stripe_dispute' / 'stripe_fraud_warning'), or as 'riesgo_sin_empresa' when no company matches.
-- Same signature, so existing grants (service_role only) are kept.
CREATE OR REPLACE FUNCTION public.routero_stripe_evento(p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare v_id text := p->>'id'; v_tipo text := p->>'tipo';
 v_cliente text := nullif(p->>'cliente',''); v_sub text := nullif(p->>'suscripcion','');
 v_plan text := nullif(p->>'plan_id',''); v_ciclo text := nullif(p->>'ciclo',''); v_fin timestamptz;
 v_monto bigint; v_moneda text := upper(nullif(p->>'moneda','')); v_factura text := nullif(p->>'factura',''); v_oferta text := nullif(p->>'oferta',''); v_uid text := nullif(p->>'usuario_id','');
 e uuid; s routero_private.suscripciones%rowtype; n routero_private.suscripciones%rowtype; v_op uuid; accion text; pago routero_private.suscripcion_pagos%rowtype;
begin
 if jsonb_typeof(p) is distinct from 'object' or v_id is null or v_id !~ '^evt_[A-Za-z0-9_]{1,200}$'
  or v_tipo is null or length(v_tipo) not between 1 and 100
  or (v_cliente is not null and v_cliente !~ '^cus_[A-Za-z0-9]{1,200}$')
  or (v_sub is not null and v_sub !~ '^sub_[A-Za-z0-9]{1,200}$')
  or (v_factura is not null and v_factura !~ '^in_[A-Za-z0-9]{1,200}$') then
 raise exception 'Invalid Stripe event' using errcode='22023'; end if;
 insert into routero_private.stripe_eventos(id,tipo) values (v_id,v_tipo) on conflict (id) do nothing;
 if not found then return jsonb_build_object('duplicado',true); end if;
 v_op := md5('stripe:' || v_id)::uuid;
 -- Stripe's own ids first (subscription, then customer); metadata/client_reference_id only for a company not linked yet.
 if v_sub is not null then select empresa_id into e from routero_private.suscripciones where stripe_suscripcion = v_sub; end if;
 if e is null and v_cliente is not null then select empresa_id into e from routero_private.suscripciones where stripe_cliente = v_cliente limit 1; end if;
 if e is null and (p->>'empresa_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then e := (p->>'empresa_id')::uuid; end if;
 if e is not null then
  perform pg_advisory_xact_lock(hashtextextended(e::text,9406));
  select * into s from routero_private.suscripciones where empresa_id = e for update;
  if not found or routero_private.empresa_en_borrado(e) then e := null; end if;
 end if;
 if e is null then
  accion := case when v_tipo in ('charge.refunded','charge.dispute.created','radar.early_fraud_warning.created') then 'riesgo_sin_empresa' else 'sin_empresa' end;
  update routero_private.stripe_eventos set resultado = jsonb_build_object('accion',accion) where id = v_id;
  return jsonb_build_object('accion',accion);
 end if;
 update routero_private.stripe_eventos set empresa_id = e where id = v_id;
 -- Una empresa ya ligada a un cliente de Stripe solo acepta eventos de ese cliente.
 if s.stripe_cliente is not null and v_cliente is not null and s.stripe_cliente <> v_cliente then
  update routero_private.stripe_eventos set resultado = jsonb_build_object('accion','cliente_distinto') where id = v_id;
  return jsonb_build_object('accion','cliente_distinto');
 end if;
 if v_ciclo is not null and v_ciclo not in ('mensual','anual') then v_ciclo := null; end if;
 if v_plan is not null and not exists (select 1 from routero_private.planes x where x.id = v_plan and x.activo and x.id <> 'prueba') then v_plan := null; end if;
 if (p->>'periodo_fin') ~ '^[0-9]{9,11}$' then v_fin := to_timestamp((p->>'periodo_fin')::bigint); end if;
 if (p->>'monto_centavos') ~ '^[0-9]{1,9}$' then v_monto := (p->>'monto_centavos')::bigint; end if;
 if v_moneda is not null and v_moneda !~ '^[A-Z]{3}$' then v_moneda := null; end if;
 n := s;
 if v_tipo = 'checkout.session.completed' then
  n.stripe_cliente := coalesce(v_cliente, n.stripe_cliente); n.stripe_suscripcion := coalesce(v_sub, n.stripe_suscripcion);
  n.ciclo := coalesce(v_ciclo, n.ciclo); accion := 'stripe_checkout';
  -- New-customer offer: remember who used it (one-way hashes) so it can be used once per business, even after deletions.
  if v_oferta is not null and v_oferta ~ '^[a-z0-9-]{1,60}$' then
   perform routero_private.canjear_oferta(v_oferta, e,
    case when v_uid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_uid::uuid end);
  end if;
 elsif v_tipo = 'invoice.paid' then
  if v_plan is null or v_fin is null then
   accion := 'stripe_payment_unmatched';
  else
   n.estado := 'activa'; n.plan_id := v_plan; n.ciclo := coalesce(v_ciclo, n.ciclo);
   n.proximo_cobro := case when s.estado = 'activa' and s.proximo_cobro is not null then greatest(s.proximo_cobro, v_fin) else v_fin end;
   n.stripe_cliente := coalesce(v_cliente, n.stripe_cliente); n.stripe_suscripcion := coalesce(v_sub, n.stripe_suscripcion);
   accion := 'stripe_payment';
  end if;
  if v_monto >= 1 and v_moneda is not null and v_factura is not null then
   insert into routero_private.suscripcion_pagos(empresa_id,id,monto_centavos,moneda,fecha,referencia,actor)
   values (e, md5('stripe-invoice:' || v_factura)::uuid, v_monto, v_moneda, now(), 'Stripe ' || v_factura, null)
   on conflict (empresa_id,id) do nothing;
  end if;
 elsif v_tipo = 'invoice.payment_failed' then
  accion := 'stripe_payment_failed';   -- el vencimiento lo decide el servidor con proximo_cobro + gracia
 elsif v_tipo in ('charge.refunded','charge.dispute.created','radar.early_fraud_warning.created') then
  -- Money at risk: history row only (no plan change); refunds and disputes are handled in Stripe by the operator.
  accion := case v_tipo when 'charge.refunded' then 'stripe_refund' when 'charge.dispute.created' then 'stripe_dispute' else 'stripe_fraud_warning' end;
 elsif v_tipo in ('customer.subscription.updated','customer.subscription.deleted') then
  if v_sub is null or v_sub is distinct from s.stripe_suscripcion then
   update routero_private.stripe_eventos set resultado = jsonb_build_object('accion','otra_suscripcion') where id = v_id;
   return jsonb_build_object('accion','otra_suscripcion');
  end if;
  if v_tipo = 'customer.subscription.deleted' then n.estado := 'cancelada'; accion := 'stripe_subscription_ended';
  else n.plan_id := coalesce(v_plan, n.plan_id); n.ciclo := coalesce(v_ciclo, n.ciclo); accion := 'stripe_subscription_updated'; end if;
 else
  update routero_private.stripe_eventos set resultado = jsonb_build_object('accion','ignorado') where id = v_id;
  return jsonb_build_object('accion','ignorado');
 end if;
 if (n.plan_id, n.estado, n.ciclo, n.proximo_cobro, n.stripe_cliente, n.stripe_suscripcion)
    is distinct from (s.plan_id, s.estado, s.ciclo, s.proximo_cobro, s.stripe_cliente, s.stripe_suscripcion) then
  update routero_private.suscripciones set plan_id = n.plan_id, estado = n.estado, ciclo = n.ciclo, proximo_cobro = n.proximo_cobro,
   stripe_cliente = n.stripe_cliente, stripe_suscripcion = n.stripe_suscripcion, version = version + 1, actualizada_en = now()
  where empresa_id = e returning * into n;
 end if;
 insert into routero_private.suscripcion_historial(empresa_id,actor,accion,antes,despues,motivo,op_id,solicitud)
 values (e, null, accion, to_jsonb(s), to_jsonb(n), 'Stripe ' || v_tipo || ' ' || v_id, v_op, p)
 on conflict (empresa_id,op_id) do nothing;
 update routero_private.stripe_eventos set resultado = jsonb_build_object('accion',accion) where id = v_id;
 return jsonb_build_object('accion',accion,'empresa_id',e);
end $_$;
