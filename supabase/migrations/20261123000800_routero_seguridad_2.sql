-- Segunda revisión de seguridad (23 nov 2026, ver auditoria/SEGURIDAD_2026-11-23.md: S-14 a S-18). Solo aditiva: no edita migraciones anteriores.
--   S-14  perfiles:editar ya no equivale a "dueño": nadie crea, edita, elimina ni asigna perfiles con permisos que él mismo no tiene.
--   S-15  la prueba gratis también se recuerda por correo normalizado (huella con sal), no solo por auth.uid(); ip_cliente() más estricta.
--   S-07  routero_guardar_marca valida tipos, largos, < >, caracteres de control y el logo.
-- (El tope de empresas por creador ya existe: crear_empresa rechaza la 6.ª con 'demasiadas empresas'; se prueba en pruebas_seguridad_2.sql.)
begin;

-- ===========================================================================
-- S-14 · perfiles:editar no es "dueño"
-- ===========================================================================
-- ¿La persona de la sesión es el dueño de la empresa? = su creador, o quien tiene el perfil de plantilla "dueno" (traspaso de
-- propiedad, empresas sin creador registrado). Solo ellos pueden dar permisos que ellos mismos no tienen.
create function routero_private.es_dueno(p_empresa uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.empresas e where e.id = p_empresa and e.creador_id = (select auth.uid()))
      or exists (select 1 from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
                 where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa and p.plantilla = 'dueno')
$$;
revoke all on function routero_private.es_dueno(uuid) from public, anon, authenticated;

-- Antes: quien tenía perfiles:editar salía de la comprobación (se podía asignar el Dueño). Ahora solo el dueño sale; los demás
-- solo asignan o invitan con perfiles cuyos permisos son un SUBCONJUNTO de los suyos.
create or replace function routero_private.exigir_no_escalar(p_empresa uuid, p_perfil public.perfiles) returns void
language plpgsql security definer set search_path = '' as $$
declare v_mis text[] := routero_private.permisos_de(p_empresa);
begin
  if routero_private.es_dueno(p_empresa) then return; end if;
  if v_mis is null or not (p_perfil.permisos <@ v_mis) then raise exception 'sin permiso' using errcode = '42501'; end if;
end $$;

-- Crear/editar/eliminar perfiles: el perfil resultante Y el perfil que se edita (o elimina) deben caber en los permisos de quien lo hace.
-- Así quien tiene perfiles:editar no se agrega permisos al perfil que tiene, ni se hace otro perfil más poderoso, ni toca el del dueño.
alter function routero_private.perfil_guardar(uuid, jsonb) rename to perfil_guardar_sin_tope;
revoke all on function routero_private.perfil_guardar_sin_tope(uuid, jsonb) from public, anon, authenticated;
create function routero_private.perfil_guardar(p_empresa uuid, p_perfil jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_mis text[]; v_nuevos text[]; v_viejos text[]; v_id uuid;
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
      select p.permisos into v_viejos from public.perfiles p where p.empresa_id = p_empresa and p.id = v_id;
      if v_viejos is not null and not (v_viejos <@ v_mis) then raise exception 'sin permiso' using errcode = '42501'; end if;
    end if;
  end if;
  return routero_private.perfil_guardar_sin_tope(p_empresa, p_perfil);
end $$;
revoke all on function routero_private.perfil_guardar(uuid, jsonb) from public, anon;
grant execute on function routero_private.perfil_guardar(uuid, jsonb) to authenticated;

alter function routero_private.perfil_eliminar(uuid, uuid) rename to perfil_eliminar_sin_tope;
revoke all on function routero_private.perfil_eliminar_sin_tope(uuid, uuid) from public, anon, authenticated;
create function routero_private.perfil_eliminar(p_empresa uuid, p_perfil uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_viejos text[];
begin
  perform routero_private.exigir_permiso(p_empresa, 'perfiles:editar');
  if not routero_private.es_dueno(p_empresa) then
    select p.permisos into v_viejos from public.perfiles p where p.empresa_id = p_empresa and p.id = p_perfil;
    if v_viejos is not null and not (v_viejos <@ routero_private.permisos_de(p_empresa)) then raise exception 'sin permiso' using errcode = '42501'; end if;
  end if;
  return routero_private.perfil_eliminar_sin_tope(p_empresa, p_perfil);
end $$;
revoke all on function routero_private.perfil_eliminar(uuid, uuid) from public, anon;
grant execute on function routero_private.perfil_eliminar(uuid, uuid) to authenticated;

-- ===========================================================================
-- S-15 · Prueba gratis: también por correo (cuenta borrada y registrada de nuevo con el mismo correo)
-- ===========================================================================
-- Se reutiliza la sal del libro (sal_usuarios, que no se rota nunca) con otro prefijo; la huella del correo se guarda en la misma tabla
-- que nunca se borra (ni al eliminar empresa ni cuenta). Un correo de Gmail se normaliza sin puntos ni +etiqueta.
alter table routero_private.pruebas_usadas add column correo_huella text check (correo_huella is null or correo_huella ~ '^[0-9a-f]{64}$');
create index pruebas_usadas_correo on routero_private.pruebas_usadas(correo_huella) where correo_huella is not null;

create function routero_private.correo_normalizado(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare l text := lower(btrim(coalesce(p, ''))); loc text; dom text;
begin
  if l = '' then return null; end if;
  if position('@' in l) = 0 then return l; end if;
  loc := regexp_replace(l, '@[^@]*$', '');
  dom := substring(l from '@([^@]*)$');
  if dom in ('gmail.com', 'googlemail.com') then
    loc := replace(split_part(loc, '+', 1), '.', '');
    dom := 'gmail.com';
  end if;
  return loc || '@' || dom;
end $$;
revoke all on function routero_private.correo_normalizado(text) from public, anon, authenticated;

-- 'correo' usa la misma sal que 'usuario' (prefijo distinto: 'c')
create or replace function routero_private.huella(p_clave text, p_valor text) returns text
language sql stable security definer set search_path = '' as $$
 select encode(sha256(convert_to(s.valor || ':' || left(p_clave, 1) || ':' || p_valor, 'utf8')), 'hex')
 from routero_private.secretos s where s.clave = case p_clave when 'usuario' then 'sal_usuarios' when 'correo' then 'sal_usuarios' else 'sal_ip' end
$$;

-- Las filas ya registradas, cuyo correo todavía se conoce, reciben su huella de correo.
update routero_private.pruebas_usadas p set correo_huella = routero_private.huella('correo', routero_private.correo_normalizado(u.email))
  from auth.users u
  where p.usuario_huella = routero_private.huella('usuario', u.id::text) and p.correo_huella is null and routero_private.correo_normalizado(u.email) is not null;

-- IP del cliente. Orden de confianza:
--  1. cf-connecting-ip: lo pone Cloudflare (delante de PostgREST en Supabase) y sobrescribe lo que mande el cliente. Si la cabecera
--     está presente, SOLO ella decide (si no es válida o es privada: sin control por IP; nunca se cae a cabeceras que el cliente escribe).
--  2. Sin cf-connecting-ip (otro despliegue): x-real-ip y, si no, el PRIMER valor de x-forwarded-for. SUPUESTO: un proxy de confianza
--     delante de la base las escribe o las sobrescribe; si la infraestructura no lo hace, el cliente las controla y el límite por IP
--     solo frena a quien no las falsifica (el límite por cuenta y por correo no depende de ellas).
-- Devuelve null (= sin control por IP) si no hay cabecera, no es una IP válida o es de una red privada/loopback (la IP interna de un
-- proxy haría que TODOS compartan IP). IPv6 se agrupa por /64.
create function routero_private.ip_normalizada(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(split_part(coalesce(p, ''), ',', 1)); ip inet;
begin
  v := regexp_replace(v, '^(\d{1,3}(\.\d{1,3}){3}):\d+$', '\1');
  v := regexp_replace(v, '^\[(.*)\](:\d+)?$', '\1');
  if v = '' or length(v) > 45 then return null; end if;
  begin ip := v::inet; exception when others then return null; end;
  if masklen(ip) <> (case family(ip) when 4 then 32 else 128 end) then return null; end if;
  if ip <<= any (array['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.168.0.0/16',
                       '::/128','::1/128','fc00::/7','fe80::/10']::inet[]) then return null; end if;
  return case family(ip) when 4 then host(ip) else network(set_masklen(ip, 64))::text end;
end $$;
revoke all on function routero_private.ip_normalizada(text) from public, anon, authenticated;

create or replace function routero_private.ip_cliente() returns text
language plpgsql stable security definer set search_path = '' as $$
declare h jsonb; n text; v text; r text;
begin
 begin h := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then return null; end;
 if h is null or jsonb_typeof(h) <> 'object' then return null; end if;
 select kv.value into v from jsonb_each_text(h) kv where lower(kv.key) = 'cf-connecting-ip' limit 1;
 if btrim(coalesce(v, '')) <> '' then return routero_private.ip_normalizada(v); end if;
 foreach n in array array['x-real-ip', 'x-forwarded-for'] loop
   select kv.value into v from jsonb_each_text(h) kv where lower(kv.key) = n limit 1;
   r := routero_private.ip_normalizada(v);
   if r is not null then return r; end if;
 end loop;
 return null;
end $$;

-- Decide y REGISTRA el uso de la prueba. Devuelve null si se concede, 'cuenta' si la cuenta O su correo ya la usaron, 'ip' si esa red llegó al límite.
create or replace function routero_private.consumir_prueba(p_usuario uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_u text := routero_private.huella('usuario', p_usuario::text); v_ip text := null; v_ipraw text := routero_private.ip_cliente();
        v_c text := null; v_correo text := routero_private.correo_normalizado((select u.email from auth.users u where u.id = p_usuario));
begin
 if v_ipraw is not null then v_ip := routero_private.huella('ip', v_ipraw); end if;  -- sin sal_ip: null, sin control por IP
 if v_correo is not null then v_c := routero_private.huella('correo', v_correo); end if;
 -- Serializa a la misma cuenta, al mismo correo y a la misma red: dos altas simultáneas no se saltan el límite.
 perform pg_advisory_xact_lock(hashtextextended('prueba:u:' || v_u, 0));
 if v_c is not null then perform pg_advisory_xact_lock(hashtextextended('prueba:c:' || v_c, 0)); end if;
 if v_ip is not null then perform pg_advisory_xact_lock(hashtextextended('prueba:ip:' || v_ip, 0)); end if;
 update routero_private.pruebas_usadas set ip_huella = null where ip_huella is not null and creada_en < now() - interval '180 days';
 if exists (select 1 from routero_private.pruebas_usadas where usuario_huella = v_u or (v_c is not null and correo_huella = v_c)) then return 'cuenta'; end if;
 if v_ip is not null and (select count(*) from routero_private.pruebas_usadas where ip_huella = v_ip and creada_en >= now() - interval '180 days') >= 2 then
   return 'ip';
 end if;
 insert into routero_private.pruebas_usadas(usuario_huella, ip_huella, correo_huella) values (v_u, v_ip, v_c);
 return null;
end $$;
revoke all on function routero_private.huella(text, text), routero_private.ip_cliente(), routero_private.consumir_prueba(uuid) from public, anon, authenticated;

-- ===========================================================================
-- S-07 · routero_guardar_marca valida tipos, largos y logo
-- ===========================================================================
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
      -- imagen incrustada (png/jpeg/webp en base64; el cliente la reduce a 200 KB: 280 000 letras dan margen) o una URL https
      if s <> '' and not ((s ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' and length(s) <= 280000)
                          or (s ~ '^https://[^\s<>"''\\\u0001-\u001f\u007f-\u009f]+$' and length(s) <= 500)) then
        raise exception 'marca invalida: logo' using errcode = '22023';
      end if;
    elsif k in ('colorPrincipal', 'colorAcento') then
      if s <> '' and s !~ '^#[0-9a-fA-F]{6}$' then raise exception 'marca invalida: %', k using errcode = '22023'; end if;
    else
      lim := case k when 'nombre' then 120 when 'nombreCorto' then 40 when 'telefono' then 40 when 'ciudad' then 100 when 'estado' then 100 else 200 end;
      if length(s) > lim or s ~ '[<>\u0001-\u001f\u007f-\u009f]' then raise exception 'marca invalida: %', k using errcode = '22023'; end if;
    end if;
  end loop;
  update public.empresas set marca = p_marca, nombre = coalesce(nullif(btrim(p_marca->>'nombre'),''), nombre) where id = p_empresa;
  return jsonb_build_object('estado', 'aplicada');
end $$;

commit;
