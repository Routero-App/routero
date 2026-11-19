-- Evidencia legal de Routero, solo en el proyecto de PRUEBAS.
-- No aplica nada al piloto. Documentos y eventos son inmutables para el cliente.
begin;
create table public.legal_documentos (
 id text primary key, tipo text not null check(tipo in ('terminos','privacidad','cookies','reembolsos')),
 version text not null, contenido text not null, sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
 borrador boolean not null default true, creado_en timestamptz not null default now()
);
create function routero_private.legal_documento_validar() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op <> 'INSERT' then raise exception 'documento inmutable: crear otra version' using errcode='42501'; end if;
 if new.sha256 <> encode(sha256(convert_to(new.contenido,'UTF8')),'hex') then raise exception 'huella legal invalida' using errcode='22023'; end if;
 return new;
end $$;
create trigger legal_documento_inmutable before insert or update or delete on public.legal_documentos
 for each row execute function routero_private.legal_documento_validar();
create table routero_private.legal_vigencia (
 unico boolean primary key default true check(unico), habilitado boolean not null default false,
 terminos_id text references public.legal_documentos(id), privacidad_id text references public.legal_documentos(id),
 cookies_id text references public.legal_documentos(id), reembolsos_id text references public.legal_documentos(id)
);
insert into routero_private.legal_vigencia(unico,habilitado) values(true,false);
create function routero_private.legal_activar() returns trigger
language plpgsql set search_path='' as $$
declare k text; v text;
begin
 if new.habilitado then
  foreach k in array array['terminos','privacidad','cookies','reembolsos'] loop
   v := to_jsonb(new)->>(k||'_id');
   if not exists(select 1 from public.legal_documentos d where d.id=v and d.tipo=k and not d.borrador
      and d.contenido !~* 'PENDIENTE|BORRADOR') then raise exception 'documentos legales incompletos' using errcode='22023'; end if;
  end loop;
 end if;
 return new;
end $$;
create trigger legal_activar before insert or update on routero_private.legal_vigencia
 for each row execute function routero_private.legal_activar();
create table public.legal_aceptaciones (
 id uuid primary key, usuario_id uuid not null,
 empresa_id uuid references public.empresas(id) on delete set null,
 contexto text not null check(contexto in ('login','registro','invitacion','empresa','sesion','cliente_guardar','equipo_invitar')),
 terminos_id text not null references public.legal_documentos(id),
 privacidad_id text not null references public.legal_documentos(id),
 documentos jsonb not null, acepto_terminos boolean not null check(acepto_terminos),
 reconocio_privacidad boolean not null check(reconocio_privacidad),
 metodo text not null default 'dos_casillas_separadas_v1' check(metodo='dos_casillas_separadas_v1'),
 fecha_servidor timestamptz not null default clock_timestamp(),
 ocurrida_cliente timestamptz, correo_confirmado boolean not null,
 documentos_vigentes_al_recibir boolean not null,
 origen text not null check(origen in ('alta_auth','formulario'))
);
comment on column public.legal_aceptaciones.ocurrida_cliente is 'Hora declarada por el dispositivo. No es prueba de hora del servidor; puede llegar offline.';
comment on column public.legal_aceptaciones.usuario_id is 'Identificador pseudonimo de Auth, conservado para evidencia. Sin FK que lo borre en cascada.';
alter table public.legal_documentos enable row level security;
alter table public.legal_aceptaciones enable row level security;
revoke all on public.legal_documentos, public.legal_aceptaciones from public, anon, authenticated;
grant select on public.legal_documentos to anon, authenticated;
grant select on public.legal_aceptaciones to authenticated;
create policy documentos_publicos on public.legal_documentos for select to anon,authenticated using(true);
create policy evidencia_propia on public.legal_aceptaciones for select to authenticated using(usuario_id=auth.uid());
revoke all on routero_private.legal_vigencia from public,anon,authenticated;

create function routero_private.legal_guardar(
 p_usuario uuid,p_evento uuid,p_empresa uuid,p_contexto text,p_documentos jsonb,p_terminos boolean,p_privacidad boolean,
 p_ocurrida_cliente timestamptz,p_origen text,p_confirmado boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.legal_documentos%rowtype; p public.legal_documentos%rowtype; viejo public.legal_aceptaciones%rowtype; docs jsonb; k text; d public.legal_documentos%rowtype;
begin
 if p_usuario is null or p_evento is null or p_terminos is distinct from true or p_privacidad is distinct from true then
  raise exception 'se requieren dos decisiones separadas' using errcode='22023'; end if;
 select * into t from public.legal_documentos where id=p_documentos->'terminos'->>'id' and tipo='terminos' and not borrador;
 if not found or t.sha256 is distinct from p_documentos->'terminos'->>'sha256' then raise exception 'terminos desconocidos o borrador' using errcode='22023'; end if;
 select * into p from public.legal_documentos where id=p_documentos->'privacidad'->>'id' and tipo='privacidad' and not borrador;
 if not found or p.sha256 is distinct from p_documentos->'privacidad'->>'sha256' then raise exception 'privacidad desconocida o borrador' using errcode='22023'; end if;
 docs := jsonb_build_object('terminos',jsonb_build_object('id',t.id,'sha256',t.sha256),
   'privacidad',jsonb_build_object('id',p.id,'sha256',p.sha256));
 foreach k in array array['cookies','reembolsos'] loop
  select * into d from public.legal_documentos where id=p_documentos->k->>'id' and tipo=k and not borrador;
  if not found or d.sha256 is distinct from p_documentos->k->>'sha256' then raise exception 'anexo desconocido o borrador' using errcode='22023';end if;
  docs:=docs||jsonb_build_object(k,jsonb_build_object('id',d.id,'sha256',d.sha256));
 end loop;
 if p_documentos is distinct from docs then raise exception 'documentos invalidos' using errcode='22023'; end if;
 insert into public.legal_aceptaciones(id,usuario_id,empresa_id,contexto,terminos_id,privacidad_id,documentos,
   acepto_terminos,reconocio_privacidad,ocurrida_cliente,correo_confirmado,origen,documentos_vigentes_al_recibir)
 values(p_evento,p_usuario,p_empresa,p_contexto,t.id,p.id,docs,true,true,p_ocurrida_cliente,p_confirmado,p_origen,
   coalesce((select habilitado and terminos_id=t.id and privacidad_id=p.id and cookies_id=docs->'cookies'->>'id'
      and reembolsos_id=docs->'reembolsos'->>'id' from routero_private.legal_vigencia where unico),false))
 on conflict(id) do nothing;
 select * into viejo from public.legal_aceptaciones where id=p_evento;
 if viejo.usuario_id is distinct from p_usuario or viejo.empresa_id is distinct from p_empresa or viejo.documentos is distinct from docs
  or viejo.contexto is distinct from p_contexto or viejo.ocurrida_cliente is distinct from p_ocurrida_cliente or viejo.origen is distinct from p_origen then
  raise exception 'id de aceptacion reutilizado' using errcode='22023'; end if;
 return jsonb_build_object('id',viejo.id,'fecha_servidor',viejo.fecha_servidor,'documentos',viejo.documentos,'correo_confirmado',viejo.correo_confirmado,
  'documentos_vigentes_al_recibir',viejo.documentos_vigentes_al_recibir);
end $$;

create function public.routero_legal_aceptar(
 p_evento uuid,p_empresa uuid,p_contexto text,p_documentos jsonb,p_terminos boolean,p_privacidad boolean,
 p_ocurrida_cliente timestamptz default null,p_usuario_esperado uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); confirmado boolean;
begin
 if u is null then raise exception 'requiere sesion' using errcode='42501'; end if;
 if p_usuario_esperado is distinct from u then raise exception 'la sesion cambio' using errcode='PT401';end if;
 select email_confirmed_at is not null into confirmado from auth.users where id=u;
 if not coalesce(confirmado,false) then raise exception 'correo sin confirmar' using errcode='PT401'; end if;
 if p_empresa is not null and not exists(select 1 from public.membresias m where empresa_id=p_empresa and usuario_id=u and activa) then
  raise exception 'empresa inaccesible' using errcode='42501'; end if;
 return routero_private.legal_guardar(u,p_evento,p_empresa,p_contexto,p_documentos,p_terminos,p_privacidad,p_ocurrida_cliente,'formulario',true);
end $$;
create function public.routero_legal_estado() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('usuario_id',auth.uid(),'habilitado',v.habilitado,'vigente',not v.habilitado or exists(
   select 1 from public.legal_aceptaciones a where a.usuario_id=auth.uid() and a.correo_confirmado
    and a.terminos_id=v.terminos_id and a.privacidad_id=v.privacidad_id
    and a.documentos->'cookies'->>'id'=v.cookies_id and a.documentos->'reembolsos'->>'id'=v.reembolsos_id),
   'terminos_id',v.terminos_id,'privacidad_id',v.privacidad_id,'cookies_id',v.cookies_id,'reembolsos_id',v.reembolsos_id)
 from routero_private.legal_vigencia v where unico
$$;
create function routero_private.legal_exigir() returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'requiere sesion' using errcode='42501'; end if;
 if (public.routero_legal_estado()->>'vigente')::boolean is distinct from true then
  raise exception 'falta aceptacion legal vigente' using errcode='42501'; end if;
end $$;
create function public.routero_legal_evidencias(p_empresa uuid default null,p_cursor uuid default null,p_hasta timestamptz default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); hasta timestamptz:=coalesce(p_hasta,clock_timestamp()); filas jsonb; ultimo uuid; mas boolean; docs jsonb;
begin
 if u is null then raise exception 'requiere sesion' using errcode='42501'; end if;
 if p_empresa is not null and not routero_private.puede(p_empresa,'equipo:gestionar') then raise exception 'sin permiso' using errcode='42501'; end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') into filas from (
  select a.* from public.legal_aceptaciones a where a.fecha_servidor<=hasta and (p_cursor is null or a.id>p_cursor)
    and (case when p_empresa is null then a.usuario_id=u else a.empresa_id=p_empresa end) order by a.id limit 200
 ) x;
 ultimo := (filas->-1->>'id')::uuid;
 select exists(select 1 from public.legal_aceptaciones a where a.fecha_servidor<=hasta and a.id>ultimo
   and (case when p_empresa is null then a.usuario_id=u else a.empresa_id=p_empresa end)) into mas;
 select coalesce(jsonb_agg(to_jsonb(d)),'[]') into docs from public.legal_documentos d where d.id in (
  select x.value->>'id' from jsonb_array_elements(filas) f cross join lateral jsonb_each(f->'documentos') x);
 return jsonb_build_object('eventos',filas,'documentos',docs,'cursor',ultimo,'hay_mas',mas,'hasta',hasta);
end $$;
-- Exigir en el servidor para altas y afiliaciones, no solo en botones.
alter function public.routero_crear_empresa(text) rename to routero_crear_empresa_sin_legal;
create function public.routero_crear_empresa(p_nombre text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin perform routero_private.legal_exigir(); return public.routero_crear_empresa_sin_legal(p_nombre); end $$;
alter function public.routero_aceptar_invitacion(text) rename to routero_aceptar_invitacion_sin_legal;
create function public.routero_aceptar_invitacion(p_codigo text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin perform routero_private.legal_exigir(); return public.routero_aceptar_invitacion_sin_legal(p_codigo); end $$;
revoke all on function public.routero_crear_empresa_sin_legal(text),public.routero_aceptar_invitacion_sin_legal(text) from public,anon,authenticated;
revoke execute on function routero_private.crear_empresa(text),routero_private.aceptar_invitacion(text) from authenticated;
revoke all on function public.routero_legal_aceptar(uuid,uuid,text,jsonb,boolean,boolean,timestamptz,uuid),public.routero_legal_estado(),
 public.routero_crear_empresa(text),public.routero_aceptar_invitacion(text) from public,anon;
grant execute on function public.routero_legal_aceptar(uuid,uuid,text,jsonb,boolean,boolean,timestamptz,uuid),public.routero_legal_estado(),
 public.routero_crear_empresa(text),public.routero_aceptar_invitacion(text) to authenticated;
revoke all on function public.routero_legal_evidencias(uuid,uuid,timestamptz) from public,anon;
grant execute on function public.routero_legal_evidencias(uuid,uuid,timestamptz) to authenticated;
revoke all on function routero_private.legal_guardar(uuid,uuid,uuid,text,jsonb,boolean,boolean,timestamptz,text,boolean),
 routero_private.legal_exigir(),routero_private.legal_documento_validar(),routero_private.legal_activar() from public,anon,authenticated;

-- Auth recibe solo la declaracion inicial; nunca se atribuye identidad verificada a un correo sin confirmar.
create function routero_private.legal_alta_auth() returns trigger
language plpgsql security definer set search_path='' as $$
declare c jsonb:=new.raw_user_meta_data->'routero_legal';
begin
 if not (select habilitado from routero_private.legal_vigencia where unico) then return new; end if;
 if c is null then raise exception 'falta aceptacion inicial' using errcode='22023'; end if;
 perform routero_private.legal_guardar(new.id,gen_random_uuid(),null,'registro',c->'documentos',
   (c->>'terminos')::boolean,(c->>'privacidad')::boolean,null,'alta_auth',new.email_confirmed_at is not null);
 return new;
end $$;
revoke all on function routero_private.legal_alta_auth() from public,anon,authenticated;
-- raw_user_meta_data pertenece a Supabase Auth; el doble de pruebas lo agrega si no existe.
create trigger routero_legal_alta after insert on auth.users for each row execute function routero_private.legal_alta_auth();
commit;
