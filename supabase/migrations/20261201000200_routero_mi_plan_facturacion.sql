-- "My plan" shows Manage billing (Stripe customer portal) when the company already pays through Stripe, Dec 1 2026.
-- routero_mi_plan returns the same subscription status as before plus 'facturacion' (true when the company has a
-- Stripe customer), the same flag routero_catalogo_planes already returns for the Compare plans screen.
-- Same signature and permission check, so existing grants are kept.
CREATE OR REPLACE FUNCTION public.routero_mi_plan(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
begin
 if not routero_private.puede(p_empresa,'config:empresa') then raise exception 'Company management access required' using errcode='42501'; end if;
 return routero_private.estado_suscripcion(p_empresa)
  || jsonb_build_object('facturacion', exists (select 1 from routero_private.suscripciones s where s.empresa_id = p_empresa and s.stripe_cliente is not null));
end $$;
