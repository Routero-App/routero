-- Per-person preferences (20261203000700_routero_preferencias.sql). Everything inside one transaction that is rolled back.
--   · a person with no row gets {}; saving a key creates the row; saving another key keeps the first; null removes a key
--   · the whole document comes back after every save
--   · invalid key (empty, too long, odd characters), oversized value: 22023
--   · another person never sees or changes someone else's preferences; no session and anon: 42501
--   · nobody reads or writes the table directly; deleting the Auth user deletes the row
begin;
insert into auth.users(id, email, email_confirmed_at) values
  ('a7500000-0000-4000-8000-000000000001', 'prefs1@test.invalid', now()),
  ('a7500000-0000-4000-8000-000000000002', 'prefs2@test.invalid', now());

create function pg_temp.falla(q text, codigo text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if sqlstate = codigo then return; end if;
    raise exception 'preferencias: % failed with % (expected %)', q, sqlstate, codigo;
  end;
  raise exception 'preferencias: % did not fail (expected %)', q, codigo;
end $$;
create function pg_temp.es(que text, obtenido jsonb, esperado jsonb) returns void language plpgsql as $$
begin if obtenido is distinct from esperado then raise exception 'preferencias: % -> % (expected %)', que, obtenido, esperado; end if; end $$;

-- no session
select pg_temp.falla($q$select public.routero_mis_preferencias()$q$, '42501');
select pg_temp.falla($q$select public.routero_guardar_preferencia('idioma', '"es"')$q$, '42501');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a7500000-0000-4000-8000-000000000001', true);
select pg_temp.es('nothing yet', public.routero_mis_preferencias(), '{}'::jsonb);
select pg_temp.es('first key', public.routero_guardar_preferencia('idioma', '"es"'), '{"idioma":"es"}'::jsonb);
select pg_temp.es('second key keeps the first', public.routero_guardar_preferencia('a11y', '{"texto":130,"contraste":true}'),
  '{"idioma":"es","a11y":{"texto":130,"contraste":true}}'::jsonb);
select pg_temp.es('overwrite', public.routero_guardar_preferencia('idioma', '"en"'), '{"idioma":"en","a11y":{"texto":130,"contraste":true}}'::jsonb);
select pg_temp.es('read back', public.routero_mis_preferencias(), '{"idioma":"en","a11y":{"texto":130,"contraste":true}}'::jsonb);
select pg_temp.es('null removes', public.routero_guardar_preferencia('a11y', null), '{"idioma":"en"}'::jsonb);
select pg_temp.es('json null removes too', public.routero_guardar_preferencia('idioma', 'null'), '{}'::jsonb);
select pg_temp.es('listas object', public.routero_guardar_preferencia('listas', '{"pos":{"orden":"nombre"}}'), '{"listas":{"pos":{"orden":"nombre"}}}'::jsonb);

-- validation
select pg_temp.falla($q$select public.routero_guardar_preferencia('', '1')$q$, '22023');
select pg_temp.falla($q$select public.routero_guardar_preferencia(null, '1')$q$, '22023');
select pg_temp.falla($q$select public.routero_guardar_preferencia('con espacio', '1')$q$, '22023');
select pg_temp.falla($q$select public.routero_guardar_preferencia('a.b', '1')$q$, '22023');
select pg_temp.falla($q$select public.routero_guardar_preferencia(repeat('x', 61), '1')$q$, '22023');
select pg_temp.falla($q$select public.routero_guardar_preferencia('grande', to_jsonb(repeat('x', 17000)))$q$, '22023');
select pg_temp.es('unchanged after refusals', public.routero_mis_preferencias(), '{"listas":{"pos":{"orden":"nombre"}}}'::jsonb);

-- another person: isolated
select set_config('request.jwt.claim.sub', 'a7500000-0000-4000-8000-000000000002', true);
select pg_temp.es('other person has nothing', public.routero_mis_preferencias(), '{}'::jsonb);
select pg_temp.es('other person saves her own', public.routero_guardar_preferencia('idioma', '"es"'), '{"idioma":"es"}'::jsonb);
select set_config('request.jwt.claim.sub', 'a7500000-0000-4000-8000-000000000001', true);
select pg_temp.es('first person untouched', public.routero_mis_preferencias(), '{"listas":{"pos":{"orden":"nombre"}}}'::jsonb);

-- the table is closed; the private helper is not callable
select pg_temp.falla($q$select * from routero_private.preferencias$q$, '42501');
select pg_temp.falla($q$insert into routero_private.preferencias(usuario_id, datos) values ('a7500000-0000-4000-8000-000000000001', '{}')$q$, '42501');
select pg_temp.falla($q$select routero_private.preferencias_de('a7500000-0000-4000-8000-000000000002')$q$, '42501');

set local role anon;
select pg_temp.falla($q$select public.routero_mis_preferencias()$q$, '42501');
select pg_temp.falla($q$select public.routero_guardar_preferencia('idioma', '"es"')$q$, '42501');
reset role;

-- deleting the Auth user deletes the row
delete from auth.users where id = 'a7500000-0000-4000-8000-000000000002';
do $$begin
  if exists (select 1 from routero_private.preferencias where usuario_id = 'a7500000-0000-4000-8000-000000000002') then
    raise exception 'preferencias: row survived the Auth user';
  end if;
  if not exists (select 1 from routero_private.preferencias where usuario_id = 'a7500000-0000-4000-8000-000000000001') then
    raise exception 'preferencias: the other row was lost';
  end if;
end $$;
rollback;
