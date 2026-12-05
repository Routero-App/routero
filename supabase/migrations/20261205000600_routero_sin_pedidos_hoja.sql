-- Routero: the "Hoja de pedidos" screen belonged to the La Popular pilot (removed in 20261203000300_routero_sin_piloto).
-- Nothing sends or reads it any more, so its permission 'ver:pedidos-hoja' and the 'pedidos-hoja' start screen are deleted
-- completely (AGENTS.md rule 10): from every profile, from the catalog, from the profile templates and from the profile validator.
-- (routero_private.aplicar has no pedidoHojaId branch any more: the pilot link was a lp_private trigger dropped in sin_piloto.)
-- plantilla() and perfil_guardar_sin_tope() are the 20261125000500 definitions with only that permission / screen removed.

update public.perfiles set permisos = array_remove(permisos, 'ver:pedidos-hoja') where 'ver:pedidos-hoja' = any (permisos);
update public.perfiles set pantalla_inicial = 'inicio' where pantalla_inicial = 'pedidos-hoja';
delete from routero_private.permisos_catalogo where clave = 'ver:pedidos-hoja';

CREATE OR REPLACE FUNCTION routero_private.plantilla(p_clave text) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO '' AS $$
  select case p_clave
    -- PLANTILLA dueno
    when 'dueno' then jsonb_build_object('nombre', 'Dueño', 'color', '#1f6f5c', 'alcance_ventas', 'todas', 'pantalla_inicial', 'inicio',
      'permisos', (select to_jsonb(array_agg(c.clave order by c.orden)) from routero_private.permisos_catalogo c where c.clave <> 'ruta:ver_propias'))
    -- PLANTILLA despacho
    when 'despacho' then jsonb_build_object('nombre', 'Despacho', 'color', '#2b5f9e', 'alcance_ventas', 'todas', 'pantalla_inicial', 'inicio',
      'permisos', to_jsonb(array['ver:inicio','ver:pos','ver:ventas','ver:clientes','ver:catalogo','ver:inventario','ver:entregas','ver:pagos','ver:config','clientes:editar','venta:crear','cobro:registrar','ruta:editar','inventario:registrar','camiones:editar','config:empresa','config:impresora','config:impuestos','config:inventario','config:vendedores','config:zonas','config:camiones','config:precio','config:acerca','config:importar']::text[]))
    -- PLANTILLA vendedor
    when 'vendedor' then jsonb_build_object('nombre', 'Vendedor', 'color', '#b5651d', 'alcance_ventas', 'propias_dia', 'pantalla_inicial', 'inicio',
      'permisos', to_jsonb(array['ver:inicio','ver:pos','ver:ventas','ver:clientes','ver:catalogo','clientes:editar','venta:crear','venta:cambiar_precio','cobro:registrar']::text[]))
    -- PLANTILLA chofer
    when 'chofer' then jsonb_build_object('nombre', 'Chofer', 'color', '#6b4c9a', 'alcance_ventas', 'propias_dia', 'pantalla_inicial', 'entregas/chofer',
      'permisos', to_jsonb(array['ver:entregas','ver:pagos','ruta:ver_propias','cobro:registrar']::text[]))
  end
$$;

CREATE OR REPLACE FUNCTION routero_private.perfil_guardar_sin_tope(p_empresa uuid, p_perfil jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare
  v_id uuid; v_ver bigint; v_nombre text; v_color text; v_alc text; v_pant text; v_perms text[]; v_x jsonb; v_nuevo boolean; v_version integer; v_revision bigint;
begin
  perform routero_private.exigir_permiso(p_empresa, 'perfiles:editar');
  if jsonb_typeof(p_perfil) is distinct from 'object' or p_perfil - array['id','version','nombre','color','permisos','alcance_ventas','pantalla_inicial'] <> '{}' then
    raise exception 'perfil invalido' using errcode = '22023';
  end if;
  v_id := routero_private.v_uuid(p_perfil, 'id', false);
  v_nuevo := v_id is null or not exists (select 1 from public.perfiles p where p.empresa_id = p_empresa and p.id = v_id);
  v_nombre := btrim(coalesce(routero_private.v_texto(p_perfil, 'nombre', 40), ''));
  if v_nombre = '' then raise exception 'campo invalido: nombre' using errcode = '22023'; end if;
  v_color := coalesce(routero_private.v_texto(p_perfil, 'color', 7), '#4b5563');
  if v_color !~ '^#[0-9a-fA-F]{6}$' then raise exception 'campo invalido: color' using errcode = '22023'; end if;
  v_alc := coalesce(routero_private.v_texto(p_perfil, 'alcance_ventas', 20), 'propias_dia');
  if v_alc not in ('propias_dia','propias','todas') then raise exception 'campo invalido: alcance_ventas' using errcode = '22023'; end if;
  if jsonb_typeof(p_perfil -> 'permisos') is distinct from 'array' then raise exception 'campo invalido: permisos' using errcode = '22023'; end if;
  v_perms := '{}';
  for v_x in select * from jsonb_array_elements(p_perfil -> 'permisos') loop
    if jsonb_typeof(v_x) <> 'string' or not exists (select 1 from routero_private.permisos_catalogo c where c.clave = v_x #>> '{}') then
      raise exception 'permiso desconocido' using errcode = '22023';
    end if;
    if not ((v_x #>> '{}') = any (v_perms)) then v_perms := v_perms || (v_x #>> '{}'); end if;
  end loop;
  v_pant := coalesce(routero_private.v_texto(p_perfil, 'pantalla_inicial', 40), 'inicio');
  if v_pant not in ('inicio','pos','ventas','clientes','catalogo','inventario','entregas','entregas/chofer','pagos','config')
     or not (('ver:' || split_part(v_pant, '/', 1)) = any (v_perms)) then
    raise exception 'campo invalido: pantalla_inicial' using errcode = '22023';
  end if;
  perform routero_private.bloquear_senal(p_empresa);
  begin
    if v_nuevo then
      insert into public.perfiles(empresa_id, id, nombre, color, permisos, alcance_ventas, pantalla_inicial)
        values (p_empresa, coalesce(v_id, gen_random_uuid()), v_nombre, v_color, v_perms, v_alc, v_pant) returning id, version into v_id, v_version;
    else
      v_ver := routero_private.v_entero(p_perfil, 'version', 1, 1000000000);
      update public.perfiles set nombre = v_nombre, color = v_color, permisos = v_perms, alcance_ventas = v_alc, pantalla_inicial = v_pant, version = version + 1
        where empresa_id = p_empresa and id = v_id and version = v_ver returning version into v_version;
      if v_version is null then return jsonb_build_object('estado', 'conflicto'); end if;
    end if;
  exception when unique_violation then raise exception 'ya hay un perfil con ese nombre' using errcode = '22023';
  end;
  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  return jsonb_build_object('estado', 'aplicada', 'perfil_id', v_id, 'version', v_version, 'revision', v_revision);
end $_$;
