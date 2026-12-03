-- Stripe, Dec 3 2026 (Matias, Dec 2: "organiza eso", "cambia eso", "cambialo"):
-- 1) Disputes and early fraud warnings reach this function with the customer (the webhook looks it up from the payment), so they
--    are recorded in the company's history instead of 'riesgo_sin_empresa' (no SQL change needed for that).
-- 2) A full refund of the charge that paid the current period ends the plan, as the Refund & Cancellation Policy says
--    ('stripe_refund_end' + 'cancelar': the webhook cancels the subscription in Stripe; customer.subscription.deleted then makes the
--    company read-only). Partial refunds and refunds of older invoices stay history-only.
-- 3) A subscription set to end (cancel at period end / cancel_at) is stored in suscripciones.cancela_en and returned by
--    estado_suscripcion, so "My plan" can say when it ends. Cleared when the customer resumes it or when it ends.
-- A repeated event now returns the first result (plus 'duplicado'), so a failed cancellation in Stripe is retried by Stripe's retry.

alter table routero_private.suscripciones add column cancela_en timestamptz;

CREATE OR REPLACE FUNCTION routero_private.estado_suscripcion(e uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select jsonb_build_object('empresa_id',s.empresa_id,'plan_id',p.id,'plan',p.nombre,'estado',x.estado,
 'inicio',s.inicio,'fin_prueba',s.fin_prueba,'proximo_cobro',s.proximo_cobro,'version',s.version,
 'cancela_en',case when x.estado='activa' then s.cancela_en end,
 'gracia_hasta',x.limite+make_interval(days=>p.gracia_dias),
 'solo_lectura',x.estado in ('suspendida','cancelada') or (x.estado='vencida' and (x.limite is null or now()>=x.limite+make_interval(days=>p.gracia_dias))),
 'dias_prueba',case when s.fin_prueba is not null then greatest(0,ceil(extract(epoch from (s.fin_prueba-now()))/86400)) end,
 'usuarios',p.usuarios,'dispositivos',p.dispositivos,'modulos',p.modulos,'contacto',p.contacto,
 'alta_centavos',p.alta_centavos,'mensual_centavos',p.mensual_centavos,'moneda',p.moneda,
 'prueba_negada',case when x.estado='vencida' then s.prueba_negada end,
 'usuarios_usados',(select count(*) from public.membresias m where m.empresa_id=e and m.activa),
 'dispositivos_usados',(select count(*) from routero_private.suscripcion_dispositivos d where d.empresa_id=e and d.activo))
 from routero_private.suscripciones s join routero_private.planes p on p.id=s.plan_id
 cross join lateral (select case when s.estado='prueba' and s.fin_prueba<=now() then 'vencida'
 when s.estado='activa' and s.proximo_cobro<=now() then 'vencida' else s.estado end estado,
 case when s.estado='prueba' then s.fin_prueba else s.proximo_cobro end limite) x where s.empresa_id=e
$$;

CREATE OR REPLACE FUNCTION public.routero_stripe_evento(p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare v_id text := p->>'id'; v_tipo text := p->>'tipo';
 v_cliente text := nullif(p->>'cliente',''); v_sub text := nullif(p->>'suscripcion','');
 v_plan text := nullif(p->>'plan_id',''); v_ciclo text := nullif(p->>'ciclo',''); v_fin timestamptz;
 v_monto bigint; v_moneda text := upper(nullif(p->>'moneda','')); v_factura text := nullif(p->>'factura',''); v_oferta text := nullif(p->>'oferta',''); v_uid text := nullif(p->>'usuario_id',''); v_cancela timestamptz; v_cancelar text;
 e uuid; s routero_private.suscripciones%rowtype; n routero_private.suscripciones%rowtype; v_op uuid; accion text; pago routero_private.suscripcion_pagos%rowtype;
begin
 if jsonb_typeof(p) is distinct from 'object' or v_id is null or v_id !~ '^evt_[A-Za-z0-9_]{1,200}$'
  or v_tipo is null or length(v_tipo) not between 1 and 100
  or (v_cliente is not null and v_cliente !~ '^cus_[A-Za-z0-9]{1,200}$')
  or (v_sub is not null and v_sub !~ '^sub_[A-Za-z0-9]{1,200}$')
  or (v_factura is not null and v_factura !~ '^in_[A-Za-z0-9]{1,200}$') then
 raise exception 'Invalid Stripe event' using errcode='22023'; end if;
 insert into routero_private.stripe_eventos(id,tipo) values (v_id,v_tipo) on conflict (id) do nothing;
 -- A repeated event returns what the first delivery decided, so a cancellation that failed in Stripe is retried.
 if not found then return coalesce((select resultado from routero_private.stripe_eventos where id = v_id),'{}'::jsonb) || jsonb_build_object('duplicado',true); end if;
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
 if (p->>'cancela_en') ~ '^[0-9]{9,11}$' then v_cancela := to_timestamp((p->>'cancela_en')::bigint); end if;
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
 elsif v_tipo = 'charge.refunded' then
  accion := 'stripe_refund';
  -- Refund & Cancellation Policy: a full refund of the charge that paid the current period ends access when the refund is made.
  -- The charge must be fully refunded and its invoice must be the company's latest Stripe payment; partial refunds and refunds of
  -- older invoices (billing errors) only go to the history. The webhook cancels the subscription in Stripe and Stripe's
  -- customer.subscription.deleted makes the company read-only (one path for every end of a plan).
  if (p->>'reembolso_total') = 'true' and v_factura is not null and s.stripe_suscripcion is not null and s.estado in ('activa','vencida')
     and 'Stripe ' || v_factura = (select x.referencia from routero_private.suscripcion_pagos x
       where x.empresa_id = e and x.referencia like 'Stripe in\_%' order by x.fecha desc limit 1) then
   accion := 'stripe_refund_end'; v_cancelar := s.stripe_suscripcion;
  end if;
 elsif v_tipo in ('charge.dispute.created','radar.early_fraud_warning.created') then
  -- Money at risk: history row only (no plan change); disputes are answered in Stripe by the operator.
  accion := case v_tipo when 'charge.dispute.created' then 'stripe_dispute' else 'stripe_fraud_warning' end;
 elsif v_tipo in ('customer.subscription.updated','customer.subscription.deleted') then
  if v_sub is null or v_sub is distinct from s.stripe_suscripcion then
   update routero_private.stripe_eventos set resultado = jsonb_build_object('accion','otra_suscripcion') where id = v_id;
   return jsonb_build_object('accion','otra_suscripcion');
  end if;
  if v_tipo = 'customer.subscription.deleted' then n.estado := 'cancelada'; n.cancela_en := null; accion := 'stripe_subscription_ended';
  else n.plan_id := coalesce(v_plan, n.plan_id); n.ciclo := coalesce(v_ciclo, n.ciclo);
   n.cancela_en := v_cancela;   -- set to end (portal "cancel" or cancel_at), or null again when the customer resumes it
   accion := 'stripe_subscription_updated'; end if;
 else
  update routero_private.stripe_eventos set resultado = jsonb_build_object('accion','ignorado') where id = v_id;
  return jsonb_build_object('accion','ignorado');
 end if;
 if (n.plan_id, n.estado, n.ciclo, n.proximo_cobro, n.stripe_cliente, n.stripe_suscripcion, n.cancela_en)
    is distinct from (s.plan_id, s.estado, s.ciclo, s.proximo_cobro, s.stripe_cliente, s.stripe_suscripcion, s.cancela_en) then
  update routero_private.suscripciones set plan_id = n.plan_id, estado = n.estado, ciclo = n.ciclo, proximo_cobro = n.proximo_cobro,
   stripe_cliente = n.stripe_cliente, stripe_suscripcion = n.stripe_suscripcion, cancela_en = n.cancela_en, version = version + 1, actualizada_en = now()
  where empresa_id = e returning * into n;
 end if;
 insert into routero_private.suscripcion_historial(empresa_id,actor,accion,antes,despues,motivo,op_id,solicitud)
 values (e, null, accion, to_jsonb(s), to_jsonb(n), 'Stripe ' || v_tipo || ' ' || v_id, v_op, p)
 on conflict (empresa_id,op_id) do nothing;
 update routero_private.stripe_eventos set resultado = jsonb_build_object('accion',accion)
  || case when v_cancelar is not null then jsonb_build_object('cancelar',v_cancelar) else '{}'::jsonb end where id = v_id;
 return jsonb_build_object('accion',accion,'empresa_id',e)
  || case when v_cancelar is not null then jsonb_build_object('cancelar',v_cancelar) else '{}'::jsonb end;
end $_$;
