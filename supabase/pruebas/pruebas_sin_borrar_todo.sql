-- "Borrar todo" is retired (migration 20261220000100_routero_sin_borrar_todo.sql, AGENTS.md rule 10).
-- Read-only for the catalog and the profiles; the validator check runs in a sub-block that is rolled back.
do $$
begin
  if exists (select 1 from routero_private.permisos_catalogo where clave = 'config:borrar') then
    raise exception 'permission config:borrar is still in the catalog';
  end if;
  if exists (select 1 from public.perfiles where 'config:borrar' = any (permisos)) then
    raise exception 'a profile still has config:borrar';
  end if;
  if exists (select 1 from unnest(array['dueno','despacho','vendedor','chofer']) k
             where routero_private.plantilla(k)::text like '%config:borrar%') then
    raise exception 'a profile template still mentions config:borrar';
  end if;
  -- the backup and the practice data stay
  if (select count(*) from routero_private.permisos_catalogo where clave in ('config:respaldo', 'config:demo')) <> 2 then
    raise exception 'config:respaldo or config:demo is missing from the catalog';
  end if;
end
$$;

-- the profile validator refuses the retired permission (22023) and still accepts the backup permission
do $$
declare
  e uuid := 'e0000000-0000-0000-0000-0000000b0aa1'; u uuid := 'a1000000-0000-0000-0000-0000000b0aa1'; ok boolean;
begin
  begin
    insert into auth.users(id, email) values (u, 'sinborrar@x.com');
    insert into public.empresas(id, nombre) values (e, 'Sin borrar');
    insert into public.membresias(empresa_id, usuario_id, rol) values (e, u, 'dueno');
    perform set_config('request.jwt.claim.sub', u::text, true);

    ok := false;
    begin
      perform routero_private.perfil_guardar_sin_tope(e, jsonb_build_object('nombre', 'X', 'permisos', jsonb_build_array('ver:inicio', 'config:borrar')));
    exception when sqlstate '22023' then ok := true; end;
    if not ok then raise exception 'perfil_guardar accepted config:borrar'; end if;

    if routero_private.perfil_guardar_sin_tope(e, jsonb_build_object('nombre', 'Z', 'permisos', jsonb_build_array('ver:inicio', 'config:respaldo'))) ->> 'estado' <> 'aplicada' then
      raise exception 'perfil_guardar refused config:respaldo';
    end if;

    raise exception using errcode = 'P0001', message = 'rollback-sentinel';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'rollback-sentinel' then raise; end if;
  end;
end
$$;
