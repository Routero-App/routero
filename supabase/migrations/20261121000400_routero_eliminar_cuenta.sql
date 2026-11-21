-- Solo Routero. Solicitudes autenticadas; Storage/Auth se procesan por la función Edge.
begin;
create table routero_private.politica_borrado (
 unico boolean primary key default true check(unico),
 evidencia_dias integer not null check(evidencia_dias between 0 and 36500),
 fundamento text not null check(length(btrim(fundamento)) between 10 and 2000)
);
-- Sin valor por omisión: requiere decisión administrativa de retención, documentada.
create table routero_private.borrados (
 id uuid primary key default gen_random_uuid(), usuario_id uuid not null, tipo text not null check(tipo in ('cuenta','empresa')),
 empresa_id uuid, empresas uuid[] not null, locales uuid[] not null, objetos_compartidos jsonb not null default '[]',
 estado text not null default 'pendiente' check(estado in ('pendiente','procesando','datos_borrados','completo')),
 creada_en timestamptz not null default now(), finalizada_en timestamptz,
 evidencia_dias integer not null, fundamento text not null,
 lease uuid, lease_hasta timestamptz
);
create unique index borrado_cuenta_pendiente on routero_private.borrados(usuario_id) where tipo='cuenta' and estado<>'completo';
create table routero_private.evidencia_retenida (
 id uuid primary key, evento jsonb not null, vence timestamptz not null, fundamento text not null
);
revoke all on routero_private.politica_borrado,routero_private.borrados,routero_private.evidencia_retenida from public,anon,authenticated,service_role;

-- La eliminación de un chofer conserva la ruta histórica sin una identidad de Auth.
do $$
declare r record;
begin
 for r in select conname from pg_constraint where conrelid='public.rutas'::regclass and confrelid='public.membresias'::regclass loop
   execute format('alter table public.rutas drop constraint %I',r.conname);
 end loop;
end $$;
alter table public.rutas alter column chofer_id drop not null;
alter table public.rutas add foreign key(chofer_id) references auth.users(id) on delete set null;

create function routero_private.empresa_en_borrado(e uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from routero_private.borrados b where e=any(b.empresas) and b.estado<>'completo')
$$;
revoke all on function routero_private.empresa_en_borrado(uuid) from public,anon,authenticated;

-- La excepción es exclusivamente para empresas cuya eliminación ya fue autorizada.
create or replace function routero_private.proteger_gestion_membresia() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_perm text; v_antes boolean; v_ahora boolean; v_creador uuid;
begin
 if tg_op='INSERT' then return null; end if;
 if routero_private.empresa_en_borrado(old.empresa_id) then return null; end if;
 select creador_id into v_creador from public.empresas where id=old.empresa_id;
 foreach v_perm in array array['equipo:gestionar','perfiles:editar'] loop
   v_antes:=old.activa and exists(select 1 from public.perfiles p where p.empresa_id=old.empresa_id and p.id=old.perfil_id and v_perm=any(p.permisos));
   v_ahora:=tg_op='UPDATE' and new.empresa_id=old.empresa_id and new.usuario_id=old.usuario_id and new.activa
     and exists(select 1 from public.perfiles p where p.empresa_id=new.empresa_id and p.id=new.perfil_id and v_perm=any(p.permisos));
   if v_antes and not v_ahora then
     if v_creador=old.usuario_id then raise exception 'el creador de la empresa conserva % siempre',v_perm using errcode='23514'; end if;
     if not routero_private.tiene_gestion(old.empresa_id,v_perm,old.usuario_id) then
       raise exception 'debe quedar al menos un miembro activo con %',v_perm using errcode='23514';
     end if;
   end if;
 end loop;
 return null;
end $$;

create function routero_private.membresia_no_borrando() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.usuario_id::text,0));
 if new.activa and (routero_private.empresa_en_borrado(new.empresa_id) or exists(
   select 1 from routero_private.borrados b where b.usuario_id=new.usuario_id and b.tipo='cuenta' and b.estado<>'completo'
 )) then raise exception 'hay una eliminacion en curso' using errcode='55000'; end if;
 return new;
end $$;
create trigger membresia_no_borrando before insert or update on public.membresias for each row execute function routero_private.membresia_no_borrando();
revoke all on function routero_private.membresia_no_borrando() from public,anon,authenticated;

create function public.routero_solicitar_borrado(p_tipo text,p_confirmacion text,p_empresa uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); b routero_private.borrados%rowtype; pol routero_private.politica_borrado%rowtype;
 empresas uuid[]:='{}'; locales uuid[]:='{}'; e record; sucesor uuid; objetos jsonb;
begin
 if u is null or not exists(select 1 from auth.users where id=u) then raise exception 'requiere sesion' using errcode='42501'; end if;
 if p_tipo is null or p_tipo not in ('cuenta','empresa') or p_confirmacion is distinct from
   (case p_tipo when 'cuenta' then 'ELIMINAR MI CUENTA' else 'ELIMINAR EMPRESA' end) then
   raise exception 'escriba la confirmacion exacta' using errcode='22023';
 end if;
 if (p_tipo='cuenta' and p_empresa is not null) or (p_tipo='empresa' and p_empresa is null) then
   raise exception 'solicitud invalida' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 select * into b from routero_private.borrados where usuario_id=u and tipo=p_tipo
   and empresa_id is not distinct from p_empresa and estado<>'completo' order by creada_en desc limit 1;
 if found then return jsonb_build_object('id',b.id,'estado',b.estado,'locales',b.locales); end if;
 if exists(select 1 from routero_private.borrados where usuario_id=u and tipo='cuenta' and estado<>'completo') then
   raise exception 'su cuenta ya se esta eliminando' using errcode='55000'; end if;
 select * into pol from routero_private.politica_borrado where unico;
 if not found then raise exception 'falta configurar la politica de conservacion; contacte a soporte' using errcode='55000'; end if;
 if p_tipo='empresa' then
   perform 1 from public.empresas where id=p_empresa for update;
   perform 1 from public.membresias where empresa_id=p_empresa order by usuario_id for update;
   perform 1 from public.perfiles where empresa_id=p_empresa order by id for share;
   if not routero_private.puede(p_empresa,'equipo:gestionar') or
      not exists(select 1 from public.empresas where id=p_empresa and creador_id=u) then
     raise exception 'solo el propietario puede eliminar la empresa' using errcode='42501'; end if;
   empresas:=array[p_empresa];locales:=empresas;
 else
   -- Bloqueo estable, también contra cambios de perfiles/gestión y solicitudes paralelas.
   perform 1 from public.empresas where id in(select empresa_id from public.membresias where usuario_id=u) order by id for update;
   perform 1 from public.membresias where empresa_id in(select empresa_id from public.membresias where usuario_id=u) order by empresa_id,usuario_id for update;
   perform 1 from public.perfiles where empresa_id in(select empresa_id from public.membresias where usuario_id=u) order by empresa_id,id for share;
   for e in select distinct m.empresa_id from public.membresias m where m.usuario_id=u order by m.empresa_id loop
     locales:=array_append(locales,e.empresa_id);
     if exists(select 1 from public.membresias where empresa_id=e.empresa_id and usuario_id<>u) then
       if not routero_private.tiene_gestion(e.empresa_id,'equipo:gestionar',u) or not routero_private.tiene_gestion(e.empresa_id,'perfiles:editar',u) then
         raise exception 'Transfiera la gestion en Equipo o elimine la empresa primero; es el ultimo gestor.' using errcode='23514'; end if;
       if exists(select 1 from public.empresas where id=e.empresa_id and creador_id=u) then
         select m.usuario_id into sucesor from public.membresias m join public.perfiles p on p.empresa_id=m.empresa_id and p.id=m.perfil_id
           where m.empresa_id=e.empresa_id and m.usuario_id<>u and m.activa and p.permisos @> array['equipo:gestionar','perfiles:editar']
           order by m.usuario_id limit 1;
         if sucesor is null then raise exception 'Asigne a otra persona ambos permisos de gestion antes de salir.' using errcode='23514'; end if;
         update public.empresas set creador_id=sucesor where id=e.empresa_id;
       end if;
     else empresas:=array_append(empresas,e.empresa_id);
     end if;
   end loop;
 end if;
 if exists(select 1 from unnest(empresas) x where routero_private.empresa_en_borrado(x)) then
   raise exception 'la empresa ya se esta eliminando' using errcode='55000'; end if;
 -- Los archivos de otras empresas siguen perteneciendo al negocio: el worker les quita la propiedad Auth,
 -- por API de Storage (copy/remove/move), sin modificar las tablas de Storage con SQL.
 select coalesce(jsonb_agg(jsonb_build_object('bucket',o.bucket_id,'name',o.name)),'[]') into objetos
 from storage.objects o where p_tipo='cuenta' and coalesce(nullif(to_jsonb(o)->>'owner_id',''),to_jsonb(o)->>'owner')=u::text
   and not(split_part(o.name,'/',1)=any(array(select x::text from unnest(empresas)x)));
 if exists(select 1 from jsonb_array_elements(objetos) x where x->>'bucket'<>'routero-fotos') then
   raise exception 'hay archivos fuera de Routero; soporte debe resolver su propiedad antes del borrado' using errcode='55000'; end if;
 insert into routero_private.borrados(usuario_id,tipo,empresa_id,empresas,locales,objetos_compartidos,evidencia_dias,fundamento)
 values(u,p_tipo,p_empresa,empresas,locales,objetos,pol.evidencia_dias,pol.fundamento) returning * into b;
 update public.membresias set activa=false where empresa_id=any(empresas) or (p_tipo='cuenta' and usuario_id=u);
 return jsonb_build_object('id',b.id,'estado',b.estado,'locales',locales);
end $$;
revoke all on function public.routero_solicitar_borrado(text,text,uuid) from public,anon;
grant execute on function public.routero_solicitar_borrado(text,text,uuid) to authenticated;

create function public.routero_estado_borrado(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',b.id,'tipo',b.tipo,'estado',b.estado,'locales',b.locales)
 from routero_private.borrados b where b.id=p_id and b.usuario_id=auth.uid()
$$;
revoke all on function public.routero_estado_borrado(uuid) from public,anon;
grant execute on function public.routero_estado_borrado(uuid) to authenticated;

-- Solo service_role: obtiene un trabajo autorizado, con lease para reintentos seguros.
create function public.routero_borrado_tomar(p_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b routero_private.borrados%rowtype; fotos jsonb;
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
 return to_jsonb(b)||jsonb_build_object('fotos',fotos);
end $$;

create function public.routero_borrado_objeto_listo(p_id uuid,p_lease uuid,p_nombre text) returns void
language plpgsql security definer set search_path='' as $$
begin
 update routero_private.borrados b set objetos_compartidos=coalesce((
   select jsonb_agg(x) from jsonb_array_elements(b.objetos_compartidos)x where x->>'name'<>p_nombre
 ),'[]') where b.id=p_id and b.lease=p_lease and b.lease_hasta>now();
 if not found then raise exception 'lease invalido' using errcode='42501';end if;
end $$;
revoke all on function public.routero_borrado_objeto_listo(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.routero_borrado_objeto_listo(uuid,uuid,text) to service_role;

create function public.routero_borrado_datos(p_id uuid,p_lease uuid) returns void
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
   delete from routero_private.google_outbox where empresa_id=e;
   delete from public.pagos where empresa_id=e;
   delete from public.lineas_venta where empresa_id=e;
   delete from public.movimientos where empresa_id=e;
   delete from routero_private.costos where empresa_id=e;
   delete from public.ventas where empresa_id=e;
   delete from public.variantes where empresa_id=e;
   delete from public.productos where empresa_id=e;
   delete from public.clientes where empresa_id=e;
   delete from public.camiones where empresa_id=e;
   delete from public.config where empresa_id=e;
   delete from routero_private.invitaciones where empresa_id=e;
   delete from public.membresias where empresa_id=e;
   delete from public.perfiles where empresa_id=e;
   delete from routero_private.integraciones_google where empresa_id=e;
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

create function public.routero_borrado_completar(p_id uuid,p_lease uuid) returns void
language plpgsql security definer set search_path='' as $$
declare b routero_private.borrados%rowtype;
begin
 select * into b from routero_private.borrados where id=p_id and lease=p_lease and lease_hasta>now() and estado='datos_borrados' for update;
 if not found then raise exception 'lease o estado invalido' using errcode='42501'; end if;
 if b.tipo='cuenta' and exists(select 1 from auth.users where id=b.usuario_id) then
   raise exception 'falta eliminar Auth' using errcode='55000'; end if;
 update routero_private.borrados set estado='completo',finalizada_en=now(),objetos_compartidos='[]',lease=null,lease_hasta=null where id=b.id;
end $$;
revoke all on function public.routero_borrado_tomar(uuid),public.routero_borrado_datos(uuid,uuid),public.routero_borrado_completar(uuid,uuid) from public,anon,authenticated;
grant execute on function public.routero_borrado_tomar(uuid),public.routero_borrado_datos(uuid,uuid),public.routero_borrado_completar(uuid,uuid) to service_role;
create function public.routero_politica_borrado() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('configurada',true,'evidencia_dias',evidencia_dias,'fundamento',fundamento)
 from routero_private.politica_borrado where unico),jsonb_build_object('configurada',false))
$$;
revoke all on function public.routero_politica_borrado() from public;
grant execute on function public.routero_politica_borrado() to anon,authenticated;
commit;
