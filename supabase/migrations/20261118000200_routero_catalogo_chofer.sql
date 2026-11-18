-- Routero · Catálogo, inventario, camiones, contadores y visibilidad del chofer.
-- Va después de 20261118000100_routero_v2.sql. No toca tablas ni funciones lp_* (piloto). No edita migraciones
-- anteriores: agrega columnas, tablas, funciones y políticas, y redefine routero_private.cambios_desde.
--
-- Mismas reglas de v2 en toda RPC de escritura: la empresa llega como argumento pero el usuario sale de auth.uid()
-- (routero_private.exigir_rol), idempotencia por (empresa_id, op_id) con routero_private.reclamar_op, toda falla de negocio
-- lanza excepción y revierte el grupo, y cada fila escrita recibe su revisión por el disparador marcar_revision, así
-- que cambios_desde la reparte sin código extra.
--
-- Quién puede qué (decisión; v2 deja productos en "solo dueño" y esto sigue ese criterio):
--   variantes (alta, edición, precio, activo, costo)  -> dueño
--   inventario (entrada, ajuste, devolución)          -> dueño y despacho
--   camiones (alta, edición, chofer asignado)         -> dueño y despacho (igual que ruta_guardar)
--   lista de choferes de la empresa                   -> dueño y despacho
--   contadores iniciales de ticket y recibo           -> dueño o service_role
begin;

-- ---------------------------------------------------------------------------
-- 1. Variantes: precio y activo como columnas (el precio por caja en centavos; null = "precio por definir").
--    El resto de los atributos (tamaño, sabor...) sigue en datos. El costo vive en routero_private.costos.
-- ---------------------------------------------------------------------------
alter table public.variantes
  add column precio_centavos bigint check (precio_centavos >= 0),
  add column activo boolean not null default true;
-- variantes que ya traían el precio dentro de datos: pasa a la columna (la actualización les da revisión nueva)
update public.variantes set precio_centavos = (datos ->> 'precio')::bigint
  where datos ->> 'precio' ~ '^[0-9]{1,15}$' and precio_centavos is null;

-- ---------------------------------------------------------------------------
-- 2. Chofer: ayudas de visibilidad y políticas de lectura (RLS) para lo que referencian las paradas de SUS rutas.
--    Funciones security definer para no encadenar políticas entre tablas. Solo leen paradas y rutas.
-- ---------------------------------------------------------------------------
create function routero_private.chofer_ve_venta(p_empresa uuid, p_venta uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                 where p.empresa_id = p_empresa and p.venta_id = p_venta and r.chofer_id = (select auth.uid()))
$$;
create function routero_private.chofer_ve_cliente(p_empresa uuid, p_cliente uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                 join public.ventas v on v.empresa_id = p.empresa_id and v.id = p.venta_id
                 where p.empresa_id = p_empresa and v.cliente_id = p_cliente and r.chofer_id = (select auth.uid()))
$$;
revoke all on function routero_private.chofer_ve_venta(uuid,uuid), routero_private.chofer_ve_cliente(uuid,uuid) from public;
grant execute on function routero_private.chofer_ve_venta(uuid,uuid), routero_private.chofer_ve_cliente(uuid,uuid) to authenticated;

create policy lectura_chofer on public.ventas for select to authenticated
  using (routero_private.rol(empresa_id) = 'chofer' and routero_private.chofer_ve_venta(empresa_id, id));
create policy lectura_chofer on public.lineas_venta for select to authenticated
  using (routero_private.rol(empresa_id) = 'chofer' and routero_private.chofer_ve_venta(empresa_id, venta_id));
create policy lectura_chofer on public.pagos for select to authenticated
  using (routero_private.rol(empresa_id) = 'chofer' and routero_private.chofer_ve_venta(empresa_id, venta_id));
create policy lectura_chofer on public.clientes for select to authenticated
  using (routero_private.rol(empresa_id) = 'chofer' and routero_private.chofer_ve_cliente(empresa_id, id));

-- Lápidas para el chofer: cuando una venta deja de estar en alguna parada de este chofer (se quitó la parada o la
-- ruta pasó a otro chofer), se le avisa de la baja de la venta, sus líneas y cobros, y de los clientes que ya no
-- referencia ninguna de sus paradas. Solo él las recibe (solo_chofer). Pagos y líneas primero, cliente al final.
create function routero_private.baja_chofer_ventas(p_empresa uuid, p_chofer uuid, p_ventas uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_venta uuid; v_cli uuid; v_clientes uuid[] := '{}'; v_id uuid;
begin
  if p_chofer is null then return; end if;
  foreach v_venta in array coalesce(p_ventas, '{}') loop
    if exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
               where p.empresa_id = p_empresa and p.venta_id = v_venta and r.chofer_id = p_chofer) then
      continue;                                         -- otra parada suya la sigue necesitando
    end if;
    for v_id in select id from public.pagos where empresa_id = p_empresa and venta_id = v_venta order by id loop
      insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
        values (p_empresa, routero_private.siguiente_revision(p_empresa), 'pagos', v_id, p_chofer, true);
    end loop;
    for v_id in select id from public.lineas_venta where empresa_id = p_empresa and venta_id = v_venta order by id loop
      insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
        values (p_empresa, routero_private.siguiente_revision(p_empresa), 'lineas_venta', v_id, p_chofer, true);
    end loop;
    insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
      values (p_empresa, routero_private.siguiente_revision(p_empresa), 'ventas', v_venta, p_chofer, true);
    select cliente_id into v_cli from public.ventas where empresa_id = p_empresa and id = v_venta;
    if v_cli is not null and not (v_cli = any (v_clientes)) then v_clientes := v_clientes || v_cli; end if;
  end loop;
  foreach v_cli in array v_clientes loop
    if not exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                   join public.ventas v on v.empresa_id = p.empresa_id and v.id = p.venta_id
                   where p.empresa_id = p_empresa and r.chofer_id = p_chofer and v.cliente_id = v_cli) then
      insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
        values (p_empresa, routero_private.siguiente_revision(p_empresa), 'clientes', v_cli, p_chofer, true);
    end if;
  end loop;
end $$;

-- Disparadores (así ruta_guardar de v2 no se redefine): al borrarse una parada, y al cambiar el chofer de una ruta.
create function routero_private.parada_borrada() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_chofer uuid;
begin
  select chofer_id into v_chofer from public.rutas where empresa_id = old.empresa_id and id = old.ruta_id;
  perform routero_private.baja_chofer_ventas(old.empresa_id, v_chofer, array[old.venta_id]);
  return null;
end $$;
create trigger baja_chofer after delete on public.paradas for each row execute function routero_private.parada_borrada();

create function routero_private.ruta_cambio_chofer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.chofer_id is distinct from old.chofer_id then
    perform routero_private.baja_chofer_ventas(new.empresa_id, old.chofer_id,
      array(select p.venta_id from public.paradas p where p.empresa_id = new.empresa_id and p.ruta_id = new.id));
  end if;
  return null;
end $$;
create trigger baja_chofer after update of chofer_id on public.rutas for each row execute function routero_private.ruta_cambio_chofer();
revoke all on function routero_private.baja_chofer_ventas(uuid,uuid,uuid[]), routero_private.parada_borrada(),
  routero_private.ruta_cambio_chofer() from public;

-- ---------------------------------------------------------------------------
-- 3. Validación de los atributos de una variante (datos): solo claves conocidas y tipos simples.
-- ---------------------------------------------------------------------------
create function routero_private.v_datos_variante(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v jsonb := p -> 'datos'; k text; x jsonb;
begin
  if v is null or jsonb_typeof(v) = 'null' then return '{}'; end if;
  if jsonb_typeof(v) <> 'object' then raise exception 'campo invalido: datos' using errcode = '22023'; end if;
  for k, x in select key, value from jsonb_each(v) loop
    if k not in ('tamano','sabor','unidades','oz','sku','minimo','desde','sugerido') then
      raise exception 'campo no permitido: %', k using errcode = '22023';
    end if;
    if jsonb_typeof(x) = 'null' then continue; end if;
    if k in ('tamano','sabor','sku') then
      if jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 120 then raise exception 'campo invalido: %', k using errcode = '22023'; end if;
    elsif k in ('unidades','minimo') then
      if jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric <> trunc((x #>> '{}')::numeric)
         or (x #>> '{}')::numeric not between 0 and 1000000 then raise exception 'campo invalido: %', k using errcode = '22023'; end if;
    elsif k = 'oz' then
      if jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric not between 0 and 1000000 then raise exception 'campo invalido: oz' using errcode = '22023'; end if;
    else
      if jsonb_typeof(x) <> 'boolean' then raise exception 'campo invalido: %', k using errcode = '22023'; end if;
    end if;
  end loop;
  return v;
end $$;
revoke all on function routero_private.v_datos_variante(jsonb) from public;

-- ---------------------------------------------------------------------------
-- 4. Variante: alta y edición (solo dueño). p_version = 0 crea; > 0 exige la versión vigente (si no, "conflicto").
--    p_variante = {id, producto_id (obligatorio al crear; no cambia después), activo?, precio_centavos? (null = por definir),
--                  costo_centavos? (null lo borra; tabla privada), datos?:{tamano,sabor,unidades,oz,sku,minimo,desde,sugerido}}
--    En la edición solo cambian las claves que llegan; datos se fusiona con lo que ya había.
--    Una variante no se borra: se desactiva (activo=false), porque ventas y movimientos la referencian.
-- ---------------------------------------------------------------------------
create function routero_private.variante_guardar(p_empresa uuid, p_op uuid, p_version integer, p_variante jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb; v_id uuid; v_producto uuid; v_datos jsonb; v_actual public.variantes%rowtype;
  v_tiene_precio boolean; v_precio bigint; v_activo boolean; v_tiene_costo boolean; v_costo bigint;
  v_version integer; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_rol(p_empresa, array['dueno']);
  if p_version is null or p_version < 0 or jsonb_typeof(p_variante) is distinct from 'object'
     or p_variante - array['id','producto_id','activo','precio_centavos','costo_centavos','datos'] <> '{}' then
    raise exception 'variante invalida' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('variante', p_version, p_variante));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_variante, 'id');
  v_producto := routero_private.v_uuid(p_variante, 'producto_id', p_version = 0);
  v_datos := routero_private.v_datos_variante(p_variante);
  v_tiene_precio := p_variante ? 'precio_centavos';
  v_precio := routero_private.v_entero(p_variante, 'precio_centavos', 0, 10000000000, false);
  v_tiene_costo := p_variante ? 'costo_centavos';
  v_costo := routero_private.v_entero(p_variante, 'costo_centavos', 0, 10000000000, false);
  if p_variante ? 'activo' then
    if jsonb_typeof(p_variante -> 'activo') <> 'boolean' then raise exception 'campo invalido: activo' using errcode = '22023'; end if;
    v_activo := (p_variante ->> 'activo')::boolean;
  end if;

  if p_version = 0 then
    if not exists (select 1 from public.productos x where x.empresa_id = p_empresa and x.id = v_producto) then
      raise exception 'producto invalido' using errcode = '22023';
    end if;
    insert into public.variantes(empresa_id, id, producto_id, datos, precio_centavos, activo)
      values (p_empresa, v_id, v_producto, v_datos, v_precio, coalesce(v_activo, true))
      on conflict do nothing returning version into v_version;
  else
    select * into v_actual from public.variantes where empresa_id = p_empresa and id = v_id and version = p_version for update;
    if found then
      if v_producto is not null and v_producto <> v_actual.producto_id then
        raise exception 'no se puede cambiar el producto de una variante' using errcode = '22023';
      end if;
      update public.variantes set datos = datos || v_datos, version = version + 1,
             precio_centavos = case when v_tiene_precio then v_precio else precio_centavos end,
             activo = coalesce(v_activo, activo)
        where empresa_id = p_empresa and id = v_id returning version into v_version;
    end if;
  end if;
  if v_version is null then
    return routero_private.guardar_respuesta(p_empresa, p_op, jsonb_build_object('estado', 'conflicto'));
  end if;

  if v_tiene_costo then
    if v_costo is null then delete from routero_private.costos where empresa_id = p_empresa and variante_id = v_id;
    else
      insert into routero_private.costos(empresa_id, variante_id, costo_centavos) values (p_empresa, v_id, v_costo)
        on conflict (empresa_id, variante_id) do update set costo_centavos = excluded.costo_centavos;
    end if;
    -- el costo no tiene revisión propia: la variante ya se escribió arriba (alta o edición), así que viaja con su revisión nueva
  end if;

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'variante_id', v_id, 'version', v_version, 'revision', v_revision);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Inventario: entradas, ajustes y devoluciones como movimientos (dueño y despacho). Las existencias NO se guardan:
--    son la suma de unidades de los movimientos, igual que con las ventas (-cantidad) y sus anulaciones (+cantidad).
--    p_mov = {tipo:'entrada'|'ajuste'|'devolucion', nota?, lineas:[{id, variante_id, unidades, conteo?}]}
--    entrada y devolución suman (unidades > 0); el ajuste puede ser positivo o negativo (diferencia de un conteo físico;
--    "conteo" solo queda anotado). Nunca se sobrescribe un saldo; una corrección se hace con otro movimiento.
--    El servidor no impide existencias negativas (igual que la venta de v2): el negocio las ve como faltante.
-- ---------------------------------------------------------------------------
create function routero_private.inventario_registrar(p_empresa uuid, p_op uuid, p_mov jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_prev jsonb; v_tipo text; v_nota text; v_lineas jsonb; v_l jsonb;
  v_lid uuid; v_var uuid; v_uni bigint; v_conteo bigint; v_ids uuid[] := '{}'; v_vars uuid[] := '{}'; v_total bigint := 0;
  v_revision bigint; v_exist jsonb; v_resp jsonb;
begin
  perform routero_private.exigir_rol(p_empresa, array['dueno','despacho']);
  if jsonb_typeof(p_mov) is distinct from 'object' or p_mov - array['tipo','nota','lineas'] <> '{}' then
    raise exception 'movimiento invalido' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('inventario', p_mov));
  if v_prev is not null then return v_prev; end if;

  v_tipo := p_mov ->> 'tipo';
  if jsonb_typeof(p_mov -> 'tipo') is distinct from 'string' or v_tipo not in ('entrada','ajuste','devolucion') then
    raise exception 'tipo invalido' using errcode = '22023';
  end if;
  if p_mov ? 'nota' and jsonb_typeof(p_mov -> 'nota') <> 'null' then
    if jsonb_typeof(p_mov -> 'nota') <> 'string' or length(p_mov ->> 'nota') > 300 then raise exception 'campo invalido: nota' using errcode = '22023'; end if;
    v_nota := p_mov ->> 'nota';
  end if;
  v_lineas := p_mov -> 'lineas';
  if jsonb_typeof(v_lineas) is distinct from 'array' or jsonb_array_length(v_lineas) not between 1 and 200 then
    raise exception 'lineas invalidas' using errcode = '22023';
  end if;

  for v_l in select * from jsonb_array_elements(v_lineas) loop
    if jsonb_typeof(v_l) <> 'object' or v_l - array['id','variante_id','unidades','conteo'] <> '{}' then
      raise exception 'linea invalida' using errcode = '22023';
    end if;
    v_lid := routero_private.v_uuid(v_l, 'id');
    v_var := routero_private.v_uuid(v_l, 'variante_id');
    v_uni := routero_private.v_entero(v_l, 'unidades', case when v_tipo = 'ajuste' then -1000000 else 1 end, 1000000);
    if v_uni = 0 then raise exception 'campo invalido: unidades' using errcode = '22023'; end if;
    v_conteo := routero_private.v_entero(v_l, 'conteo', -1000000, 100000000, false);
    if v_lid = any (v_ids) then raise exception 'linea repetida' using errcode = '22023'; end if;
    v_ids := v_ids || v_lid;
    if not exists (select 1 from public.variantes x where x.empresa_id = p_empresa and x.id = v_var) then
      raise exception 'variante invalida' using errcode = '22023';
    end if;
    if not (v_var = any (v_vars)) then v_vars := v_vars || v_var; end if;
    v_total := v_total + v_uni;
  end loop;

  begin
    for v_l in select * from jsonb_array_elements(v_lineas) loop
      v_conteo := routero_private.v_entero(v_l, 'conteo', -1000000, 100000000, false);
      insert into public.movimientos(empresa_id, id, variante_id, unidades, tipo, usuario_id, datos)
        values (p_empresa, (v_l ->> 'id')::uuid, (v_l ->> 'variante_id')::uuid, (v_l ->> 'unidades')::bigint, v_tipo, v_usuario,
                jsonb_strip_nulls(jsonb_build_object('nota', v_nota, 'conteo', v_conteo)));
    end loop;
  exception when unique_violation then
    raise exception 'id de movimiento ya existe' using errcode = '22023';
  end;

  if v_tipo = 'ajuste' then
    insert into routero_private.auditoria(empresa_id, usuario_id, accion, entidad, entidad_id, motivo, detalle)
      values (p_empresa, v_usuario, 'inventario.ajuste', 'movimientos', v_ids[1], v_nota,
              jsonb_build_object('lineas', jsonb_array_length(v_lineas), 'unidades_netas', v_total));
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('variante_id', x.v, 'existencias',
           (select coalesce(sum(m.unidades), 0) from public.movimientos m where m.empresa_id = p_empresa and m.variante_id = x.v))), '[]')
    into v_exist from unnest(v_vars) as x(v);
  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'tipo', v_tipo, 'movimientos', jsonb_array_length(v_lineas),
                               'revision', v_revision, 'existencias', v_exist);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

-- ---------------------------------------------------------------------------
-- 6. Camiones (v1 no tenía forma de escribirlos). Dueño y despacho. p_version = 0 crea; > 0 exige la versión vigente.
--    p_camion = {id, nombre, capacidad (cajas), chofer_id? (null = sin chofer; debe ser un chofer activo de la empresa), activo?}
--    En la edición solo cambian las claves que llegan. Un camión no se borra: se desactiva (las rutas lo referencian).
--    Cambiar el chofer del camión no reescribe rutas ya guardadas: eso lo hace ruta_guardar, ruta por ruta.
-- ---------------------------------------------------------------------------
create function routero_private.camion_guardar(p_empresa uuid, p_op uuid, p_version integer, p_camion jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb; v_id uuid; v_nuevos jsonb := '{}'; v_nombre text; v_cap bigint; v_chofer uuid; v_version integer; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_rol(p_empresa, array['dueno','despacho']);
  if p_version is null or p_version < 0 or jsonb_typeof(p_camion) is distinct from 'object'
     or p_camion - array['id','nombre','capacidad','chofer_id','activo'] <> '{}' then
    raise exception 'camion invalido' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('camion', p_version, p_camion));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_camion, 'id');
  if p_version = 0 and (not p_camion ? 'nombre' or not p_camion ? 'capacidad') then
    raise exception 'camion invalido' using errcode = '22023';
  end if;
  if p_camion ? 'nombre' then
    if jsonb_typeof(p_camion -> 'nombre') <> 'string' then raise exception 'campo invalido: nombre' using errcode = '22023'; end if;
    v_nombre := btrim(p_camion ->> 'nombre');
    if length(v_nombre) not between 1 and 80 then raise exception 'campo invalido: nombre' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('nombre', v_nombre);
  end if;
  if p_camion ? 'capacidad' then
    v_cap := routero_private.v_entero(p_camion, 'capacidad', 1, 100000);
    v_nuevos := v_nuevos || jsonb_build_object('capacidad', v_cap);
  end if;
  if p_camion ? 'chofer_id' then
    v_chofer := routero_private.v_uuid(p_camion, 'chofer_id', false);
    if v_chofer is not null and not exists (select 1 from public.membresias m where m.empresa_id = p_empresa
         and m.usuario_id = v_chofer and m.activa and m.rol = 'chofer') then
      raise exception 'chofer invalido' using errcode = '22023';
    end if;
    v_nuevos := v_nuevos || jsonb_build_object('chofer_id', v_chofer);   -- null queda como JSON null: "sin chofer"
  end if;
  if p_camion ? 'activo' then
    if jsonb_typeof(p_camion -> 'activo') <> 'boolean' then raise exception 'campo invalido: activo' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('activo', (p_camion ->> 'activo')::boolean);
  end if;

  if p_version = 0 then
    insert into public.camiones(empresa_id, id, datos) values (p_empresa, v_id, jsonb_build_object('activo', true) || v_nuevos)
      on conflict do nothing returning version into v_version;
  else
    update public.camiones set datos = datos || v_nuevos, version = version + 1
      where empresa_id = p_empresa and id = v_id and version = p_version returning version into v_version;
  end if;
  if v_version is null then
    return routero_private.guardar_respuesta(p_empresa, p_op, jsonb_build_object('estado', 'conflicto'));
  end if;
  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'camion_id', v_id, 'version', v_version, 'revision', v_revision);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

-- Choferes activos de la empresa (para elegir el del camión). Dueño y despacho; equipo() es solo del dueño.
create function routero_private.choferes(p_empresa uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform routero_private.exigir_rol(p_empresa, array['dueno','despacho']);
  return coalesce((select jsonb_agg(jsonb_build_object('usuario_id', m.usuario_id, 'correo', u.email) order by u.email)
                   from public.membresias m join auth.users u on u.id = m.usuario_id
                   where m.empresa_id = p_empresa and m.activa and m.rol = 'chofer'), '[]');
end $$;

-- ---------------------------------------------------------------------------
-- 7. Contadores iniciales de ticket y recibo por empresa (importar La Popular: próximo ticket 25370, próximo recibo 1001).
--    Solo service_role o el dueño. Recibe el PRÓXIMO número a asignar (null = no tocar ese contador). Nunca baja: si el
--    contador quedaría por debajo de lo ya usado (contador actual o mayor ticket/recibo guardado) falla con 22023.
--    Repetir la misma llamada no cambia nada. El dueño deja registro en la auditoría; service_role no tiene usuario.
-- ---------------------------------------------------------------------------
create function routero_private.contadores_iniciar(p_empresa uuid, p_proximo_ticket bigint, p_proximo_recibo bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_servicio boolean := current_setting('role', true) = 'service_role'; v_usuario uuid := auth.uid();
  v_tipo text; v_prox bigint; v_usado bigint; v_resp jsonb := '{}'; v_cambio jsonb := '{}';
begin
  if not v_servicio then perform routero_private.exigir_rol(p_empresa, array['dueno']); end if;
  if p_empresa is null or (p_proximo_ticket is null and p_proximo_recibo is null)
     or coalesce(p_proximo_ticket, 1) not between 1 and 1000000000000 or coalesce(p_proximo_recibo, 1) not between 1 and 1000000000000 then
    raise exception 'contadores invalidos' using errcode = '22023';
  end if;
  if not exists (select 1 from public.empresas e where e.id = p_empresa) then raise exception 'empresa invalida' using errcode = '22023'; end if;
  foreach v_tipo in array array['ticket','recibo'] loop
    v_prox := case v_tipo when 'ticket' then p_proximo_ticket else p_proximo_recibo end;
    -- la fila del contador se bloquea: una venta concurrente espera y luego sigue desde el valor nuevo
    insert into routero_private.contadores(empresa_id, tipo, ultimo) values (p_empresa, v_tipo, 0) on conflict do nothing;
    select c.ultimo into v_usado from routero_private.contadores c where c.empresa_id = p_empresa and c.tipo = v_tipo for update;
    v_usado := greatest(v_usado, coalesce(case v_tipo
      when 'ticket' then (select max(v.ticket) from public.ventas v where v.empresa_id = p_empresa)
      else (select max(g.recibo) from public.pagos g where g.empresa_id = p_empresa) end, 0));
    if v_prox is not null then
      if v_prox - 1 < v_usado then
        raise exception 'el contador de % no puede bajar de %', v_tipo, v_usado + 1 using errcode = '22023';
      end if;
      update routero_private.contadores set ultimo = v_prox - 1 where empresa_id = p_empresa and tipo = v_tipo;
      v_usado := v_prox - 1;
      v_cambio := v_cambio || jsonb_build_object(v_tipo, v_prox);
    end if;
    v_resp := v_resp || jsonb_build_object('proximo_' || v_tipo, v_usado + 1);
  end loop;
  if not v_servicio and v_usuario is not null and v_cambio <> '{}' then
    insert into routero_private.auditoria(empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
      values (p_empresa, v_usuario, 'contadores.iniciar', 'empresas', p_empresa, jsonb_build_object('proximo', v_cambio));
  end if;
  return jsonb_build_object('estado', 'aplicada') || v_resp;
end $$;

-- ---------------------------------------------------------------------------
-- 8. Lectura por cursor (redefine cambios_desde de v2). Cambios respecto a v2:
--    * CHOFER: además de sus rutas y paradas recibe las ventas (con líneas y cobros) y los clientes que referencian las
--      paradas de SUS rutas, y nada más (ni inventario, ni catálogo, ni otras ventas). Cuando la parada se quita o la
--      ruta cambia de chofer, recibe las lápidas (sección 2). Como esas filas pueden ser más viejas que su cursor, el
--      "valor de revisión" con el que viajan es el mayor entre el de la fila y el de la parada/ruta que la hizo visible.
--      (Eso también corrige que un chofer nuevo de una ruta existente no recibía sus paradas: ahora llegan con la
--      revisión de la ruta.)
--    * Varias filas pueden compartir revisión efectiva: una página nunca corta en medio de un mismo valor.
--    * Al DUEÑO, cada variante llega además con costo_centavos (tabla privada; despacho y vendedor no lo reciben).
-- ---------------------------------------------------------------------------
create or replace function routero_private.cambios_desde(p_empresa uuid, p_revision bigint, p_limite integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_rol text; v_tope bigint; v_lim integer; v_filas jsonb; v_hay_mas boolean; v_corte bigint; v_cursor bigint;
begin
  v_rol := routero_private.exigir_rol(p_empresa, array['dueno','despacho','vendedor','chofer']);
  if p_revision is null or p_revision < 0 then raise exception 'revision invalida' using errcode = '22023'; end if;
  v_lim := least(greatest(coalesce(p_limite, 200), 1), 500);
  select revision into v_tope from public.routero_senal where empresa_id = p_empresa;
  v_tope := coalesce(v_tope, 0);
  if p_revision > v_tope then
    return jsonb_build_object('estado', 'cursor_invalido', 'revision', v_tope, 'hay_mas', false, 'cambios', '[]'::jsonb);
  end if;

  with par as (                        -- paradas de las rutas de este chofer, con la revisión efectiva
    select p.venta_id, greatest(p.revision, r.revision) as rev
    from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
    where v_rol = 'chofer' and p.empresa_id = p_empresa and r.chofer_id = v_usuario
  ), vis as (
    select venta_id, max(rev) as rev from par group by venta_id
  ), vis_cli as (
    select v.cliente_id, max(x.rev) as rev from vis x join public.ventas v on v.empresa_id = p_empresa and v.id = x.venta_id group by v.cliente_id
  ), u as materialized (
    select 'config' as entidad, t.id, t.revision, false as baja, to_jsonb(t) - 'empresa_id' as fila from public.config t
      where t.empresa_id = p_empresa and v_rol = 'dueno' and t.revision > p_revision and t.revision <= v_tope
    union all select 'clientes', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.clientes t
      where t.empresa_id = p_empresa and v_rol in ('dueno','despacho','vendedor') and t.revision > p_revision and t.revision <= v_tope
    union all select 'clientes', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.clientes t join vis_cli x on x.cliente_id = t.id
      where t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'productos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.productos t
      where t.empresa_id = p_empresa and v_rol in ('dueno','despacho','vendedor') and t.revision > p_revision and t.revision <= v_tope
    union all select 'variantes', t.id, t.revision, false,
        to_jsonb(t) - 'empresa_id' || case when v_rol = 'dueno' then jsonb_build_object('costo_centavos',
          (select k.costo_centavos from routero_private.costos k where k.empresa_id = t.empresa_id and k.variante_id = t.id)) else '{}'::jsonb end
      from public.variantes t
      where t.empresa_id = p_empresa and v_rol in ('dueno','despacho','vendedor') and t.revision > p_revision and t.revision <= v_tope
    union all select 'camiones', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.camiones t
      where t.empresa_id = p_empresa and v_rol in ('dueno','despacho','vendedor') and t.revision > p_revision and t.revision <= v_tope
    union all select 'ventas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.ventas t
      where t.empresa_id = p_empresa and v_rol in ('dueno','despacho','vendedor') and t.revision > p_revision and t.revision <= v_tope
    union all select 'ventas', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.ventas t join vis x on x.venta_id = t.id
      where t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'lineas_venta', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.lineas_venta t
      where t.empresa_id = p_empresa and v_rol in ('dueno','despacho','vendedor') and t.revision > p_revision and t.revision <= v_tope
    union all select 'lineas_venta', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.lineas_venta t join vis x on x.venta_id = t.venta_id
      where t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'pagos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.pagos t
      where t.empresa_id = p_empresa and v_rol in ('dueno','despacho','vendedor') and t.revision > p_revision and t.revision <= v_tope
    union all select 'pagos', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.pagos t join vis x on x.venta_id = t.venta_id
      where t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'movimientos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.movimientos t
      where t.empresa_id = p_empresa and v_rol in ('dueno','despacho','vendedor') and t.revision > p_revision and t.revision <= v_tope
    union all select 'rutas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.rutas t
      where t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
        and (v_rol in ('dueno','despacho') or (v_rol = 'chofer' and t.chofer_id = v_usuario))
    union all select 'paradas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.paradas t
      where t.empresa_id = p_empresa and v_rol in ('dueno','despacho') and t.revision > p_revision and t.revision <= v_tope
    union all select 'paradas', t.id, greatest(t.revision, r.revision), false, to_jsonb(t) - 'empresa_id'
      from public.paradas t join public.rutas r on r.empresa_id = t.empresa_id and r.id = t.ruta_id
      where t.empresa_id = p_empresa and v_rol = 'chofer' and r.chofer_id = v_usuario
        and greatest(t.revision, r.revision) > p_revision and greatest(t.revision, r.revision) <= v_tope
    union all select b.entidad, b.id, b.revision, true, null::jsonb from routero_private.bajas b
      where b.empresa_id = p_empresa and b.revision > p_revision and b.revision <= v_tope
        and ((v_rol in ('dueno','despacho') and not b.solo_chofer) or (v_rol = 'chofer' and b.chofer_id = v_usuario))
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
  return jsonb_build_object('estado', 'ok', 'revision', v_cursor, 'hay_mas', v_hay_mas, 'cambios', v_filas);
end $$;

-- ---------------------------------------------------------------------------
-- 9. Envoltorios públicos (security invoker) y permisos. Solo usuarios con sesión; service_role (si existe en este
--    Postgres, como en Supabase) solo para contadores_iniciar.
-- ---------------------------------------------------------------------------
create function public.routero_variante_guardar(p_empresa uuid, p_op uuid, p_version integer, p_variante jsonb) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.variante_guardar(p_empresa, p_op, p_version, p_variante) $$;
create function public.routero_inventario_registrar(p_empresa uuid, p_op uuid, p_mov jsonb) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.inventario_registrar(p_empresa, p_op, p_mov) $$;
create function public.routero_camion_guardar(p_empresa uuid, p_op uuid, p_version integer, p_camion jsonb) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.camion_guardar(p_empresa, p_op, p_version, p_camion) $$;
create function public.routero_choferes(p_empresa uuid) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.choferes(p_empresa) $$;
create function public.routero_contadores_iniciar(p_empresa uuid, p_proximo_ticket bigint, p_proximo_recibo bigint) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.contadores_iniciar(p_empresa, p_proximo_ticket, p_proximo_recibo) $$;

revoke all on function routero_private.variante_guardar(uuid,uuid,integer,jsonb), routero_private.inventario_registrar(uuid,uuid,jsonb),
  routero_private.camion_guardar(uuid,uuid,integer,jsonb), routero_private.choferes(uuid),
  routero_private.contadores_iniciar(uuid,bigint,bigint) from public;
grant execute on function routero_private.variante_guardar(uuid,uuid,integer,jsonb), routero_private.inventario_registrar(uuid,uuid,jsonb),
  routero_private.camion_guardar(uuid,uuid,integer,jsonb), routero_private.choferes(uuid),
  routero_private.contadores_iniciar(uuid,bigint,bigint) to authenticated;
revoke all on function public.routero_variante_guardar(uuid,uuid,integer,jsonb), public.routero_inventario_registrar(uuid,uuid,jsonb),
  public.routero_camion_guardar(uuid,uuid,integer,jsonb), public.routero_choferes(uuid),
  public.routero_contadores_iniciar(uuid,bigint,bigint) from public, anon;
grant execute on function public.routero_variante_guardar(uuid,uuid,integer,jsonb), public.routero_inventario_registrar(uuid,uuid,jsonb),
  public.routero_camion_guardar(uuid,uuid,integer,jsonb), public.routero_choferes(uuid),
  public.routero_contadores_iniciar(uuid,bigint,bigint) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema routero_private to service_role;
    grant execute on function routero_private.contadores_iniciar(uuid,bigint,bigint) to service_role;
    grant execute on function public.routero_contadores_iniciar(uuid,bigint,bigint) to service_role;
  end if;
end $$;

commit;
