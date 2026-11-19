-- Solo Routero (proyecto de pruebas). Nunca aplicar al proyecto del piloto.
-- Objetos inmutables: cada edición usa el op_id de la cola. Quitar una foto borra
-- la referencia, no el archivo histórico; la limpieza administrativa queda aparte.
begin;
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('routero-fotos', 'routero-fotos', false, 61440, array['image/webp','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = 61440,
  allowed_mime_types = excluded.allowed_mime_types;

create function routero_private.foto_empresa(p_ruta text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  if p_ruta !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/(productos|variantes)/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(webp|jpeg|png)$' then return null; end if;
  return split_part(p_ruta, '/', 1)::uuid;
end $$;
create function routero_private.foto_acceso(p_ruta text, p_escribir boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membresias m
    where m.empresa_id = routero_private.foto_empresa(p_ruta)
      and m.usuario_id = auth.uid() and m.activa)
    and (not p_escribir or routero_private.puede(routero_private.foto_empresa(p_ruta), 'catalogo:editar'))
$$;
revoke all on function routero_private.foto_empresa(text), routero_private.foto_acceso(text,boolean) from public, anon;
grant execute on function routero_private.foto_acceso(text,boolean) to authenticated;
create policy routero_fotos_leer on storage.objects for select to authenticated
  using (bucket_id = 'routero-fotos' and routero_private.foto_acceso(name, false));
create policy routero_fotos_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'routero-fotos' and routero_private.foto_acceso(name, true));
-- Las políticas restrictivas también protegen contra políticas amplias de otros buckets.
create policy routero_fotos_aislar on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'routero-fotos' or routero_private.foto_acceso(name, false))
  with check (bucket_id <> 'routero-fotos' or routero_private.foto_acceso(name, true));
create policy routero_fotos_no_sobrescribir on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'routero-fotos') with check (bucket_id <> 'routero-fotos');
create policy routero_fotos_no_borrar on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'routero-fotos');
create policy routero_fotos_sin_anon on storage.objects as restrictive for all to anon
  using (bucket_id <> 'routero-fotos') with check (bucket_id <> 'routero-fotos');

-- Conserva todas las validaciones previas; solo agrega la clave foto.
alter function routero_private.validar_cambios(uuid,text,jsonb) rename to validar_cambios_sin_fotos;
create function routero_private.validar_cambios(p_empresa uuid, p_entidad text, p_cambios jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform routero_private.validar_cambios_sin_fotos(p_empresa, p_entidad,
    case when p_entidad = 'productos' then p_cambios - 'foto' else p_cambios end);
end $$;
alter function routero_private.v_datos_variante(jsonb) rename to v_datos_variante_sin_fotos;
create function routero_private.v_datos_variante(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v jsonb;
begin
  v := routero_private.v_datos_variante_sin_fotos(
    case when jsonb_typeof(p->'datos') = 'object' then jsonb_set(p, '{datos}', (p->'datos') - 'foto') else p end);
  if (p->'datos') ? 'foto' then v := v || jsonb_build_object('foto', p->'datos'->'foto'); end if;
  return v;
end $$;
revoke all on function routero_private.validar_cambios(uuid,text,jsonb), routero_private.v_datos_variante(jsonb) from public, anon, authenticated;

create function routero_private.validar_foto_fila() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v text; ruta text;
begin
  if not (new.datos ? 'foto') then return new; end if;
  v := routero_private.v_texto(new.datos, 'foto', 300);
  if v = '' then return new; end if;
  if v is null or left(v, 8) <> 'storage:' then raise exception 'foto invalida' using errcode = '22023'; end if;
  ruta := substring(v from 9);
  if routero_private.foto_empresa(ruta) is distinct from new.empresa_id
    or split_part(ruta, '/', 2) <> tg_table_name or split_part(ruta, '/', 3) <> new.id::text then
    raise exception 'foto de otra empresa o entidad' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'routero-fotos' and name = ruta) then
    raise exception 'foto no subida' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function routero_private.validar_foto_fila() from public, anon, authenticated;
create trigger validar_foto before insert or update of datos on public.productos
  for each row execute function routero_private.validar_foto_fila();
create trigger validar_foto before insert or update of datos on public.variantes
  for each row execute function routero_private.validar_foto_fila();
commit;
