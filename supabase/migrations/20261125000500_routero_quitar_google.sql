-- ===========================================================================
-- 20261125000500 — Quitar la integración con Google Sheets / Drive (decisión de Matías, 25 nov 2026)
-- Routero ya hace lo que hacía la hoja "Clientes La Popular", así que la integración no se usará.
--   1. routero_borrado_datos: la misma función de 20261121000500_routero_bases.sql sin las dos líneas de Google.
--   2. Se borran las dos tablas de Google del esquema multiempresa (vacías en routero-pruebas el 25 nov 2026).
--      El disparador plan_guard de integraciones_google se va con la tabla.
-- El esquema del piloto (lp_private, migraciones 20261113*) no se toca: es historia aplicada del piloto de La Popular.
-- Los permisos de la función se conservan (create or replace no los cambia: solo service_role la ejecuta).
-- ===========================================================================
create or replace function public.routero_borrado_datos(p_id uuid,p_lease uuid) returns void
language plpgsql security definer set search_path='' as $$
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

drop table if exists routero_private.google_outbox;
drop table if exists routero_private.integraciones_google;
