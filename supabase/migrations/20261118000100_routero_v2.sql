-- Routero · Esquema SQL v2: escrituras transaccionales por RPC (venta, abono, anulación, rutas) y lectura por cambios.
-- Va después de 20261116000200_routero_login.sql. No toca tablas ni funciones lp_* (piloto) y nunca se aplica
-- al Supabase del piloto. No edita migraciones anteriores: solo agrega columnas/tablas y redefine routero_private.aplicar.
--
-- Reglas comunes de todas las RPC de escritura:
--   * La empresa llega como argumento, pero el usuario SIEMPRE sale de auth.uid(); se exige membresía activa y rol
--     (routero_private.exigir_rol, con "for share" para que una baja concurrente no se cuele).
--   * Idempotencia por (empresa_id, op_id) en routero_private.operaciones_aplicadas: mismo op_id + mismo usuario +
--     misma solicitud => devuelve la respuesta guardada; cualquier otra cosa => error 22023.
--   * Toda falla de negocio lanza excepción y revierte el grupo completo (incluida la reserva del op_id y del número).
--   * Orden de bloqueos (evita interbloqueos): operación -> fila de la venta/ruta -> contadores -> escrituras
--     (cuyo disparador toma la fila de routero_senal al final).
begin;

-- ---------------------------------------------------------------------------
-- 1. Columnas nuevas (aditivas) en las tablas de v1
-- ---------------------------------------------------------------------------
alter table public.ventas
  add column ticket bigint check (ticket > 0),
  add column estado text not null default 'activa' check (estado in ('activa','anulada')),
  add column subtotal_centavos bigint not null default 0 check (subtotal_centavos >= 0),
  add column descuento_centavos bigint not null default 0 check (descuento_centavos >= 0),
  add column cargos_centavos bigint not null default 0 check (cargos_centavos >= 0),
  add column total_centavos bigint not null default 0 check (total_centavos >= 0),
  add column pagado_centavos bigint not null default 0,
  add column creada_por uuid references auth.users(id),
  add column creada_en timestamptz not null default now(),
  add column anulada_en timestamptz,
  add column anulada_por uuid references auth.users(id),
  add column motivo_anulacion text,
  add constraint ventas_pagado_valido check (pagado_centavos >= 0 and pagado_centavos <= total_centavos),
  add constraint ventas_ticket_unico unique (empresa_id, ticket);

alter table public.pagos
  add column recibo bigint check (recibo > 0),
  add column estado text not null default 'vigente' check (estado in ('vigente','anulado')),
  add column usuario_id uuid references auth.users(id),
  add column creado_en timestamptz not null default now(),
  add column anulado_en timestamptz,
  add column anulado_por uuid references auth.users(id),
  add constraint pagos_recibo_unico unique (empresa_id, recibo);

alter table public.movimientos
  add column tipo text check (tipo in ('venta','anulacion','entrada','ajuste','devolucion')),
  add column venta_id uuid,
  add column revierte_id uuid,
  add column usuario_id uuid references auth.users(id),
  add column creado_en timestamptz not null default now(),
  add foreign key (empresa_id, venta_id) references public.ventas(empresa_id, id),
  add foreign key (empresa_id, revierte_id) references public.movimientos(empresa_id, id);
-- un movimiento se revierte una sola vez
create unique index movimientos_una_reversion on public.movimientos(empresa_id, revierte_id) where revierte_id is not null;
create index on public.movimientos(empresa_id, venta_id) where venta_id is not null;
create index on public.pagos(empresa_id, venta_id);

-- ---------------------------------------------------------------------------
-- 2. Tablas privadas: contadores por empresa, auditoría y bajas (para cambios_desde)
-- ---------------------------------------------------------------------------
create table routero_private.contadores (
  empresa_id uuid not null references public.empresas(id),
  tipo text not null check (tipo in ('ticket','recibo')),
  ultimo bigint not null default 0 check (ultimo >= 0),
  primary key (empresa_id, tipo)
);
create table routero_private.auditoria (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null default gen_random_uuid(),
  usuario_id uuid not null references auth.users(id),
  accion text not null,
  entidad text not null,
  entidad_id uuid not null,
  motivo text,
  detalle jsonb not null default '{}' check (jsonb_typeof(detalle) = 'object'),
  creada_en timestamptz not null default now(),
  primary key (empresa_id, id)
);
-- Lápidas de lo que se borra físicamente o deja de ser visible para un chofer. La revisión es única por empresa.
create table routero_private.bajas (
  empresa_id uuid not null references public.empresas(id),
  revision bigint not null,
  entidad text not null,
  id uuid not null,
  chofer_id uuid,                       -- chofer que veía el registro (para avisarle de la baja)
  solo_chofer boolean not null default false,
  primary key (empresa_id, revision)
);
revoke all on routero_private.contadores, routero_private.auditoria, routero_private.bajas from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Revisión por fila: cada alta o cambio recibe la siguiente revisión de la empresa.
--    La fila de routero_senal queda bloqueada hasta el commit, así que el orden de revisión es el orden de confirmación.
-- ---------------------------------------------------------------------------
create function routero_private.siguiente_revision(p_empresa uuid) returns bigint
language sql security definer set search_path = '' as $$
  insert into public.routero_senal(empresa_id, revision) values (p_empresa, 1)
  on conflict (empresa_id) do update set revision = public.routero_senal.revision + 1
  returning revision
$$;
create function routero_private.marcar_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.revision := routero_private.siguiente_revision(new.empresa_id);
  return new;
end $$;
revoke all on function routero_private.siguiente_revision(uuid), routero_private.marcar_revision() from public;

do $$
declare t text;
begin
  foreach t in array array['config','clientes','productos','variantes','camiones','ventas','lineas_venta','pagos','movimientos','rutas','paradas'] loop
    execute format('alter table public.%I add column revision bigint not null default 0', t);
    execute format('create index on public.%I (empresa_id, revision)', t);
    execute format('create trigger marcar_revision before insert or update on public.%I for each row execute function routero_private.marcar_revision()', t);
    -- filas que ya existían: reciben revisión (sin cambiar su versión)
    execute format('update public.%I set empresa_id = empresa_id', t);
  end loop;
end $$;

-- aplicar (v1) sumaba la señal a mano; ahora lo hace el disparador de cada fila. Mismo contrato, sin doble suma.
create or replace function routero_private.aplicar(
  p_empresa uuid, p_op uuid, p_entidad text, p_id uuid, p_version integer, p_cambios jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid();
  v_rol text;
  v_solicitud jsonb := jsonb_build_array(p_entidad,p_id,p_version,p_cambios);
  v_anterior routero_private.operaciones_aplicadas%rowtype;
  v_resultado jsonb;
  v_version integer;
  v_revision bigint;
  v_estado text;
begin
  if p_empresa is null or p_op is null or p_id is null or p_entidad is null
     or p_version is null or p_version < 0 or jsonb_typeof(p_cambios) is distinct from 'object' then
    raise exception 'operacion invalida' using errcode = '22023';
  end if;
  select rol into v_rol from public.membresias
    where empresa_id = p_empresa and usuario_id = v_usuario and activa for share;
  if v_rol is null or not (
      (p_entidad = 'clientes' and v_rol in ('dueno','vendedor')) or
      (p_entidad in ('productos','config') and v_rol = 'dueno') or
      (p_entidad = 'paradas' and v_rol in ('dueno','despacho','chofer'))
    ) then raise exception 'sin permiso' using errcode = '42501'; end if;

  insert into routero_private.operaciones_aplicadas(empresa_id,op_id,usuario_id,solicitud)
    values (p_empresa,p_op,v_usuario,v_solicitud) on conflict do nothing;
  if not found then
    select * into v_anterior from routero_private.operaciones_aplicadas
      where empresa_id = p_empresa and op_id = p_op;
    if v_anterior.usuario_id <> v_usuario or v_anterior.solicitud is distinct from v_solicitud then
      raise exception 'id de operacion reutilizado' using errcode = '22023';
    end if;
    return v_anterior.respuesta;
  end if;

  if p_entidad = 'paradas' then
    v_estado := p_cambios->>'estado';
    if p_version = 0 or p_cambios - 'estado' <> '{}' or
       v_estado is null or v_estado not in ('pendiente','entregada','incidencia') or
       (v_rol = 'chofer' and v_estado = 'pendiente') then
      raise exception 'estado no permitido' using errcode = '22023';
    end if;
    update public.paradas p set estado = v_estado, version = p.version+1
      where p.empresa_id = p_empresa and p.id = p_id and p.version = p_version
        and exists (select 1 from public.rutas r where r.empresa_id = p_empresa
          and r.id = p.ruta_id and (v_rol <> 'chofer' or r.chofer_id = v_usuario))
      returning p.version into v_version;
  else
    if p_entidad='clientes' and p_cambios - array['nombre','direccion','telefono','activo'] <> '{}' or
       p_entidad='productos' and p_cambios - array['nombre','activo','foto_url'] <> '{}' or
       p_entidad='config' and (p_id <> p_empresa or p_cambios - array['zona_horaria','moneda'] <> '{}') then
      raise exception 'campos no permitidos' using errcode = '22023';
    end if;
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
    -- la revisión ya la asignó el disparador de la fila; esta es la última de la transacción
    select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
    v_resultado := jsonb_build_object('estado','aplicada','version',v_version,'revision',v_revision);
  end if;
  update routero_private.operaciones_aplicadas set respuesta = v_resultado
    where empresa_id = p_empresa and op_id = p_op;
  return v_resultado;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Ayudas internas (no se exponen: solo las llaman las funciones security definer)
-- ---------------------------------------------------------------------------
create function routero_private.exigir_rol(p_empresa uuid, p_roles text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare v_rol text;
begin
  if p_empresa is null then raise exception 'operacion invalida' using errcode = '22023'; end if;
  select m.rol into v_rol from public.membresias m
    where m.empresa_id = p_empresa and m.usuario_id = auth.uid() and m.activa for share;
  if v_rol is null or not (v_rol = any (p_roles)) then raise exception 'sin permiso' using errcode = '42501'; end if;
  return v_rol;
end $$;

-- Reclama (empresa, op_id). Devuelve null si es la primera vez; si ya estaba, devuelve la respuesta guardada
-- (o falla si el op_id se reutilizó con otro usuario u otra solicitud).
create function routero_private.reclamar_op(p_empresa uuid, p_op uuid, p_solicitud jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_usuario uuid := auth.uid(); v_anterior routero_private.operaciones_aplicadas%rowtype;
begin
  if p_op is null then raise exception 'operacion invalida' using errcode = '22023'; end if;
  insert into routero_private.operaciones_aplicadas(empresa_id, op_id, usuario_id, solicitud)
    values (p_empresa, p_op, v_usuario, p_solicitud) on conflict do nothing;
  if found then return null; end if;
  select * into v_anterior from routero_private.operaciones_aplicadas where empresa_id = p_empresa and op_id = p_op;
  if v_anterior.usuario_id <> v_usuario or v_anterior.solicitud is distinct from p_solicitud then
    raise exception 'id de operacion reutilizado' using errcode = '22023';
  end if;
  if v_anterior.respuesta is null then raise exception 'operacion en curso' using errcode = '55P03'; end if;
  return v_anterior.respuesta;
end $$;

create function routero_private.guardar_respuesta(p_empresa uuid, p_op uuid, p_respuesta jsonb) returns jsonb
language sql security definer set search_path = '' as $$
  update routero_private.operaciones_aplicadas set respuesta = p_respuesta
    where empresa_id = p_empresa and op_id = p_op returning respuesta
$$;

-- Siguiente número del contador por empresa y tipo. El upsert bloquea la fila del contador hasta el commit:
-- dos ventas simultáneas de una empresa se turnan y nunca repiten número; si la transacción falla, el número vuelve.
create function routero_private.siguiente_numero(p_empresa uuid, p_tipo text) returns bigint
language sql security definer set search_path = '' as $$
  insert into routero_private.contadores(empresa_id, tipo, ultimo) values (p_empresa, p_tipo, 1)
  on conflict (empresa_id, tipo) do update set ultimo = routero_private.contadores.ultimo + 1
  returning ultimo
$$;

create function routero_private.v_entero(p jsonb, p_clave text, p_min bigint, p_max bigint, p_obligatorio boolean default true) returns bigint
language plpgsql immutable set search_path = '' as $$
declare v jsonb := p -> p_clave; n bigint;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_obligatorio then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'number' or (p ->> p_clave) !~ '^-?[0-9]{1,15}$' then
    raise exception 'campo invalido: %', p_clave using errcode = '22023';
  end if;
  n := (p ->> p_clave)::bigint;
  if n < p_min or n > p_max then raise exception 'campo fuera de rango: %', p_clave using errcode = '22023'; end if;
  return n;
end $$;

create function routero_private.v_uuid(p jsonb, p_clave text, p_obligatorio boolean default true) returns uuid
language plpgsql immutable set search_path = '' as $$
declare v jsonb := p -> p_clave;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_obligatorio then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'string' or (p ->> p_clave) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'campo invalido: %', p_clave using errcode = '22023';
  end if;
  return (p ->> p_clave)::uuid;
end $$;

-- "datos" opcional: objeto JSON chico (sin secretos ni costos)
create function routero_private.v_datos(p jsonb, p_clave text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v jsonb := p -> p_clave;
begin
  if v is null or jsonb_typeof(v) = 'null' then return '{}'; end if;
  if jsonb_typeof(v) <> 'object' or length(v::text) > 20000 then
    raise exception 'campo invalido: %', p_clave using errcode = '22023';
  end if;
  return v;
end $$;

revoke all on function routero_private.exigir_rol(uuid,text[]), routero_private.reclamar_op(uuid,uuid,jsonb),
  routero_private.guardar_respuesta(uuid,uuid,jsonb), routero_private.siguiente_numero(uuid,text),
  routero_private.v_entero(jsonb,text,bigint,bigint,boolean), routero_private.v_uuid(jsonb,text,boolean),
  routero_private.v_datos(jsonb,text) from public;

-- ---------------------------------------------------------------------------
-- 5. Venta: cabecera + líneas + movimientos de inventario + cobro inicial opcional, en una transacción.
--    Solo dueño y vendedor. El ticket y el recibo del cobro inicial los asigna el servidor por empresa.
--    p_venta = {id, cliente_id, lineas:[{id, variante_id, cantidad, precio_centavos, datos?}],
--               descuento_centavos?, cargos_centavos?, datos?, pago?:{id, monto_centavos, datos?}}
--    El servidor calcula subtotal y total (subtotal - descuento + cargos) con enteros; "cargos" agrupa impuestos y
--    otros cargos que calcula el cliente según su configuración fiscal.
-- ---------------------------------------------------------------------------
create function routero_private.venta_confirmar(p_empresa uuid, p_op uuid, p_venta jsonb) returns jsonb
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
  perform routero_private.exigir_rol(p_empresa, array['dueno','vendedor']);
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

-- ---------------------------------------------------------------------------
-- 6. Abono contra una venta existente: dueño (cualquiera), vendedor (solo ventas que él creó) y chofer
--    (solo ventas de una parada de su ruta). Bloquea la venta, rechaza pagar de más y asigna el REC- por empresa.
--    p_abono = {id, venta_id, monto_centavos, datos?}
-- ---------------------------------------------------------------------------
create function routero_private.abono_registrar(p_empresa uuid, p_op uuid, p_abono jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_rol text; v_prev jsonb;
  v_id uuid; v_venta_id uuid; v_monto bigint; v_datos jsonb;
  v_venta public.ventas%rowtype; v_pagado bigint; v_recibo bigint; v_revision bigint; v_resp jsonb;
begin
  v_rol := routero_private.exigir_rol(p_empresa, array['dueno','vendedor','chofer']);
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

-- ---------------------------------------------------------------------------
-- 7. Anulación de venta (solo dueño). La venta original se conserva: se marca anulada con quién, cuándo y por qué;
--    los pagos vigentes pasan a "anulado"; cada movimiento de la venta se revierte con un movimiento nuevo de signo
--    contrario ligado al original; las paradas pendientes pasan a "incidencia"; queda un registro de auditoría.
-- ---------------------------------------------------------------------------
create function routero_private.venta_anular(p_empresa uuid, p_op uuid, p_venta uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_prev jsonb; v_motivo text := btrim(coalesce(p_motivo, ''));
  v_venta public.ventas%rowtype; v_pagos integer; v_movs integer; v_paradas integer; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_rol(p_empresa, array['dueno']);
  if p_venta is null or length(v_motivo) not between 5 and 500 then
    raise exception 'motivo invalido' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('venta_anular', p_venta, v_motivo));
  if v_prev is not null then return v_prev; end if;

  select * into v_venta from public.ventas where empresa_id = p_empresa and id = p_venta for update;
  if not found then raise exception 'venta no encontrada' using errcode = '22023'; end if;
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
    where empresa_id = p_empresa and venta_id = p_venta and estado = 'pendiente';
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

-- ---------------------------------------------------------------------------
-- 8. Rutas y paradas (dueño y despacho): crear/editar una ruta con su lista ordenada de paradas.
--    routero_aplicar (v1) solo cambia el estado de una parada existente; aquí se crean rutas, se asigna camión y
--    chofer, y se agregan, quitan y reordenan paradas pendientes. El orden es la posición en el arreglo.
--    p_version = 0 crea; > 0 exige la versión vigente de la ruta (si no, {"estado":"conflicto"}).
--    p_ruta = {id, camion_id, chofer_id, fecha 'AAAA-MM-DD', paradas:[{id, venta_id}]}
-- ---------------------------------------------------------------------------
create function routero_private.ruta_guardar(p_empresa uuid, p_op uuid, p_version integer, p_ruta jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb; v_id uuid; v_camion uuid; v_chofer uuid; v_fecha date; v_paradas jsonb; v_p jsonb; v_i integer;
  v_pid uuid; v_vid uuid; v_ids uuid[] := '{}'; v_ventas uuid[] := '{}';
  v_ruta public.rutas%rowtype; v_par public.paradas%rowtype; v_version integer; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_rol(p_empresa, array['dueno','despacho']);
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
  if not exists (select 1 from public.membresias m where m.empresa_id = p_empresa and m.usuario_id = v_chofer
                 and m.activa and m.rol = 'chofer') then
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
    if v_par.estado <> 'pendiente' then raise exception 'parada ya atendida' using errcode = '22023'; end if;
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
end $$;

-- ---------------------------------------------------------------------------
-- 9. Lectura por cursor: cambios_desde(empresa, revisión, límite). Mismos permisos que las políticas RLS de lectura:
--    dueño (todo), despacho y vendedor (lo que ven por RLS) y chofer (solo sus rutas y paradas, más avisos de baja).
--    Devuelve filas completas (sin empresa_id), ordenadas por revisión; el cliente avanza el cursor a "revision"
--    solo después de aplicarlas. Una revisión mayor que la actual devuelve estado "cursor_invalido".
-- ---------------------------------------------------------------------------
create function routero_private.cambios_desde(p_empresa uuid, p_revision bigint, p_limite integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_rol text; v_tope bigint; v_lim integer; v_filas jsonb; v_hay_mas boolean := false; v_cursor bigint;
begin
  v_rol := routero_private.exigir_rol(p_empresa, array['dueno','despacho','vendedor','chofer']);
  if p_revision is null or p_revision < 0 then raise exception 'revision invalida' using errcode = '22023'; end if;
  v_lim := least(greatest(coalesce(p_limite, 200), 1), 500);
  -- el tope se lee primero: lo confirmado hasta ahí ya es visible y nada posterior se mezcla
  select revision into v_tope from public.routero_senal where empresa_id = p_empresa;
  v_tope := coalesce(v_tope, 0);
  if p_revision > v_tope then
    return jsonb_build_object('estado', 'cursor_invalido', 'revision', v_tope, 'hay_mas', false, 'cambios', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('entidad', c.entidad, 'id', c.id, 'revision', c.revision, 'baja', c.baja, 'fila', c.fila)
                            order by c.revision), '[]')
    into v_filas from (
    select * from (
      select 'config' as entidad, t.id, t.revision, false as baja, to_jsonb(t) - 'empresa_id' as fila from public.config t
        where t.empresa_id = p_empresa and v_rol = 'dueno' and t.revision > p_revision and t.revision <= v_tope
      union all select 'clientes', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.clientes t
        where t.empresa_id = p_empresa and v_rol <> 'chofer' and t.revision > p_revision and t.revision <= v_tope
      union all select 'productos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.productos t
        where t.empresa_id = p_empresa and v_rol <> 'chofer' and t.revision > p_revision and t.revision <= v_tope
      union all select 'variantes', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.variantes t
        where t.empresa_id = p_empresa and v_rol <> 'chofer' and t.revision > p_revision and t.revision <= v_tope
      union all select 'camiones', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.camiones t
        where t.empresa_id = p_empresa and v_rol <> 'chofer' and t.revision > p_revision and t.revision <= v_tope
      union all select 'ventas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.ventas t
        where t.empresa_id = p_empresa and v_rol <> 'chofer' and t.revision > p_revision and t.revision <= v_tope
      union all select 'lineas_venta', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.lineas_venta t
        where t.empresa_id = p_empresa and v_rol <> 'chofer' and t.revision > p_revision and t.revision <= v_tope
      union all select 'pagos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.pagos t
        where t.empresa_id = p_empresa and v_rol <> 'chofer' and t.revision > p_revision and t.revision <= v_tope
      union all select 'movimientos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.movimientos t
        where t.empresa_id = p_empresa and v_rol <> 'chofer' and t.revision > p_revision and t.revision <= v_tope
      union all select 'rutas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.rutas t
        where t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
          and (v_rol in ('dueno','despacho') or (v_rol = 'chofer' and t.chofer_id = v_usuario))
      union all select 'paradas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.paradas t
        where t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
          and (v_rol in ('dueno','despacho') or (v_rol = 'chofer' and exists (
                select 1 from public.rutas r where r.empresa_id = t.empresa_id and r.id = t.ruta_id and r.chofer_id = v_usuario)))
      union all select b.entidad, b.id, b.revision, true, null::jsonb from routero_private.bajas b
        where b.empresa_id = p_empresa and b.revision > p_revision and b.revision <= v_tope
          and ((v_rol in ('dueno','despacho') and not b.solo_chofer) or (v_rol = 'chofer' and b.chofer_id = v_usuario))
    ) u order by u.revision limit v_lim + 1
  ) c;

  if jsonb_array_length(v_filas) > v_lim then
    v_hay_mas := true;
    v_filas := v_filas - v_lim;                                  -- quita la fila de más
    v_cursor := (v_filas -> (v_lim - 1) ->> 'revision')::bigint;
  else
    v_cursor := v_tope;                                          -- sin más datos: avanza hasta el tope leído
  end if;
  return jsonb_build_object('estado', 'ok', 'revision', v_cursor, 'hay_mas', v_hay_mas, 'cambios', v_filas);
end $$;

-- ---------------------------------------------------------------------------
-- 10. Envoltorios públicos (security invoker) y permisos: solo usuarios con sesión
-- ---------------------------------------------------------------------------
create function public.routero_venta_confirmar(p_empresa uuid, p_op uuid, p_venta jsonb) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.venta_confirmar(p_empresa, p_op, p_venta) $$;
create function public.routero_abono_registrar(p_empresa uuid, p_op uuid, p_abono jsonb) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.abono_registrar(p_empresa, p_op, p_abono) $$;
create function public.routero_venta_anular(p_empresa uuid, p_op uuid, p_venta uuid, p_motivo text) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.venta_anular(p_empresa, p_op, p_venta, p_motivo) $$;
create function public.routero_ruta_guardar(p_empresa uuid, p_op uuid, p_version integer, p_ruta jsonb) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.ruta_guardar(p_empresa, p_op, p_version, p_ruta) $$;
create function public.routero_cambios_desde(p_empresa uuid, p_revision bigint, p_limite integer default 200) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.cambios_desde(p_empresa, p_revision, p_limite) $$;

revoke all on function routero_private.venta_confirmar(uuid,uuid,jsonb), routero_private.abono_registrar(uuid,uuid,jsonb),
  routero_private.venta_anular(uuid,uuid,uuid,text), routero_private.ruta_guardar(uuid,uuid,integer,jsonb),
  routero_private.cambios_desde(uuid,bigint,integer) from public;
grant execute on function routero_private.venta_confirmar(uuid,uuid,jsonb), routero_private.abono_registrar(uuid,uuid,jsonb),
  routero_private.venta_anular(uuid,uuid,uuid,text), routero_private.ruta_guardar(uuid,uuid,integer,jsonb),
  routero_private.cambios_desde(uuid,bigint,integer) to authenticated;
revoke all on function public.routero_venta_confirmar(uuid,uuid,jsonb), public.routero_abono_registrar(uuid,uuid,jsonb),
  public.routero_venta_anular(uuid,uuid,uuid,text), public.routero_ruta_guardar(uuid,uuid,integer,jsonb),
  public.routero_cambios_desde(uuid,bigint,integer) from public, anon;
grant execute on function public.routero_venta_confirmar(uuid,uuid,jsonb), public.routero_abono_registrar(uuid,uuid,jsonb),
  public.routero_venta_anular(uuid,uuid,uuid,text), public.routero_ruta_guardar(uuid,uuid,integer,jsonb),
  public.routero_cambios_desde(uuid,bigint,integer) to authenticated;

commit;
