create role anon; create role authenticated;
create schema auth;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz default now());
alter table auth.users add column raw_user_meta_data jsonb default '{}';
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true),''), (nullif(current_setting('request.jwt.claims', true),'')::jsonb->>'sub'))::uuid $$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
grant usage on schema public to authenticated, anon;
create publication supabase_realtime;

