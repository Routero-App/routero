-- Oferta de clientes nuevos de Distribución, aplicada automáticamente en Stripe Checkout (ver sitio-venta/COBROS.md y legal/terminos.md §5).
-- US$69 en TOTAL, un solo pago, por los dos primeros meses pagados de Distribución (hasta 7 personas); después US$99 al mes.
-- Mecanismo en Stripe (lo arma la Edge Function crear-checkout): línea recurrente mensual + un precio de pago único (oferta_precio) cobrado
-- en la primera factura, y subscription_data.trial_end = hasta (calculado AQUÍ, en el servidor). APAGADA por defecto (oferta_activa = false).
-- La elegibilidad la decide solo este archivo: empresa sin pagos ni suscripción de Stripe y sin huellas en ofertas_usadas.
-- Privacidad: solo huellas SHA-256 con sal secreta (como pruebas_usadas); la tabla no tiene claves foráneas, así que sobrevive a eliminar
-- la empresa o la cuenta (prevención de abuso; una oferta por negocio aunque lo borre y lo cree de nuevo).
begin;

alter table routero_private.pagos
 add column oferta_activa boolean not null default false,
 add column oferta_precio text check (oferta_precio ~ '^price_[A-Za-z0-9]{1,200}$');

create table routero_private.ofertas_usadas (
 huella text primary key check (huella ~ '^[0-9a-f]{64}$'),
 creada_en timestamptz not null default now()
);
revoke all on routero_private.ofertas_usadas from public, anon, authenticated, service_role;
alter table routero_private.ofertas_usadas enable row level security;

-- Mismas reglas de siempre para 'usuario', 'correo' e 'ip'; las claves 'oferta-*' usan la sal de usuarios (que no se rota) y su propio prefijo.
create or replace function routero_private.huella(p_clave text, p_valor text) returns text
language sql stable security definer set search_path = '' as $$
 select encode(sha256(convert_to(s.valor || ':' || case when p_clave like 'oferta-%' then p_clave else left(p_clave, 1) end || ':' || p_valor, 'utf8')), 'hex')
 from routero_private.secretos s
 where s.clave = case when p_clave in ('usuario', 'correo') or p_clave like 'oferta-%' then 'sal_usuarios' else 'sal_ip' end
$$;
revoke all on function routero_private.huella(text, text) from public, anon, authenticated;

-- Huellas de la oferta de una empresa: la empresa, quien la creó y el correo normalizado de quien la creó (las que se conocen).
create function routero_private.oferta_huellas(e uuid) returns text[]
language sql stable security definer set search_path = '' as $$
 select array[routero_private.huella('oferta-empresa', e::text),
  case when m.creador_id is not null then routero_private.huella('oferta-usuario', m.creador_id::text) end,
  case when routero_private.correo_normalizado(u.email) is not null then routero_private.huella('oferta-correo', routero_private.correo_normalizado(u.email)) end]
 from public.empresas m left join auth.users u on u.id = m.creador_id where m.id = e
$$;
revoke all on function routero_private.oferta_huellas(uuid) from public, anon, authenticated;

create function routero_private.oferta_elegible(e uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare h text[]; s routero_private.suscripciones%rowtype;
begin
 if not coalesce((select oferta_activa and oferta_precio is not null from routero_private.pagos where id), false) then return false; end if;
 select * into s from routero_private.suscripciones where empresa_id = e;
 if not found or s.stripe_suscripcion is not null then return false; end if;
 if exists (select 1 from routero_private.suscripcion_pagos x where x.empresa_id = e) then return false; end if;
 h := routero_private.oferta_huellas(e);
 -- Sin sal no se puede comprobar el historial: se niega (falla cerrado).
 if h is null or h[1] is null then return false; end if;
 return not exists (select 1 from routero_private.ofertas_usadas o where o.huella = any (h));
end $$;
revoke all on function routero_private.oferta_elegible(uuid) from public, anon, authenticated;

-- Catálogo: lo de antes + oferta_disponible (solo con el cobro en línea encendido).
create or replace function public.routero_catalogo_planes(p_empresa uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare planes jsonb; s routero_private.suscripciones%rowtype; habil boolean := routero_private.pagos_habilitados();
begin
 if not routero_private.puede(p_empresa,'config:empresa') then
 raise exception 'Company management access required' using errcode='42501'; end if;
 select * into s from routero_private.suscripciones where empresa_id = p_empresa;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'nombre',p.nombre,'moneda',p.moneda,
 'mensual_centavos',p.mensual_centavos,'alta_centavos',p.alta_centavos,'asistencia_centavos',p.asistencia_centavos,
 'anual_centavos',p.anual_centavos,'persona_extra_centavos',p.persona_extra_centavos,
 'usuarios',p.usuarios,'modulos',p.modulos,'version',p.version,'propio',not p.visible_en_web,
 'en_linea',habil and p.stripe_mensual is not null,'en_linea_anual',habil and p.stripe_anual is not null and p.anual_centavos is not null)
 order by p.mensual_centavos,p.id),'[]') into planes
 from (select * from routero_private.planes x where routero_private.plan_comprable(p_empresa, x) order by mensual_centavos,id limit 50) p;
 return jsonb_build_object('planes',planes,'actual',routero_private.estado_suscripcion(p_empresa),'pagos_habilitados',habil,
  'facturacion',s.stripe_cliente is not null,'ciclo',s.ciclo,
  'oferta_disponible',habil and routero_private.oferta_elegible(p_empresa)
   and exists (select 1 from routero_private.planes d where d.id = 'distribucion' and d.stripe_mensual is not null and routero_private.plan_comprable(p_empresa, d)));
end $$;
revoke all on function public.routero_catalogo_planes(uuid) from public,anon;
grant execute on function public.routero_catalogo_planes(uuid) to authenticated;

-- Datos para crear la sesión de Checkout: ahora con p_oferta (último parámetro, por defecto false). Se reemplaza la función de 5 parámetros.
drop function public.routero_checkout_datos(uuid,text,text,boolean,jsonb);
create function public.routero_checkout_datos(p_empresa uuid, p_plan text, p_ciclo text, p_asistencia boolean, p_consentimiento jsonb, p_oferta boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare s routero_private.suscripciones%rowtype; p routero_private.planes%rowtype; est jsonb; activos integer; extras integer := 0;
 precio text; precio_extra text; correo text; v_oferta jsonb := null; v_precio_oferta text;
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
 precio := case p_ciclo when 'anual' then p.stripe_anual else p.stripe_mensual end;
 if precio is null then raise exception 'Plan not available online yet' using errcode='22023'; end if;
 if coalesce(p_oferta,false) then
 -- Oferta de clientes nuevos: solo Distribución mensual, y la elegibilidad se decide aquí (nunca en el navegador ni en la Edge Function).
 if p.id <> 'distribucion' or p_ciclo <> 'mensual' or not routero_private.oferta_elegible(p_empresa) then
  raise exception 'Offer not available for this business' using errcode='22023'; end if;
 select oferta_precio into v_precio_oferta from routero_private.pagos where id;
 -- Minuto entero: la misma petición repetida dentro del minuto lleva el mismo trial_end (idempotencia de Stripe).
 v_oferta := jsonb_build_object('precio',v_precio_oferta,'hasta',extract(epoch from date_trunc('minute', now() + interval '2 months'))::bigint);
 end if;
 select count(*) into activos from public.membresias m where m.empresa_id = p_empresa and m.activa;
 if p.usuarios is not null then extras := greatest(0, activos - p.usuarios); end if;
 precio_extra := case p_ciclo when 'anual' then p.stripe_extra_anual else p.stripe_extra_mensual end;
 if extras > 0 and precio_extra is null then raise exception 'Extra people are not available online for this plan yet' using errcode='22023'; end if;
 if coalesce(p_asistencia,false) and p.stripe_asistencia is null then raise exception 'Assisted setup is not available online yet' using errcode='22023'; end if;
 select u.email into correo from auth.users u where u.id = auth.uid();
 return jsonb_build_object('empresa_id',p_empresa,'empresa',(select e.nombre from public.empresas e where e.id=p_empresa),
  'plan_id',p.id,'ciclo',p_ciclo,'precio',precio,'extras',extras,'precio_extra',case when extras>0 then precio_extra end,
  'asistencia',case when coalesce(p_asistencia,false) then p.stripe_asistencia end,
  'cliente',s.stripe_cliente,'correo',correo,'usuario_id',auth.uid(),'oferta',v_oferta);
end $$;
revoke all on function public.routero_checkout_datos(uuid,text,text,boolean,jsonb,boolean) from public,anon;
grant execute on function public.routero_checkout_datos(uuid,text,text,boolean,jsonb,boolean) to authenticated;

-- Eventos del webhook: igual que antes (la oferta se gasta con el disparador de suscripcion_pagos, abajo).
create or replace function public.routero_stripe_evento(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_id text := p->>'id'; v_tipo text := p->>'tipo';
 v_cliente text := nullif(p->>'cliente',''); v_sub text := nullif(p->>'suscripcion','');
 v_plan text := nullif(p->>'plan_id',''); v_ciclo text := nullif(p->>'ciclo',''); v_fin timestamptz;
 v_monto bigint; v_moneda text := upper(nullif(p->>'moneda','')); v_factura text := nullif(p->>'factura','');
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

-- Operador: encender o apagar el cobro en línea y la oferta (y leer el estado). Omitir un parámetro lo conserva; p_oferta_precio = '' lo borra.
drop function public.routero_operador_pagos(boolean);
create function public.routero_operador_pagos(p_habilitado boolean default null, p_oferta_activa boolean default null, p_oferta_precio text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_precio text;
begin
 perform routero_private.exigir_operador();
 if p_oferta_precio is not null then
  v_precio := nullif(btrim(p_oferta_precio), '');
  if v_precio is not null and v_precio !~ '^price_[A-Za-z0-9]{1,200}$' then raise exception 'Invalid Stripe price id' using errcode='22023'; end if;
  update routero_private.pagos set oferta_precio = v_precio, oferta_activa = oferta_activa and v_precio is not null, actualizado_en = now() where id;
 end if;
 if p_oferta_activa is not null then
  if p_oferta_activa and (select oferta_precio from routero_private.pagos where id) is null then
   raise exception 'Set the Stripe price of the offer first' using errcode='22023'; end if;
  update routero_private.pagos set oferta_activa = p_oferta_activa, actualizado_en = now() where id;
 end if;
 if p_habilitado is not null then
  update routero_private.pagos set habilitado = p_habilitado, actualizado_en = now() where id;
 end if;
 return (select jsonb_build_object('habilitado',habilitado,'actualizado_en',actualizado_en,'oferta_activa',oferta_activa,'oferta_precio',oferta_precio) from routero_private.pagos where id);
end $$;
revoke all on function public.routero_operador_pagos(boolean,boolean,text) from public,anon;
grant execute on function public.routero_operador_pagos(boolean,boolean,text) to authenticated;


-- "Never had a paid Routero subscription" (Terms §5): ANY recorded payment (Stripe or manual, with or without the offer) spends
-- the offer for this business, its creator and the creator's email, so deleting and recreating the business doesn't bring it back.
create function routero_private.gastar_oferta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.monto_centavos >= 1 then
  insert into routero_private.ofertas_usadas(huella)
  select h from unnest(routero_private.oferta_huellas(new.empresa_id)) h where h is not null on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function routero_private.gastar_oferta() from public, anon, authenticated;
create trigger gastar_oferta after insert on routero_private.suscripcion_pagos for each row execute function routero_private.gastar_oferta();
-- Payments recorded before this migration also count.
insert into routero_private.ofertas_usadas(huella)
select h from (select distinct empresa_id from routero_private.suscripcion_pagos where monto_centavos >= 1) x,
 unnest(routero_private.oferta_huellas(x.empresa_id)) h where h is not null on conflict do nothing;

commit;
