-- Va después de 20261120000300 (plantillas), que envolvió el validador: aquí se amplía el validador interno (_sin_plantilla) y el envoltorio de la plantilla queda igual.
-- Personalización: la vista del chofer (Entregas → Modo chofer) entra al modelo, en vistas.ruta:
--   { modo: 'lista' | 'zona', campos: { direccion, telefono, saldo, productos, notas: boolean } }
-- Solo reemplaza el validador (create or replace; la migración 20261120000100 ya aplicada no se toca). Sigue siendo estricto:
-- claves conocidas, tipos y valores permitidos; todo lo demás se rechaza con 22023.
begin;

create or replace function routero_private.validar_personalizacion_sin_plantilla(p jsonb) returns void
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
    if jsonb_typeof(v) <> 'object' or v - array['pos','inicio','ruta'] <> '{}' then raise exception 'personalizacion invalida: vistas' using errcode = '22023'; end if;
    if v ? 'pos' then
      w := v->'pos';
      if jsonb_typeof(w) <> 'object' or w - array['vista','orden','foto','existencias','precio','sku'] <> '{}' then raise exception 'personalizacion invalida: vista del punto de venta' using errcode = '22023'; end if;
      if w ? 'vista' and coalesce(w->>'vista', '') <> all (array['lista','cuadricula','categorias']) then raise exception 'personalizacion invalida: vista' using errcode = '22023'; end if;
      if w ? 'orden' and coalesce(w->>'orden', '') <> all (c_ord) then raise exception 'personalizacion invalida: orden' using errcode = '22023'; end if;
      for k2 in select unnest(array['foto','existencias','precio','sku']) loop
        if w ? k2 and jsonb_typeof(w->k2) <> 'boolean' then raise exception 'personalizacion invalida: %', k2 using errcode = '22023'; end if;
      end loop;
    end if;
    if v ? 'ruta' then
      w := v->'ruta';
      if jsonb_typeof(w) <> 'object' or w - array['modo','campos'] <> '{}' then raise exception 'personalizacion invalida: vista de la ruta' using errcode = '22023'; end if;
      if w ? 'modo' and coalesce(w->>'modo', '') <> all (array['lista','zona']) then raise exception 'personalizacion invalida: modo de la ruta' using errcode = '22023'; end if;
      if w ? 'campos' then
        e := w->'campos';
        if jsonb_typeof(e) <> 'object' then raise exception 'personalizacion invalida: campos de la ruta' using errcode = '22023'; end if;
        for k2 in select jsonb_object_keys(e) loop
          if not k2 = any (array['direccion','telefono','saldo','productos','notas']) or jsonb_typeof(e->k2) <> 'boolean' then raise exception 'personalizacion invalida: campo de la ruta %', left(k2, 40) using errcode = '22023'; end if;
        end loop;
      end if;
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

revoke all on function routero_private.validar_personalizacion_sin_plantilla(jsonb) from public, anon;
commit;
