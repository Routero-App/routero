begin;

create table lp_private.sheet_orders (
  id text primary key,
  client_id text not null check (client_id <> 'CL-0000'),
  order_date date not null,
  boxes integer check (boxes > 0),
  sale_id text
);

create function public.lp_sheet_orders() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
  if not public.lp_device_enabled() then
    raise exception 'Dispositivo sin autorización' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'clienteId', client_id,
    'fecha', order_date, 'cajas', boxes) order by order_date, id), '[]'::jsonb)
    into result from lp_private.sheet_orders where sale_id is null;
  return result;
end;
$$;
revoke all on function public.lp_sheet_orders() from public, anon, authenticated;
grant execute on function public.lp_sheet_orders() to authenticated;

create function lp_private.link_sheet_order() returns trigger
language plpgsql set search_path = ''
as $$
declare
  sale jsonb;
begin
  for sale in
    select v from jsonb_array_elements(new.data->'ventas') v
    where v ? 'pedidoHojaId' and v->>'tipo' = 'venta'
      and v->>'estado' is distinct from 'anulada'
  loop
    update lp_private.sheet_orders set sale_id = sale->>'id'
    where id = sale->>'pedidoHojaId' and client_id = sale->>'clienteId'
      and (sale_id is null or sale_id = sale->>'id');
    if not found then
      raise exception 'El pedido de la hoja no corresponde a esta venta o ya tiene un ticket'
        using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;

create trigger lp_link_sheet_order after update of data on lp_private.snapshot
  for each row execute function lp_private.link_sheet_order();

commit;
