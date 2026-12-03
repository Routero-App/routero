-- Every foreign key in public and routero_private has an index that starts with its columns (same order), and public.membresias has a
-- primary key on (empresa_id, usuario_id). Migration 20261203000100 (Supabase advisor: unindexed_foreign_keys, no_primary_key).
-- Partial indexes count (the Supabase linter accepts them: membresias.usuario_id, movimientos.venta_id and revierte_id, ofertas_canjeadas.oferta_id).
-- Read-only: it only queries the catalogs. Fails with the list of offenders.
do $$
declare faltan text; n integer;
begin
  select string_agg(c.conrelid::regclass || ' (' || (select string_agg(a.attname, ', ' order by k.ord)
                      from unnest(c.conkey) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum)
                    || ') ' || c.conname, '; ' order by c.conrelid::regclass::text, c.conname)
    into faltan
  from pg_constraint c join pg_namespace s on s.oid = c.connamespace
  where c.contype = 'f' and s.nspname in ('public', 'routero_private')
    and not exists (select 1 from pg_index i
                    where i.indrelid = c.conrelid and i.indisvalid and i.indexprs is null
                      and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey);
  if faltan is not null then raise exception 'foreign keys without a covering index: %', faltan; end if;

  select count(*) into n from pg_constraint c join pg_namespace s on s.oid = c.connamespace
    where c.contype = 'f' and s.nspname in ('public', 'routero_private');
  if n < 30 then raise exception 'expected at least 30 foreign keys in public and routero_private, found % (the check would be vacuous)', n; end if;

  if not exists (select 1 from pg_constraint c
                 where c.conrelid = 'public.membresias'::regclass and c.contype = 'p'
                   and (select array_agg(a.attname::text order by k.ord) from unnest(c.conkey) with ordinality k(attnum, ord)
                        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) = array['empresa_id', 'usuario_id']) then
    raise exception 'public.membresias has no primary key on (empresa_id, usuario_id)';
  end if;
  raise notice 'ok: % foreign keys, all with a covering index; membresias primary key present', n;
end $$;
