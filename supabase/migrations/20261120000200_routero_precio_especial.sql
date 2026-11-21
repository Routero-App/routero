-- Precios acordados por empresa/cliente/variante: nunca autorizan cambios manuales.
begin;
create function routero_private.precio_especial(p_empresa uuid, p_cliente uuid, p_variante uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select (c.datos->'precios_especiales'->>p_variante::text)::bigint
  from public.clientes c where c.empresa_id=p_empresa and c.id=p_cliente
$$;
revoke all on function routero_private.precio_especial(uuid,uuid,uuid) from public,anon,authenticated;

alter function routero_private.validar_cambios(uuid,text,jsonb) rename to validar_cambios_sin_especiales;
create function routero_private.validar_cambios(p_empresa uuid,p_entidad text,p_cambios jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb; k text; valor jsonb;
begin
  perform routero_private.validar_cambios_sin_especiales(p_empresa,p_entidad,
    case when p_entidad='clientes' then p_cambios-'precios_especiales' else p_cambios end);
  if p_entidad='clientes' and p_cambios ? 'precios_especiales' then
    perform routero_private.exigir_permiso(p_empresa,'catalogo:editar');
    v:=p_cambios->'precios_especiales';
    if jsonb_typeof(v) is distinct from 'object' then raise exception 'precios especiales invalidos' using errcode='22023'; end if;
    if (select count(*) from jsonb_object_keys(v)) > 2000 then raise exception 'demasiados precios especiales' using errcode='22023'; end if;
    for k,valor in select * from jsonb_each(v) loop
      if k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or jsonb_typeof(valor) is distinct from 'number' or (valor#>>'{}') !~ '^[0-9]{1,11}$' then
        raise exception 'precio especial invalido' using errcode='22023';
      end if;
      if (valor#>>'{}')::numeric not between 1 and 10000000000 or not exists(select 1 from public.variantes x where x.empresa_id=p_empresa and x.id=k::uuid) then
        raise exception 'precio especial invalido' using errcode='22023';
      end if;
    end loop;
  end if;
end $$;
revoke all on function routero_private.validar_cambios(uuid,text,jsonb) from public,anon,authenticated;

create or replace function routero_private.venta_confirmar(p_empresa uuid, p_op uuid, p_venta jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_perfil public.perfiles%rowtype;
  v_prev jsonb;
  v_id uuid; v_cliente uuid; v_datos jsonb; v_pago jsonb; v_lineas jsonb; v_l jsonb; v_asig jsonb;
  v_descuento bigint; v_cargos bigint; v_subtotal bigint := 0; v_total bigint; v_monto bigint := 0;
  v_ticket bigint; v_recibo bigint; v_pago_id uuid;
  v_lid uuid; v_var uuid; v_cant bigint; v_precio bigint; v_ids uuid[] := '{}';
  v_lista bigint; v_activa boolean; v_cambia boolean; v_precios bigint[] := '{}'; v_listas bigint[] := '{}'; v_bajos boolean[] := '{}';
  v_especial bigint; v_origen text; v_origenes text[] := '{}'; v_especiales bigint[] := '{}';
  v_bajo_venta boolean := false; v_max_pct numeric; v_i integer;
  v_ruta uuid; v_camion uuid; v_chofer uuid; v_fecha date; v_parada uuid; v_ruta_row public.rutas%rowtype; v_orden integer;
  v_revision bigint; v_resp jsonb;
begin
  v_perfil := routero_private.exigir_permiso(p_empresa, 'venta:crear');
  v_cambia := 'venta:cambiar_precio' = any (v_perfil.permisos);
  if jsonb_typeof(p_venta) is distinct from 'object'
     or p_venta - array['id','cliente_id','lineas','descuento_centavos','cargos_centavos','datos','pago','asignar'] <> '{}' then
    raise exception 'venta invalida' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('venta', p_venta));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_venta, 'id');
  v_cliente := routero_private.v_uuid(p_venta, 'cliente_id');
  v_datos := routero_private.v_datos(p_venta, 'datos');
  v_descuento := coalesce(routero_private.v_entero(p_venta, 'descuento_centavos', 0, 10000000000000, false), 0);
  v_cargos := coalesce(routero_private.v_entero(p_venta, 'cargos_centavos', 0, 10000000000000, false), 0);
  v_lineas := p_venta -> 'lineas';
  if jsonb_typeof(v_lineas) is distinct from 'array' or jsonb_array_length(v_lineas) not between 1 and 200 then
    raise exception 'lineas invalidas' using errcode = '22023';
  end if;
  if not exists (select 1 from public.clientes c where c.empresa_id = p_empresa and c.id = v_cliente
                 and coalesce(c.datos ->> 'activo', 'true') <> 'false') then
    raise exception 'cliente invalido' using errcode = '22023';
  end if;

  -- validar líneas y sumar (cantidad <= 1e5 y precio <= 1e10 centavos: no desborda bigint con 200 líneas)
  for v_l in select * from jsonb_array_elements(v_lineas) loop
    if jsonb_typeof(v_l) <> 'object' or v_l - array['id','variante_id','cantidad','precio_centavos','datos'] <> '{}' then
      raise exception 'linea invalida' using errcode = '22023';
    end if;
    v_lid := routero_private.v_uuid(v_l, 'id');
    v_var := routero_private.v_uuid(v_l, 'variante_id');
    v_cant := routero_private.v_entero(v_l, 'cantidad', 1, 100000);
    v_precio := routero_private.v_entero(v_l, 'precio_centavos', 0, 10000000000);
    perform routero_private.v_datos(v_l, 'datos');
    if v_lid = any (v_ids) then raise exception 'linea repetida' using errcode = '22023'; end if;
    v_ids := v_ids || v_lid;
    select x.precio_centavos, x.activo into v_lista, v_activa from public.variantes x where x.empresa_id = p_empresa and x.id = v_var;
    if not found then raise exception 'variante invalida' using errcode = '22023'; end if;
    if not v_activa then raise exception 'variante inactiva' using errcode = '22023'; end if;
    v_especial := routero_private.precio_especial(p_empresa, v_cliente, v_var);
    if v_lista is not null and v_precio <> v_lista and v_precio is distinct from v_especial and not v_cambia then
      raise exception 'sin permiso para cambiar precio' using errcode = '42501';
    end if;
    v_origen := case when v_precio = v_especial then 'especial' when v_precio = v_lista then 'lista' else 'manual' end;
    v_origenes := v_origenes || v_origen; v_especiales := array_append(v_especiales, v_especial);
    v_precios := v_precios || v_precio; v_listas := v_listas || v_lista;
    v_bajos := v_bajos || (v_lista is not null and v_precio < v_lista);
    v_subtotal := v_subtotal + v_cant * v_precio;
  end loop;
  if v_descuento > 0 and not v_cambia then raise exception 'sin permiso' using errcode = '42501'; end if;
  if v_descuento > v_subtotal then raise exception 'descuento excede el subtotal' using errcode = '22023'; end if;
  v_bajo_venta := v_descuento > 0 or true = any (v_bajos);
  v_max_pct := coalesce((select (c.datos ->> 'cargos_max_pct')::numeric from public.config c where c.empresa_id = p_empresa and c.id = p_empresa
                         and c.datos ->> 'cargos_max_pct' ~ '^[0-9]{1,4}$'), 100);
  if v_cargos * 100 > (v_subtotal - v_descuento) * v_max_pct then raise exception 'cargos exceden el maximo permitido' using errcode = '22023'; end if;
  v_total := v_subtotal - v_descuento + v_cargos;
  if v_total < 0 then raise exception 'total negativo' using errcode = '22023'; end if;

  v_pago := p_venta -> 'pago';
  if v_pago is not null and jsonb_typeof(v_pago) <> 'null' then
    if not ('cobro:registrar' = any (v_perfil.permisos)) then raise exception 'sin permiso' using errcode = '42501'; end if;
    if jsonb_typeof(v_pago) <> 'object' or v_pago - array['id','monto_centavos','datos'] <> '{}' then
      raise exception 'pago invalido' using errcode = '22023';
    end if;
    v_pago_id := routero_private.v_uuid(v_pago, 'id');
    v_monto := routero_private.v_entero(v_pago, 'monto_centavos', 1, 10000000000000);
    if v_monto > v_total then raise exception 'abono excede el saldo' using errcode = '22023'; end if;
  end if;

  v_asig := p_venta -> 'asignar';
  if v_asig is not null and jsonb_typeof(v_asig) <> 'null' then
    if jsonb_typeof(v_asig) <> 'object' or v_asig - array['ruta_id','camion_id','chofer_id','fecha','parada_id'] <> '{}' then
      raise exception 'asignacion invalida' using errcode = '22023';
    end if;
    v_ruta := routero_private.v_uuid(v_asig, 'ruta_id'); v_camion := routero_private.v_uuid(v_asig, 'camion_id');
    v_chofer := routero_private.v_uuid(v_asig, 'chofer_id'); v_parada := routero_private.v_uuid(v_asig, 'parada_id');
    if jsonb_typeof(v_asig -> 'fecha') is distinct from 'string' or (v_asig ->> 'fecha') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'fecha invalida' using errcode = '22023';
    end if;
    begin v_fecha := (v_asig ->> 'fecha')::date; exception when others then raise exception 'fecha invalida' using errcode = '22023'; end;
    if not exists (select 1 from public.camiones c where c.empresa_id = p_empresa and c.id = v_camion
                   and coalesce(c.datos ->> 'activo', 'true') <> 'false') then
      raise exception 'camion invalido' using errcode = '22023';
    end if;
    if not routero_private.es_chofer(p_empresa, v_chofer) then raise exception 'chofer invalido' using errcode = '22023'; end if;
  end if;

  v_datos := v_datos || jsonb_build_object('precio_especial_aplicado', 'especial' = any(v_origenes),
    'cambio_manual_precio', v_descuento > 0 or 'manual' = any(v_origenes));

  -- números definitivos por empresa (antes de cualquier escritura: orden fijo de bloqueos)
  v_ticket := routero_private.siguiente_numero(p_empresa, 'ticket');
  if v_pago_id is not null then v_recibo := routero_private.siguiente_numero(p_empresa, 'recibo'); end if;

  begin
    insert into public.ventas(empresa_id, id, datos, cliente_id, ticket, subtotal_centavos, descuento_centavos,
                              cargos_centavos, total_centavos, pagado_centavos, creada_por, bajo_lista)
      values (p_empresa, v_id, v_datos, v_cliente, v_ticket, v_subtotal, v_descuento, v_cargos, v_total, v_monto, v_usuario, v_bajo_venta);
  exception when unique_violation then
    raise exception 'id de venta ya existe' using errcode = '22023';
  end;

  begin
    v_i := 0;
    for v_l in select * from jsonb_array_elements(v_lineas) loop
      v_i := v_i + 1;
      v_lid := (v_l ->> 'id')::uuid; v_var := (v_l ->> 'variante_id')::uuid;
      v_cant := (v_l ->> 'cantidad')::bigint;
      insert into public.lineas_venta(empresa_id, id, datos, venta_id, variante_id, cantidad, precio_centavos, precio_lista_centavos, bajo_lista)
        values (p_empresa, v_lid, routero_private.v_datos(v_l, 'datos') || jsonb_build_object('origen_precio', v_origenes[v_i], 'especial', v_origenes[v_i] = 'especial', 'precio_especial_centavos', v_especiales[v_i]), v_id, v_var, v_cant, v_precios[v_i], v_listas[v_i], v_bajos[v_i]);
      insert into public.movimientos(empresa_id, id, variante_id, unidades, tipo, venta_id, usuario_id, datos)
        values (p_empresa, gen_random_uuid(), v_var, -v_cant, 'venta', v_id, v_usuario,
                jsonb_build_object('linea_id', v_lid, 'ticket', v_ticket));
    end loop;
    if v_pago_id is not null then
      insert into public.pagos(empresa_id, id, datos, venta_id, monto_centavos, recibo, usuario_id)
        values (p_empresa, v_pago_id, routero_private.v_datos(v_pago, 'datos'), v_id, v_monto, v_recibo, v_usuario);
    end if;
  exception when unique_violation then
    raise exception 'id de linea o de pago ya existe' using errcode = '22023';
  end;

  -- la parada de esta venta (hallazgo 6): se crea aquí, con venta:crear, en la ruta del día y camión; no hace falta ruta:editar
  if v_ruta is not null then
    select * into v_ruta_row from public.rutas r where r.empresa_id = p_empresa and r.camion_id = v_camion and r.fecha = v_fecha
      order by r.revision limit 1 for update;
    if not found then
      insert into public.rutas(empresa_id, id, camion_id, chofer_id, fecha) values (p_empresa, v_ruta, v_camion, v_chofer, v_fecha)
        on conflict do nothing returning * into v_ruta_row;
      if v_ruta_row.id is null then raise exception 'ruta invalida' using errcode = '22023'; end if;
    end if;
    select coalesce(max(orden), 0) + 1 into v_orden from public.paradas where empresa_id = p_empresa and ruta_id = v_ruta_row.id;
    begin
      insert into public.paradas(empresa_id, id, ruta_id, venta_id, orden) values (p_empresa, v_parada, v_ruta_row.id, v_id, v_orden);
    exception when unique_violation then raise exception 'id de parada ya existe' using errcode = '22023'; end;
    v_ruta := v_ruta_row.id;
  end if;

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'venta_id', v_id, 'version', 1, 'revision', v_revision,
    'ticket', v_ticket, 'subtotal_centavos', v_subtotal, 'total_centavos', v_total,
    'pagado_centavos', v_monto, 'saldo_centavos', v_total - v_monto, 'bajo_lista', v_bajo_venta,
    'precio_especial_aplicado', 'especial' = any(v_origenes), 'cambio_manual_precio', v_descuento > 0 or 'manual' = any(v_origenes),
    'precios_lineas', (select jsonb_agg(jsonb_build_object('id', l.id, 'origen', l.datos->>'origen_precio', 'lista', l.precio_lista_centavos)) from public.lineas_venta l where l.empresa_id=p_empresa and l.venta_id=v_id),
    'pago', case when v_pago_id is null then null else
       jsonb_build_object('id', v_pago_id, 'recibo', v_recibo, 'recibo_texto', 'REC-' || lpad(v_recibo::text, 5, '0')) end,
    'ruta_id', v_ruta, 'parada_id', case when v_ruta is null then null else v_parada end);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;
commit;
