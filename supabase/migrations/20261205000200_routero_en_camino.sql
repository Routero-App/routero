-- Routero: the "On the way" button did nothing lasting (Matias, 2026-12-04). The app had the state en_camino, but the server only knew
-- pendiente / entregada / incidencia, so the client dropped the change before sending it and the next read put the stop back to pending.
-- Now en_camino is a real stop state: the driver (or anyone with ruta:editar) sets it with routero_aplicar('paradas'); it counts as an
-- OPEN stop everywhere pendiente did (one open stop per sale, removable from a route, sent in the first sync, "pendientes" in the panel).
-- Test: supabase/pruebas/pruebas_en_camino.sql.
begin;

alter table public.paradas drop constraint paradas_estado_check;
alter table public.paradas add constraint paradas_estado_check
  CHECK ((estado = ANY (ARRAY['pendiente'::text, 'en_camino'::text, 'entregada'::text, 'incidencia'::text])));
drop index public.paradas_venta_pendiente_unica;
CREATE UNIQUE INDEX paradas_venta_pendiente_unica ON public.paradas USING btree (empresa_id, venta_id)
  WHERE (estado = ANY (ARRAY['pendiente'::text, 'en_camino'::text]));

-- routero_private.aplicar: 'en_camino' accepted for paradas (everything else identical to 20261125000500)
CREATE OR REPLACE FUNCTION routero_private.aplicar(p_empresa uuid, p_op uuid, p_entidad text, p_id uuid, p_version integer, p_cambios jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare
  v_usuario uuid := auth.uid();
  v_perfil public.perfiles%rowtype;
  v_solicitud jsonb := jsonb_build_array(p_entidad,p_id,p_version,p_cambios);
  v_anterior routero_private.operaciones_aplicadas%rowtype;
  v_resultado jsonb; v_version integer; v_revision bigint; v_estado text; v_todas boolean; v_firma bytea; v_datos jsonb;
begin
  if p_empresa is null or p_op is null or p_id is null or p_entidad is null
     or p_version is null or p_version < 0 or jsonb_typeof(p_cambios) is distinct from 'object' then
    raise exception 'operacion invalida' using errcode = '22023';
  end if;
  if p_entidad = 'paradas' then v_perfil := routero_private.exigir_alguno(p_empresa, array['ruta:editar','ruta:ver_propias']);
  elsif p_entidad = 'clientes' then v_perfil := routero_private.exigir_permiso(p_empresa, 'clientes:editar');
  elsif p_entidad = 'productos' then v_perfil := routero_private.exigir_permiso(p_empresa, 'catalogo:editar');
  elsif p_entidad = 'config' then v_perfil := routero_private.exigir_permiso(p_empresa, 'config:empresa');
  else raise exception 'sin permiso' using errcode = '42501';
  end if;
  perform routero_private.bloquear_senal(p_empresa);

  insert into routero_private.operaciones_aplicadas(empresa_id,op_id,usuario_id,solicitud)
    values (p_empresa,p_op,v_usuario,v_solicitud) on conflict do nothing;
  if not found then
    select * into v_anterior from routero_private.operaciones_aplicadas
      where empresa_id = p_empresa and op_id = p_op;
    if v_anterior.usuario_id is distinct from v_usuario or v_anterior.solicitud is distinct from v_solicitud then
      raise exception 'id de operacion reutilizado' using errcode = '22023';
    end if;
    return v_anterior.respuesta;
  end if;

  if p_entidad = 'paradas' then
    v_todas := 'ruta:editar' = any (v_perfil.permisos);
    v_estado := p_cambios->>'estado';
    if p_version = 0 or p_cambios - array['estado','recibido_por','entregado_en','firma','firma_nombre'] <> '{}' or
       v_estado is null or v_estado not in ('pendiente','en_camino','entregada','incidencia') or
       (not v_todas and v_estado = 'pendiente') then   -- the driver can go back to pending only with ruta:editar; 'en_camino' is theirs
      raise exception 'estado no permitido' using errcode = '22023';
    end if;
    if (p_cambios ?| array['recibido_por','entregado_en','firma','firma_nombre']) and v_estado <> 'entregada' then
      raise exception 'evidencia requiere entrega' using errcode = '22023';
    end if;
    if (p_cambios ? 'recibido_por' and (jsonb_typeof(p_cambios->'recibido_por') <> 'string' or length(p_cambios->>'recibido_por') > 120))
       or (p_cambios ? 'firma_nombre' and (jsonb_typeof(p_cambios->'firma_nombre') <> 'string' or length(p_cambios->>'firma_nombre') > 120))
       or (p_cambios ? 'firma_nombre' and not (p_cambios ? 'firma'))
       or (p_cambios ? 'entregado_en' and (jsonb_typeof(p_cambios->'entregado_en') <> 'string' or
          (p_cambios->>'entregado_en') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,3})?Z$')) then
      raise exception 'evidencia invalida' using errcode = '22023';
    end if;
    if p_cambios ? 'entregado_en' then
      begin
        perform (p_cambios->>'entregado_en')::timestamptz;
      exception when invalid_datetime_format or datetime_field_overflow then
        raise exception 'fecha de entrega invalida' using errcode = '22023';
      end;
    end if;
    if p_cambios ? 'firma' then
      if jsonb_typeof(p_cambios->'firma') <> 'string' or length(p_cambios->>'firma') > 200022 or
         (p_cambios->>'firma') !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$' then
        raise exception 'firma invalida' using errcode = '22023';
      end if;
      begin
        v_firma := decode(substring(p_cambios->>'firma' from 23), 'base64');
        if octet_length(v_firma) < 33 or substring(v_firma from 1 for 8) <> decode('89504e470d0a1a0a','hex')
           or substring(v_firma from 13 for 4) <> decode('49484452','hex')
           or get_byte(v_firma,16) <> 0 or get_byte(v_firma,17) <> 0
           or (get_byte(v_firma,18)*256+get_byte(v_firma,19)) not between 1 and 400
           or get_byte(v_firma,20) <> 0 or get_byte(v_firma,21) <> 0
           or (get_byte(v_firma,22)*256+get_byte(v_firma,23)) not between 1 and 1200 then
          raise exception 'firma invalida' using errcode = '22023';
        end if;
      exception when invalid_parameter_value or invalid_text_representation then
        raise exception 'firma invalida' using errcode = '22023';
      end;
    end if;
    v_datos := p_cambios - 'estado';
    if v_estado = 'entregada' and p_cambios ? 'recibido_por' then
      v_datos := v_datos || jsonb_build_object('registrado_en_servidor', clock_timestamp());
    end if;
    begin
      update public.paradas p set estado = v_estado, datos = p.datos || v_datos, version = p.version+1
        where p.empresa_id = p_empresa and p.id = p_id and p.version = p_version
          and exists (select 1 from public.rutas r where r.empresa_id = p_empresa
            and r.id = p.ruta_id and (v_todas or r.chofer_id = v_usuario))
        returning p.version into v_version;
    exception when unique_violation then
      raise exception 'la venta ya esta en otra ruta pendiente' using errcode = '22023';   -- hallazgo 9
    end;
  else
    perform routero_private.validar_cambios(p_empresa, p_entidad, p_cambios);
    if p_entidad = 'config' and p_id <> p_empresa then raise exception 'campos no permitidos' using errcode = '22023'; end if;
    if p_version = 0 then
      execute format('insert into public.%I (empresa_id,id,datos) values ($1,$2,$3) on conflict do nothing returning version', p_entidad)
        into v_version using p_empresa,p_id,p_cambios;
    else
      execute format('update public.%I set datos=datos || $3, version=version+1 where empresa_id=$1 and id=$2 and version=$4 returning version', p_entidad)
        into v_version using p_empresa,p_id,p_cambios,p_version;
    end if;
  end if;

  if v_version is null then
    v_resultado := jsonb_build_object('estado','conflicto_o_inaccesible');
  else
    select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
    v_resultado := jsonb_build_object('estado','aplicada','version',v_version,'revision',v_revision);
  end if;
  update routero_private.operaciones_aplicadas set respuesta = v_resultado
    where empresa_id = p_empresa and op_id = p_op;
  return v_resultado;
end $_$;

-- routero_private.ruta_guardar: an "on the way" stop can still be taken out of a route, and a sale has one open stop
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
    insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id)
      values (p_empresa, routero_private.siguiente_revision(p_empresa), 'paradas', v_par.id, v_ruta.chofer_id);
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
      insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
        values (p_empresa, routero_private.siguiente_revision(p_empresa), 'paradas', v_pid, v_ruta.chofer_id, true);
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

-- first sync: an "on the way" stop is as open as a pending one
CREATE OR REPLACE FUNCTION routero_private.sync_venta_reciente(t public.ventas, p_corte date, p_desde timestamp with time zone, p_tope bigint)
returns boolean language sql stable set search_path to '' as $$
  select t.creada_en >= p_desde or t.revision > p_tope
      or (t.estado = 'activa' and t.pagado_centavos < t.total_centavos)
      or coalesce(t.anulada_en >= p_desde, false)
      or exists (select 1 from public.pagos g where g.empresa_id = t.empresa_id and g.venta_id = t.id
                   and (g.creado_en >= p_desde or coalesce(g.anulado_en >= p_desde, false) or g.revision > p_tope))
      or exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                  where p.empresa_id = t.empresa_id and p.venta_id = t.id and (r.fecha >= p_corte or p.estado in ('pendiente','en_camino') or p.revision > p_tope))
$$;
CREATE OR REPLACE FUNCTION routero_private.sync_ruta_reciente(r public.rutas, p_corte date, p_desde timestamp with time zone, p_tope bigint)
returns boolean language sql stable set search_path to '' as $$
  select r.fecha >= p_corte or r.revision > p_tope
      or exists (select 1 from public.paradas p where p.empresa_id = r.empresa_id and p.ruta_id = r.id and (p.estado in ('pendiente','en_camino') or p.revision > p_tope))
      or exists (select 1 from public.paradas p join public.ventas v on v.empresa_id = p.empresa_id and v.id = p.venta_id
                  where p.empresa_id = r.empresa_id and p.ruta_id = r.id and routero_private.sync_venta_reciente(v, p_corte, p_desde, p_tope))
$$;

-- routero_private.venta_anular: voiding a sale also closes an "on the way" stop (incidencia), as it did a pending one
CREATE OR REPLACE FUNCTION routero_private.venta_anular(p_empresa uuid, p_op uuid, p_venta uuid, p_motivo text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  v_usuario uuid := auth.uid(); v_prev jsonb; v_motivo text := btrim(coalesce(p_motivo, ''));
  v_venta public.ventas%rowtype; v_pagos integer; v_movs integer; v_paradas integer; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_permiso(p_empresa, 'venta:anular');
  if p_venta is null or length(v_motivo) not between 5 and 500 then
    raise exception 'motivo invalido' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('venta_anular', p_venta, v_motivo));
  if v_prev is not null then return v_prev; end if;

  select * into v_venta from public.ventas where empresa_id = p_empresa and id = p_venta for update;
  if not found then raise exception 'venta no encontrada' using errcode = '22023'; end if;
  if not routero_private.ve_venta_id(p_empresa, p_venta) then raise exception 'sin permiso' using errcode = '42501'; end if;
  if v_venta.estado = 'anulada' then raise exception 'venta ya anulada' using errcode = '22023'; end if;

  update public.pagos set estado = 'anulado', anulado_en = now(), anulado_por = v_usuario
    where empresa_id = p_empresa and venta_id = p_venta and estado = 'vigente';
  get diagnostics v_pagos = row_count;

  insert into public.movimientos(empresa_id, id, variante_id, unidades, tipo, venta_id, revierte_id, usuario_id, datos)
    select m.empresa_id, gen_random_uuid(), m.variante_id, -m.unidades, 'anulacion', m.venta_id, m.id, v_usuario,
           jsonb_build_object('ticket', v_venta.ticket)
    from public.movimientos m
    where m.empresa_id = p_empresa and m.venta_id = p_venta and m.tipo = 'venta'
      and not exists (select 1 from public.movimientos r where r.empresa_id = m.empresa_id and r.revierte_id = m.id);
  get diagnostics v_movs = row_count;

  update public.paradas set estado = 'incidencia', version = version + 1, datos = datos || '{"motivo":"venta anulada"}'
    where empresa_id = p_empresa and venta_id = p_venta and estado in ('pendiente','en_camino');
  get diagnostics v_paradas = row_count;

  update public.ventas set estado = 'anulada', anulada_en = now(), anulada_por = v_usuario, motivo_anulacion = v_motivo,
         pagado_centavos = 0, version = version + 1
    where empresa_id = p_empresa and id = p_venta;

  insert into routero_private.auditoria(empresa_id, usuario_id, accion, entidad, entidad_id, motivo, detalle)
    values (p_empresa, v_usuario, 'venta.anular', 'ventas', p_venta, v_motivo,
            jsonb_build_object('ticket', v_venta.ticket, 'total_centavos', v_venta.total_centavos,
              'pagos_anulados', v_pagos, 'movimientos_revertidos', v_movs, 'paradas_en_incidencia', v_paradas));

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'venta_id', p_venta, 'version', v_venta.version + 1, 'revision', v_revision,
    'pagos_anulados', v_pagos, 'movimientos_revertidos', v_movs);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

-- panel: "on the way" counts as pending (not delivered yet)
CREATE OR REPLACE FUNCTION routero_private.panel(p_empresa uuid, p_periodo text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare
  cfg jsonb; ini date; fin date; hoy date; desde timestamptz; hasta timestamptz;
  cobros boolean; entregas boolean; resultado jsonb;
begin
  if not exists (
    select 1 from public.membresias m join public.perfiles p
      on p.empresa_id=m.empresa_id and p.id=m.perfil_id
    where m.empresa_id=p_empresa and m.usuario_id=auth.uid() and m.activa
      and p.alcance_ventas='todas' and 'ver:ventas'=any(p.permisos)
  ) then raise exception 'sin permiso para el panel' using errcode='42501'; end if;
  select personalizacion into cfg from public.empresas where id=p_empresa;
  if cfg #> '{modulos,reportes}' = 'false'::jsonb then
    raise exception 'reportes desactivados' using errcode='42501';
  end if;
  cobros := coalesce(cfg #> '{modulos,cobros}' <> 'false'::jsonb,true);
  entregas := coalesce(cfg #> '{modulos,entregas}' <> 'false'::jsonb,true);
  hoy := routero_private.hoy_empresa(p_empresa);
  case p_periodo
    when 'hoy' then ini:=hoy;
    when 'semana' then ini:=date_trunc('week',hoy::timestamp)::date;
    when 'mes' then ini:=date_trunc('month',hoy::timestamp)::date;
    else raise exception 'periodo invalido' using errcode='22023';
  end case;
  -- Semana y mes hasta hoy inclusive; medianoches en la zona de la empresa (incluye DST).
  fin := hoy+1;
  desde := ini::timestamp at time zone routero_private.zona_empresa(p_empresa);
  hasta := fin::timestamp at time zone routero_private.zona_empresa(p_empresa);
  with
  unidades as (
    select l.venta_id,sum(l.cantidad)::bigint as unidades
    from public.lineas_venta l where l.empresa_id=p_empresa group by l.venta_id
  ),
  ventas as (
    select v.*,coalesce(u.unidades,0) as unidades
    from public.ventas v left join unidades u on u.venta_id=v.id
    where v.empresa_id=p_empresa and v.estado='activa'
  ),
  ultima_entrega as (
    select distinct on (p.venta_id) p.venta_id,p.estado
    from public.paradas p join public.rutas r on r.empresa_id=p.empresa_id and r.id=p.ruta_id
    where entregas and p.empresa_id=p_empresa
    order by p.venta_id,r.fecha desc,p.revision desc,p.id
  ),
  periodo as (
    select v.*,u.estado as estado_entrega from ventas v left join ultima_entrega u on u.venta_id=v.id
    where v.creada_en>=desde and v.creada_en<hasta
  ),
  vendedores as (
    select v.creada_por as usuario_id,
      coalesce(nullif(max(a.raw_user_meta_data->>'nombre'),''),'Usuario '||left(v.creada_por::text,8),'Sin asignar') as nombre,
      count(*) as ventas, sum(v.total_centavos) as total_centavos,sum(v.unidades) as unidades,
      case when cobros then sum(v.pagado_centavos) end as cobrado_centavos,
      case when cobros then sum(v.total_centavos-v.pagado_centavos) end as saldo_centavos,
      count(*) filter(where v.bajo_lista) as bajo_lista,
      count(*) filter(where v.bajo_lista and v.datos->>'precio_especial_aplicado'='true') as precio_especial,
      count(*) filter(where v.bajo_lista and v.datos->>'cambio_manual_precio'='true') as cambio_manual,
      count(*) filter(where v.datos->>'precio_sin_lista'='true') as precio_sin_lista,
      case when entregas then count(*) filter(where v.estado_entrega='entregada') end as entregadas,
      case when entregas then count(*) filter(where v.estado_entrega in ('pendiente','en_camino') or v.estado_entrega is null) end as pendientes,
      case when entregas then count(*) filter(where v.estado_entrega='incidencia') end as incidencias
    from periodo v left join auth.users a on a.id=v.creada_por group by v.creada_por
  ),
  -- Una venta se cuenta una vez: su última parada del periodo. No suma pagos x líneas x paradas.
  asignadas as (
    select distinct on (p.venta_id) r.chofer_id,p.estado as estado_parada,v.*
    from public.paradas p join public.rutas r on r.empresa_id=p.empresa_id and r.id=p.ruta_id
    join ventas v on v.id=p.venta_id
    where entregas and p.empresa_id=p_empresa and r.fecha>=ini and r.fecha<fin
    order by p.venta_id,r.fecha desc,p.revision desc,p.id
  ),
  choferes as (
    select v.chofer_id as usuario_id,
      coalesce(nullif(max(a.raw_user_meta_data->>'nombre'),''),'Usuario '||left(v.chofer_id::text,8)) as nombre,
      count(*) as ventas,sum(v.total_centavos) as total_centavos,sum(v.unidades) as unidades,
      case when cobros then sum(v.pagado_centavos) end as cobrado_centavos,
      case when cobros then sum(v.total_centavos-v.pagado_centavos) end as saldo_centavos,
      count(*) filter(where v.estado_parada='entregada') as entregadas,
      count(*) filter(where v.estado_parada in ('pendiente','en_camino')) as pendientes,
      count(*) filter(where v.estado_parada='incidencia') as incidencias,
      count(*) filter(where v.bajo_lista) as bajo_lista,
      count(*) filter(where v.bajo_lista and v.datos->>'precio_especial_aplicado'='true') as precio_especial,
      count(*) filter(where v.bajo_lista and v.datos->>'cambio_manual_precio'='true') as cambio_manual,
      count(*) filter(where v.datos->>'precio_sin_lista'='true') as precio_sin_lista
    from asignadas v left join auth.users a on a.id=v.chofer_id group by v.chofer_id
  ),
  cobrado as (
    select coalesce(sum(p.monto_centavos),0) as total
    from public.pagos p join ventas v on v.id=p.venta_id
    where cobros and p.empresa_id=p_empresa and p.estado='vigente' and p.creado_en>=desde and p.creado_en<hasta
  )
  select jsonb_build_object(
    'periodo',p_periodo,'desde',ini,'hasta',hoy,'zona',routero_private.zona_empresa(p_empresa),
    'modulos',jsonb_build_object('cobros',cobros,'entregas',entregas),
    'resumen',jsonb_build_object('ventas',(select count(*) from periodo),
      'total_centavos',(select coalesce(sum(total_centavos),0) from periodo),
      'unidades',(select coalesce(sum(unidades),0) from periodo),
      'precio_sin_lista',(select count(*) from periodo where datos->>'precio_sin_lista'='true'),
      'cobrado_centavos',case when cobros then (select coalesce(sum(pagado_centavos),0) from periodo) end,
      'saldo_centavos',case when cobros then (select coalesce(sum(total_centavos-pagado_centavos),0) from periodo) end,
      'cobros_periodo_centavos',case when cobros then (select total from cobrado) end,
      'entregadas',case when entregas then (select count(*) from asignadas where estado_parada='entregada') end,
      'pendientes',case when entregas then (select count(*) from asignadas where estado_parada in ('pendiente','en_camino')) end,
      'incidencias',case when entregas then (select count(*) from asignadas where estado_parada='incidencia') end),
    'vendedores',coalesce((select jsonb_agg(to_jsonb(s) order by s.total_centavos desc,s.nombre,s.usuario_id) from vendedores s),'[]'::jsonb),
    'choferes',coalesce((select jsonb_agg(to_jsonb(s) order by s.total_centavos desc,s.nombre,s.usuario_id) from choferes s),'[]'::jsonb)
  ) into resultado;
  return resultado;
end $$;

commit;
