-- Deleting a business also ends its Stripe billing (Matías, Nov 30, 2026: "Cambiar el código").
-- The Privacy Policy (section 8) promises: "If your business paid by card, we cancel any active subscription and ask
-- Stripe to delete your customer record". Until now the deletion worker never called Stripe, so a deleted business's
-- card would keep being charged and the webhook would only log the event as "sin_empresa".
--
-- routero_borrado_tomar now also returns, for the businesses this job deletes, the Stripe subscription to cancel and
-- the Stripe customer to delete. The worker (supabase/functions/_shared/borrado.mjs) does both BEFORE deleting any
-- data, because routero_borrado_datos removes the suscripciones row that holds these ids. A customer is only listed
-- for deletion when no business outside this job still uses it. Shared businesses that stay (account deletion of
-- one member) are not in b.empresas, so their billing is untouched.

CREATE OR REPLACE FUNCTION public.routero_borrado_tomar(p_id uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare b routero_private.borrados%rowtype; fotos jsonb; stripe jsonb;
begin
 delete from routero_private.evidencia_retenida where vence<=now();
 delete from routero_private.borrados where estado='completo' and finalizada_en<now()-interval '30 days';
 select * into b from routero_private.borrados where estado<>'completo' and (p_id is null or id=p_id)
   and (lease_hasta is null or lease_hasta<now()) order by creada_en for update skip locked limit 1;
 if not found then return null; end if;
 update routero_private.borrados set lease=gen_random_uuid(),lease_hasta=now()+interval '10 minutes',
   estado=case when estado='pendiente' then 'procesando' else estado end where id=b.id returning * into b;
 select coalesce(jsonb_agg(o.name),'[]') into fotos from storage.objects o where o.bucket_id='routero-fotos'
   and split_part(o.name,'/',1)=any(array(select x::text from unnest(b.empresas)x));
 select coalesce(jsonb_agg(jsonb_build_object(
          'suscripcion', s.stripe_suscripcion,
          'cliente', case when s.stripe_cliente is not null and not exists(
              select 1 from routero_private.suscripciones o
               where o.stripe_cliente=s.stripe_cliente and not (o.empresa_id=any(b.empresas)))
            then s.stripe_cliente end)
          order by s.empresa_id),'[]') into stripe
   from routero_private.suscripciones s
  where s.empresa_id=any(b.empresas) and (s.stripe_suscripcion is not null or s.stripe_cliente is not null);
 return to_jsonb(b)||jsonb_build_object('fotos',fotos,'stripe',stripe);
end $$;

revoke all on function public.routero_borrado_tomar(uuid) from public, anon, authenticated;
grant execute on function public.routero_borrado_tomar(uuid) to service_role;
