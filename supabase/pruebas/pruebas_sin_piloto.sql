-- The La Popular single-company pilot is gone (migration 20261203000300_routero_sin_piloto.sql, AGENTS.md rule 10).
-- Read-only: it only queries the catalogs. Fails with an exception naming what is left over.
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
end
$$;
