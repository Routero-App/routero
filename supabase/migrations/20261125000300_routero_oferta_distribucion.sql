-- Distribution new-customer offer: US$69 TOTAL, paid once up front, covering the first 2 months; then the normal US$99/month.
-- Stripe mechanism (built in supabase/functions/_shared/stripe.mjs): subscription Checkout with the normal monthly price, a one-time
-- price line for the offer and trial_end = now + 2 months, so Stripe charges the one-time lines now and starts recurring billing later.
-- Eligibility is decided HERE (never by the client): no earlier paid subscription for the business, not on a founding plan, and the
-- account / e-mail (one-way hashes only) never used the offer. The redemption ledger survives deleting companies and accounts.
-- OFF until the operator sets the Stripe price and activates it (routero_operador_oferta). See sitio-venta/COBROS.md.
begin;

create table routero_private.ofertas (
 id text primary key check (id ~ '^[a-z0-9-]{1,60}$'),
 plan_id text not null references routero_private.planes(id),
 ciclo text not null default 'mensual' check (ciclo = 'mensual'),
 monto_centavos integer not null check (monto_centavos between 1 and 100000000),
 meses integer not null check (meses between 1 and 12),
 stripe_precio text check (stripe_precio ~ '^price_[A-Za-z0-9]{1,200}$'),
 activa boolean not null default false,
 solo_clientes_nuevos boolean not null default true,
 check (not activa or stripe_precio is not null)
);
insert into routero_private.ofertas(id, plan_id, ciclo, monto_centavos, meses) values ('distribucion-2m-69', 'distribucion', 'mensual', 6900, 2);

-- Ledger of redemptions: hashes only (no readable e-mail). empresa_id is nulled when the business is deleted; the rows stay.
create table routero_private.ofertas_canjeadas (
 id bigint generated always as identity primary key,
 oferta_id text not null references routero_private.ofertas(id),
 empresa_id uuid references public.empresas(id) on delete set null,
 usuario_huella text check (usuario_huella ~ '^[0-9a-f]{64}$'),
 correo_huella text check (correo_huella ~ '^[0-9a-f]{64}$'),
 creada_en timestamptz not null default now()
);
create unique index ofertas_canjeadas_usuario on routero_private.ofertas_canjeadas(oferta_id, usuario_huella) where usuario_huella is not null;
create index ofertas_canjeadas_correo on routero_private.ofertas_canjeadas(oferta_id, correo_huella) where correo_huella is not null;
revoke all on routero_private.ofertas, routero_private.ofertas_canjeadas from public, anon, authenticated, service_role;
alter table routero_private.ofertas enable row level security;
alter table routero_private.ofertas_canjeadas enable row level security;

-- Reason the offer cannot be used for this business and the calling user, or null when it can. Internal: callers expose only a generic code.
create function routero_private.oferta_elegible(p_empresa uuid, p_oferta text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare o routero_private.ofertas%rowtype; s routero_private.suscripciones%rowtype; v_creador uuid; v_yo uuid := auth.uid();
 us text[] := '{}'; cs text[] := '{}'; u uuid; h text; c text;
begin
 select * into o from routero_private.ofertas where id = p_oferta;
 if not found or not o.activa or o.stripe_precio is null then return 'inactiva'; end if;
 select * into s from routero_private.suscripciones where empresa_id = p_empresa;
 if not found then return 'sin_empresa'; end if;
 if s.stripe_suscripcion is not null or exists (select 1 from routero_private.suscripcion_pagos x where x.empresa_id = p_empresa) then return 'ya_suscrita'; end if;
 if s.plan_id like '%-fundador' then return 'plan_fundador'; end if;
 select creador_id into v_creador from public.empresas where id = p_empresa;
 -- The calling user and the business creator: account and normalized e-mail hashes.
 foreach u in array array[v_yo, v_creador] loop
  if u is not null then
   h := routero_private.huella('usuario', u::text);
   c := routero_private.huella('correo', routero_private.correo_normalizado((select a.email from auth.users a where a.id = u)));
   if h is not null then us := us || h; end if;
   if c is not null then cs := cs || c; end if;
  end if;
 end loop;
 if exists (select 1 from routero_private.ofertas_canjeadas k where k.oferta_id = o.id and (k.usuario_huella = any(us) or k.correo_huella = any(cs))) then return 'ya_usada'; end if;
 -- Another business created by the same person that already paid.
 if exists (select 1 from public.empresas e2 join routero_private.suscripciones s2 on s2.empresa_id = e2.id
   where e2.id <> p_empresa and e2.creador_id in (v_yo, v_creador) and e2.creador_id is not null
   and (s2.stripe_suscripcion is not null or exists (select 1 from routero_private.suscripcion_pagos x where x.empresa_id = e2.id))) then return 'historial'; end if;
 return null;
end $$;
revoke all on function routero_private.oferta_elegible(uuid, text) from public, anon, authenticated;

-- Record a redemption: the business creator and the user who started the checkout (hashes only). Idempotent.
create function routero_private.canjear_oferta(p_oferta text, p_empresa uuid, p_usuario uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
 if not exists (select 1 from routero_private.ofertas where id = p_oferta) then return; end if;
 foreach u in array array[(select creador_id from public.empresas where id = p_empresa), p_usuario] loop
  if u is not null then
   insert into routero_private.ofertas_canjeadas(oferta_id, empresa_id, usuario_huella, correo_huella)
   values (p_oferta, p_empresa, routero_private.huella('usuario', u::text),
    routero_private.huella('correo', routero_private.correo_normalizado((select a.email from auth.users a where a.id = u))))
   on conflict do nothing;
  end if;
 end loop;
end $$;
revoke all on function routero_private.canjear_oferta(text, uuid, uuid) from public, anon, authenticated;

-- Does the owner see the offer on the billing screen? Generic answer only: no reason is exposed.
create function public.routero_oferta_disponible(p_empresa uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o routero_private.ofertas%rowtype;
begin
 if not routero_private.puede(p_empresa, 'config:empresa') then
  raise exception 'Company management access required' using errcode = '42501'; end if;
 if not routero_private.pagos_habilitados() or routero_private.empresa_en_borrado(p_empresa) then return jsonb_build_object('disponible', false); end if;
 for o in select * from routero_private.ofertas where activa order by id loop
  if routero_private.oferta_elegible(p_empresa, o.id) is null
   and exists (select 1 from routero_private.planes p where p.id = o.plan_id and p.activo and p.stripe_mensual is not null) then
   return jsonb_build_object('disponible', true, 'oferta_id', o.id, 'plan_id', o.plan_id, 'monto_centavos', o.monto_centavos, 'meses', o.meses);
  end if;
 end loop;
 return jsonb_build_object('disponible', false);
end $$;
revoke all on function public.routero_oferta_disponible(uuid) from public, anon;
grant execute on function public.routero_oferta_disponible(uuid) to authenticated;

-- Checkout data: same function plus the optional offer. Replaced (new signature) with the same grants.
drop function public.routero_checkout_datos(uuid, text, text, boolean, jsonb);
create function public.routero_checkout_datos(p_empresa uuid, p_plan text, p_ciclo text, p_asistencia boolean, p_consentimiento jsonb, p_oferta text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s routero_private.suscripciones%rowtype; p routero_private.planes%rowtype; est jsonb; activos integer; extras integer := 0;
 precio text; precio_extra text; correo text; o routero_private.ofertas%rowtype; r jsonb;
begin
 if not routero_private.puede(p_empresa,'config:empresa') then
 raise exception 'Company management access required' using errcode='42501'; end if;
 if not routero_private.pagos_habilitados() then raise exception 'Online payments are not enabled yet' using errcode='55000'; end if;
 if p_ciclo is null or p_ciclo not in ('mensual','anual') then raise exception 'Invalid billing cycle' using errcode='22023'; end if;
 if jsonb_typeof(p_consentimiento) is distinct from 'object' or (p_consentimiento->>'terminos') is distinct from 'true'
  or (p_consentimiento->>'privacidad') is distinct from 'true' or (p_consentimiento->>'recurrente') is distinct from 'true' then
 raise exception 'Accept the Terms, the Privacy Policy and the recurring charge first' using errcode='22023'; end if;
 if routero_private.empresa_en_borrado(p_empresa) then raise exception 'Company unavailable' using errcode='55000'; end if;
 select * into s from routero_private.suscripciones where empresa_id = p_empresa;
 if not found then raise exception 'Company unavailable' using errcode='55000'; end if;
 if s.estado = 'suspendida' then raise exception 'This account is suspended; contact support' using errcode='55000'; end if;
 est := routero_private.estado_suscripcion(p_empresa);
 if s.stripe_suscripcion is not null and est->>'estado' = 'activa' then
 raise exception 'Already subscribed; use Manage billing' using errcode='55000'; end if;
 select * into p from routero_private.planes where id = p_plan;
 if not found or not routero_private.plan_comprable(p_empresa, p) then raise exception 'Plan unavailable' using errcode='22023'; end if;
 if p_oferta is not null then
  select * into o from routero_private.ofertas where id = p_oferta;
  if not found or o.plan_id is distinct from p.id or p_ciclo <> o.ciclo or routero_private.oferta_elegible(p_empresa, p_oferta) is not null then
   raise exception 'This offer is not available for this business' using errcode='22023'; end if;
 end if;
 precio := case p_ciclo when 'anual' then p.stripe_anual else p.stripe_mensual end;
 if precio is null then raise exception 'Plan not available online yet' using errcode='22023'; end if;
 select count(*) into activos from public.membresias m where m.empresa_id = p_empresa and m.activa;
 if p.usuarios is not null then extras := greatest(0, activos - p.usuarios); end if;
 precio_extra := case p_ciclo when 'anual' then p.stripe_extra_anual else p.stripe_extra_mensual end;
 if extras > 0 and precio_extra is null then raise exception 'Extra people are not available online for this plan yet' using errcode='22023'; end if;
 if p_oferta is not null and extras > 0 and p.persona_extra_centavos is null then raise exception 'This offer is not available for this business' using errcode='22023'; end if;
 if coalesce(p_asistencia,false) and p.stripe_asistencia is null then raise exception 'Assisted setup is not available online yet' using errcode='22023'; end if;
 select u.email into correo from auth.users u where u.id = auth.uid();
 r := jsonb_build_object('empresa_id',p_empresa,'empresa',(select e.nombre from public.empresas e where e.id=p_empresa),
  'plan_id',p.id,'ciclo',p_ciclo,'precio',precio,'extras',extras,'precio_extra',case when extras>0 then precio_extra end,
  'asistencia',case when coalesce(p_asistencia,false) then p.stripe_asistencia end,
  'cliente',s.stripe_cliente,'correo',correo,'usuario_id',auth.uid());
 if p_oferta is not null then
  r := r || jsonb_build_object('oferta_id', o.id, 'oferta_precio', o.stripe_precio, 'oferta_monto_centavos', o.monto_centavos, 'oferta_meses', o.meses,
   'trial_end', extract(epoch from now() + make_interval(months => o.meses))::bigint,
   'extra_centavos_promo', case when extras > 0 then p.persona_extra_centavos * o.meses end);
 end if;
 return r;
end $$;
revoke all on function public.routero_checkout_datos(uuid,text,text,boolean,jsonb,text) from public,anon;
grant execute on function public.routero_checkout_datos(uuid,text,text,boolean,jsonb,text) to authenticated;

-- Webhook: same as 20261125000200 plus recording the offer redemption on checkout.session.completed.
create or replace function public.routero_stripe_evento(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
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
 if (p->>'empresa_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then e := (p->>'empresa_id')::uuid; end if;
 if e is null and v_sub is not null then select empresa_id into e from routero_private.suscripciones where stripe_suscripcion = v_sub; end if;
 if e is null and v_cliente is not null then select empresa_id into e from routero_private.suscripciones where stripe_cliente = v_cliente limit 1; end if;
 if e is not null then
  perform pg_advisory_xact_lock(hashtextextended(e::text,9406));
  select * into s from routero_private.suscripciones where empresa_id = e for update;
  if not found or routero_private.empresa_en_borrado(e) then e := null; end if;
 end if;
 if e is null then
  update routero_private.stripe_eventos set resultado = jsonb_build_object('accion','sin_empresa') where id = v_id;
  return jsonb_build_object('accion','sin_empresa');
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
end $$;
revoke all on function public.routero_stripe_evento(jsonb) from public,anon,authenticated;
grant execute on function public.routero_stripe_evento(jsonb) to service_role;

-- Operator: set the Stripe one-time price of an offer and switch it on or off (null price keeps the saved one).
create function public.routero_operador_oferta(p_oferta text, p_stripe_precio text, p_activa boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o routero_private.ofertas%rowtype; v_precio text;
begin
 perform routero_private.exigir_operador();
 select * into o from routero_private.ofertas where id = p_oferta for update;
 if not found then raise exception 'Unknown offer' using errcode = '22023'; end if;
 if p_stripe_precio is not null and p_stripe_precio !~ '^price_[A-Za-z0-9]{1,200}$' then raise exception 'Invalid Stripe price id' using errcode = '22023'; end if;
 v_precio := coalesce(p_stripe_precio, o.stripe_precio);
 if p_activa is true and v_precio is null then raise exception 'Set the Stripe price before activating the offer' using errcode = '22023'; end if;
 update routero_private.ofertas set stripe_precio = v_precio, activa = coalesce(p_activa, activa) where id = p_oferta returning * into o;
 return jsonb_build_object('id', o.id, 'plan_id', o.plan_id, 'monto_centavos', o.monto_centavos, 'meses', o.meses, 'stripe_precio', o.stripe_precio, 'activa', o.activa);
end $$;
revoke all on function public.routero_operador_oferta(text, text, boolean) from public, anon;
grant execute on function public.routero_operador_oferta(text, text, boolean) to authenticated;

commit;
