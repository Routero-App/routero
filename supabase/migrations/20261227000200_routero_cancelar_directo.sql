-- "Cancel subscription" goes straight to Stripe's cancellation page, and Stripe asks which subscription: the portal data now carries it.
-- Null for a company that has a Stripe customer but no subscription. Same permission and same errors as before.
create or replace function public.routero_portal_datos(p_empresa uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare s routero_private.suscripciones%rowtype;
begin
 if not routero_private.puede(p_empresa,'config:empresa') then
 raise exception 'Company management access required' using errcode='42501'; end if;
 select * into s from routero_private.suscripciones where empresa_id = p_empresa;
 if s.stripe_cliente is null then raise exception 'No billing account yet' using errcode='55000'; end if;
 return jsonb_build_object('cliente',s.stripe_cliente,'suscripcion',s.stripe_suscripcion);
end $$;
