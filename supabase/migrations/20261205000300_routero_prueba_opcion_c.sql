-- Free trial, option C (Matias chose it on Dec 4, 2026; Notion #38): relax the per-IP limit and let the operator grant a trial.
--
-- 1. The per-IP limit was "2 trials per network per 180 days"; a shared office or phone network blocked a whole team of
--    prospects. It is now 5 trials per IP hash per 30 days. Only the number and the window change, in the single decision
--    function routero_private.motivo_sin_prueba (same body as 20261203001000_routero_prueba_disponible.sql otherwise);
--    consumir_prueba and routero_prueba_disponible both call it, so neither is redefined. The IP hash is still cleared
--    after 180 days (consumir_prueba, unchanged), as the privacy policy states; the per-account/e-mail fingerprint stays,
--    one trial per account for life.
-- 2. public.routero_operador_conceder_prueba(p_empresa): the operator grants the 7-day trial to a company that was denied one
--    ('cuenta' or 'ip') and has never had a paid plan. It is a manual exception: no pruebas_usadas row is written.
--    A second call, or any company that was not denied, raises 22023.
begin;

create or replace function routero_private.motivo_sin_prueba(p_usuario uuid) returns text
language plpgsql stable security definer set search_path to '' as $$
declare v_u text := routero_private.huella('usuario', p_usuario::text); v_ip text := null; v_ipraw text := routero_private.ip_cliente();
        v_c text := null; v_correo text := routero_private.correo_normalizado((select u.email from auth.users u where u.id = p_usuario));
begin
 if v_ipraw is not null then v_ip := routero_private.huella('ip', v_ipraw); end if;  -- sin sal_ip: null, sin control por IP
 if v_correo is not null then v_c := routero_private.huella('correo', v_correo); end if;
 if exists (select 1 from routero_private.pruebas_usadas where usuario_huella = v_u or (v_c is not null and correo_huella = v_c)) then return 'cuenta'; end if;
 if v_ip is not null and (select count(*) from routero_private.pruebas_usadas where ip_huella = v_ip and creada_en >= now() - interval '30 days') >= 5 then
   return 'ip';
 end if;
 return null;
end $$;

-- The operator grants the free trial to a company that was denied it. Returns the new subscription state.
-- Allowed only when the stored subscription still carries the denial (prueba_negada in 'cuenta','ip'; the trigger
-- limpiar_prueba_negada clears it on any other change, so a granted, extended or paid company no longer has it) and the
-- company never had a paid plan (plan 'prueba', no Stripe subscription, no recorded payment). Anything else raises 22023.
create function public.routero_operador_conceder_prueba(p_empresa uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare a routero_private.suscripciones%rowtype; n routero_private.suscripciones%rowtype;
begin
 perform routero_private.exigir_operador();
 if p_empresa is null then raise exception 'Invalid company' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_empresa::text,9406));
 select * into a from routero_private.suscripciones where empresa_id=p_empresa for update;
 if not found or routero_private.empresa_en_borrado(p_empresa) then raise exception 'Company unavailable' using errcode='55000'; end if;
 if a.prueba_negada is null or a.estado<>'vencida' or a.plan_id<>'prueba' or a.stripe_suscripcion is not null
    or exists(select 1 from routero_private.suscripcion_pagos where empresa_id=p_empresa)
 then raise exception 'This company was not denied a free trial, or already had a paid plan' using errcode='22023'; end if;
 -- fin_prueba takes the column default (the 7-day trial), the same source the company creation uses.
 update routero_private.suscripciones set estado='prueba',fin_prueba=default,prueba_negada=null,version=version+1,actualizada_en=now()
 where empresa_id=p_empresa returning * into n;
 insert into routero_private.suscripcion_historial(empresa_id,actor,accion,antes,despues,motivo,op_id)
 values(p_empresa,auth.uid(),'operador_prueba_concedida',to_jsonb(a),to_jsonb(n),'Operator granted a free trial after it was denied ('||a.prueba_negada||')',gen_random_uuid());
 return routero_private.estado_suscripcion(p_empresa);
end $$;

revoke all on function public.routero_operador_conceder_prueba(uuid) from public, anon, service_role;
grant execute on function public.routero_operador_conceder_prueba(uuid) to authenticated;

commit;
