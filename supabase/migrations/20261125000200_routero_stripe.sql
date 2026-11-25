-- Cobro en línea con Stripe Checkout (alojado por Stripe). Ver sitio-venta/COBROS.md.
-- APAGADO por defecto: routero_private.pagos.habilitado = false hasta que el operador lo encienda
-- (después de crear los precios en Stripe, poner sus price_... en cada plan y publicar Términos y Reembolsos).
-- Los datos de tarjeta nunca pasan por Routero. Las Edge Functions crear-checkout y portal-facturacion usan
-- el JWT de la persona; stripe-webhook usa la service role y solo llama a routero_stripe_evento.
begin;

-- Precios de Stripe por plan (los crea Matías en el panel de Stripe y los copia aquí desde el panel del operador).
alter table routero_private.planes
 add column stripe_mensual text check (stripe_mensual ~ '^price_[A-Za-z0-9]{1,200}$'),
 add column stripe_anual text check (stripe_anual ~ '^price_[A-Za-z0-9]{1,200}$'),
 add column stripe_extra_mensual text check (stripe_extra_mensual ~ '^price_[A-Za-z0-9]{1,200}$'),
 add column stripe_extra_anual text check (stripe_extra_anual ~ '^price_[A-Za-z0-9]{1,200}$'),
 add column stripe_asistencia text check (stripe_asistencia ~ '^price_[A-Za-z0-9]{1,200}$');

alter table routero_private.suscripciones
 add column stripe_cliente text check (stripe_cliente ~ '^cus_[A-Za-z0-9]{1,200}$'),
 add column stripe_suscripcion text unique check (stripe_suscripcion ~ '^sub_[A-Za-z0-9]{1,200}$'),
 add column ciclo text not null default 'mensual' check (ciclo in ('mensual','anual'));

-- Interruptor general del cobro en línea (una sola fila).
create table routero_private.pagos (
 id boolean primary key default true check (id),
 habilitado boolean not null default false,
 actualizado_en timestamptz not null default now()
);
insert into routero_private.pagos(id) values (true);

-- Cada evento de Stripe se procesa una sola vez (Stripe reintenta y puede repetir).
create table routero_private.stripe_eventos (
 id text primary key check (id ~ '^evt_[A-Za-z0-9_]{1,200}$'),
 tipo text not null check (length(tipo) between 1 and 100),
 empresa_id uuid references public.empresas(id) on delete cascade,
 recibido timestamptz not null default now(),
 resultado jsonb
);
create index on routero_private.stripe_eventos(empresa_id, recibido desc);

alter table routero_private.pagos enable row level security;
alter table routero_private.stripe_eventos enable row level security;
revoke all on routero_private.pagos, routero_private.stripe_eventos from public, anon, authenticated;

create function routero_private.pagos_habilitados() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select habilitado from routero_private.pagos where id), false)
$$;
revoke all on function routero_private.pagos_habilitados() from public, anon, authenticated;

-- Precio con cobro en línea: visible en la web, o el plan propio (fundador o tarifa acordada) que el operador asignó.
create function routero_private.plan_comprable(e uuid, p routero_private.planes) returns boolean language sql stable security definer set search_path='' as $$
 select p.activo and p.mensual_centavos is not null and p.alta_centavos is not null and p.id <> 'prueba'
  and (p.visible_en_web or p.id = (select s.plan_id from routero_private.suscripciones s where s.empresa_id = e))
$$;
revoke all on function routero_private.plan_comprable(uuid, routero_private.planes) from public, anon, authenticated;

-- Catálogo: lo de antes + anual, persona adicional, si se puede pagar en línea, el plan propio y si ya hay facturación.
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
  'facturacion',s.stripe_cliente is not null,'ciclo',s.ciclo);
end $$;
revoke all on function public.routero_catalogo_planes(uuid) from public,anon;
grant execute on function public.routero_catalogo_planes(uuid) to authenticated;

-- Datos para crear la sesión de Checkout. La llama crear-checkout con el JWT de la persona: aquí se decide todo
-- (permiso, plan, precio, personas adicionales); la Edge Function no elige precios.
create function public.routero_checkout_datos(p_empresa uuid, p_plan text, p_ciclo text, p_asistencia boolean, p_consentimiento jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare s routero_private.suscripciones%rowtype; p routero_private.planes%rowtype; est jsonb; activos integer; extras integer := 0;
 precio text; precio_extra text; correo text;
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
 select count(*) into activos from public.membresias m where m.empresa_id = p_empresa and m.activa;
 if p.usuarios is not null then extras := greatest(0, activos - p.usuarios); end if;
 precio_extra := case p_ciclo when 'anual' then p.stripe_extra_anual else p.stripe_extra_mensual end;
 if extras > 0 and precio_extra is null then raise exception 'Extra people are not available online for this plan yet' using errcode='22023'; end if;
 if coalesce(p_asistencia,false) and p.stripe_asistencia is null then raise exception 'Assisted setup is not available online yet' using errcode='22023'; end if;
 select u.email into correo from auth.users u where u.id = auth.uid();
 return jsonb_build_object('empresa_id',p_empresa,'empresa',(select e.nombre from public.empresas e where e.id=p_empresa),
  'plan_id',p.id,'ciclo',p_ciclo,'precio',precio,'extras',extras,'precio_extra',case when extras>0 then precio_extra end,
  'asistencia',case when coalesce(p_asistencia,false) then p.stripe_asistencia end,
  'cliente',s.stripe_cliente,'correo',correo,'usuario_id',auth.uid());
end $$;
revoke all on function public.routero_checkout_datos(uuid,text,text,boolean,jsonb) from public,anon;
grant execute on function public.routero_checkout_datos(uuid,text,text,boolean,jsonb) to authenticated;

-- Portal de facturación de Stripe (cambiar tarjeta, ver facturas, cancelar).
create function public.routero_portal_datos(p_empresa uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c text;
begin
 if not routero_private.puede(p_empresa,'config:empresa') then
 raise exception 'Company management access required' using errcode='42501'; end if;
 select stripe_cliente into c from routero_private.suscripciones where empresa_id = p_empresa;
 if c is null then raise exception 'No billing account yet' using errcode='55000'; end if;
 return jsonb_build_object('cliente',c);
end $$;
revoke all on function public.routero_portal_datos(uuid) from public,anon;
grant execute on function public.routero_portal_datos(uuid) to authenticated;

-- Eventos del webhook, ya verificados (firma) y resumidos por stripe-webhook. Solo service role.
-- p = {id, tipo, empresa_id?, cliente?, suscripcion?, plan_id?, ciclo?, periodo_fin? (epoch s), monto_centavos?, moneda?, factura?}
create function public.routero_stripe_evento(p jsonb) returns jsonb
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

-- Operador: guardar plan con los campos nuevos (omitirlos conserva lo guardado, como antes).
create or replace function public.routero_operador_guardar_plan(p_plan jsonb,p_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p routero_private.planes%rowtype; anterior jsonb;
begin
 perform routero_private.exigir_operador();
 if p_version is null or p_version<0 or jsonb_typeof(p_plan) is distinct from 'object' or
 p_plan-array['id','nombre','alta_centavos','mensual_centavos','moneda','usuarios','dispositivos','modulos','gracia_dias','contacto','activo','visible_en_web','asistencia_centavos',
  'anual_centavos','persona_extra_centavos','stripe_mensual','stripe_anual','stripe_extra_mensual','stripe_extra_anual','stripe_asistencia']<>'{}'
 then raise exception 'Invalid plan' using errcode='22023'; end if;
 select * into p from routero_private.planes where id=p_plan->>'id' for update;
 anterior:=case when found then to_jsonb(p) else null end;
 if (p_version=0 and anterior is not null) or (p_version>0 and (anterior is null or p.version is distinct from p_version))
 then raise exception 'Plan changed; refresh' using errcode='40001'; end if;
 p:=jsonb_populate_record(p,p_plan);
 if p.modulos is null or not p.modulos <@ array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar','sheets'] then raise exception 'Invalid modules' using errcode='22023'; end if;
 if p_version=0 then
 insert into routero_private.planes(id,nombre,alta_centavos,mensual_centavos,moneda,usuarios,dispositivos,modulos,gracia_dias,contacto,activo,visible_en_web,asistencia_centavos,
  anual_centavos,persona_extra_centavos,stripe_mensual,stripe_anual,stripe_extra_mensual,stripe_extra_anual,stripe_asistencia)
 values(p.id,p.nombre,p.alta_centavos,p.mensual_centavos,p.moneda,p.usuarios,p.dispositivos,p.modulos,p.gracia_dias,p.contacto,p.activo,coalesce(p.visible_en_web,false),p.asistencia_centavos,
  p.anual_centavos,p.persona_extra_centavos,p.stripe_mensual,p.stripe_anual,p.stripe_extra_mensual,p.stripe_extra_anual,p.stripe_asistencia);
 else
 update routero_private.planes set nombre=p.nombre,alta_centavos=p.alta_centavos,mensual_centavos=p.mensual_centavos,moneda=p.moneda,
 usuarios=p.usuarios,dispositivos=p.dispositivos,modulos=p.modulos,gracia_dias=p.gracia_dias,contacto=p.contacto,activo=p.activo,
 visible_en_web=p.visible_en_web,asistencia_centavos=p.asistencia_centavos,anual_centavos=p.anual_centavos,persona_extra_centavos=p.persona_extra_centavos,
 stripe_mensual=p.stripe_mensual,stripe_anual=p.stripe_anual,stripe_extra_mensual=p.stripe_extra_mensual,stripe_extra_anual=p.stripe_extra_anual,
 stripe_asistencia=p.stripe_asistencia,version=version+1 where id=p.id;
 end if;
 insert into routero_private.plan_historial(plan_id,actor,antes,despues)
 select p.id,auth.uid(),anterior,to_jsonb(x) from routero_private.planes x where id=p.id;
 return (select to_jsonb(x) from routero_private.planes x where id=p.id);
end $$;
revoke all on function public.routero_operador_guardar_plan(jsonb,integer) from public,anon;
grant execute on function public.routero_operador_guardar_plan(jsonb,integer) to authenticated;

-- Operador: encender o apagar el cobro en línea (y leer el estado).
create function public.routero_operador_pagos(p_habilitado boolean default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform routero_private.exigir_operador();
 if p_habilitado is not null then
  update routero_private.pagos set habilitado = p_habilitado, actualizado_en = now() where id;
 end if;
 return (select jsonb_build_object('habilitado',habilitado,'actualizado_en',actualizado_en) from routero_private.pagos where id);
end $$;
revoke all on function public.routero_operador_pagos(boolean) from public,anon;
grant execute on function public.routero_operador_pagos(boolean) to authenticated;

commit;
