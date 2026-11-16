insert into lp_private.devices values ('11111111-1111-4111-8111-111111111111', 'Test');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
do $$
declare
  d jsonb := '{"config":{"numeracion":{}},"clientes":[],"productos":[],"ventas":[],"pagos":[],"movimientos":[]}';
  id1 uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  id2 uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  id3 uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
begin
  assert public.lp_snapshot()->>'revision' = '0';
  assert public.lp_commit(id1,0,d)->>'revision' = '1';
  assert public.lp_commit(id1,0,d)->>'revision' = '1';
  assert public.lp_commit(id2,0,d)->>'status' = 'conflict';
  d := jsonb_set(d, '{ventas}', '[{"id":"VT-1","tipo":"venta","ticket":25370,"clienteId":"CL-1","fecha":"2026-11-13T20:00:00Z"}]');
  assert public.lp_commit(id2,1,d)->>'revision' = '2';
  d := jsonb_set(d, '{ventas,0,estado}', '"anulada"');
  assert public.lp_commit(id3,2,d)->>'revision' = '3';
end $$;
reset role;
do $$
begin
  assert (select count(*) from lp_private.google_outbox where kind='drive_receipt') = 1;
  assert (select payload->'fecha' from lp_private.google_outbox where kind='sheet_last_order') = 'null'::jsonb;
  assert not has_function_privilege('anon', 'public.lp_snapshot()', 'execute');
  assert not has_table_privilege('authenticated', 'lp_private.snapshot', 'select');
end $$;
update lp_private.devices set enabled = false;
set role authenticated;
do $$
begin
  assert (select count(*) from public.lp_sync_signal) = 0;
  begin
    perform public.lp_snapshot();
    raise exception 'Revoked device could read';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
