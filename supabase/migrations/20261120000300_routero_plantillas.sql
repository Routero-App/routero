-- Identificador de plantilla junto a las preferencias; el resto del validador queda intacto.
begin;
alter function routero_private.validar_personalizacion(jsonb) rename to validar_personalizacion_sin_plantilla;
create function routero_private.validar_personalizacion(p jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  perform routero_private.validar_personalizacion_sin_plantilla(p-'plantilla');
  if length(p::text)>20000 then raise exception 'personalizacion invalida: demasiado grande' using errcode='22023'; end if;
  if p ? 'plantilla' and (jsonb_typeof(p->'plantilla') is distinct from 'string' or coalesce(p->>'plantilla','') <> all(array['bebidas','abarrotes','panaderia','desechables','generica'])) then
    raise exception 'personalizacion invalida: plantilla' using errcode='22023';
  end if;
end $$;
revoke all on function routero_private.validar_personalizacion(jsonb) from public,anon,authenticated;
-- guardar_personalizacion es security definer y valida como propietario.
commit;
