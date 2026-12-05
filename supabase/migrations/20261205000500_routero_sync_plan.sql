-- Routero: network audit of 4 Dec 2026 (Notion #42): the plan state and "read these rows again" stop costing a request per cycle / a full re-read.
--
-- A2. routero_acceso_plan ran on EVERY sync cycle. The plan JSON now travels in the routero_cambios_desde answer as the key "plan"
--     (exactly what routero_acceso_plan returns: both call routero_private.plan_acceso). The client applies it from the read and only
--     asks routero_acceso_plan where a cycle does not read (opening a company, a refused operation with P0402).
-- E.  The "empresa" object of the same answer now carries personalizacion_version, so a device refetches the personalization only when
--     the version changed (no refetch on every tab return / reconnect).
-- B.  routero_filas(p_empresa, p_entidad, p_ids, p_revision): the current rows of given ids (and their tombstones), with EXACTLY the
--     visibility of routero_cambios_desde: it is the same function. cambios_desde / cambios_desde_sin_bases got two optional
--     parameters (p_entidad, p_ids) and every branch of their row selects got one extra condition; nothing else of the visibility
--     changed. p_entidad names the root: 'productos' also returns its variantes and their movimientos, 'variantes' its movimientos, 'rutas' its paradas. A device whose
--     operation was refused re-reads only the affected rows instead of the whole company from revision 0.
-- Changing the parameter list needs DROP + CREATE (the old 3-argument functions go away; the public wrapper routero_cambios_desde keeps
-- its 3 arguments and calls the new ones through the defaults). Tests: pruebas_sync_plan.sql, pruebas_catalogo_chofer.sql, pruebas_sync_compacto.sql.
-- Tombstones (review of 5 Dec 2026): (1) every role that sees a catalogue-wide entity (config, clientes, productos, variantes, camiones,
--     movimientos) receives its tombstones; before, only route permissions did, so a seller never learned that a product was deleted.
--     Route and sale tombstones keep the driver scoping. (2) routero_private.bajas gets padre_id (the parent of a deleted variante = its
--     producto, of a deleted parada = its ruta) so routero_filas on a root also returns the tombstones of its children. borrar_variantes
--     and ruta_guardar (both already applied) are redefined only to fill it: diff proofs in the review notes, one changed statement each.
begin;

CREATE FUNCTION routero_private.plan_acceso(p_empresa uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select routero_private.estado_suscripcion(p_empresa) - array['alta_centavos','mensual_centavos','moneda','contacto','inicio','proximo_cobro']
$$;
revoke all on function routero_private.plan_acceso(uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.routero_acceso_plan(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
begin
 if not routero_private.es_miembro(p_empresa) then raise exception 'Membership required' using errcode='42501'; end if;
 return routero_private.plan_acceso(p_empresa);
end $$;

alter table routero_private.bajas add column padre_id uuid;
comment on column routero_private.bajas.padre_id is 'Parent of the deleted row (variantes -> productos, paradas -> rutas); lets routero_filas return the tombstones of the children of a root.';

CREATE OR REPLACE FUNCTION routero_private.borrar_variantes(p_empresa uuid, p_ids uuid[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_id uuid; v_prod uuid; v_n integer := 0;
begin
  if exists (select 1 from public.lineas_venta l where l.empresa_id = p_empresa and l.variante_id = any (p_ids)) then
    raise exception 'tiene ventas' using errcode = '22023';
  end if;
  delete from public.movimientos m where m.empresa_id = p_empresa and m.variante_id = any (p_ids);
  for v_id, v_prod in select v.id, v.producto_id from public.variantes v where v.empresa_id = p_empresa and v.id = any (p_ids) order by v.id loop
    delete from public.variantes v where v.empresa_id = p_empresa and v.id = v_id;   -- routero_private.costos cascades
    insert into routero_private.bajas(empresa_id, revision, entidad, id, padre_id)
      values (p_empresa, routero_private.siguiente_revision(p_empresa), 'variantes', v_id, v_prod);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

CREATE OR REPLACE FUNCTION routero_private.ruta_guardar(p_empresa uuid, p_op uuid, p_version integer, p_ruta jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare
  v_prev jsonb; v_id uuid; v_camion uuid; v_chofer uuid; v_fecha date; v_paradas jsonb; v_p jsonb; v_i integer;
  v_pid uuid; v_vid uuid; v_ids uuid[] := '{}'; v_ventas uuid[] := '{}';
  v_ruta public.rutas%rowtype; v_par public.paradas%rowtype; v_version integer; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_permiso(p_empresa, 'ruta:editar');
  if p_version is null or p_version < 0 or jsonb_typeof(p_ruta) is distinct from 'object'
     or p_ruta - array['id','camion_id','chofer_id','fecha','paradas'] <> '{}' then
    raise exception 'ruta invalida' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('ruta', p_version, p_ruta));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_ruta, 'id');
  v_camion := routero_private.v_uuid(p_ruta, 'camion_id');
  v_chofer := routero_private.v_uuid(p_ruta, 'chofer_id');
  if jsonb_typeof(p_ruta -> 'fecha') is distinct from 'string' or (p_ruta ->> 'fecha') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'fecha invalida' using errcode = '22023';
  end if;
  begin v_fecha := (p_ruta ->> 'fecha')::date;
  exception when others then raise exception 'fecha invalida' using errcode = '22023'; end;
  v_paradas := p_ruta -> 'paradas';
  if jsonb_typeof(v_paradas) is distinct from 'array' or jsonb_array_length(v_paradas) > 200 then
    raise exception 'paradas invalidas' using errcode = '22023';
  end if;
  if not exists (select 1 from public.camiones c where c.empresa_id = p_empresa and c.id = v_camion) then
    raise exception 'camion invalido' using errcode = '22023';
  end if;
  if not routero_private.es_chofer(p_empresa, v_chofer) then
    raise exception 'chofer invalido' using errcode = '22023';
  end if;
  for v_p in select * from jsonb_array_elements(v_paradas) loop
    if jsonb_typeof(v_p) <> 'object' or v_p - array['id','venta_id'] <> '{}' then
      raise exception 'parada invalida' using errcode = '22023';
    end if;
    v_pid := routero_private.v_uuid(v_p, 'id'); v_vid := routero_private.v_uuid(v_p, 'venta_id');
    if v_pid = any (v_ids) or v_vid = any (v_ventas) then raise exception 'parada repetida' using errcode = '22023'; end if;
    v_ids := v_ids || v_pid; v_ventas := v_ventas || v_vid;
  end loop;

  if p_version = 0 then
    insert into public.rutas(empresa_id, id, camion_id, chofer_id, fecha) values (p_empresa, v_id, v_camion, v_chofer, v_fecha)
      on conflict do nothing returning * into v_ruta;
  else
    select * into v_ruta from public.rutas where empresa_id = p_empresa and id = v_id and version = p_version for update;
  end if;
  if v_ruta.id is null then
    return routero_private.guardar_respuesta(p_empresa, p_op, jsonb_build_object('estado', 'conflicto'));
  end if;

  -- 1) quitar paradas que ya no están (solo pendientes) y dejar lápida
  for v_par in select * from public.paradas where empresa_id = p_empresa and ruta_id = v_id and not (id = any (v_ids)) for update loop
    -- hallazgo 1: una parada en incidencia (no entregado, venta anulada, reprogramada) o de una venta anulada también se puede quitar
    if v_par.estado not in ('pendiente','en_camino','incidencia') and not exists (select 1 from public.ventas x
         where x.empresa_id = p_empresa and x.id = v_par.venta_id and x.estado = 'anulada') then
      raise exception 'parada ya atendida' using errcode = '22023';
    end if;
    delete from public.paradas where empresa_id = p_empresa and id = v_par.id;
    insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, padre_id)
      values (p_empresa, routero_private.siguiente_revision(p_empresa), 'paradas', v_par.id, v_ruta.chofer_id, v_id);
  end loop;
  -- 2) las que cambian de posición salen de su lugar (el orden es único por ruta)
  for v_i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    select * into v_par from public.paradas where empresa_id = p_empresa and id = v_ids[v_i] for update;
    if found then
      if v_par.ruta_id <> v_id then raise exception 'parada de otra ruta' using errcode = '22023'; end if;
      if v_par.venta_id <> v_ventas[v_i] then raise exception 'no se puede cambiar la venta de una parada' using errcode = '22023'; end if;
      if v_par.orden <> v_i then
        update public.paradas set orden = orden + 1000000 where empresa_id = p_empresa and id = v_par.id;
      end if;
    end if;
  end loop;
  -- 3) colocar y crear
  for v_i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    if exists (select 1 from public.paradas where empresa_id = p_empresa and id = v_ids[v_i]) then
      update public.paradas set orden = v_i, version = version + 1
        where empresa_id = p_empresa and id = v_ids[v_i] and orden <> v_i;
    else
      if not exists (select 1 from public.ventas v where v.empresa_id = p_empresa and v.id = v_ventas[v_i] and v.estado = 'activa') then
        raise exception 'venta invalida' using errcode = '22023';
      end if;
      -- hallazgo 9: una venta está en una sola parada pendiente
      if exists (select 1 from public.paradas x where x.empresa_id = p_empresa and x.venta_id = v_ventas[v_i] and x.estado in ('pendiente','en_camino')) then
        raise exception 'la venta ya esta en otra ruta pendiente' using errcode = '22023';
      end if;
      insert into public.paradas(empresa_id, id, ruta_id, venta_id, orden) values (p_empresa, v_ids[v_i], v_id, v_ventas[v_i], v_i);
    end if;
  end loop;
  -- 4) si cambió el chofer, el anterior debe enterarse de que ya no ve la ruta
  if p_version > 0 and v_ruta.chofer_id <> v_chofer then
    insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
      values (p_empresa, routero_private.siguiente_revision(p_empresa), 'rutas', v_id, v_ruta.chofer_id, true);
    for v_pid in select id from public.paradas where empresa_id = p_empresa and ruta_id = v_id loop
      insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer, padre_id)
        values (p_empresa, routero_private.siguiente_revision(p_empresa), 'paradas', v_pid, v_ruta.chofer_id, true, v_id);
    end loop;
  end if;
  if p_version = 0 then
    v_version := v_ruta.version;        -- recién creada: versión 1
  else
    update public.rutas set camion_id = v_camion, chofer_id = v_chofer, fecha = v_fecha, version = version + 1
      where empresa_id = p_empresa and id = v_id returning version into v_version;
  end if;

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'ruta_id', v_id, 'version', v_version, 'revision', v_revision);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $_$;


drop function routero_private.cambios_desde(uuid, bigint, integer);
drop function routero_private.cambios_desde_sin_bases(uuid, bigint, integer);

CREATE FUNCTION routero_private.cambios_desde(p_empresa uuid, p_revision bigint, p_limite integer DEFAULT 200, p_entidad text DEFAULT NULL, p_ids uuid[] DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  v_r jsonb; v_tope bigint; v_extra jsonb; v_todo jsonb; v_usuario uuid := auth.uid();
  v_bases boolean; v_chofer boolean;
begin
  v_r := routero_private.cambios_desde_sin_bases(p_empresa, p_revision, p_limite, p_entidad, p_ids);
  if v_r ->> 'estado' is distinct from 'ok' then return v_r; end if;
  v_tope := (v_r ->> 'revision')::bigint;
  v_bases := routero_private.puede_alguno(p_empresa, array['ver:entregas','ruta:editar','ruta:ver_propias','camiones:editar','config:empresa']);
  v_chofer := routero_private.puede(p_empresa, 'ruta:ver_propias')
    and not routero_private.puede_alguno(p_empresa, array['ruta:editar','camiones:editar','config:camiones','venta:crear','ver:inventario']);
  select coalesce(jsonb_agg(x.f order by x.rev, x.ent, x.id), '[]') into v_extra from (
    select 'bases' as ent, b.id, b.revision as rev,
           jsonb_build_object('entidad', 'bases', 'id', b.id, 'revision', b.revision, 'baja', false, 'fila', to_jsonb(b) - 'empresa_id') as f
      from public.bases b
      where (p_ids is null or (p_entidad = 'bases' and b.id = any (p_ids))) and v_bases and b.empresa_id = p_empresa and b.revision > p_revision and b.revision <= v_tope
    union all
    select 'camiones', c.id, c.rev,
           jsonb_build_object('entidad', 'camiones', 'id', c.id, 'revision', c.rev, 'baja', false, 'fila', c.fila)
      from (select t.id, greatest(t.revision, max(r.revision)) as rev, to_jsonb(t) - 'empresa_id' as fila
              from public.camiones t join public.rutas r on r.empresa_id = t.empresa_id and r.camion_id = t.id and r.chofer_id = v_usuario
              where (p_ids is null or (p_entidad = 'camiones' and t.id = any (p_ids))) and v_chofer and t.empresa_id = p_empresa
              group by t.empresa_id, t.id) c
      where c.rev > p_revision and c.rev <= v_tope
  ) x;
  if jsonb_array_length(v_extra) > 0 then
    select coalesce(jsonb_agg(q.e order by (q.e ->> 'revision')::bigint, q.e ->> 'entidad', q.e ->> 'id'), '[]') into v_todo
      from (select e from jsonb_array_elements(v_r -> 'cambios') e union all select e from jsonb_array_elements(v_extra) e) q;
    v_r := v_r || jsonb_build_object('cambios', v_todo);
  end if;
  -- the plan state travels with every full read (the client no longer asks routero_acceso_plan every cycle); a read of given rows does not carry it
  if p_ids is null then v_r := v_r || jsonb_build_object('plan', routero_private.plan_acceso(p_empresa)); end if;
  return v_r;
end $$;
CREATE FUNCTION routero_private.cambios_desde_sin_bases(p_empresa uuid, p_revision bigint, p_limite integer DEFAULT 200, p_entidad text DEFAULT NULL, p_ids uuid[] DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare
  v_usuario uuid := auth.uid(); v_p public.perfiles%rowtype; v_tope bigint; v_lim integer; v_filas jsonb; v_hay_mas boolean; v_corte bigint; v_cursor bigint;
  v_perfil jsonb; v_emp jsonb; v_tz text; v_hoy date; v_pv integer;
  v_cfg boolean; v_cli boolean; v_cat boolean; v_cam boolean; v_ven boolean; v_todas boolean; v_mov boolean;
  v_rt_todas boolean; v_rt_propias boolean; v_costos boolean; v_cfgd jsonb;
begin
  if p_empresa is null then raise exception 'operacion invalida' using errcode = '22023'; end if;
  select p.* into v_p from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = v_usuario and m.activa for share of m;
  if not found then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_revision is null or p_revision < 0 then raise exception 'revision invalida' using errcode = '22023'; end if;
  v_lim := least(greatest(coalesce(p_limite, 200), 1), 500);
  v_tz := routero_private.zona_empresa(p_empresa); v_hoy := routero_private.hoy_empresa(p_empresa);
  select c.datos into v_cfgd from public.config c where c.empresa_id = p_empresa and c.id = p_empresa;
  v_perfil := jsonb_build_object('id', v_p.id, 'nombre', v_p.nombre, 'color', v_p.color, 'permisos', to_jsonb(v_p.permisos),
    'alcance_ventas', v_p.alcance_ventas, 'pantalla_inicial', v_p.pantalla_inicial, 'version', v_p.version);
  v_emp := jsonb_build_object('zona_horaria', v_tz, 'asignacion_chofer', coalesce(v_cfgd ->> 'asignacion_chofer', 'ruta_diaria'),
    'cargos_max_pct', coalesce((case when v_cfgd ->> 'cargos_max_pct' ~ '^[0-9]{1,4}$' then (v_cfgd ->> 'cargos_max_pct')::integer end), 100));
  select e.personalizacion_version into v_pv from public.empresas e where e.id = p_empresa;
  v_emp := v_emp || jsonb_build_object('personalizacion_version', coalesce(v_pv, 0));

  v_cfg := 'ver:config' = any (v_p.permisos);
  v_cli := v_p.permisos && array['ver:clientes','clientes:editar','venta:crear','ver:ventas'];
  v_cat := v_p.permisos && array['ver:catalogo','catalogo:editar','venta:crear','ver:inventario','inventario:registrar'];
  v_cam := v_p.permisos && array['ruta:editar','camiones:editar','config:camiones','venta:crear','ver:inventario'];
  v_ven := v_p.permisos && array['ver:ventas','ver:pagos','venta:crear','cobro:registrar','ver:clientes'];
  v_todas := v_p.alcance_ventas = 'todas';
  v_mov := v_p.permisos && array['ver:inventario','inventario:registrar','venta:crear'];
  v_rt_propias := 'ruta:ver_propias' = any (v_p.permisos);
  v_rt_todas := 'ruta:editar' = any (v_p.permisos) or ('ver:entregas' = any (v_p.permisos) and not v_rt_propias);
  v_costos := 'costos:ver' = any (v_p.permisos);

  select revision into v_tope from public.routero_senal where empresa_id = p_empresa;
  v_tope := coalesce(v_tope, 0);
  if p_revision > v_tope then
    return jsonb_build_object('estado', 'cursor_invalido', 'revision', v_tope, 'hay_mas', false, 'cambios', '[]'::jsonb, 'perfil', v_perfil, 'empresa', v_emp);
  end if;

  with par as (                        -- paradas de las rutas de este chofer, con la revisión efectiva
    select p.venta_id, greatest(p.revision, r.revision) as rev
    from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
    where v_rt_propias and p.empresa_id = p_empresa and r.chofer_id = v_usuario
  ), vis as (
    select venta_id, max(rev) as rev from par group by venta_id
  ), vis_cli as (
    select v.cliente_id, max(x.rev) as rev from vis x join public.ventas v on v.empresa_id = p_empresa and v.id = x.venta_id group by v.cliente_id
  ), sv as materialized (               -- ventas que el alcance del perfil deja ver (cuando no es "todas")
    select t.id from public.ventas t
    where v_ven and not v_todas and t.empresa_id = p_empresa and t.creada_por = v_usuario
      and (v_p.alcance_ventas = 'propias' or (t.creada_en at time zone v_tz)::date = v_hoy)
  ), u as materialized (
    select 'config' as entidad, t.id, t.revision, false as baja, to_jsonb(t) - 'empresa_id' as fila from public.config t
      where (p_ids is null or (p_entidad = 'config' and t.id = any (p_ids))) and v_cfg and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'clientes', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.clientes t
      where (p_ids is null or (p_entidad = 'clientes' and t.id = any (p_ids))) and v_cli and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'clientes', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.clientes t join vis_cli x on x.cliente_id = t.id
      where (p_ids is null or (p_entidad = 'clientes' and t.id = any (p_ids))) and not v_cli and t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'productos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.productos t
      where (p_ids is null or (p_entidad = 'productos' and t.id = any (p_ids))) and v_cat and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'variantes', t.id, t.revision, false,
        to_jsonb(t) - 'empresa_id' || case when v_costos then jsonb_build_object('costo_centavos',
          (select k.costo_centavos from routero_private.costos k where k.empresa_id = t.empresa_id and k.variante_id = t.id)) else '{}'::jsonb end
      from public.variantes t
      where (p_ids is null or (p_entidad = 'variantes' and t.id = any (p_ids)) or (p_entidad = 'productos' and t.producto_id = any (p_ids))) and v_cat and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'camiones', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.camiones t
      where (p_ids is null or (p_entidad = 'camiones' and t.id = any (p_ids))) and v_cam and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'ventas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.ventas t
      where (p_ids is null or (p_entidad = 'ventas' and t.id = any (p_ids))) and v_ven and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
        and (v_todas or exists (select 1 from sv where sv.id = t.id))
    union all select 'ventas', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.ventas t join vis x on x.venta_id = t.id
      where (p_ids is null or (p_entidad = 'ventas' and t.id = any (p_ids))) and t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'lineas_venta', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.lineas_venta t
      where (p_ids is null or (p_entidad = 'lineas_venta' and t.id = any (p_ids))) and v_ven and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
        and (v_todas or exists (select 1 from sv where sv.id = t.venta_id))
    union all select 'lineas_venta', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.lineas_venta t join vis x on x.venta_id = t.venta_id
      where (p_ids is null or (p_entidad = 'lineas_venta' and t.id = any (p_ids))) and t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'pagos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.pagos t
      where (p_ids is null or (p_entidad = 'pagos' and t.id = any (p_ids))) and v_ven and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
        and (v_todas or exists (select 1 from sv where sv.id = t.venta_id))
    union all select 'pagos', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.pagos t join vis x on x.venta_id = t.venta_id
      where (p_ids is null or (p_entidad = 'pagos' and t.id = any (p_ids))) and t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'movimientos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.movimientos t
      where (p_ids is null or (p_entidad = 'movimientos' and t.id = any (p_ids)) or (p_entidad = 'variantes' and t.variante_id = any (p_ids))
        or (p_entidad = 'productos' and t.variante_id in (select x.id from public.variantes x where x.empresa_id = p_empresa and x.producto_id = any (p_ids)))) and v_mov and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'rutas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.rutas t
      where (p_ids is null or (p_entidad = 'rutas' and t.id = any (p_ids))) and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
        and (v_rt_todas or (v_rt_propias and t.chofer_id = v_usuario))
    union all select 'paradas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.paradas t
      where (p_ids is null or (p_entidad = 'paradas' and t.id = any (p_ids)) or (p_entidad = 'rutas' and t.ruta_id = any (p_ids))) and v_rt_todas and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'paradas', t.id, greatest(t.revision, r.revision), false, to_jsonb(t) - 'empresa_id'
      from public.paradas t join public.rutas r on r.empresa_id = t.empresa_id and r.id = t.ruta_id
      where (p_ids is null or (p_entidad = 'paradas' and t.id = any (p_ids)) or (p_entidad = 'rutas' and t.ruta_id = any (p_ids))) and v_rt_propias and not v_rt_todas and t.empresa_id = p_empresa and r.chofer_id = v_usuario
        and greatest(t.revision, r.revision) > p_revision and greatest(t.revision, r.revision) <= v_tope
    union all select b.entidad, b.id, b.revision, true, null::jsonb from routero_private.bajas b
      where (p_ids is null or (p_entidad = b.entidad and b.id = any (p_ids))
             or (p_entidad = 'productos' and b.entidad = 'variantes' and b.padre_id = any (p_ids))
             or (p_entidad = 'rutas' and b.entidad = 'paradas' and b.padre_id = any (p_ids)))
        and b.empresa_id = p_empresa and b.revision > p_revision and b.revision <= v_tope
        and ((v_rt_todas and not b.solo_chofer) or (v_rt_propias and b.chofer_id = v_usuario)
             -- catalogue-wide tombstones go to whoever sees the rows themselves (same flags as the selects above)
             or (not b.solo_chofer and case b.entidad when 'config' then v_cfg when 'clientes' then v_cli
                   when 'productos' then v_cat when 'variantes' then v_cat when 'camiones' then v_cam when 'movimientos' then v_mov else false end))
  ), corte as (                        -- revisión de la fila número "límite"; se incluyen todas las que la comparten
    select max(q.revision) as r from (select revision from u order by revision limit v_lim) q
  )
  select coalesce(jsonb_agg(jsonb_build_object('entidad', u.entidad, 'id', u.id, 'revision', u.revision, 'baja', u.baja, 'fila', u.fila)
                            order by u.revision, u.entidad, u.id) filter (where u.revision <= (select r from corte)), '[]'),
         (select r from corte),
         exists (select 1 from u where u.revision > (select r from corte))
    into v_filas, v_corte, v_hay_mas
    from u;

  v_cursor := case when v_hay_mas then v_corte else v_tope end;   -- sin más datos: avanza hasta el tope leído
  return jsonb_build_object('estado', 'ok', 'revision', v_cursor, 'hay_mas', v_hay_mas, 'cambios', v_filas, 'perfil', v_perfil, 'empresa', v_emp);
end $_$;

CREATE FUNCTION routero_private.filas(p_empresa uuid, p_entidad text, p_ids uuid[], p_revision bigint DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if p_entidad is null or p_entidad <> all (array['config','clientes','productos','variantes','camiones','bases','rutas','paradas','movimientos']) then
    raise exception 'operacion invalida' using errcode = '22023';
  end if;
  if p_ids is null or cardinality(p_ids) < 1 or cardinality(p_ids) > 100 or array_position(p_ids, null) is not null then
    raise exception 'operacion invalida' using errcode = '22023';
  end if;
  return routero_private.cambios_desde(p_empresa, p_revision, 500, p_entidad, p_ids);
end $$;

CREATE FUNCTION public.routero_filas(p_empresa uuid, p_entidad text, p_ids uuid[], p_revision bigint DEFAULT 0) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$
  select routero_private.filas(p_empresa, p_entidad, p_ids, p_revision) $$;

revoke all on function
  public.routero_filas(uuid,text,uuid[],bigint),
  routero_private.filas(uuid,text,uuid[],bigint),
  routero_private.cambios_desde(uuid,bigint,integer,text,uuid[]),
  routero_private.cambios_desde_sin_bases(uuid,bigint,integer,text,uuid[])
  from public, anon, authenticated, service_role;
grant execute on function
  public.routero_filas(uuid,text,uuid[],bigint),
  routero_private.filas(uuid,text,uuid[],bigint),
  routero_private.cambios_desde(uuid,bigint,integer,text,uuid[])
  to authenticated;

commit;
