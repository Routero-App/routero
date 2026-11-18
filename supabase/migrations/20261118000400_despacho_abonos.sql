-- Despacho registra abonos de cualquier venta de su empresa, igual que el dueno.
-- Conserva validaciones de saldo, membresia, idempotencia, autoria y bloqueos de v2.
begin;

create or replace function routero_private.abono_registrar(p_empresa uuid, p_op uuid, p_abono jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_rol text; v_prev jsonb;
  v_id uuid; v_venta_id uuid; v_monto bigint; v_datos jsonb;
  v_venta public.ventas%rowtype; v_pagado bigint; v_recibo bigint; v_revision bigint; v_resp jsonb;
begin
  v_rol := routero_private.exigir_rol(p_empresa, array['dueno','despacho','vendedor','chofer']);
  if jsonb_typeof(p_abono) is distinct from 'object' or p_abono - array['id','venta_id','monto_centavos','datos'] <> '{}' then
    raise exception 'abono invalido' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('abono', p_abono));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_abono, 'id');
  v_venta_id := routero_private.v_uuid(p_abono, 'venta_id');
  v_monto := routero_private.v_entero(p_abono, 'monto_centavos', 1, 10000000000000);
  v_datos := routero_private.v_datos(p_abono, 'datos');

  select * into v_venta from public.ventas where empresa_id = p_empresa and id = v_venta_id for update;
  if not found then raise exception 'venta no encontrada' using errcode = '22023'; end if;
  if (v_rol = 'vendedor' and v_venta.creada_por is distinct from v_usuario)
     or (v_rol = 'chofer' and not exists (
          select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
          where p.empresa_id = p_empresa and p.venta_id = v_venta_id and r.chofer_id = v_usuario)) then
    raise exception 'sin permiso' using errcode = '42501';
  end if;
  if v_venta.estado <> 'activa' then raise exception 'venta anulada' using errcode = '22023'; end if;

  -- el saldo se recalcula bajo el bloqueo de la venta, no se confía en lo que diga el cliente
  select coalesce(sum(monto_centavos), 0) into v_pagado from public.pagos
    where empresa_id = p_empresa and venta_id = v_venta_id and estado = 'vigente';
  if v_monto > v_venta.total_centavos - v_pagado then
    raise exception 'abono excede el saldo' using errcode = '22023';
  end if;

  v_recibo := routero_private.siguiente_numero(p_empresa, 'recibo');
  begin
    insert into public.pagos(empresa_id, id, datos, venta_id, monto_centavos, recibo, usuario_id)
      values (p_empresa, v_id, v_datos, v_venta_id, v_monto, v_recibo, v_usuario);
  exception when unique_violation then
    raise exception 'id de pago ya existe' using errcode = '22023';
  end;
  update public.ventas set pagado_centavos = v_pagado + v_monto, version = version + 1
    where empresa_id = p_empresa and id = v_venta_id;

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'pago_id', v_id, 'venta_id', v_venta_id, 'version', v_venta.version + 1,
    'revision', v_revision, 'recibo', v_recibo, 'recibo_texto', 'REC-' || lpad(v_recibo::text, 5, '0'),
    'pagado_centavos', v_pagado + v_monto, 'saldo_centavos', v_venta.total_centavos - v_pagado - v_monto);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

revoke all on function routero_private.abono_registrar(uuid,uuid,jsonb) from public;
grant execute on function routero_private.abono_registrar(uuid,uuid,jsonb) to authenticated;

commit;

