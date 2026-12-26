-- Routero: the incremental read (routero_cambios_desde) costs the server less and answers exactly the same (approved by Matias, 2026-12-26).
-- Why: one sale makes every colleague read at once, and with the server full those reads delay the sales
-- (supabase/tests/load/RESULTS.md, phase 4 and 5). Same rows, same visibility, same locks, same permissions of the functions.
-- Test: supabase/tests/test_cheap_read.sql.
begin;

-- plpgsql and not sql: a sql function with its own search_path is planned again on every call, plpgsql keeps the plan.
create or replace function routero_private.estado_suscripcion(e uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
 return (select jsonb_build_object('empresa_id',s.empresa_id,'plan_id',p.id,'plan',p.nombre,'estado',x.estado,
 'inicio',s.inicio,'fin_prueba',s.fin_prueba,'proximo_cobro',s.proximo_cobro,'version',s.version,
 'cancela_en',case when x.estado='activa' then s.cancela_en end,
 'gracia_hasta',x.limite+make_interval(days=>p.gracia_dias),
 'solo_lectura',x.estado in ('suspendida','cancelada') or (x.estado='vencida' and (x.limite is null or now()>=x.limite+make_interval(days=>p.gracia_dias))),
 'dias_prueba',case when s.fin_prueba is not null then greatest(0,ceil(extract(epoch from (s.fin_prueba-now()))/86400)) end,
 'usuarios',p.usuarios,'dispositivos',p.dispositivos,'modulos',p.modulos,'contacto',p.contacto,
 'alta_centavos',p.alta_centavos,'mensual_centavos',p.mensual_centavos,'moneda',p.moneda,
 'prueba_negada',case when x.estado='vencida' then s.prueba_negada end,
 'usuarios_usados',(select count(*) from public.membresias m where m.empresa_id=e and m.activa),
 'dispositivos_usados',(select count(*) from routero_private.suscripcion_dispositivos d where d.empresa_id=e and d.activo))
 from routero_private.suscripciones s join routero_private.planes p on p.id=s.plan_id
 cross join lateral (select case when s.estado='prueba' and s.fin_prueba<=now() then 'vencida'
 when s.estado='activa' and s.proximo_cobro<=now() then 'vencida' else s.estado end estado,
 case when s.estado='prueba' then s.fin_prueba else s.proximo_cobro end limite) x where s.empresa_id=e);
end $$;

CREATE OR REPLACE FUNCTION routero_private.cambios_desde(p_empresa uuid, p_revision bigint, p_limite integer DEFAULT 200, p_entidad text DEFAULT NULL, p_ids uuid[] DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  v_r jsonb; v_tope bigint; v_extra jsonb; v_todo jsonb; v_usuario uuid := auth.uid();
  v_permisos text[]; v_bases boolean; v_chofer boolean;
begin
  -- A read has nothing to keep if the server goes down, but its lock on the membership made every commit wait for the disk.
  perform set_config('synchronous_commit', 'off', true);
  v_r := routero_private.cambios_desde_sin_bases(p_empresa, p_revision, p_limite, p_entidad, p_ids);
  if v_r ->> 'estado' is distinct from 'ok' then return v_r; end if;
  v_tope := (v_r ->> 'revision')::bigint;
  -- the permissions of the profile this same read has just checked, not looked up three more times
  v_permisos := array(select jsonb_array_elements_text(v_r -> 'perfil' -> 'permisos'));
  v_bases := v_permisos && array['ver:entregas','ruta:editar','ruta:ver_propias','camiones:editar','config:empresa'];
  v_chofer := 'ruta:ver_propias' = any (v_permisos)
    and not v_permisos && array['ruta:editar','camiones:editar','config:camiones','venta:crear','ver:inventario'];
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

CREATE OR REPLACE FUNCTION routero_private.cambios_desde_sin_bases(p_empresa uuid, p_revision bigint, p_limite integer DEFAULT 200, p_entidad text DEFAULT NULL, p_ids uuid[] DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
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
  v_tz := routero_private.zona_empresa(p_empresa); v_hoy := (now() at time zone v_tz)::date;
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

  if p_revision = v_tope then          -- nothing newer than the cursor: every branch below asks for revision > p_revision and <= v_tope
    return jsonb_build_object('estado', 'ok', 'revision', v_tope, 'hay_mas', false, 'cambios', '[]'::jsonb, 'perfil', v_perfil, 'empresa', v_emp);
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

commit;
