begin;

-- Worker uses a server-side PostgreSQL connection. The browser cannot read this queue.
create table lp_private.google_outbox (
  kind text not null check (kind in ('drive_receipt', 'sheet_last_order')),
  entity_id text not null,
  revision integer not null,
  payload jsonb not null,
  completed_at timestamptz,
  drive_file_id text,
  primary key (kind, entity_id)
);

create function lp_private.enqueue_google() returns trigger
language plpgsql set search_path = ''
as $$
begin
  -- Revision 1 is the historical import. Send new receipts after cutover.
  if old.data is null then return new; end if;
  insert into lp_private.google_outbox (kind, entity_id, revision, payload)
  select 'drive_receipt', v->>'id', new.revision,
    jsonb_build_object('venta', v, 'config', new.data->'config')
  from jsonb_array_elements(new.data->'ventas') v
  where v->>'tipo' = 'venta' and v->>'estado' is distinct from 'anulada'
    and not exists (select 1 from jsonb_array_elements(old.data->'ventas') o where o->>'id' = v->>'id')
  on conflict (kind, entity_id) do nothing;

  insert into lp_private.google_outbox (kind, entity_id, revision, payload)
  select 'sheet_last_order', c.id, new.revision, jsonb_build_object(
    'fecha', (select max((v->>'fecha')::timestamptz) from jsonb_array_elements(new.data->'ventas') v
      where v->>'clienteId' = c.id and v->>'tipo' = 'venta' and v->>'estado' is distinct from 'anulada'))
  from (
    select distinct v->>'clienteId' as id
    from (
      select v from jsonb_array_elements(new.data->'ventas') v
      except select o from jsonb_array_elements(old.data->'ventas') o
      union all
      (select o from jsonb_array_elements(old.data->'ventas') o
       except select v from jsonb_array_elements(new.data->'ventas') v)
    ) cambios(v)
    where v->>'tipo' = 'venta' and coalesce(v->>'clienteId', '') not in ('', 'CL-0000')
  ) c
  on conflict (kind, entity_id) do update set
    revision = excluded.revision, payload = excluded.payload, completed_at = null;
  return new;
end;
$$;

create trigger lp_queue_google after update of data on lp_private.snapshot
  for each row execute function lp_private.enqueue_google();
commit;
