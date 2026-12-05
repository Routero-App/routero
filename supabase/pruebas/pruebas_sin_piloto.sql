-- The La Popular single-company pilot is gone (migration 20261203000300_routero_sin_piloto.sql, AGENTS.md rule 10).
-- Read-only for the data it leaves behind (the aplicar check below runs in a sub-block that is rolled back). Fails with an exception naming what is left over.
-- The last block checks the multi-company sync objects still exist, so this test cannot pass on an empty database.
do $$
declare resto text;
begin
  if exists (select 1 from pg_namespace where nspname = 'lp_private') then
    raise exception 'schema lp_private still exists';
  end if;

  select string_agg(p.oid::regprocedure::text, ', ') into resto
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'lp\_%';
  if resto is not null then raise exception 'pilot functions left in public: %', resto; end if;

  if to_regclass('public.lp_sync_signal') is not null then
    raise exception 'table public.lp_sync_signal still exists';
  end if;
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename like 'lp\_%') then
    raise exception 'a pilot table is still in the supabase_realtime publication';
  end if;

  -- the real sync path is still there
  if to_regclass('public.routero_senal') is null then raise exception 'public.routero_senal is missing'; end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'routero_sync_compacto') then
    raise exception 'public.routero_sync_compacto is missing';
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'routero_senal') then
    raise exception 'routero_senal is not in the supabase_realtime publication';
  end if;

  -- "Hoja de pedidos" belonged to the pilot: its permission is gone from the catalog, the templates and every profile
  if exists (select 1 from routero_private.permisos_catalogo where clave = 'ver:pedidos-hoja') then
    raise exception 'permission ver:pedidos-hoja is still in the catalog';
  end if;
  if exists (select 1 from public.perfiles where 'ver:pedidos-hoja' = any (permisos) or pantalla_inicial = 'pedidos-hoja') then
    raise exception 'a profile still has ver:pedidos-hoja or the pedidos-hoja start screen';
  end if;
  if exists (select 1 from unnest(array['dueno','despacho','vendedor','chofer']) k
             where routero_private.plantilla(k)::text like '%pedidos-hoja%') then
    raise exception 'a profile template still mentions pedidos-hoja';
  end if;
end
$$;

-- the profile validator refuses the permission and the start screen, and aplicar refuses a pedidoHojaId key (22023)
do $$
declare
  e uuid := 'e0000000-0000-0000-0000-00000000fa11'; u uuid := 'a1000000-0000-0000-0000-00000000fa11';
  x jsonb; perm uuid; ok boolean;
begin
  begin
    insert into auth.users(id, email) values (u, 'sinhoja@x.com');
    insert into public.empresas(id, nombre) values (e, 'Sin hoja');
    insert into public.membresias(empresa_id, usuario_id, rol) values (e, u, 'dueno');
    perform set_config('request.jwt.claim.sub', u::text, true);

    ok := false;
    begin
      perform routero_private.perfil_guardar_sin_tope(e, jsonb_build_object('nombre', 'X', 'permisos', jsonb_build_array('ver:inicio', 'ver:pedidos-hoja')));
    exception when sqlstate '22023' then ok := true; end;
    if not ok then raise exception 'perfil_guardar accepted ver:pedidos-hoja'; end if;

    ok := false;
    begin
      perform routero_private.perfil_guardar_sin_tope(e, jsonb_build_object('nombre', 'Y', 'permisos', jsonb_build_array('ver:inicio'), 'pantalla_inicial', 'pedidos-hoja'));
    exception when sqlstate '22023' then ok := true; end;
    if not ok then raise exception 'perfil_guardar accepted the pedidos-hoja start screen'; end if;

    ok := false;
    begin
      perform routero_private.aplicar(e, gen_random_uuid(), 'clientes', gen_random_uuid(), 0,
        jsonb_build_object('nombre', 'C', 'pedidoHojaId', 'PH-1'));
    exception when sqlstate '22023' then ok := true; end;
    if not ok then raise exception 'aplicar accepted pedidoHojaId'; end if;

    raise exception using errcode = 'P0001', message = 'rollback-sentinel';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'rollback-sentinel' then raise; end if;
  end;
end
$$;
