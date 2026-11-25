-- Distribution offer: a business that paid at ANY price counts as a previous paying customer, even after it is deleted.
-- Gap closed here: 20261125000300 only wrote offer redemptions to routero_private.ofertas_canjeadas, so a business that paid the
-- normal price (Stripe invoice.paid) or got a manual payment from the operator (routero_operador_pago) and was then deleted could be
-- recreated by the same person and look like a new customer again. Terms section 5: "one redemption per business, even if an
-- account is deleted or recreated".
-- Mechanism: an AFTER INSERT trigger on routero_private.suscripcion_pagos (the one table both paths write to, amount >= 1) stores the
-- business creator's account hash and normalized-e-mail hash in ofertas_canjeadas for every offer limited to new customers
-- (solo_clientes_nuevos). Same hash functions and format as oferta_elegible / canjear_oferta, one-way hashes only. A backfill covers
-- payments recorded before this migration.
-- Readers / writers of ofertas_canjeadas checked:
--  * oferta_elegible: only tests existence of a row by oferta + hash, so these rows block the offer exactly as a redemption does. No change.
--  * canjear_oferta (checkout.session.completed): inserts with ON CONFLICT DO NOTHING. If invoice.paid arrives BEFORE the checkout event
--    the "paid before" row already holds the hash and the redemption insert would be skipped, so the new origen column would stay
--    'pago_previo' for a real redemption. It now promotes the rows of that business to 'canje'. Eligibility is unaffected either way.
--  * No operator view or counter reads the table; the only counters are in the tests (adapted: they count origen = 'canje').
-- New column origen ('canje' | 'pago_previo'), default 'canje' so every existing row and writer keeps its meaning; only this trigger
-- and the backfill write 'pago_previo'. This keeps "how many times the offer was redeemed" separate from "who paid before".
-- The trigger de-duplicates (monthly invoices do not add rows) and skips null hashes (creator unknown, no e-mail, no salt).
begin;

alter table routero_private.ofertas_canjeadas
 add column origen text not null default 'canje' check (origen in ('canje', 'pago_previo'));

create function routero_private.registrar_pago_previo(p_empresa uuid) returns void
language sql security definer set search_path = '' as $$
 insert into routero_private.ofertas_canjeadas(oferta_id, empresa_id, usuario_huella, correo_huella, origen)
 select o.id, p_empresa, h.u, h.c, 'pago_previo'
 from routero_private.ofertas o
 cross join lateral (
  select routero_private.huella('usuario', e.creador_id::text) u,
   routero_private.huella('correo', routero_private.correo_normalizado(a.email)) c
  from public.empresas e left join auth.users a on a.id = e.creador_id
  where e.id = p_empresa and e.creador_id is not null) h
 where o.solo_clientes_nuevos and (h.u is not null or h.c is not null)
  and not exists (select 1 from routero_private.ofertas_canjeadas k
   where k.oferta_id = o.id and k.usuario_huella is not distinct from h.u and k.correo_huella is not distinct from h.c)
 on conflict do nothing
$$;
revoke all on function routero_private.registrar_pago_previo(uuid) from public, anon, authenticated;

create function routero_private.trg_pago_previo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.monto_centavos >= 1 then perform routero_private.registrar_pago_previo(new.empresa_id); end if;
 return null;
end $$;
revoke all on function routero_private.trg_pago_previo() from public, anon, authenticated;
create trigger pago_previo after insert on routero_private.suscripcion_pagos
 for each row execute function routero_private.trg_pago_previo();

-- Backfill: payments recorded before this migration.
select routero_private.registrar_pago_previo(x.empresa_id)
from (select distinct empresa_id from routero_private.suscripcion_pagos where monto_centavos >= 1) x;

-- A redemption promotes the "paid before" rows of the same business (event order is not guaranteed).
create or replace function routero_private.canjear_oferta(p_oferta text, p_empresa uuid, p_usuario uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
 if not exists (select 1 from routero_private.ofertas where id = p_oferta) then return; end if;
 foreach u in array array[(select creador_id from public.empresas where id = p_empresa), p_usuario] loop
  if u is not null then
   insert into routero_private.ofertas_canjeadas(oferta_id, empresa_id, usuario_huella, correo_huella)
   values (p_oferta, p_empresa, routero_private.huella('usuario', u::text),
    routero_private.huella('correo', routero_private.correo_normalizado((select a.email from auth.users a where a.id = u))))
   on conflict do nothing;
  end if;
 end loop;
 update routero_private.ofertas_canjeadas set origen = 'canje' where oferta_id = p_oferta and empresa_id = p_empresa and origen = 'pago_previo';
end $$;
revoke all on function routero_private.canjear_oferta(text, uuid, uuid) from public, anon, authenticated;

commit;
