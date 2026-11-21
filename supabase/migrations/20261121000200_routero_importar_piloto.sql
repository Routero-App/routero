-- Traer los datos del piloto a una empresa de Routero (js/29-traer-piloto.js).
-- El catálogo del piloto trae un dato que el servidor todavía no guardaba por entidad:
--   * productos.categoria    texto (hasta 120 letras): la categoría del producto en el catálogo
-- (Los precios especiales de los clientes ya los valida 20261120000200_routero_precio_especial.sql.)
-- Solo aditiva: no edita migraciones anteriores. Envuelve routero_private.validar_cambios (la vigente) y agrega la
-- validación de esta clave; todo lo demás (permisos, campos permitidos, tamaños, fotos, precios especiales) queda como estaba.
-- Los permisos no cambian: productos exige catalogo:editar (routero_private.aplicar).
begin;

alter function routero_private.validar_cambios(uuid,text,jsonb) rename to validar_cambios_sin_piloto;
create function routero_private.validar_cambios(p_empresa uuid, p_entidad text, p_cambios jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_t text;
begin
  if p_entidad = 'productos' and p_cambios ? 'categoria' then
    v_t := routero_private.v_texto(p_cambios, 'categoria', 120);
    if v_t is null then raise exception 'campo invalido: categoria' using errcode = '22023'; end if;
  end if;
  perform routero_private.validar_cambios_sin_piloto(p_empresa, p_entidad,
    case when p_entidad = 'productos' then p_cambios - 'categoria' else p_cambios end);
end $$;
revoke all on function routero_private.validar_cambios(uuid,text,jsonb), routero_private.validar_cambios_sin_piloto(uuid,text,jsonb) from public, anon, authenticated;

commit;
