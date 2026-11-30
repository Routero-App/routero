-- Deleting a business keeps a minimal copy of its payment records for 6 years (Matías, Nov 30, 2026: "Cambiar el código").
-- The Privacy Policy (section 7) says payment and tax records are kept "up to 6 years after the account ends, then deleted".
-- Until now routero_borrado_datos deleted the business row and ON DELETE CASCADE removed routero_private.suscripcion_pagos
-- at once. Now each payment (amount, currency, date, invoice reference and the business's opaque id) is copied to
-- routero_private.pagos_retenidos with an expiry 6 years after the deletion request, and the deletion worker's regular run
-- (routero_borrado_tomar, every minute) deletes expired rows. Not used to run the service and not readable by any client.

create table routero_private.pagos_retenidos (
  id uuid not null,
  empresa_id uuid not null,
  monto_centavos bigint not null,
  moneda text not null,
  fecha timestamp with time zone not null,
  referencia text not null,
  vence timestamp with time zone not null,
  retenido_en timestamp with time zone default now() not null,
  constraint pagos_retenidos_pkey PRIMARY KEY (id)
);
create index pagos_retenidos_vence on routero_private.pagos_retenidos(vence);
alter table routero_private.pagos_retenidos enable row level security;
revoke all on table routero_private.pagos_retenidos from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.routero_borrado_datos(p_id uuid, p_lease uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare b routero_private.borrados%rowtype; e uuid; t text; evento record;
begin
 select * into b from routero_private.borrados where id=p_id and lease=p_lease and lease_hasta>now() for update;
 if not found then raise exception 'lease invalido' using errcode='42501'; end if;
 if b.estado='datos_borrados' then return; end if;
 if b.objetos_compartidos<>'[]'::jsonb then raise exception 'faltan fotos compartidas' using errcode='55000';end if;
 if exists(select 1 from storage.objects o where o.bucket_id='routero-fotos' and split_part(o.name,'/',1)=any(array(select x::text from unnest(b.empresas)x))) then
   raise exception 'faltan fotos por borrar' using errcode='55000'; end if;
 -- La evidencia se separa del uso ordinario y tiene vencimiento obligatorio. No se conservan ventas del negocio eliminado.
 for evento in select * from public.legal_aceptaciones where empresa_id=any(b.empresas) or (b.tipo='cuenta' and usuario_id=b.usuario_id) loop
   if b.evidencia_dias>0 then
     insert into routero_private.evidencia_retenida(id,evento,vence,fundamento)
       values(evento.id,to_jsonb(evento),b.creada_en+make_interval(days=>b.evidencia_dias),b.fundamento) on conflict(id) do nothing;
   end if;
 end loop;
 delete from public.legal_aceptaciones where empresa_id=any(b.empresas) or (b.tipo='cuenta' and usuario_id=b.usuario_id);
 -- Payment records (Privacy Policy section 7: kept up to 6 years after the account ends). Copied BEFORE the business row
 -- is deleted, because suscripcion_pagos goes with it (ON DELETE CASCADE). Only amount, currency, date and invoice
 -- reference, with the business's opaque id; no names, emails or the person who paid.
 insert into routero_private.pagos_retenidos(id,empresa_id,monto_centavos,moneda,fecha,referencia,vence)
   select p.id,p.empresa_id,p.monto_centavos,p.moneda,p.fecha,p.referencia,b.creada_en+interval '6 years'
   from routero_private.suscripcion_pagos p where p.empresa_id=any(b.empresas)
 on conflict(id) do nothing;
 foreach e in array b.empresas loop
   -- Orden de dependencias explícito: si una tabla nueva falta, el FK revierte TODO y permite corregir/reintentar.
   delete from public.paradas where empresa_id=e;
   delete from public.rutas where empresa_id=e;
   delete from public.pagos where empresa_id=e;
   delete from public.lineas_venta where empresa_id=e;
   delete from public.movimientos where empresa_id=e;
   delete from routero_private.costos where empresa_id=e;
   delete from public.ventas where empresa_id=e;
   delete from public.variantes where empresa_id=e;
   delete from public.productos where empresa_id=e;
   delete from public.clientes where empresa_id=e;
   delete from public.bases where empresa_id=e;
   delete from public.camiones where empresa_id=e;
   delete from public.config where empresa_id=e;
   delete from routero_private.invitaciones where empresa_id=e;
   delete from public.membresias where empresa_id=e;
   delete from public.perfiles where empresa_id=e;
   delete from routero_private.operaciones_aplicadas where empresa_id=e;
   delete from routero_private.auditoria where empresa_id=e;
   delete from routero_private.bajas where empresa_id=e;
   delete from routero_private.contadores where empresa_id=e;
   delete from public.routero_senal where empresa_id=e;
   delete from public.empresas where id=e;
 end loop;
 if b.tipo='cuenta' then
   delete from routero_private.operaciones_aplicadas where usuario_id=b.usuario_id;
   update routero_private.auditoria set usuario_id=null,motivo=null,detalle='{}' where usuario_id=b.usuario_id;
   update public.ventas set datos=datos-array['vendedor','creadaPor','correoVendedor'] where creada_por=b.usuario_id;
   update public.pagos set datos=datos-array['vendedor','usuario','correo'] where usuario_id=b.usuario_id;
   update public.rutas set datos=datos-array['chofer','choferNombre'],chofer_id=null where chofer_id=b.usuario_id;
   delete from routero_private.invitaciones where correo=(select email from auth.users where id=b.usuario_id);
   delete from public.membresias where usuario_id=b.usuario_id;
 end if;
 update routero_private.borrados set estado='datos_borrados' where id=b.id;
end $$;
CREATE OR REPLACE FUNCTION public.routero_borrado_tomar(p_id uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare b routero_private.borrados%rowtype; fotos jsonb; stripe jsonb;
begin
 delete from routero_private.evidencia_retenida where vence<=now();
 delete from routero_private.pagos_retenidos where vence<=now();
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

revoke all on function public.routero_borrado_datos(uuid,uuid), public.routero_borrado_tomar(uuid) from public, anon, authenticated;
grant execute on function public.routero_borrado_datos(uuid,uuid), public.routero_borrado_tomar(uuid) to service_role;
