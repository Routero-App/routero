begin;
insert into lp_private.devices values ('11111111-1111-4111-8111-111111111111', 'Drive fixture')
on conflict (user_id) do update set enabled = true;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
update lp_private.snapshot set revision = revision + 1,
data = jsonb_set(
  jsonb_set(data, '{ventas}', data->'ventas' || '[{"id":"VT-drive","tipo":"venta","ticket":420001,"clienteId":"CL-1","fecha":"2026-11-14T02:00:00Z","total":1000}]'),
  '{pagos}', data->'pagos' || '[{"id":"PG-drive","metodo":"Efectivo","aplicaciones":[{"ventaId":"VT-drive","monto":400}]}]'
);
do $$
begin
  assert (select payload->'pagos'->0->>'id' from lp_private.google_outbox
    where kind='drive_receipt' and entity_id='VT-drive') = 'PG-drive';
end $$;
rollback;
