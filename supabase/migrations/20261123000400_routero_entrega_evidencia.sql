-- Evidencia de entrega; preserva el contrato y las operaciones de clientes anteriores.
create or replace function routero_private.aplicar(
  p_empresa uuid, p_op uuid, p_entidad text, p_id uuid, p_version integer, p_cambios jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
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
       v_estado is null or v_estado not in ('pendiente','entregada','incidencia') or
       (not v_todas and v_estado = 'pendiente') then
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
end $$;

