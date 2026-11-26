-- Run after supabase/pruebas/sync.sql on the same disposable database.
reset role;
update lp_private.devices set enabled = true;
insert into lp_private.sheet_orders values ('fake-order', 'CL-1', '2026-11-13', 5, null);
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
do $$
declare
  s jsonb := public.lp_snapshot();
  d jsonb := s->'data';
  r integer := (s->>'revision')::integer;
  sale jsonb := '{"id":"VT-sheet","tipo":"venta","ticket":25371,"clienteId":"CL-1","fecha":"2026-11-13T20:00:00Z","pedidoHojaId":"fake-order"}';
begin
  assert public.lp_sheet_orders()->0->>'id' = 'fake-order';
  d := jsonb_set(d, '{ventas}', (d->'ventas') || sale);
  assert public.lp_commit('00000000-0000-4000-8000-000000000041', r, d)->>'status' = 'applied';
  assert public.lp_sheet_orders() = '[]'::jsonb;
  sale := jsonb_set(jsonb_set(sale, '{id}', '"VT-copy"'), '{ticket}', '25372');
  begin
    perform public.lp_commit('00000000-0000-4000-8000-000000000042', r + 1, jsonb_set(d, '{ventas}', (d->'ventas') || sale));
    raise exception 'Second ticket for one sheet order';
  exception when invalid_parameter_value then null;
  end;
  assert (public.lp_snapshot()->>'revision')::integer = r + 1;
end $$;
reset role;

