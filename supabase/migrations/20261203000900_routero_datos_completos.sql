-- Every attribute of clientes, productos and config travels to Supabase (contract: docs/SYNC_CAMPOS_2026-12-03.md).
-- Until now the server accepted only a handful of keys (clientes: nombre, direccion, telefono, activo, chofer_preferido;
-- productos: nombre, activo, foto, foto_url, categoria; config: zona_horaria, moneda, asignacion_chofer, cargos_max_pct) and the
-- rest lived in the device's IndexedDB. Since the online-only web app keeps nothing on the device, those attributes were lost
-- on reload. This migration replaces the validation chain validar_cambios → _sin_campos → _sin_piloto → _sin_especiales →
-- _sin_fotos with ONE function (rule 10: no layers kept around) that accepts exactly the contract's keys with type and size
-- checks. routero_private.aplicar keeps merging `datos || p_cambios` (shallow), so nested groups are always sent whole.
begin;

drop function if exists routero_private.validar_cambios_sin_campos(uuid, text, jsonb);
drop function if exists routero_private.validar_cambios_sin_piloto(uuid, text, jsonb);
drop function if exists routero_private.validar_cambios_sin_especiales(uuid, text, jsonb);
drop function if exists routero_private.validar_cambios_sin_fotos(uuid, text, jsonb);

-- A string field: null/absent passes; otherwise a string of at most p_max characters with no control characters.
create or replace function routero_private.v_cadena(p jsonb, p_clave text, p_max integer) returns void
language plpgsql immutable set search_path to '' as $$
declare v text := routero_private.v_texto(p, p_clave, p_max);
begin
  if v is not null and v ~ '[\x01-\x1f\x7f]' then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
end $$;

-- A boolean field: null/absent passes.
create or replace function routero_private.v_booleano(p jsonb, p_clave text) returns void
language plpgsql immutable set search_path to '' as $$
begin
  if p ? p_clave and jsonb_typeof(p -> p_clave) not in ('boolean', 'null') then
    raise exception 'campo invalido: %', p_clave using errcode = '22023';
  end if;
end $$;

-- A number field (decimals allowed) within [p_min, p_max]: null/absent passes.
create or replace function routero_private.v_decimal(p jsonb, p_clave text, p_min numeric, p_max numeric) returns void
language plpgsql immutable set search_path to '' as $$
declare v jsonb := p -> p_clave;
begin
  if v is null or jsonb_typeof(v) = 'null' then return; end if;
  if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between p_min and p_max then
    raise exception 'campo invalido: %', p_clave using errcode = '22023';
  end if;
end $$;

-- An array of distinct strings (each at most p_max characters, no control characters), at most p_items items: null/absent passes.
create or replace function routero_private.v_lista_textos(p jsonb, p_clave text, p_max integer, p_items integer) returns void
language plpgsql immutable set search_path to '' as $$
declare v jsonb := p -> p_clave; e jsonb; n integer := 0;
begin
  if v is null or jsonb_typeof(v) = 'null' then return; end if;
  if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > p_items then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
  for e in select * from jsonb_array_elements(v) loop
    if jsonb_typeof(e) <> 'string' or length(e #>> '{}') > p_max or (e #>> '{}') ~ '[\x01-\x1f\x7f]' then
      raise exception 'campo invalido: %', p_clave using errcode = '22023';
    end if;
  end loop;
  select count(distinct x) into n from jsonb_array_elements_text(v) x;
  if n <> jsonb_array_length(v) then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
end $$;

-- An array of distinct day numbers (integers 1–7), at most 7 items: null/absent passes.
create or replace function routero_private.v_dias(v jsonb, p_clave text) returns void
language plpgsql immutable set search_path to '' as $$
declare e jsonb; n integer;
begin
  if v is null or jsonb_typeof(v) = 'null' then return; end if;
  if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 7 then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
  for e in select * from jsonb_array_elements(v) loop
    if jsonb_typeof(e) <> 'number' or (e #>> '{}') !~ '^[1-7]$' then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
  end loop;
  select count(distinct x) into n from jsonb_array_elements_text(v) x;
  if n <> jsonb_array_length(v) then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
end $$;

-- Only the listed keys may appear in an object.
create or replace function routero_private.v_solo_claves(p jsonb, p_permitidas text[], p_contexto text) returns void
language plpgsql immutable set search_path to '' as $$
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'campo invalido: %', p_contexto using errcode = '22023'; end if;
  if p - p_permitidas <> '{}'::jsonb then raise exception 'campos no permitidos' using errcode = '22023'; end if;
end $$;

create or replace function routero_private.validar_cambios(p_empresa uuid, p_entidad text, p_cambios jsonb) returns void
language plpgsql security definer set search_path to '' as $$
declare v jsonb; k text; x jsonb; v_ch uuid; v_t text; g jsonb;
begin
  if jsonb_typeof(p_cambios) is distinct from 'object' then raise exception 'operacion invalida' using errcode = '22023'; end if;

  /* ---------- custom fields (clientes and productos): datos.campos ---------- */
  if p_entidad in ('clientes','productos') and p_cambios ? 'campos' then
    v := p_cambios->'campos';
    if jsonb_typeof(v) is distinct from 'object' then raise exception 'campo invalido: campos' using errcode = '22023'; end if;
    if (select count(*) from jsonb_object_keys(v)) > 60 then raise exception 'campo invalido: demasiados campos' using errcode = '22023'; end if;
    for k, x in select * from jsonb_each(v) loop
      if k !~ '^f[a-z0-9]{3,15}$' then raise exception 'campo invalido: id de campo' using errcode = '22023'; end if;
      if jsonb_typeof(x) = 'string' then
        if length(x #>> '{}') > 200 or (x #>> '{}') ~ '[\x01-\x1f\x7f]' then raise exception 'campo invalido: valor de texto' using errcode = '22023'; end if;
      elsif jsonb_typeof(x) = 'number' then
        if abs((x #>> '{}')::numeric) >= 1000000000000 then raise exception 'campo invalido: valor numerico' using errcode = '22023'; end if;
      elsif jsonb_typeof(x) <> 'boolean' then
        raise exception 'campo invalido: valor de campo' using errcode = '22023';
      end if;
    end loop;
  end if;

  if p_entidad = 'clientes' then
    perform routero_private.v_solo_claves(p_cambios, array['nombre','direccion','telefono','telefono_2','email','contacto','cargo_contacto',
      'forma_contacto','hora_llamar','ciudad','estado','cp','zona','tipo','estado_cliente','vendedor','dias_fijos','frecuencia','forma_pago',
      'hora_recibir','aviso_chofer','notas','activo','chofer_preferido','precios_especiales','campos'], 'clientes');
    perform routero_private.v_cadena(p_cambios, 'nombre', 200);
    perform routero_private.v_cadena(p_cambios, 'direccion', 300);
    perform routero_private.v_cadena(p_cambios, 'telefono', 40);
    perform routero_private.v_cadena(p_cambios, 'telefono_2', 40);
    perform routero_private.v_cadena(p_cambios, 'email', 254);
    perform routero_private.v_cadena(p_cambios, 'contacto', 120);
    perform routero_private.v_cadena(p_cambios, 'cargo_contacto', 120);
    perform routero_private.v_cadena(p_cambios, 'forma_contacto', 30);
    perform routero_private.v_cadena(p_cambios, 'hora_llamar', 80);
    perform routero_private.v_cadena(p_cambios, 'ciudad', 120);
    perform routero_private.v_cadena(p_cambios, 'estado', 40);
    perform routero_private.v_cadena(p_cambios, 'cp', 20);
    perform routero_private.v_cadena(p_cambios, 'zona', 120);
    perform routero_private.v_cadena(p_cambios, 'tipo', 120);
    v_t := routero_private.v_texto(p_cambios, 'estado_cliente', 20);
    if v_t is not null and v_t not in ('Activo','Nuevo','En Pausa','Inactivo') then raise exception 'campo invalido: estado_cliente' using errcode = '22023'; end if;
    perform routero_private.v_cadena(p_cambios, 'vendedor', 120);
    perform routero_private.v_dias(p_cambios -> 'dias_fijos', 'dias_fijos');
    perform routero_private.v_cadena(p_cambios, 'frecuencia', 40);
    perform routero_private.v_cadena(p_cambios, 'forma_pago', 40);
    perform routero_private.v_cadena(p_cambios, 'hora_recibir', 80);
    perform routero_private.v_cadena(p_cambios, 'aviso_chofer', 300);
    perform routero_private.v_cadena(p_cambios, 'notas', 2000);
    perform routero_private.v_booleano(p_cambios, 'activo');
    if p_cambios ? 'chofer_preferido' then
      v_ch := routero_private.v_uuid(p_cambios, 'chofer_preferido', false);
      if v_ch is not null and not routero_private.es_chofer(p_empresa, v_ch) then raise exception 'chofer invalido' using errcode = '22023'; end if;
    end if;
    if p_cambios ? 'precios_especiales' then
      perform routero_private.exigir_permiso(p_empresa, 'catalogo:editar');
      v := p_cambios->'precios_especiales';
      if jsonb_typeof(v) is distinct from 'object' then raise exception 'precios especiales invalidos' using errcode = '22023'; end if;
      if (select count(*) from jsonb_object_keys(v)) > 2000 then raise exception 'demasiados precios especiales' using errcode = '22023'; end if;
      for k, x in select * from jsonb_each(v) loop
        if k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or jsonb_typeof(x) is distinct from 'number' or (x #>> '{}') !~ '^[0-9]{1,11}$' then
          raise exception 'precio especial invalido' using errcode = '22023';
        end if;
        if (x #>> '{}')::numeric not between 1 and 10000000000 or not exists (select 1 from public.variantes y where y.empresa_id = p_empresa and y.id = k::uuid) then
          raise exception 'precio especial invalido' using errcode = '22023';
        end if;
      end loop;
    end if;

  elsif p_entidad = 'productos' then
    perform routero_private.v_solo_claves(p_cambios, array['nombre','activo','foto_url','foto','categoria','notas','aplica_soda_tax','campos'], 'productos');
    perform routero_private.v_cadena(p_cambios, 'nombre', 200);
    perform routero_private.v_booleano(p_cambios, 'activo');
    perform routero_private.v_cadena(p_cambios, 'foto_url', 2000);
    perform routero_private.v_cadena(p_cambios, 'foto', 300);          -- the storage trigger (validar_foto_fila) checks the "storage:" path
    if p_cambios ? 'categoria' then
      v_t := routero_private.v_texto(p_cambios, 'categoria', 120);
      if v_t is null then raise exception 'campo invalido: categoria' using errcode = '22023'; end if;
    end if;
    perform routero_private.v_cadena(p_cambios, 'notas', 500);
    perform routero_private.v_booleano(p_cambios, 'aplica_soda_tax');

  elsif p_entidad = 'config' then
    perform routero_private.v_solo_claves(p_cambios, array['zona_horaria','moneda','asignacion_chofer','cargos_max_pct','empresa','recibo','impuestos',
      'controlar_inventario','vendedores','zonas','dias_por_zona','dias_reparto','margen_por_caja_centavos','pedido_minimo_cajas','tipos_cliente','categorias'], 'config');
    if length(p_cambios::text) > 65536 then raise exception 'campo invalido: configuracion demasiado grande' using errcode = '22023'; end if;
    v_t := routero_private.v_texto(p_cambios, 'zona_horaria', 60);
    if p_cambios ? 'zona_horaria' and (v_t is null or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_t)) then
      raise exception 'campo invalido: zona_horaria' using errcode = '22023';
    end if;
    perform routero_private.v_texto(p_cambios, 'moneda', 8);
    v_t := routero_private.v_texto(p_cambios, 'asignacion_chofer', 30);
    if p_cambios ? 'asignacion_chofer' and not (coalesce(v_t, '') = any (array['ruta_diaria','fijo_por_cliente'])) then raise exception 'campo invalido: asignacion_chofer' using errcode = '22023'; end if;
    if p_cambios ? 'cargos_max_pct' then perform routero_private.v_entero(p_cambios, 'cargos_max_pct', 0, 1000); end if;
    if p_cambios ? 'empresa' then
      g := p_cambios -> 'empresa';
      perform routero_private.v_solo_claves(g, array['aviso_legal','linea_soda','pie_1','pie_2','telefono','email'], 'empresa');
      perform routero_private.v_cadena(g, 'aviso_legal', 1000); perform routero_private.v_cadena(g, 'linea_soda', 120);
      perform routero_private.v_cadena(g, 'pie_1', 300); perform routero_private.v_cadena(g, 'pie_2', 300);
      perform routero_private.v_cadena(g, 'telefono', 40); perform routero_private.v_cadena(g, 'email', 254);
    end if;
    if p_cambios ? 'recibo' then        -- receipt printing defaults of the company (method and paper are each person's preference)
      g := p_cambios -> 'recibo';
      perform routero_private.v_solo_claves(g, array['copias','corte','mostrar_firma','columnas','puntos'], 'recibo');
      if g ? 'copias' then perform routero_private.v_entero(g, 'copias', 1, 5); end if;
      perform routero_private.v_cadena(g, 'corte', 20); perform routero_private.v_booleano(g, 'mostrar_firma');
      if g ? 'columnas' then
        perform routero_private.v_solo_claves(g -> 'columnas', array['3','4'], 'recibo.columnas');
        if g -> 'columnas' ? '3' then perform routero_private.v_entero(g -> 'columnas', '3', 20, 80); end if;
        if g -> 'columnas' ? '4' then perform routero_private.v_entero(g -> 'columnas', '4', 20, 100); end if;
      end if;
      if g ? 'puntos' then
        perform routero_private.v_solo_claves(g -> 'puntos', array['3','4'], 'recibo.puntos');
        if g -> 'puntos' ? '3' then perform routero_private.v_entero(g -> 'puntos', '3', 120, 832); end if;
        if g -> 'puntos' ? '4' then perform routero_private.v_entero(g -> 'puntos', '4', 120, 832); end if;
      end if;
    end if;
    if p_cambios ? 'impuestos' then
      g := p_cambios -> 'impuestos';
      perform routero_private.v_solo_claves(g, array['iva_pct','iva_activo','soda_centavos_oz','soda_activo','soda_nombre'], 'impuestos');
      perform routero_private.v_decimal(g, 'iva_pct', 0, 30); perform routero_private.v_booleano(g, 'iva_activo');
      perform routero_private.v_decimal(g, 'soda_centavos_oz', 0, 10); perform routero_private.v_booleano(g, 'soda_activo');
      perform routero_private.v_cadena(g, 'soda_nombre', 60);
    end if;
    perform routero_private.v_booleano(p_cambios, 'controlar_inventario');
    perform routero_private.v_lista_textos(p_cambios, 'vendedores', 120, 200);
    perform routero_private.v_lista_textos(p_cambios, 'zonas', 120, 200);
    if p_cambios ? 'dias_por_zona' then
      g := p_cambios -> 'dias_por_zona';
      if jsonb_typeof(g) is distinct from 'object' or (select count(*) from jsonb_object_keys(g)) > 200 then raise exception 'campo invalido: dias_por_zona' using errcode = '22023'; end if;
      for k, x in select * from jsonb_each(g) loop
        if length(k) > 120 or k ~ '[\x01-\x1f\x7f]' then raise exception 'campo invalido: dias_por_zona' using errcode = '22023'; end if;
        perform routero_private.v_dias(x, 'dias_por_zona');
      end loop;
    end if;
    perform routero_private.v_dias(p_cambios -> 'dias_reparto', 'dias_reparto');
    if p_cambios ? 'margen_por_caja_centavos' then perform routero_private.v_entero(p_cambios, 'margen_por_caja_centavos', 0, 100000000); end if;
    if p_cambios ? 'pedido_minimo_cajas' then perform routero_private.v_entero(p_cambios, 'pedido_minimo_cajas', 0, 100000); end if;
    perform routero_private.v_lista_textos(p_cambios, 'tipos_cliente', 120, 200);
    perform routero_private.v_lista_textos(p_cambios, 'categorias', 120, 500);

  else
    raise exception 'sin permiso' using errcode = '42501';
  end if;
end $$;

-- Every company has its config row from the moment it is created: the client takes the row's version as the base of every
-- settings change (no more "insert if missing" guesses that collided with an existing row). Existing companies get theirs here.
create or replace function routero_private.crear_empresa_sin_prueba(p_nombre text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_usuario uuid := auth.uid(); v_nombre text := btrim(coalesce(p_nombre,'')); v_id uuid; v_perfil uuid;
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  if v_nombre = '' or length(v_nombre) > 120 then raise exception 'nombre invalido' using errcode = '22023'; end if;
  if (select count(*) from public.empresas e where e.creador_id = v_usuario) >= 5 then
    raise exception 'demasiadas empresas' using errcode = '22023';
  end if;
  insert into public.empresas(nombre, marca, creador_id) values (v_nombre, jsonb_build_object('nombre', v_nombre), v_usuario) returning id into v_id;
  insert into public.config(empresa_id, id, datos) values (v_id, v_id, '{}'::jsonb);
  select p.id into v_perfil from public.perfiles p where p.empresa_id = v_id and p.plantilla = 'dueno';
  insert into public.membresias(empresa_id, usuario_id, rol, perfil_id, activa) values (v_id, v_usuario, 'dueno', v_perfil, true);
  return jsonb_build_object('empresa_id', v_id, 'rol', 'dueno', 'perfil_id', v_perfil);
end $$;

insert into public.config(empresa_id, id, datos)
  select e.id, e.id, '{}'::jsonb from public.empresas e
  where not exists (select 1 from public.config c where c.empresa_id = e.id and c.id = e.id);

revoke all on function
  routero_private.validar_cambios(uuid,text,jsonb),
  routero_private.v_cadena(jsonb,text,integer),
  routero_private.v_booleano(jsonb,text),
  routero_private.v_decimal(jsonb,text,numeric,numeric),
  routero_private.v_lista_textos(jsonb,text,integer,integer),
  routero_private.v_dias(jsonb,text),
  routero_private.v_solo_claves(jsonb,text[],text)
  from public, anon, authenticated, service_role;

commit;
