-- Routero · El despacho también vende.
-- Va después de 20261118000200_routero_catalogo_chofer.sql. No edita migraciones anteriores: redefine
-- routero_private.venta_confirmar (create or replace; misma firma, security definer, search_path vacío y mismos permisos
-- de ejecución) cambiando SOLO la lista de roles: dueno, vendedor y despacho.
--
-- Decisión del dueño del producto:
--   despacho SÍ vende (punto de venta, routero_venta_confirmar, incluido el cobro inicial dentro de la venta);
--   despacho NO edita el catálogo (productos, variantes y precios siguen siendo solo del dueño).
-- Lo demás queda igual a propósito:
--   * abono_registrar sigue en dueno/vendedor/chofer: el despacho no registra abonos sueltos (el cobro inicial de la venta sí).
--   * Lectura: el despacho ya recibe ventas, líneas, cobros y movimientos por cambios_desde y por las políticas de lectura
--     (todo rol salvo chofer), así que ve sus propias ventas sin cambios.
--   * La numeración (ticket y recibo) es por empresa: las ventas del despacho siguen la misma secuencia consecutiva.
begin;

create or replace function routero_private.venta_confirmar(p_empresa uuid, p_op uuid, p_venta jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid();
  v_prev jsonb;
  v_id uuid; v_cliente uuid; v_datos jsonb; v_pago jsonb; v_lineas jsonb; v_l jsonb;
  v_descuento bigint; v_cargos bigint; v_subtotal bigint := 0; v_total bigint; v_monto bigint := 0;
  v_ticket bigint; v_recibo bigint; v_pago_id uuid;
  v_lid uuid; v_var uuid; v_cant bigint; v_precio bigint; v_ids uuid[] := '{}';
  v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_rol(p_empresa, array['dueno','vendedor','despacho']);
  if jsonb_typeof(p_venta) is distinct from 'object'
     or p_venta - array['id','cliente_id','lineas','descuento_centavos','cargos_centavos','datos','pago'] <> '{}' then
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
    if not exists (select 1 from public.variantes x where x.empresa_id = p_empresa and x.id = v_var) then
      raise exception 'variante invalida' using errcode = '22023';
    end if;
    v_subtotal := v_subtotal + v_cant * v_precio;
  end loop;
  v_total := v_subtotal - v_descuento + v_cargos;
  if v_total < 0 then raise exception 'total negativo' using errcode = '22023'; end if;

  v_pago := p_venta -> 'pago';
  if v_pago is not null and jsonb_typeof(v_pago) <> 'null' then
    if jsonb_typeof(v_pago) <> 'object' or v_pago - array['id','monto_centavos','datos'] <> '{}' then
      raise exception 'pago invalido' using errcode = '22023';
    end if;
    v_pago_id := routero_private.v_uuid(v_pago, 'id');
    v_monto := routero_private.v_entero(v_pago, 'monto_centavos', 1, 10000000000000);
    if v_monto > v_total then raise exception 'abono excede el saldo' using errcode = '22023'; end if;
  end if;

  -- números definitivos por empresa (antes de cualquier escritura: orden fijo de bloqueos)
  v_ticket := routero_private.siguiente_numero(p_empresa, 'ticket');
  if v_pago_id is not null then v_recibo := routero_private.siguiente_numero(p_empresa, 'recibo'); end if;

  begin
    insert into public.ventas(empresa_id, id, datos, cliente_id, ticket, subtotal_centavos, descuento_centavos,
                              cargos_centavos, total_centavos, pagado_centavos, creada_por)
      values (p_empresa, v_id, v_datos, v_cliente, v_ticket, v_subtotal, v_descuento, v_cargos, v_total, v_monto, v_usuario);
  exception when unique_violation then
    raise exception 'id de venta ya existe' using errcode = '22023';
  end;

  begin
    for v_l in select * from jsonb_array_elements(v_lineas) loop
      v_lid := (v_l ->> 'id')::uuid; v_var := (v_l ->> 'variante_id')::uuid;
      v_cant := (v_l ->> 'cantidad')::bigint; v_precio := (v_l ->> 'precio_centavos')::bigint;
      insert into public.lineas_venta(empresa_id, id, datos, venta_id, variante_id, cantidad, precio_centavos)
        values (p_empresa, v_lid, routero_private.v_datos(v_l, 'datos'), v_id, v_var, v_cant, v_precio);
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

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'venta_id', v_id, 'version', 1, 'revision', v_revision,
    'ticket', v_ticket, 'subtotal_centavos', v_subtotal, 'total_centavos', v_total,
    'pagado_centavos', v_monto, 'saldo_centavos', v_total - v_monto,
    'pago', case when v_pago_id is null then null else
       jsonb_build_object('id', v_pago_id, 'recibo', v_recibo, 'recibo_texto', 'REC-' || lpad(v_recibo::text, 5, '0')) end);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

revoke all on function routero_private.venta_confirmar(uuid,uuid,jsonb) from public;
grant execute on function routero_private.venta_confirmar(uuid,uuid,jsonb) to authenticated;

commit;
