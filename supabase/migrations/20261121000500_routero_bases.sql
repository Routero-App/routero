-- Routero · Bases de la empresa: de dónde salen y dónde se estacionan los camiones.
-- Va después de 20261121000300. No toca tablas ni funciones lp_* (piloto). No edita migraciones anteriores.
--
-- Qué agrega
--   1. public.bases (empresa_id, id, version, datos jsonb, revision): una base es un lugar de la empresa con
--      nombre, tipo(s) 'salida' (donde el camión carga y sale) y/o 'estacionamiento' (donde duerme), dirección,
--      notas (portón, horario), latitud/longitud OPCIONALES escritas o elegidas por la empresa (nunca del GPS del
--      aparato: Routero no recoge ubicación precisa) y activo. Una base puede ser de los dos tipos. Cada tipo puede tener
--      una base PREDETERMINADA por empresa (defecto_salida / defecto_estacionamiento): la que usa un camión que no eligió otra.
--   2. routero_base_guardar(empresa, op, version, base): la única forma de escribir bases. Idempotente por op_id, con
--      versión (conflicto si otra persona cambió la base), validación estricta de tamaños y rangos y una sola
--      predeterminada por tipo. Permiso: config:empresa o camiones:editar (mismo criterio que el editor de camiones).
--      No hay borrado: una base se desactiva (activo=false) y queda en el historial.
--   3. Los camiones (routero_camion_guardar) aceptan base_salida_id y base_estacionamiento_id (null = la predeterminada).
--      La base debe existir en la MISMA empresa y ser del tipo que corresponde.
--   4. Lectura: la política RLS de public.bases y routero_cambios_desde dan las bases a quien ve rutas
--      (ver:entregas, ruta:editar, ruta:ver_propias) o edita camiones/empresa. cambios_desde las reparte por revisión
--      igual que a las demás entidades (se envuelve la función vigente, no se copia). Un chofer (que no recibe
--      camiones) recibe además SOLO los camiones de sus propias rutas, para poder mostrar de dónde sale y dónde se estaciona.
-- Orden de bloqueos: como en las demás escrituras, lo primero es la fila de routero_senal (reclamar_op).
begin;

-- ===========================================================================
-- 1. Tabla
-- ===========================================================================
create table public.bases (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  revision bigint not null default 0,
  primary key (empresa_id, id)
);
create index on public.bases (empresa_id, revision);
create trigger marcar_revision before insert or update on public.bases
  for each row execute function routero_private.marcar_revision();
alter table public.bases enable row level security;
revoke all on public.bases from anon, authenticated;
grant select on public.bases to authenticated;
create policy lectura on public.bases for select to authenticated
  using (routero_private.puede_alguno(empresa_id, array['ver:entregas','ruta:editar','ruta:ver_propias','camiones:editar','config:empresa']));

-- ===========================================================================
-- 2. Escritura de bases
--    p_base = {id, nombre?, tipos?, direccion?, notas?, lat?, lng?, activo?, defecto_salida?, defecto_estacionamiento?}
--    Versión 0 = alta (exige nombre, tipos y direccion); otra versión = cambio parcial sobre esa versión.
-- ===========================================================================
create function routero_private.base_guardar(p_empresa uuid, p_op uuid, p_version integer, p_base jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb; v_id uuid; v_nuevos jsonb := '{}'; v_t text; v_tipos jsonb := null; v_e jsonb; v_final jsonb;
  v_lat numeric; v_lng numeric; v_version integer; v_revision bigint; v_resp jsonb; v_viejos jsonb;
begin
  perform routero_private.exigir_alguno(p_empresa, array['config:empresa','camiones:editar']);
  if p_version is null or p_version < 0 or jsonb_typeof(p_base) is distinct from 'object'
     or p_base - array['id','nombre','tipos','direccion','notas','lat','lng','activo','defecto_salida','defecto_estacionamiento'] <> '{}' then
    raise exception 'base invalida' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('base', p_version, p_base));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_base, 'id');
  if p_version = 0 and (not p_base ? 'nombre' or not p_base ? 'tipos' or not p_base ? 'direccion') then
    raise exception 'base invalida' using errcode = '22023';
  end if;
  if p_base ? 'nombre' then
    if jsonb_typeof(p_base -> 'nombre') <> 'string' then raise exception 'campo invalido: nombre' using errcode = '22023'; end if;
    v_t := btrim(p_base ->> 'nombre');
    if length(v_t) not between 1 and 80 then raise exception 'campo invalido: nombre' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('nombre', v_t);
  end if;
  if p_base ? 'direccion' then
    if jsonb_typeof(p_base -> 'direccion') <> 'string' then raise exception 'campo invalido: direccion' using errcode = '22023'; end if;
    v_t := btrim(p_base ->> 'direccion');
    if length(v_t) not between 1 and 300 then raise exception 'campo invalido: direccion' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('direccion', v_t);
  end if;
  if p_base ? 'notas' then
    if jsonb_typeof(p_base -> 'notas') = 'null' then v_t := '';
    elsif jsonb_typeof(p_base -> 'notas') <> 'string' then raise exception 'campo invalido: notas' using errcode = '22023';
    else v_t := btrim(p_base ->> 'notas'); end if;
    if length(v_t) > 500 then raise exception 'campo invalido: notas' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('notas', v_t);
  end if;
  if p_base ? 'tipos' then
    v_tipos := p_base -> 'tipos';
    if jsonb_typeof(v_tipos) <> 'array' or jsonb_array_length(v_tipos) not between 1 and 2 then raise exception 'campo invalido: tipos' using errcode = '22023'; end if;
    for v_e in select * from jsonb_array_elements(v_tipos) loop
      if jsonb_typeof(v_e) <> 'string' or (v_e #>> '{}') not in ('salida','estacionamiento') then raise exception 'campo invalido: tipos' using errcode = '22023'; end if;
    end loop;
    if jsonb_array_length(v_tipos) = 2 and (v_tipos ->> 0) = (v_tipos ->> 1) then raise exception 'campo invalido: tipos' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('tipos', v_tipos);
  end if;
  -- coordenadas: las dos o ninguna; números reales en rango (las escribe la empresa, nunca salen del GPS del aparato)
  if p_base ? 'lat' or p_base ? 'lng' then
    if not (p_base ? 'lat' and p_base ? 'lng') then raise exception 'campo invalido: lat/lng' using errcode = '22023'; end if;
    if jsonb_typeof(p_base -> 'lat') = 'null' and jsonb_typeof(p_base -> 'lng') = 'null' then
      v_nuevos := v_nuevos || jsonb_build_object('lat', null, 'lng', null);
    else
      if jsonb_typeof(p_base -> 'lat') <> 'number' or jsonb_typeof(p_base -> 'lng') <> 'number' then raise exception 'campo invalido: lat/lng' using errcode = '22023'; end if;
      v_lat := (p_base ->> 'lat')::numeric; v_lng := (p_base ->> 'lng')::numeric;
      if v_lat < -90 or v_lat > 90 or v_lng < -180 or v_lng > 180 then raise exception 'campo invalido: lat/lng' using errcode = '22023'; end if;
      v_nuevos := v_nuevos || jsonb_build_object('lat', round(v_lat, 6), 'lng', round(v_lng, 6));
    end if;
  end if;
  foreach v_t in array array['activo','defecto_salida','defecto_estacionamiento'] loop
    if p_base ? v_t then
      if jsonb_typeof(p_base -> v_t) <> 'boolean' then raise exception 'campo invalido: %', v_t using errcode = '22023'; end if;
      v_nuevos := v_nuevos || jsonb_build_object(v_t, (p_base ->> v_t)::boolean);
    end if;
  end loop;

  -- estado final (lo de antes + lo nuevo) coherente: una base predeterminada de un tipo debe ser de ese tipo y estar activa
  if p_version = 0 then
    v_final := jsonb_build_object('activo', true, 'defecto_salida', false, 'defecto_estacionamiento', false, 'notas', '', 'lat', null, 'lng', null) || v_nuevos;
    if (select count(*) from public.bases b where b.empresa_id = p_empresa) >= 100 then raise exception 'demasiadas bases' using errcode = '22023'; end if;
  else
    select b.datos into v_viejos from public.bases b where b.empresa_id = p_empresa and b.id = v_id;
    if v_viejos is null then
      return routero_private.guardar_respuesta(p_empresa, p_op, jsonb_build_object('estado', 'conflicto'));
    end if;
    v_final := v_viejos || v_nuevos;
  end if;
  if ((v_final ->> 'defecto_salida')::boolean and (not (v_final -> 'tipos') ? 'salida' or not (v_final ->> 'activo')::boolean))
     or ((v_final ->> 'defecto_estacionamiento')::boolean and (not (v_final -> 'tipos') ? 'estacionamiento' or not (v_final ->> 'activo')::boolean)) then
    raise exception 'campo invalido: predeterminada' using errcode = '22023';
  end if;

  if p_version = 0 then
    insert into public.bases(empresa_id, id, datos) values (p_empresa, v_id, v_final)
      on conflict do nothing returning version into v_version;
  else
    update public.bases set datos = datos || v_nuevos, version = version + 1
      where empresa_id = p_empresa and id = v_id and version = p_version returning version into v_version;
  end if;
  if v_version is null then
    return routero_private.guardar_respuesta(p_empresa, p_op, jsonb_build_object('estado', 'conflicto'));
  end if;
  -- una sola predeterminada por tipo: las demás la pierden (su versión sube y la cambios_desde las reparte)
  if (v_final ->> 'defecto_salida')::boolean and p_base ? 'defecto_salida' then
    update public.bases set datos = datos || '{"defecto_salida":false}', version = version + 1
      where empresa_id = p_empresa and id <> v_id and datos ->> 'defecto_salida' = 'true';
  end if;
  if (v_final ->> 'defecto_estacionamiento')::boolean and p_base ? 'defecto_estacionamiento' then
    update public.bases set datos = datos || '{"defecto_estacionamiento":false}', version = version + 1
      where empresa_id = p_empresa and id <> v_id and datos ->> 'defecto_estacionamiento' = 'true';
  end if;
  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'base_id', v_id, 'version', v_version, 'revision', v_revision);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

create function public.routero_base_guardar(p_empresa uuid, p_op uuid, p_version integer, p_base jsonb) returns jsonb
  language sql security invoker set search_path = '' as $$ select routero_private.base_guardar(p_empresa, p_op, p_version, p_base) $$;
revoke all on function routero_private.base_guardar(uuid,uuid,integer,jsonb) from public, anon;
grant execute on function routero_private.base_guardar(uuid,uuid,integer,jsonb) to authenticated;
revoke all on function public.routero_base_guardar(uuid,uuid,integer,jsonb) from public, anon;
grant execute on function public.routero_base_guardar(uuid,uuid,integer,jsonb) to authenticated;

-- ===========================================================================
-- 3. Camiones: base de salida y base de estacionamiento (misma función de 20261119000100 + dos campos)
-- ===========================================================================
create or replace function routero_private.camion_guardar(p_empresa uuid, p_op uuid, p_version integer, p_camion jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb; v_id uuid; v_nuevos jsonb := '{}'; v_nombre text; v_cap bigint; v_chofer uuid; v_base uuid; v_version integer; v_revision bigint; v_resp jsonb;
  v_clave text; v_tipo text;
begin
  perform routero_private.exigir_permiso(p_empresa, 'camiones:editar');
  if p_version is null or p_version < 0 or jsonb_typeof(p_camion) is distinct from 'object'
     or p_camion - array['id','nombre','capacidad','chofer_id','activo','base_salida_id','base_estacionamiento_id'] <> '{}' then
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
    if v_chofer is not null and not routero_private.es_chofer(p_empresa, v_chofer) then
      raise exception 'chofer invalido' using errcode = '22023';
    end if;
    v_nuevos := v_nuevos || jsonb_build_object('chofer_id', v_chofer);   -- null queda como JSON null: "sin chofer"
  end if;
  -- bases: null = la predeterminada de la empresa; si se elige una, debe ser de esta empresa y del tipo que corresponde
  foreach v_clave in array array['base_salida_id','base_estacionamiento_id'] loop
    if p_camion ? v_clave then
      v_tipo := case v_clave when 'base_salida_id' then 'salida' else 'estacionamiento' end;
      v_base := routero_private.v_uuid(p_camion, v_clave, false);
      if v_base is not null and not exists (select 1 from public.bases b where b.empresa_id = p_empresa and b.id = v_base and b.datos -> 'tipos' ? v_tipo) then
        raise exception 'base invalida' using errcode = '22023';
      end if;
      v_nuevos := v_nuevos || jsonb_build_object(v_clave, v_base);
    end if;
  end loop;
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

-- ===========================================================================
-- 4. Lectura por cursor: se envuelve la función vigente (no se copia) y se le suman las bases (y, a un chofer, los
--    camiones de sus rutas). Todo lo demás (permisos, alcance, perfil, empresa, páginas) queda como estaba.
--    Las filas extra son las de revisión en (p_revision, cursor devuelto]: llegan en el orden de revisión con las demás.
-- ===========================================================================
alter function routero_private.cambios_desde(uuid,bigint,integer) rename to cambios_desde_sin_bases;
create function routero_private.cambios_desde(p_empresa uuid, p_revision bigint, p_limite integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r jsonb; v_tope bigint; v_extra jsonb; v_todo jsonb; v_usuario uuid := auth.uid();
  v_bases boolean; v_chofer boolean;
begin
  v_r := routero_private.cambios_desde_sin_bases(p_empresa, p_revision, p_limite);
  if v_r ->> 'estado' is distinct from 'ok' then return v_r; end if;
  v_tope := (v_r ->> 'revision')::bigint;
  v_bases := routero_private.puede_alguno(p_empresa, array['ver:entregas','ruta:editar','ruta:ver_propias','camiones:editar','config:empresa']);
  v_chofer := routero_private.puede(p_empresa, 'ruta:ver_propias')
    and not routero_private.puede_alguno(p_empresa, array['ruta:editar','camiones:editar','config:camiones','venta:crear','ver:inventario']);
  select coalesce(jsonb_agg(x.f order by x.rev, x.ent, x.id), '[]') into v_extra from (
    select 'bases' as ent, b.id, b.revision as rev,
           jsonb_build_object('entidad', 'bases', 'id', b.id, 'revision', b.revision, 'baja', false, 'fila', to_jsonb(b) - 'empresa_id') as f
      from public.bases b
      where v_bases and b.empresa_id = p_empresa and b.revision > p_revision and b.revision <= v_tope
    union all
    select 'camiones', c.id, c.rev,
           jsonb_build_object('entidad', 'camiones', 'id', c.id, 'revision', c.rev, 'baja', false, 'fila', c.fila)
      from (select t.id, greatest(t.revision, max(r.revision)) as rev, to_jsonb(t) - 'empresa_id' as fila
              from public.camiones t join public.rutas r on r.empresa_id = t.empresa_id and r.camion_id = t.id and r.chofer_id = v_usuario
              where v_chofer and t.empresa_id = p_empresa
              group by t.empresa_id, t.id) c
      where c.rev > p_revision and c.rev <= v_tope
  ) x;
  if jsonb_array_length(v_extra) = 0 then return v_r; end if;
  select coalesce(jsonb_agg(q.e order by (q.e ->> 'revision')::bigint, q.e ->> 'entidad', q.e ->> 'id'), '[]') into v_todo
    from (select e from jsonb_array_elements(v_r -> 'cambios') e union all select e from jsonb_array_elements(v_extra) e) q;
  return v_r || jsonb_build_object('cambios', v_todo);
end $$;
revoke all on function routero_private.cambios_desde_sin_bases(uuid,bigint,integer) from public, anon, authenticated;
revoke all on function routero_private.cambios_desde(uuid,bigint,integer) from public, anon;
grant execute on function routero_private.cambios_desde(uuid,bigint,integer) to authenticated;

-- ===========================================================================
-- 5. Eliminar negocio/cuenta (20261121000400): las bases se borran con los demás datos de la empresa.
--    Misma función con una línea más (la FK en cascada de public.bases es solo la red de seguridad).
-- ===========================================================================
create or replace function public.routero_borrado_datos(p_id uuid,p_lease uuid) returns void
language plpgsql security definer set search_path='' as $$
declare b routero_private.borrados%rowtype; e uuid; t text; evento record;
begin
 select * into b from routero_private.borrados where id=p_id and lease=p_lease and lease_hasta>now() for update;
 if not found then raise exception 'lease invalido' using errcode='42501'; end if;
 if b.estado='datos_borrados' then return; end if;
 if b.objetos_compartidos<>'[]'::jsonb then raise exception 'faltan fotos compartidas' using errcode='55000';end if;
 if exists(select 1 from storage.objects o where o.bucket_id='routero-fotos' and split_part(o.name,'/',1)=any(array(select x::text from unnest(b.empresas)x))) then
   raise exception 'faltan fotos por borrar' using errcode='55000'; end if;
 -- La evidencia se separa del uso ordinario y tiene vencimiento obligatorio. No se conservan ventas del negocio eliminado.
 for evento in select * from public.legal_aceptaciones where empresa_id=any(b.empresas) or (b.tipo='cuenta' and usuario_id=b.usuario_id) loop
   if b.evidencia_dias>0 then
     insert into routero_private.evidencia_retenida(id,evento,vence,fundamento)
       values(evento.id,to_jsonb(evento),b.creada_en+make_interval(days=>b.evidencia_dias),b.fundamento) on conflict(id) do nothing;
   end if;
 end loop;
 delete from public.legal_aceptaciones where empresa_id=any(b.empresas) or (b.tipo='cuenta' and usuario_id=b.usuario_id);
 foreach e in array b.empresas loop
   -- Orden de dependencias explícito: si una tabla nueva falta, el FK revierte TODO y permite corregir/reintentar.
   delete from public.paradas where empresa_id=e;
   delete from public.rutas where empresa_id=e;
   delete from routero_private.google_outbox where empresa_id=e;
   delete from public.pagos where empresa_id=e;
   delete from public.lineas_venta where empresa_id=e;
   delete from public.movimientos where empresa_id=e;
   delete from routero_private.costos where empresa_id=e;
   delete from public.ventas where empresa_id=e;
   delete from public.variantes where empresa_id=e;
   delete from public.productos where empresa_id=e;
   delete from public.clientes where empresa_id=e;
   delete from public.bases where empresa_id=e;
   delete from public.camiones where empresa_id=e;
   delete from public.config where empresa_id=e;
   delete from routero_private.invitaciones where empresa_id=e;
   delete from public.membresias where empresa_id=e;
   delete from public.perfiles where empresa_id=e;
   delete from routero_private.integraciones_google where empresa_id=e;
   delete from routero_private.operaciones_aplicadas where empresa_id=e;
   delete from routero_private.auditoria where empresa_id=e;
   delete from routero_private.bajas where empresa_id=e;
   delete from routero_private.contadores where empresa_id=e;
   delete from public.routero_senal where empresa_id=e;
   delete from public.empresas where id=e;
 end loop;
 if b.tipo='cuenta' then
   delete from routero_private.operaciones_aplicadas where usuario_id=b.usuario_id;
   update routero_private.auditoria set usuario_id=null,motivo=null,detalle='{}' where usuario_id=b.usuario_id;
   update public.ventas set datos=datos-array['vendedor','creadaPor','correoVendedor'] where creada_por=b.usuario_id;
   update public.pagos set datos=datos-array['vendedor','usuario','correo'] where usuario_id=b.usuario_id;
   update public.rutas set datos=datos-array['chofer','choferNombre'],chofer_id=null where chofer_id=b.usuario_id;
   delete from routero_private.invitaciones where correo=(select email from auth.users where id=b.usuario_id);
   delete from public.membresias where usuario_id=b.usuario_id;
 end if;
 update routero_private.borrados set estado='datos_borrados' where id=b.id;
end $$;

commit;
