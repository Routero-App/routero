-- The company logo moves out of empresas.marca (base64 data URL / https link) into Supabase Storage.
-- Same bucket as the catalogue photos (routero-fotos, private, no public URLs), path <empresa uuid>/logo/<uuid>.<webp|jpeg|png>.
-- empresas.marca.logo holds "storage:<path>" or '' (never bytes, never a link). What changes:
--   1. foto_empresa accepts the logo path too (so the read/insert policies on storage.objects, which already call it, cover it);
--      validar_foto_fila still refuses it on productos/variantes (the second path segment must be the table name).
--   2. foto_acceso_sin_plan: writing a logo needs config:empresa (photos still need catalogo:editar); reading is any active member.
--   3. foto_acceso (plan check on insert): a logo only needs the company not to be read-only (it is not part of the 'fotos' module).
--   4. guardar_marca: marca.logo must be '' or storage:<this company>/logo/<uuid>.<ext> and the object must already exist (22023 otherwise).
--      The old data:image / https forms are gone, so is the 300000-character allowance for them (now 20000).
--   5. Data: nothing real runs yet, so every existing marca.logo that is not a storage reference is blanked (and logoEnRecibo
--      turned off with it). Run once, here.
-- Test: supabase/pruebas/pruebas_logo_storage.sql.

create or replace function routero_private.foto_empresa(p_ruta text) returns uuid language plpgsql immutable set search_path to '' as $_$
begin
  if p_ruta !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/(productos|variantes)/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(webp|jpeg|png)$'
     and p_ruta !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/logo/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(webp|jpeg|png)$' then return null; end if;
  return split_part(p_ruta, '/', 1)::uuid;
end $_$;

create or replace function routero_private.foto_acceso_sin_plan(p_ruta text, p_escribir boolean) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.membresias m
    where m.empresa_id = routero_private.foto_empresa(p_ruta)
      and m.usuario_id = auth.uid() and m.activa)
    and (not p_escribir or routero_private.puede(routero_private.foto_empresa(p_ruta),
           case when split_part(p_ruta, '/', 2) = 'logo' then 'config:empresa' else 'catalogo:editar' end))
$$;

create or replace function routero_private.foto_acceso(p_nombre text, p_escribir boolean) returns boolean language plpgsql security definer set search_path to '' as $$
declare e uuid; r jsonb;
begin
 if not routero_private.foto_acceso_sin_plan(p_nombre,p_escribir) then return false; end if;
 if not p_escribir then return true; end if;
 e:=split_part(p_nombre,'/',1)::uuid; r:=routero_private.estado_suscripcion(e);
 perform routero_private.comprobar_suscripcion(e);
 return not coalesce((r->>'solo_lectura')::boolean,false) and (split_part(p_nombre,'/',2) = 'logo' or r->'modulos' ? 'fotos');
end $$;

create or replace function routero_private.guardar_marca(p_empresa uuid, p_marca jsonb) returns jsonb language plpgsql security definer set search_path to '' as $_$
declare k text; v jsonb; s text; lim integer; ruta text;
begin
  perform routero_private.exigir_permiso(p_empresa, 'config:empresa');
  if jsonb_typeof(p_marca) is distinct from 'object' or length(p_marca::text) > 20000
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
      if s <> '' then
        ruta := substring(s from 9);
        if left(s, 8) <> 'storage:' or routero_private.foto_empresa(ruta) is distinct from p_empresa or split_part(ruta, '/', 2) <> 'logo' then
          raise exception 'marca invalida: logo' using errcode = '22023';
        end if;
        if not exists (select 1 from storage.objects where bucket_id = 'routero-fotos' and name = ruta) then
          raise exception 'logo no subido' using errcode = '22023';
        end if;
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
end $_$;

-- Data: blank every logo that is not a storage reference of its own company (no data URLs, no links), and the receipt flag with it.
update public.empresas
   set marca = marca || '{"logo":"","logoEnRecibo":false}'::jsonb
 where marca ? 'logo' and jsonb_typeof(marca -> 'logo') = 'string' and marca ->> 'logo' <> ''
   and marca ->> 'logo' !~ '^storage:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/logo/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(webp|jpeg|png)$';
update public.empresas
   set marca = marca || '{"logo":"","logoEnRecibo":false}'::jsonb
 where marca ? 'logo' and jsonb_typeof(marca -> 'logo') not in ('string', 'null');
