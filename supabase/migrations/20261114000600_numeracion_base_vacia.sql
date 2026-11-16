begin;

-- No reservar números mientras la base compartida esté vacía (evita bloques que empiecen en 1).
create or replace function public.lp_reservar(p_tipo text, p_cantidad integer) returns jsonb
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
  if datos is null then
    raise exception 'La base compartida está vacía. Publique primero los datos del iPad principal.' using errcode = '55000';
  end if;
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

commit;
