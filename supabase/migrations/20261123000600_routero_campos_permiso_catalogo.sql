-- Los campos personalizados de PRODUCTOS también exigen catalogo:editar.
--   Guardar la personalización sigue pidiendo config:empresa (clientes y el resto no cambian), pero si el guardado trae una lista
--   campos.productos distinta de la que la empresa tiene guardada ahora (agregar, renombrar, reordenar, desactivar, cambiar tipo...),
--   además hace falta catalogo:editar. Una clave ausente cuenta como lista vacía; repetir la lista tal cual está se permite
--   (así un perfil con config:empresa pero sin catalogo:editar, como el despacho, puede seguir guardando los campos de clientes).
-- Solo aditiva: envuelve la función vigente (no edita migraciones anteriores).
begin;

alter function routero_private.guardar_personalizacion(uuid,jsonb) rename to guardar_personalizacion_sin_catalogo;
create function routero_private.guardar_personalizacion(p_empresa uuid, p_personalizacion jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actual jsonb;
begin
  perform routero_private.exigir_permiso(p_empresa, 'config:empresa');
  select coalesce(e.personalizacion #> '{campos,productos}', '[]'::jsonb) into v_actual from public.empresas e where e.id = p_empresa;
  if coalesce(p_personalizacion #> '{campos,productos}', '[]'::jsonb) is distinct from coalesce(v_actual, '[]'::jsonb)
     and not routero_private.puede(p_empresa, 'catalogo:editar') then
    raise exception 'permiso insuficiente: catalogo:editar' using errcode = '42501';
  end if;
  return routero_private.guardar_personalizacion_sin_catalogo(p_empresa, p_personalizacion);
end $$;
revoke all on function routero_private.guardar_personalizacion(uuid,jsonb), routero_private.guardar_personalizacion_sin_catalogo(uuid,jsonb) from public, anon, authenticated;
grant execute on function routero_private.guardar_personalizacion(uuid,jsonb) to authenticated;
-- public.routero_guardar_personalizacion (security invoker) llama a routero_private.guardar_personalizacion por nombre: no cambia.

commit;
