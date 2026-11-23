-- Campos personalizados de clientes y productos, por empresa.
--   1. La definición (etiqueta, tipo, obligatorio, activo y el ORDEN de la lista) viaja dentro de empresas.personalizacion, clave "campos":
--      { "clientes": [ {id, etiqueta, tipo, requerido, activo} ], "productos": [ ... ] }. Se guarda con routero_guardar_personalizacion,
--      que ya exige config:empresa; aquí solo se amplía el validador (estructura, tipos, tamaños).
--   2. Los VALORES viven en la fila del cliente o del producto, en datos.campos = { <id del campo>: texto | número | booleano }.
--      Se escriben por routero_aplicar como el resto de los datos, así que siguen exigiendo clientes:editar / catalogo:editar
--      (routero_private.aplicar). Aquí solo se amplía validar_cambios para aceptar y validar la clave "campos".
-- Solo aditiva: envuelve las funciones vigentes (no edita migraciones anteriores); nada cambia para quien no usa los campos.
begin;

-- ---- 1. Validador de la personalización: agrega "campos"
alter function routero_private.validar_personalizacion(jsonb) rename to validar_personalizacion_sin_campos;
create function routero_private.validar_personalizacion(p jsonb) returns void
language plpgsql set search_path = '' as $$
declare ent text; v jsonb; l jsonb; e jsonb; ids text[]; etq text;
begin
  perform routero_private.validar_personalizacion_sin_campos(p - 'campos');
  if jsonb_typeof(p) = 'object' and p ? 'campos' then
    v := p->'campos';
    if jsonb_typeof(v) <> 'object' or v - array['clientes','productos'] <> '{}' then raise exception 'personalizacion invalida: campos' using errcode = '22023'; end if;
    for ent in select jsonb_object_keys(v) loop
      l := v->ent;
      if jsonb_typeof(l) <> 'array' or jsonb_array_length(l) > 20 then raise exception 'personalizacion invalida: lista de campos de %', ent using errcode = '22023'; end if;
      ids := array[]::text[];
      for e in select value from jsonb_array_elements(l) loop
        if jsonb_typeof(e) <> 'object' or e - array['id','etiqueta','tipo','requerido','activo'] <> '{}' then raise exception 'personalizacion invalida: campo de %', ent using errcode = '22023'; end if;
        if jsonb_typeof(e->'id') is distinct from 'string' or (e->>'id') !~ '^f[a-z0-9]{3,15}$' or (e->>'id') = any (ids) then raise exception 'personalizacion invalida: id de campo' using errcode = '22023'; end if;
        ids := ids || (e->>'id');
        etq := e->>'etiqueta';
        if jsonb_typeof(e->'etiqueta') is distinct from 'string' or length(etq) not between 1 and 40 or etq ~ '[\x01-\x1f\x7f<>]' or btrim(etq) = '' then raise exception 'personalizacion invalida: etiqueta de campo' using errcode = '22023'; end if;
        if jsonb_typeof(e->'tipo') is distinct from 'string' or (e->>'tipo') <> all (array['texto','numero','sino']) then raise exception 'personalizacion invalida: tipo de campo' using errcode = '22023'; end if;
        if e ? 'requerido' and jsonb_typeof(e->'requerido') <> 'boolean' then raise exception 'personalizacion invalida: requerido' using errcode = '22023'; end if;
        if e ? 'activo' and jsonb_typeof(e->'activo') <> 'boolean' then raise exception 'personalizacion invalida: activo' using errcode = '22023'; end if;
      end loop;
    end loop;
  end if;
end $$;
revoke all on function routero_private.validar_personalizacion(jsonb), routero_private.validar_personalizacion_sin_campos(jsonb) from public, anon, authenticated;
-- guardar_personalizacion es security definer y valida como propietario.

-- ---- 2. Validador de cambios: acepta datos.campos en clientes y productos
alter function routero_private.validar_cambios(uuid,text,jsonb) rename to validar_cambios_sin_campos;
create function routero_private.validar_cambios(p_empresa uuid, p_entidad text, p_cambios jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb; k text; x jsonb;
begin
  if p_entidad in ('clientes','productos') and p_cambios ? 'campos' then
    v := p_cambios->'campos';
    if jsonb_typeof(v) is distinct from 'object' then raise exception 'campo invalido: campos' using errcode = '22023'; end if;
    if (select count(*) from jsonb_object_keys(v)) > 60 then raise exception 'campo invalido: demasiados campos' using errcode = '22023'; end if;
    for k, x in select * from jsonb_each(v) loop
      if k !~ '^f[a-z0-9]{3,15}$' then raise exception 'campo invalido: id de campo' using errcode = '22023'; end if;
      if jsonb_typeof(x) = 'string' then
        if length(x #>> '{}') > 200 or (x #>> '{}') ~ '[\x01-\x1f\x7f]' then raise exception 'campo invalido: valor de texto' using errcode = '22023'; end if;
      elsif jsonb_typeof(x) = 'number' then
        if abs((x #>> '{}')::numeric) >= 1000000000000 then raise exception 'campo invalido: valor numerico' using errcode = '22023'; end if;
      elsif jsonb_typeof(x) <> 'boolean' then
        raise exception 'campo invalido: valor de campo' using errcode = '22023';
      end if;
    end loop;
  end if;
  perform routero_private.validar_cambios_sin_campos(p_empresa, p_entidad,
    case when p_entidad in ('clientes','productos') then p_cambios - 'campos' else p_cambios end);
end $$;
revoke all on function routero_private.validar_cambios(uuid,text,jsonb), routero_private.validar_cambios_sin_campos(uuid,text,jsonb) from public, anon, authenticated;

commit;
