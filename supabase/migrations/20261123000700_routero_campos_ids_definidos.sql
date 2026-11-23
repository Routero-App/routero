-- Campos personalizados: los valores guardados en un cliente o producto (datos.campos) solo pueden usar ids de campos que la empresa
-- define en empresas.personalizacion -> campos -> clientes | productos. Un id que no esté en esa lista se rechaza (22023, como los demás
-- validadores). Los campos DESACTIVADOS siguen contando como definidos: sus valores se conservan en los registros.
-- Solo aditiva: envuelve routero_private.validar_cambios (la vigente, ver 20261123000500) con el mismo patrón de renombrar y envolver;
-- no edita migraciones anteriores. Sin "campos" en los cambios no hace nada.
begin;

alter function routero_private.validar_cambios(uuid,text,jsonb) rename to validar_cambios_sin_ids_definidos;
create function routero_private.validar_cambios(p_empresa uuid, p_entidad text, p_cambios jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb; defs jsonb; k text;
begin
  if p_entidad in ('clientes','productos') and jsonb_typeof(p_cambios) = 'object' and p_cambios ? 'campos' then
    v := p_cambios->'campos';
    -- la forma (objeto, ids, tipos, tamaños) la valida el validador envuelto; aquí solo se mira lo que hace falta para comparar ids
    if jsonb_typeof(v) = 'object' and v <> '{}'::jsonb then
      select e.personalizacion #> array['campos', p_entidad] into defs from public.empresas e where e.id = p_empresa;
      for k in select jsonb_object_keys(v) loop
        if jsonb_typeof(defs) is distinct from 'array' or not exists (select 1 from jsonb_array_elements(defs) d where d->>'id' = k) then
          raise exception 'campo invalido: el campo % no esta definido en la empresa', k using errcode = '22023';
        end if;
      end loop;
    end if;
  end if;
  perform routero_private.validar_cambios_sin_ids_definidos(p_empresa, p_entidad, p_cambios);
end $$;
revoke all on function routero_private.validar_cambios(uuid,text,jsonb), routero_private.validar_cambios_sin_ids_definidos(uuid,text,jsonb) from public, anon, authenticated;

commit;
