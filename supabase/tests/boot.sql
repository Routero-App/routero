create role anon; create role authenticated;
create schema auth;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz default now());
alter table auth.users add column raw_user_meta_data jsonb default '{}';
alter table auth.users add column created_at timestamptz default now();  -- real Supabase column (herramientas/trial-summary.sql reads it)
alter table auth.users add column encrypted_password text;  -- real Supabase column (migration 20261227000100 erases it on confirmation)
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true),''), (nullif(current_setting('request.jwt.claims', true),'')::jsonb->>'sub'))::uuid $$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
grant usage on schema public to authenticated, anon;
create publication supabase_realtime;

-- Doubles of the Supabase extensions pg_net and Vault (the real ones come with Supabase), ONLY on throwaway PostgreSQL.
-- net.http_post has the real signature; here it records the call instead of sending it. vault.decrypted_secrets holds fake test values.
-- pg_cron is NOT simulated: migrations that schedule jobs detect the missing "cron" schema (see 20261205000400).
create schema net;
create table net.llamadas_prueba (id bigserial primary key, url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds integer default 5000) returns bigint
  language sql as $$ insert into net.llamadas_prueba(url, body, headers) values (url, body, headers) returning id $$;
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
insert into vault.decrypted_secrets values
  ('routero_borrado_worker', 'secreto-de-prueba-no-real'),
  ('routero_borrado_url', 'https://proyecto-de-prueba.supabase.co/functions/v1/eliminar-cuenta');
