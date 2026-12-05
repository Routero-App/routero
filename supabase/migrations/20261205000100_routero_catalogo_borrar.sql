-- Routero: the catalogue deletes for real, and two flags nobody uses any more are gone (Matias, 2026-12-04; AGENTS.md rule 10).
--   1. "From" price (datos.desde) and "suggested" packs (datos.sugerido) came from the La Popular pilot; nothing creates them and
--      the app no longer reads them: they leave the variant contract and every stored row.
--   2. routero_producto_borrar / routero_variante_borrar delete a product (with its packs) or one pack PERMANENTLY, together with
--      their stock movements, and leave a tombstone per row in routero_private.bajas so other devices drop them too
--      (routero_cambios_desde already sends tombstones). A pack that was ever sold cannot be deleted: lineas_venta keeps NO ACTION and
--      the function refuses with 'tiene ventas' (22023), so the app deactivates it instead. Both need catalogo:editar, are
--      idempotent by op id (reclamar_op) and answer {estado:'aplicada'} even when the row is already gone (deleted twice = deleted).
-- Test: supabase/pruebas/pruebas_catalogo_borrar.sql.
begin;

-- ===== 1. desde / sugerido leave the variant contract =====
CREATE OR REPLACE FUNCTION routero_private.v_datos_variante_sin_fotos(p jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
declare v jsonb := p -> 'datos'; k text; x jsonb;
begin
  if v is null or jsonb_typeof(v) = 'null' then return '{}'; end if;
  if jsonb_typeof(v) <> 'object' then raise exception 'campo invalido: datos' using errcode = '22023'; end if;
  for k, x in select key, value from jsonb_each(v) loop
    if k not in ('tamano','sabor','unidades','oz','sku','minimo') then
      raise exception 'campo no permitido: %', k using errcode = '22023';
    end if;
    if jsonb_typeof(x) = 'null' then continue; end if;
    if k in ('tamano','sabor','sku') then
      if jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 120 then raise exception 'campo invalido: %', k using errcode = '22023'; end if;
    elsif k in ('unidades','minimo') then
      if jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric <> trunc((x #>> '{}')::numeric)
         or (x #>> '{}')::numeric not between 0 and 1000000 then raise exception 'campo invalido: %', k using errcode = '22023'; end if;
    else
      if jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric not between 0 and 1000000 then raise exception 'campo invalido: oz' using errcode = '22023'; end if;
    end if;
  end loop;
  return v;
end $$;

-- rows that still carry the flags lose them (a new revision, so every device re-reads them clean)
update public.variantes set datos = datos - 'desde' - 'sugerido' where datos ?| array['desde','sugerido'];

-- ===== 2. permanent delete =====
-- Shared core: deletes the given packs (all of one product, or one) and their movements, leaves the tombstones. Caller holds the signal lock.
CREATE FUNCTION routero_private.borrar_variantes(p_empresa uuid, p_ids uuid[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_id uuid; v_n integer := 0;
begin
  if exists (select 1 from public.lineas_venta l where l.empresa_id = p_empresa and l.variante_id = any (p_ids)) then
    raise exception 'tiene ventas' using errcode = '22023';
  end if;
  delete from public.movimientos m where m.empresa_id = p_empresa and m.variante_id = any (p_ids);
  for v_id in select v.id from public.variantes v where v.empresa_id = p_empresa and v.id = any (p_ids) order by v.id loop
    delete from public.variantes v where v.empresa_id = p_empresa and v.id = v_id;   -- routero_private.costos cascades
    insert into routero_private.bajas(empresa_id, revision, entidad, id)
      values (p_empresa, routero_private.siguiente_revision(p_empresa), 'variantes', v_id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

CREATE FUNCTION routero_private.producto_borrar(p_empresa uuid, p_op uuid, p_producto uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_prev jsonb; v_ids uuid[]; v_n integer := 0; v_revision bigint; v_habia boolean;
begin
  perform routero_private.exigir_permiso(p_empresa, 'catalogo:editar');
  if p_producto is null then raise exception 'producto invalido' using errcode = '22023'; end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('producto_borrar', p_producto));
  if v_prev is not null then return v_prev; end if;

  perform 1 from public.productos x where x.empresa_id = p_empresa and x.id = p_producto for update;
  v_habia := found;
  if v_habia then
    select coalesce(array_agg(v.id), '{}') into v_ids from public.variantes v where v.empresa_id = p_empresa and v.producto_id = p_producto;
    v_n := routero_private.borrar_variantes(p_empresa, v_ids);
    delete from public.productos x where x.empresa_id = p_empresa and x.id = p_producto;
    insert into routero_private.bajas(empresa_id, revision, entidad, id)
      values (p_empresa, routero_private.siguiente_revision(p_empresa), 'productos', p_producto);
  end if;
  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  return routero_private.guardar_respuesta(p_empresa, p_op,
    jsonb_build_object('estado', 'aplicada', 'producto_id', p_producto, 'borrado', v_habia, 'variantes', v_n, 'revision', v_revision));
end $$;

CREATE FUNCTION routero_private.variante_borrar(p_empresa uuid, p_op uuid, p_variante uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_prev jsonb; v_n integer; v_revision bigint;
begin
  perform routero_private.exigir_permiso(p_empresa, 'catalogo:editar');
  if p_variante is null then raise exception 'variante invalida' using errcode = '22023'; end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('variante_borrar', p_variante));
  if v_prev is not null then return v_prev; end if;
  perform 1 from public.variantes v where v.empresa_id = p_empresa and v.id = p_variante for update;
  v_n := routero_private.borrar_variantes(p_empresa, array[p_variante]);
  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  return routero_private.guardar_respuesta(p_empresa, p_op,
    jsonb_build_object('estado', 'aplicada', 'variante_id', p_variante, 'borrado', v_n > 0, 'revision', v_revision));
end $$;

CREATE FUNCTION public.routero_producto_borrar(p_empresa uuid, p_op uuid, p_producto uuid) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$
  select routero_private.producto_borrar(p_empresa, p_op, p_producto) $$;
CREATE FUNCTION public.routero_variante_borrar(p_empresa uuid, p_op uuid, p_variante uuid) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$
  select routero_private.variante_borrar(p_empresa, p_op, p_variante) $$;

revoke all on function
  public.routero_producto_borrar(uuid,uuid,uuid),
  public.routero_variante_borrar(uuid,uuid,uuid),
  routero_private.borrar_variantes(uuid,uuid[]),
  routero_private.producto_borrar(uuid,uuid,uuid),
  routero_private.variante_borrar(uuid,uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.routero_producto_borrar(uuid,uuid,uuid),
  public.routero_variante_borrar(uuid,uuid,uuid),
  routero_private.producto_borrar(uuid,uuid,uuid),
  routero_private.variante_borrar(uuid,uuid,uuid)
  to authenticated;

commit;
