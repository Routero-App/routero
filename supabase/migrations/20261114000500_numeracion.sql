begin;

-- Numeración compartida: cada iPad reserva bloques de tickets y recibos en el servidor.
-- Así dos iPads nunca emiten el mismo número, aunque trabajen sin conexión.
create table lp_private.counters (
  tipo text primary key check (tipo in ('ticket', 'recibo')),
  siguiente integer not null check (siguiente > 0)
);

create table lp_private.reservas (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  tipo text not null,
  desde integer not null,
  hasta integer not null,
  creado timestamptz not null default now()
);

create function public.lp_reservar(p_tipo text, p_cantidad integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  datos jsonb;
  minimo integer;
  inicio integer;
begin
  if not public.lp_device_enabled() then
    raise exception 'Dispositivo sin autorización' using errcode = '42501';
  end if;
  if p_tipo not in ('ticket', 'recibo') or p_cantidad is null or p_cantidad < 1 or p_cantidad > 500 then
    raise exception 'Reserva inválida' using errcode = '22023';
  end if;

  select data into datos from lp_private.snapshot for update;
  if p_tipo = 'ticket' then
    minimo := greatest(
      coalesce((datos->'config'->'numeracion'->>'proximoTicket')::integer, 1),
      coalesce((select max((v->>'ticket')::integer) from jsonb_array_elements(datos->'ventas') v
        where jsonb_typeof(v->'ticket') = 'number'), 0) + 1);
  else
    minimo := greatest(
      coalesce((datos->'config'->'numeracion'->>'proximoRecibo')::integer, 1),
      coalesce((select max(nullif(regexp_replace(p->>'recibo', '\D', '', 'g'), '')::integer)
        from jsonb_array_elements(datos->'pagos') p), 0) + 1);
  end if;

  insert into lp_private.counters (tipo, siguiente) values (p_tipo, minimo)
    on conflict (tipo) do nothing;
  update lp_private.counters set siguiente = greatest(siguiente, minimo) + p_cantidad
    where tipo = p_tipo
    returning siguiente - p_cantidad into inicio;

  insert into lp_private.reservas (user_id, tipo, desde, hasta)
    values (auth.uid(), p_tipo, inicio, inicio + p_cantidad - 1);
  return jsonb_build_object('desde', inicio, 'hasta', inicio + p_cantidad - 1);
end;
$$;

revoke all on function public.lp_reservar(text, integer) from public, anon, authenticated;
grant execute on function public.lp_reservar(text, integer) to authenticated;
commit;
