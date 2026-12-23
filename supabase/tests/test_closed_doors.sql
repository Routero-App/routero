-- Closed doors (Dec 23 2026): reads the catalog instead of a list, so a table or function added later is covered without editing this file.
-- The per-feature tests check their own functions; this one catches the piece whose author forgot to.
begin;
create function pg_temp.check_(ok boolean, msg text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception '%', msg; end if; end $$;
create function pg_temp.list(q text) returns text language plpgsql as $$
declare r text; begin execute 'select string_agg(x, '', '' order by x) from (' || q || ') s(x)' into r; return r; end $$;

-- 1. Every table the browser's roles can reach has RLS. routero_private is closed by grants instead (checked in 2).
select pg_temp.check_(l is null, 'tables without RLS: ' || l) from pg_temp.list($q$
  select c.oid::regclass::text from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity $q$) l;

-- 2. The browser's roles never write a table, and only the published legal texts can be read without a session.
select pg_temp.check_(l is null, 'tables the browser can write: ' || l) from pg_temp.list($q$
  select r || ' ' || c.oid::regclass::text from pg_class c, unnest(array['anon', 'authenticated']) r
  where c.relnamespace in ('public'::regnamespace, 'routero_private'::regnamespace) and c.relkind in ('r', 'p', 'v', 'm')
    and has_table_privilege(r, c.oid, 'insert, update, delete, truncate') $q$) l;
select pg_temp.check_(l = 'legal_documentos', 'tables readable without a session: ' || coalesce(l, 'none')) from pg_temp.list($q$
  select c.relname::text from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
    and has_table_privilege('anon', c.oid, 'select') $q$) l;
select pg_temp.check_(l is null, 'private tables the browser can read: ' || l) from pg_temp.list($q$
  select r || ' ' || c.relname from pg_class c, unnest(array['anon', 'authenticated']) r
  where c.relnamespace = 'routero_private'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege(r, c.oid, 'select') $q$) l;

-- 3. Without a session only the deletion policy can be asked for (it is shown before signing in).
select pg_temp.check_(l = 'routero_politica_borrado', 'functions callable without a session: ' || coalesce(l, 'none')) from pg_temp.list($q$
  select distinct p.proname::text from pg_proc p
  where p.pronamespace in ('public'::regnamespace, 'routero_private'::regnamespace) and has_function_privilege('anon', p.oid, 'execute') $q$) l;

-- 4. A security definer function without a fixed search_path can be hijacked by an object with the same name.
select pg_temp.check_(l is null, 'security definer without search_path: ' || l) from pg_temp.list($q$
  select p.oid::regprocedure::text from pg_proc p
  where p.pronamespace in ('public'::regnamespace, 'routero_private'::regnamespace) and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) s where s like 'search\_path=%') $q$) l;

-- 5. The attempt itself: a real owner of company B, signed in, reads every table that has a company and gets no row of company A.
insert into auth.users(id, email, email_confirmed_at) values
  ('ad000000-0000-0000-0000-00000000000a', 'a@doors.test', now()), ('ad000000-0000-0000-0000-00000000000b', 'b@doors.test', now());
create temp table ids(k text primary key, v uuid);
create temp table seen(t text, mine bigint, theirs bigint);
grant all on ids, seen to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-00000000000a', true);
insert into ids select 'A', (public.routero_crear_empresa('Doors A')->>'empresa_id')::uuid;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-00000000000b', true);
insert into ids select 'B', (public.routero_crear_empresa('Doors B')->>'empresa_id')::uuid;
reset role;
do $$
declare e uuid; c uuid; p uuid; v uuid; s uuid; r uuid;
begin
  for e in select i.v from ids i loop
    c := gen_random_uuid(); p := gen_random_uuid(); v := gen_random_uuid(); s := gen_random_uuid(); r := gen_random_uuid();
    insert into public.clientes(empresa_id, id) values (e, c);
    insert into public.productos(empresa_id, id) values (e, p);
    insert into public.variantes(empresa_id, id, producto_id) values (e, v, p);
    perform set_config('request.jwt.claim.sub', (select m.usuario_id::text from public.membresias m where m.empresa_id = e), true);
    perform public.routero_venta_confirmar(e, gen_random_uuid(), jsonb_build_object('id', s, 'cliente_id', c,
      'lineas', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'variante_id', v, 'cantidad', 1, 'precio_centavos', 100)),
      'pago', jsonb_build_object('id', gen_random_uuid(), 'monto_centavos', 50)));
  end loop;
end $$;
select set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-00000000000b', true);
set local role authenticated;
do $$
declare t text; col text;
begin
  for t, col in select c.relname, case when c.relname = 'empresas' then 'id' else 'empresa_id' end from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and (c.relname = 'empresas' or exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'empresa_id')) loop
    execute format('insert into seen select %L, count(*) filter (where %I = (select v from ids where k = ''B'')),
      count(*) filter (where %I is distinct from (select v from ids where k = ''B'')) from public.%I', t, col, col, t);
  end loop;
end $$;
reset role;
select pg_temp.check_(not exists (select 1 from seen where theirs > 0),
  'company B read rows that are not its own in: ' || (select string_agg(t, ', ') from seen where theirs > 0));
-- Zero foreign rows proves nothing if the query could not see any row: B must see its own.
select pg_temp.check_((select count(*) from seen where mine > 0 and t in ('empresas', 'clientes', 'productos', 'variantes', 'ventas', 'lineas_venta', 'pagos', 'membresias')) = 8,
  'company B does not see its own rows: the attempt proves nothing');
rollback;
