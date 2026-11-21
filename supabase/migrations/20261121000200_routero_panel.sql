-- Panel de lectura: alcance completo de ventas y membresía activa, sin costos ni correos.
begin;
create function routero_private.panel(p_empresa uuid, p_periodo text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
      count(*) filter(where v.bajo_lista and v.datos->>'cambio_manual_precio'='true') as cambio_manual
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
create function public.routero_panel(p_empresa uuid,p_periodo text default 'hoy')
returns jsonb language sql stable security definer set search_path='' as $$
  select routero_private.panel(p_empresa,p_periodo)
$$;
revoke all on function routero_private.panel(uuid,text) from public,anon,authenticated;
revoke all on function public.routero_panel(uuid,text) from public,anon;
grant execute on function public.routero_panel(uuid,text) to authenticated;
commit;
