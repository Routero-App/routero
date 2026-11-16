begin;

create function lp_private.record_receipt_payments() returns trigger
language plpgsql set search_path = ''
as $$
begin
  update lp_private.google_outbox job
  set payload = job.payload || jsonb_build_object('pagos', coalesce((
    select jsonb_agg(pago) from jsonb_array_elements(new.data->'pagos') pago
    where coalesce(pago->>'anulado', 'false') <> 'true'
      and exists (
        select 1 from jsonb_array_elements(pago->'aplicaciones') aplicacion
        where aplicacion->>'ventaId' = job.entity_id
      )
  ), '[]'::jsonb))
  where job.kind = 'drive_receipt' and job.revision = new.revision;
  return new;
end;
$$;

-- PostgreSQL executes triggers for the same event in alphabetical order.
create trigger lp_record_receipt_payments after update of data on lp_private.snapshot
  for each row execute function lp_private.record_receipt_payments();
commit;
