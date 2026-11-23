-- Segunda revisión independiente de la rama seguridad-1123b (ver auditoria/SEGURIDAD_2026-11-23.md, S-14, S-15, S-07). Solo aditiva.
--   1. Nadie que no sea el dueño crea, edita, elimina, asigna ni invita con el perfil de plantilla "dueno" (aunque sus permisos lo cubran).
--   2. El correo normalizado quita la +etiqueta en TODOS los dominios (los puntos solo en Gmail); se recalculan las huellas existentes.
--   3. ip_cliente(): sin cf-connecting-ip se usa el ÚLTIMO valor de x-forwarded-for (el que agrega el proxy de confianza), luego x-real-ip,
--      y si no hay nada utilizable el cubo fijo 'desconocida' (falla cerrado: también tiene límite).
--   4. guardar_marca: sitioWeb solo http(s)://, email con forma de correo, telefono solo dígitos, espacio y + ( ) -.
--   5. aceptar_invitacion vuelve a comprobar a quien invitó (sigue siendo miembro y su perfil actual alcanza el perfil invitado).
begin;

-- ---------------------------------------------------------------------------
-- 1. El perfil Dueño solo lo toca el dueño
-- ---------------------------------------------------------------------------
create function routero_private.es_dueno_de(p_empresa uuid, p_usuario uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_usuario is not null and (
         exists (select 1 from public.empresas e where e.id = p_empresa and e.creador_id = p_usuario)
      or exists (select 1 from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
                 where m.empresa_id = p_empresa and m.usuario_id = p_usuario and m.activa and p.plantilla = 'dueno'))
$$;
revoke all on function routero_private.es_dueno_de(uuid, uuid) from public, anon, authenticated;
create or replace function routero_private.es_dueno(p_empresa uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select routero_private.es_dueno_de(p_empresa, (select auth.uid())) $$;

create or replace function routero_private.exigir_no_escalar(p_empresa uuid, p_perfil public.perfiles) returns void
language plpgsql security definer set search_path = '' as $$
declare v_mis text[] := routero_private.permisos_de(p_empresa);
begin
  if routero_private.es_dueno(p_empresa) then return; end if;
  -- el perfil Dueño (plantilla) abre es_dueno: jamás lo da quien no es dueño, aunque sus permisos lo cubran
  if p_perfil.plantilla = 'dueno' then raise exception 'sin permiso' using errcode = '42501'; end if;
  if v_mis is null or not (p_perfil.permisos <@ v_mis) then raise exception 'sin permiso' using errcode = '42501'; end if;
end $$;

create or replace function routero_private.perfil_guardar(p_empresa uuid, p_perfil jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_mis text[]; v_nuevos text[]; v_viejos text[]; v_plant text; v_id uuid;
begin
  perform routero_private.exigir_permiso(p_empresa, 'perfiles:editar');
  if not routero_private.es_dueno(p_empresa) then
    v_mis := routero_private.permisos_de(p_empresa);
    if jsonb_typeof(p_perfil) = 'object' then
      if jsonb_typeof(p_perfil -> 'permisos') = 'array' then
        select coalesce(array_agg(x), '{}') into v_nuevos from jsonb_array_elements_text(p_perfil -> 'permisos') x;
        if not (v_nuevos <@ v_mis) then raise exception 'sin permiso' using errcode = '42501'; end if;
      end if;
      begin v_id := nullif(p_perfil ->> 'id', '')::uuid; exception when others then v_id := null; end;
      select p.permisos, p.plantilla into v_viejos, v_plant from public.perfiles p where p.empresa_id = p_empresa and p.id = v_id;
      if v_plant = 'dueno' or (v_viejos is not null and not (v_viejos <@ v_mis)) then raise exception 'sin permiso' using errcode = '42501'; end if;
    end if;
  end if;
  return routero_private.perfil_guardar_sin_tope(p_empresa, p_perfil);
end $$;

create or replace function routero_private.perfil_eliminar(p_empresa uuid, p_perfil uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_viejos text[]; v_plant text;
begin
  perform routero_private.exigir_permiso(p_empresa, 'perfiles:editar');
  if not routero_private.es_dueno(p_empresa) then
    select p.permisos, p.plantilla into v_viejos, v_plant from public.perfiles p where p.empresa_id = p_empresa and p.id = p_perfil;
    if v_plant = 'dueno' or (v_viejos is not null and not (v_viejos <@ routero_private.permisos_de(p_empresa))) then raise exception 'sin permiso' using errcode = '42501'; end if;
  end if;
  return routero_private.perfil_eliminar_sin_tope(p_empresa, p_perfil);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Invitaciones: se recuerda quién invitó y se vuelve a comprobar al aceptar
-- ---------------------------------------------------------------------------
alter table routero_private.invitaciones add column invitado_por uuid;   -- sin clave foránea: puede borrarse la cuenta de quien invitó

alter function routero_private.invitar_perfil(uuid, text, uuid) rename to invitar_perfil_sin_autor;
revoke all on function routero_private.invitar_perfil_sin_autor(uuid, text, uuid) from public, anon, authenticated;
create function routero_private.invitar_perfil(p_empresa uuid, p_correo text, p_perfil uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := routero_private.invitar_perfil_sin_autor(p_empresa, p_correo, p_perfil);
begin
  update routero_private.invitaciones set invitado_por = (select auth.uid())
    where empresa_id = p_empresa and token_hash = encode(sha256(convert_to(r->>'codigo','utf8')),'hex');
  return r;
end $$;
revoke all on function routero_private.invitar_perfil(uuid, text, uuid) from public, anon;
grant execute on function routero_private.invitar_perfil(uuid, text, uuid) to authenticated;

alter function routero_private.aceptar_invitacion(text) rename to aceptar_invitacion_sin_revision;
revoke all on function routero_private.aceptar_invitacion_sin_revision(text) from public, anon, authenticated;
create function routero_private.aceptar_invitacion(p_codigo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_correo text; v_inv routero_private.invitaciones%rowtype; v_pf public.perfiles%rowtype; v_ok boolean;
  v_codigo text := upper(regexp_replace(coalesce(p_codigo,''), '[^A-Za-z0-9]', '', 'g'));
begin
  select lower(btrim(email)) into v_correo from auth.users where id = v_usuario;
  select * into v_inv from routero_private.invitaciones where token_hash = encode(sha256(convert_to(v_codigo,'utf8')),'hex');
  if found and v_inv.aceptada_en is null and v_inv.vence > now() and v_inv.correo is not distinct from v_correo and v_inv.perfil_id is not null then
    select * into v_pf from public.perfiles p where p.empresa_id = v_inv.empresa_id and p.id = v_inv.perfil_id;
    if found then
      if v_inv.invitado_por is null then
        v_ok := v_pf.plantilla is distinct from 'dueno';                     -- invitaciones anteriores a esta migración: nunca para el Dueño
      else
        v_ok := routero_private.es_dueno_de(v_inv.empresa_id, v_inv.invitado_por)
             or (v_pf.plantilla is distinct from 'dueno'
                 and exists (select 1 from public.membresias m join public.perfiles q on q.empresa_id = m.empresa_id and q.id = m.perfil_id
                             where m.empresa_id = v_inv.empresa_id and m.usuario_id = v_inv.invitado_por and m.activa
                               and 'equipo:gestionar' = any (q.permisos) and v_pf.permisos <@ q.permisos));
      end if;
      if not v_ok then raise exception 'sin permiso' using errcode = '42501'; end if;
    end if;
  end if;
  return routero_private.aceptar_invitacion_sin_revision(p_codigo);
end $$;
revoke all on function routero_private.aceptar_invitacion(text) from public, anon;
grant execute on function routero_private.aceptar_invitacion(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Correo normalizado: +etiqueta fuera en todos los dominios; puntos solo en Gmail
-- ---------------------------------------------------------------------------
create or replace function routero_private.correo_normalizado(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare l text := lower(btrim(coalesce(p, ''))); loc text; dom text; sin text;
begin
  if l = '' then return null; end if;
  if position('@' in l) = 0 then return l; end if;
  loc := regexp_replace(l, '@[^@]*$', '');
  dom := substring(l from '@([^@]*)$');
  sin := split_part(loc, '+', 1);
  if sin <> '' then loc := sin; end if;                      -- "+n@dominio" sin parte local: se deja tal cual
  if dom in ('gmail.com', 'googlemail.com') then
    loc := replace(loc, '.', '');
    dom := 'gmail.com';
  end if;
  return loc || '@' || dom;
end $$;
-- La huella cambia para quien tenía +etiqueta fuera de Gmail: se recalcula donde todavía se conoce el correo.
update routero_private.pruebas_usadas p set correo_huella = routero_private.huella('correo', routero_private.correo_normalizado(u.email))
  from auth.users u
  where p.usuario_huella = routero_private.huella('usuario', u.id::text) and routero_private.correo_normalizado(u.email) is not null;

-- ---------------------------------------------------------------------------
-- 3. ip_cliente(): falla cerrado
-- ---------------------------------------------------------------------------
-- Sin request.headers (SQL administrativo, no pasó por PostgREST): null = sin control. Con cabeceras:
--  1. cf-connecting-ip (la pone Cloudflare y sobrescribe lo del cliente): si viene, decide sola; inválida o privada = cubo 'desconocida'.
--  2. Si falta o está vacía: el ÚLTIMO valor válido y público de x-forwarded-for (SUPUESTO: lo agrega el proxy de confianza más cercano;
--     el primero lo escribe el cliente y se puede falsificar). Luego x-real-ip (mismo supuesto).
--  3. Si no hay nada utilizable: el cubo fijo 'desconocida', con el mismo límite que una IP (así, no mandar cabeceras no regala pruebas).
create or replace function routero_private.ip_cliente() returns text
language plpgsql stable security definer set search_path = '' as $$
declare h jsonb; v text; r text; partes text[]; i integer;
begin
 begin h := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then return null; end;
 if h is null or jsonb_typeof(h) <> 'object' then return null; end if;
 select kv.value into v from jsonb_each_text(h) kv where lower(kv.key) = 'cf-connecting-ip' limit 1;
 if btrim(coalesce(v, '')) <> '' then return coalesce(routero_private.ip_normalizada(v), 'desconocida'); end if;
 select kv.value into v from jsonb_each_text(h) kv where lower(kv.key) = 'x-forwarded-for' limit 1;
 partes := string_to_array(coalesce(v, ''), ',');
 for i in reverse coalesce(array_length(partes, 1), 0) .. 1 loop
   r := routero_private.ip_normalizada(partes[i]);
   if r is not null then return r; end if;
 end loop;
 select kv.value into v from jsonb_each_text(h) kv where lower(kv.key) = 'x-real-ip' limit 1;
 return coalesce(routero_private.ip_normalizada(v), 'desconocida');
end $$;

-- ---------------------------------------------------------------------------
-- 4. guardar_marca: formas de sitioWeb, email y telefono
-- ---------------------------------------------------------------------------
create or replace function routero_private.guardar_marca(p_empresa uuid, p_marca jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; s text; lim integer;
begin
  perform routero_private.exigir_permiso(p_empresa, 'config:empresa');
  if jsonb_typeof(p_marca) is distinct from 'object' or length(p_marca::text) > 300000
     or p_marca - array['nombre','nombreCorto','eslogan','logo','colorPrincipal','colorAcento','telefono','email','sitioWeb','ciudad','estado','logoEnRecibo'] <> '{}' then
    raise exception 'marca invalida' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_marca) loop
    if jsonb_typeof(v) = 'null' then continue; end if;
    if k = 'logoEnRecibo' then
      if jsonb_typeof(v) <> 'boolean' then raise exception 'marca invalida: logoEnRecibo' using errcode = '22023'; end if;
      continue;
    end if;
    if jsonb_typeof(v) <> 'string' then raise exception 'marca invalida: %', k using errcode = '22023'; end if;
    s := v #>> '{}';
    if k = 'logo' then
      if s <> '' and not ((s ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' and length(s) <= 280000)
                          or (s ~ '^https://[^\s<>"''\\\u0001-\u001f\u007f-\u009f]+$' and length(s) <= 500)) then
        raise exception 'marca invalida: logo' using errcode = '22023';
      end if;
    elsif k in ('colorPrincipal', 'colorAcento') then
      if s <> '' and s !~ '^#[0-9a-fA-F]{6}$' then raise exception 'marca invalida: %', k using errcode = '22023'; end if;
    else
      lim := case k when 'nombre' then 120 when 'nombreCorto' then 40 when 'telefono' then 40 when 'ciudad' then 100 when 'estado' then 100 else 200 end;
      if length(s) > lim or s ~ '[<>\u0001-\u001f\u007f-\u009f]' then raise exception 'marca invalida: %', k using errcode = '22023'; end if;
      if k = 'sitioWeb' and s <> '' and s !~* '^https?://[^\s<>"''\\]+$' then raise exception 'marca invalida: sitioWeb' using errcode = '22023'; end if;
      if k = 'email' and s <> '' and s !~ '^[^@\s<>"'']+@[^@\s<>"'']+\.[^@\s<>"'']+$' then raise exception 'marca invalida: email' using errcode = '22023'; end if;
      if k = 'telefono' and s !~ '^[0-9 +()-]*$' then raise exception 'marca invalida: telefono' using errcode = '22023'; end if;
    end if;
  end loop;
  update public.empresas set marca = p_marca, nombre = coalesce(nullif(btrim(p_marca->>'nombre'),''), nombre) where id = p_empresa;
  return jsonb_build_object('estado', 'aplicada');
end $$;

commit;
