-- A person without venta:cambiar_precio may sell a variant that has NO list price when the customer has NO special price for it,
-- at a price they type (greater than 0). The line's price origin is then 'sin_lista' (distinct from 'manual', which stays "changed
-- by someone with the permission"), the sale gets datos.precio_sin_lista = true and the response carries precio_sin_lista, so the
-- people who review sales can see it. Everything else is unchanged: with a list price a different price still needs the permission
-- (42501), a special price always applies, discounts still need the permission, people with the permission are unaffected.
-- The panel counts these sales per seller / driver and in the summary (precio_sin_lista).
-- Only create or replace of two functions (same signature, SECURITY DEFINER, search_path, volatility): the ACL is kept.

CREATE OR REPLACE FUNCTION routero_private.venta_confirmar(p_empresa uuid, p_op uuid, p_venta jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare
  v_usuario uuid := auth.uid(); v_perfil public.perfiles%rowtype;
  v_prev jsonb;
  v_id uuid; v_cliente uuid; v_datos jsonb; v_pago jsonb; v_lineas jsonb; v_l jsonb; v_asig jsonb;
  v_descuento bigint; v_cargos bigint; v_subtotal bigint := 0; v_total bigint; v_monto bigint := 0;
  v_ticket bigint; v_recibo bigint; v_pago_id uuid;
  v_lid uuid; v_var uuid; v_cant bigint; v_precio bigint; v_ids uuid[] := '{}';
  v_lista bigint; v_activa boolean; v_cambia boolean; v_precios bigint[] := '{}'; v_listas bigint[] := '{}'; v_bajos boolean[] := '{}';
  v_especial bigint; v_sin_lista boolean; v_origen text; v_origenes text[] := '{}'; v_especiales bigint[] := '{}';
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
    -- No list price AND no special price for this customer: a person without venta:cambiar_precio may type the price (greater
    -- than 0). The line is marked 'sin_lista' (a price alert for the people who review sales); 'manual' stays "changed by
    -- someone with the permission". Discounts still need the permission (checked below), so this cannot be used to get around them.
    v_sin_lista := v_lista is null and v_especial is null;
    if (v_lista is null or v_precio <> v_lista) and v_precio is distinct from v_especial and not v_cambia
       and not (v_sin_lista and v_precio > 0) then
      raise exception 'sin permiso para cambiar precio' using errcode = '42501';
    end if;
    v_origen := case when v_precio = v_especial then 'especial' when v_precio = v_lista then 'lista'
                     when v_sin_lista and not v_cambia then 'sin_lista' else 'manual' end;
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
    'cambio_manual_precio', v_descuento > 0 or 'manual' = any(v_origenes), 'precio_sin_lista', 'sin_lista' = any(v_origenes));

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
    'precio_sin_lista', 'sin_lista' = any(v_origenes),
    'precios_lineas', (select jsonb_agg(jsonb_build_object('id', l.id, 'origen', l.datos->>'origen_precio', 'lista', l.precio_lista_centavos)) from public.lineas_venta l where l.empresa_id=p_empresa and l.venta_id=v_id),
    'pago', case when v_pago_id is null then null else
       jsonb_build_object('id', v_pago_id, 'recibo', v_recibo, 'recibo_texto', 'REC-' || lpad(v_recibo::text, 5, '0')) end,
    'ruta_id', v_ruta, 'parada_id', case when v_ruta is null then null else v_parada end);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $_$;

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
      case when entregas then count(*) filter(where v.estado_entrega='pendiente' or v.estado_entrega is null) end as pendientes,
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
      count(*) filter(where v.estado_parada='pendiente') as pendientes,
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
      'pendientes',case when entregas then (select count(*) from asignadas where estado_parada='pendiente') end,
      'incidencias',case when entregas then (select count(*) from asignadas where estado_parada='incidencia') end),
    'vendedores',coalesce((select jsonb_agg(to_jsonb(s) order by s.total_centavos desc,s.nombre,s.usuario_id) from vendedores s),'[]'::jsonb),
    'choferes',coalesce((select jsonb_agg(to_jsonb(s) order by s.total_centavos desc,s.nombre,s.usuario_id) from choferes s),'[]'::jsonb)
  ) into resultado;
  return resultado;
end $$;
