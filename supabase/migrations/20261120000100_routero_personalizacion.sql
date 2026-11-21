-- Personalización por empresa (Fase A): vocabulario, módulos, vistas, recibo y aspecto.
-- Es UN objeto versionado (empresas.personalizacion) que ven todos los dispositivos de la empresa; el cliente lo guarda en
-- config.personalizacion (js/05-personalizar.js). Sigue el mismo camino que la marca de la empresa (empresas.marca), pero con su
-- propia función de escritura: solo quien tiene el permiso config:empresa la puede llamar, y el objeto se valida entero (claves
-- conocidas, tipos, valores permitidos y tamaño) para que un cliente modificado no guarde basura ni HTML.
-- Solo aditiva: no edita migraciones anteriores. Redefine routero_mis_membresias() (ahora trae la personalización).
begin;

alter table public.empresas
  add column personalizacion jsonb not null default '{}' check (jsonb_typeof(personalizacion) = 'object' and length(personalizacion::text) <= 20000),
  add column personalizacion_version integer not null default 0;

-- Valida el objeto completo; lanza 22023 con el motivo si algo no corresponde.
create function routero_private.validar_personalizacion(p jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  k text; k2 text; v jsonb; w jsonb; e jsonb;
  c_voc text[] := array['cliente','vehiculo','unidad','pedido','chofer','vendedor','producto','ruta'];
  c_mod text[] := array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar','sheets'];
  c_rec text[] := array['vendedor','zona','entrega','telefonoCliente','telefonoEmpresa','notas','desglosePagos','firma'];
  c_tar text[] := array['ventasHoy','cajasHoy','cartera','stockBajo','entregasHoy','entregasManana','ultimosTickets','deudores','productosBajos'];
  c_ord text[] := array['categoria','az','za','precioAsc','precioDesc','vendidos','existencias','recientes'];
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'personalizacion invalida: no es un objeto' using errcode = '22023'; end if;
  if length(p::text) > 20000 then raise exception 'personalizacion invalida: demasiado grande' using errcode = '22023'; end if;
  if p - array['v','vocabulario','modulos','vistas','recibo','aspecto'] <> '{}' then raise exception 'personalizacion invalida: clave desconocida' using errcode = '22023'; end if;
  if p ? 'v' and (jsonb_typeof(p->'v') <> 'number' or (p->>'v') !~ '^[1-9][0-9]?$') then raise exception 'personalizacion invalida: version' using errcode = '22023'; end if;

  if p ? 'vocabulario' then
    v := p->'vocabulario';
    if jsonb_typeof(v) <> 'object' then raise exception 'personalizacion invalida: vocabulario' using errcode = '22023'; end if;
    for k in select jsonb_object_keys(v) loop
      if not k = any (c_voc) then raise exception 'personalizacion invalida: concepto %', left(k, 40) using errcode = '22023'; end if;
      e := v->k;
      if jsonb_typeof(e) <> 'object' or e - array['s','p','g'] <> '{}' then raise exception 'personalizacion invalida: concepto %', k using errcode = '22023'; end if;
      if e ? 's' and (jsonb_typeof(e->'s') <> 'string' or length(e->>'s') not between 1 and 30 or (e->>'s') ~ '[\x01-\x1f\x7f<>]') then raise exception 'personalizacion invalida: singular de %', k using errcode = '22023'; end if;
      if e ? 'p' and (jsonb_typeof(e->'p') <> 'string' or length(e->>'p') not between 1 and 30 or (e->>'p') ~ '[\x01-\x1f\x7f<>]') then raise exception 'personalizacion invalida: plural de %', k using errcode = '22023'; end if;
      if e ? 'g' and coalesce(e->>'g', '') <> all (array['m','f']) then raise exception 'personalizacion invalida: genero de %', k using errcode = '22023'; end if;
    end loop;
  end if;

  if p ? 'modulos' then
    v := p->'modulos';
    if jsonb_typeof(v) <> 'object' then raise exception 'personalizacion invalida: modulos' using errcode = '22023'; end if;
    for k in select jsonb_object_keys(v) loop
      if not k = any (c_mod) or jsonb_typeof(v->k) <> 'boolean' then raise exception 'personalizacion invalida: modulo %', left(k, 40) using errcode = '22023'; end if;
    end loop;
  end if;

  if p ? 'vistas' then
    v := p->'vistas';
    if jsonb_typeof(v) <> 'object' or v - array['pos','inicio'] <> '{}' then raise exception 'personalizacion invalida: vistas' using errcode = '22023'; end if;
    if v ? 'pos' then
      w := v->'pos';
      if jsonb_typeof(w) <> 'object' or w - array['vista','orden','foto','existencias','precio','sku'] <> '{}' then raise exception 'personalizacion invalida: vista del punto de venta' using errcode = '22023'; end if;
      if w ? 'vista' and coalesce(w->>'vista', '') <> all (array['lista','cuadricula','categorias']) then raise exception 'personalizacion invalida: vista' using errcode = '22023'; end if;
      if w ? 'orden' and coalesce(w->>'orden', '') <> all (c_ord) then raise exception 'personalizacion invalida: orden' using errcode = '22023'; end if;
      for k2 in select unnest(array['foto','existencias','precio','sku']) loop
        if w ? k2 and jsonb_typeof(w->k2) <> 'boolean' then raise exception 'personalizacion invalida: %', k2 using errcode = '22023'; end if;
      end loop;
    end if;
    if v ? 'inicio' then
      w := v->'inicio';
      if jsonb_typeof(w) <> 'array' or jsonb_array_length(w) > 20 then raise exception 'personalizacion invalida: tarjetas del inicio' using errcode = '22023'; end if;
      for e in select value from jsonb_array_elements(w) loop
        if jsonb_typeof(e) <> 'string' or not (e #>> '{}') = any (c_tar) then raise exception 'personalizacion invalida: tarjeta del inicio' using errcode = '22023'; end if;
      end loop;
    end if;
  end if;

  if p ? 'recibo' then
    v := p->'recibo';
    if jsonb_typeof(v) <> 'object' then raise exception 'personalizacion invalida: recibo' using errcode = '22023'; end if;
    for k in select jsonb_object_keys(v) loop
      if not k = any (c_rec) or jsonb_typeof(v->k) <> 'boolean' then raise exception 'personalizacion invalida: campo del recibo %', left(k, 40) using errcode = '22023'; end if;
    end loop;
  end if;

  if p ? 'aspecto' then
    v := p->'aspecto';
    if jsonb_typeof(v) <> 'object' or v - array['tema','fuente'] <> '{}' then raise exception 'personalizacion invalida: aspecto' using errcode = '22023'; end if;
    if v ? 'tema' and coalesce(v->>'tema', '') <> all (array['claro','oscuro','auto']) then raise exception 'personalizacion invalida: tema' using errcode = '22023'; end if;
    if v ? 'fuente' and coalesce(v->>'fuente', '') <> all (array['estandar','grande','clasica']) then raise exception 'personalizacion invalida: tipografia' using errcode = '22023'; end if;
  end if;
end $$;

-- Guardar: solo config:empresa. La versión sube en cada guardado (el cliente la usa para saber si lo que tiene es lo último).
create function routero_private.guardar_personalizacion(p_empresa uuid, p_personalizacion jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_version integer;
begin
  perform routero_private.exigir_permiso(p_empresa, 'config:empresa');
  perform routero_private.validar_personalizacion(p_personalizacion);
  update public.empresas set personalizacion = p_personalizacion, personalizacion_version = personalizacion_version + 1
    where id = p_empresa returning personalizacion_version into v_version;
  return jsonb_build_object('estado', 'aplicada', 'version', v_version);
end $$;

revoke all on function routero_private.validar_personalizacion(jsonb), routero_private.guardar_personalizacion(uuid,jsonb) from public, anon;
grant execute on function routero_private.guardar_personalizacion(uuid,jsonb) to authenticated;

create function public.routero_guardar_personalizacion(p_empresa uuid, p_personalizacion jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select routero_private.guardar_personalizacion(p_empresa, p_personalizacion) $$;
-- Leer: cualquier miembro activo (la política empresa_propia ya solo deja ver la empresa propia). Devuelve null si no es miembro.
create function public.routero_personalizacion(p_empresa uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('version', e.personalizacion_version, 'datos', e.personalizacion) from public.empresas e where e.id = p_empresa
$$;
revoke all on function public.routero_guardar_personalizacion(uuid,jsonb), public.routero_personalizacion(uuid) from public, anon;
grant execute on function public.routero_guardar_personalizacion(uuid,jsonb), public.routero_personalizacion(uuid) to authenticated;

-- Mis membresías: igual que antes, más la personalización de cada empresa
create or replace function public.routero_mis_membresias() returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('empresa_id', e.id, 'empresa', e.nombre, 'rol', coalesce(m.rol, 'personalizado'), 'marca', e.marca,
    'personalizacion', e.personalizacion, 'personalizacion_version', e.personalizacion_version,
    'perfil', jsonb_build_object('id', p.id, 'nombre', p.nombre, 'color', p.color, 'permisos', to_jsonb(p.permisos), 'alcance_ventas', p.alcance_ventas,
                                 'pantalla_inicial', p.pantalla_inicial, 'version', p.version)) order by e.nombre), '[]'::jsonb)
  from public.membresias m join public.empresas e on e.id = m.empresa_id
  join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
  where m.usuario_id = (select auth.uid()) and m.activa
$$;
commit;
