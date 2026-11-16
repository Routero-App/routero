begin;

create schema if not exists lp_private;
revoke all on schema lp_private from public, anon, authenticated;

create table lp_private.devices (
  user_id uuid primary key references auth.users(id) on delete cascade,
  label text not null,
  enabled boolean not null default true
);

create table lp_private.snapshot (
  singleton boolean primary key default true check (singleton),
  revision integer not null default 0,
  data jsonb
);
insert into lp_private.snapshot default values;

create table lp_private.applied (
  operation_id uuid primary key,
  user_id uuid not null,
  revision integer not null
);

-- Realtime only carries the revision. The business data stays behind the RPC.
create table public.lp_sync_signal (
  singleton boolean primary key default true check (singleton),
  revision integer not null default 0
);
insert into public.lp_sync_signal default values;
alter table public.lp_sync_signal enable row level security;
revoke all on public.lp_sync_signal from public, anon, authenticated;
grant select on public.lp_sync_signal to authenticated;

create function public.lp_device_enabled() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from lp_private.devices
    where user_id = auth.uid() and enabled);
$$;
revoke all on function public.lp_device_enabled() from public, anon, authenticated;
grant execute on function public.lp_device_enabled() to authenticated;
create policy lp_signal_read on public.lp_sync_signal for select to authenticated
  using ((select public.lp_device_enabled()));
alter publication supabase_realtime add table public.lp_sync_signal;

create function public.lp_snapshot() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
  if not public.lp_device_enabled() then
    raise exception 'Dispositivo sin autorización' using errcode = '42501';
  end if;
  select jsonb_build_object('revision', revision, 'data', data)
    into result from lp_private.snapshot;
  return result;
end;
$$;

create function public.lp_commit(p_id uuid, p_base integer, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  current_revision integer;
  applied_revision integer;
  collection text;
begin
  if not public.lp_device_enabled() then
    raise exception 'Dispositivo sin autorización' using errcode = '42501';
  end if;
  if p_id is null or p_base is null or p_base < 0
    or jsonb_typeof(p_data) is distinct from 'object'
    or jsonb_typeof(p_data->'config') is distinct from 'object'
    or jsonb_typeof(p_data->'config'->'numeracion') is distinct from 'object'
    or pg_column_size(p_data) > 8000000 then
    raise exception 'Respaldo inválido o demasiado grande' using errcode = '22023';
  end if;
  foreach collection in array array['clientes','productos','ventas','pagos','movimientos'] loop
    if jsonb_typeof(p_data->collection) is distinct from 'array' then
      raise exception 'Colección inválida' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(p_data->collection) item
      where jsonb_typeof(item->'id') is distinct from 'string'
         or item->>'id' = '' or item->'demo' = 'true'::jsonb)
      or exists (select 1 from jsonb_array_elements(p_data->collection) item
        group by item->>'id' having count(*) > 1) then
      raise exception 'IDs vacíos o repetidos, o datos DEMO' using errcode = '22023';
    end if;
  end loop;
  if exists (
    select 1 from jsonb_array_elements(p_data->'ventas') item
    where item->>'ticket' is not null
    group by item->>'ticket' having count(*) > 1
  ) or exists (
    select 1 from jsonb_array_elements(p_data->'pagos') item
    group by item->>'recibo' having count(*) > 1
  ) then
    raise exception 'Numeración repetida' using errcode = '22023';
  end if;

  select revision into current_revision from lp_private.snapshot for update;
  select revision into applied_revision from lp_private.applied
    where operation_id = p_id and user_id = auth.uid();
  if found then
    return jsonb_build_object('status', 'applied', 'revision', applied_revision);
  end if;
  if current_revision <> p_base then
    return jsonb_build_object('status', 'conflict', 'revision', current_revision);
  end if;
  current_revision := current_revision + 1;
  update lp_private.snapshot set revision = current_revision, data = p_data;
  insert into lp_private.applied values (p_id, auth.uid(), current_revision);
  update public.lp_sync_signal set revision = current_revision;
  return jsonb_build_object('status', 'applied', 'revision', current_revision);
end;
$$;

revoke all on function public.lp_snapshot(), public.lp_commit(uuid, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.lp_snapshot(), public.lp_commit(uuid, integer, jsonb)
  to authenticated;
commit;
