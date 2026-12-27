# Compact first sync (Notion task #11)

Code: `js/04-entity-sync.js` (section "Compact first sync and older history"), server: `supabase/migrations/20261126000100_routero_sync_compacto.sql`
(`routero_sync_compacto`), rewritten to cost the server a third by `20261226000200_routero_primera_lectura_mas_barata.sql` (same rows;
numbers in `supabase/tests/load/RESULTS.md`, phase 6) and changed by `20261227160000_routero_primera_lectura_sin_movimientos.sql`
(the stock movements stay out of it, phase 7). Tests: `supabase/tests/test_compact_sync.sql`, `tests/test_compact_sync.js`,
`tests/test_compact_sync_pg.js` (large history, prints the sizes), `tests/e2e_compact_sync.mts` (browser, simulated Supabase).

## Problem

A new device (or one whose local data was erased) used to read `routero_cambios_desde` from revision 0: the company's whole history,
page by page. In the load test a company with 2,709 sales needed 49 pages, ~12.7 MB and ~4.3 s of server time, and it grows forever.

## What the first sync sends

`routero_sync_compacto(p_empresa, 'inicial', ...)` sends the current state, in pages of up to 2,000 rows (the server's maximum; 1,000 until Dec 23 2026), with the same row shape as
`routero_cambios_desde` (so the same appliers are used):

- config, every customer, the catalog (costs only with `costos:ver`), trucks, bases;
- the **recent sales**, each one in the same page as **all** its lines and payments. A sale is recent when it was created on/after the
  cut-off day, still owes money (`estado = 'activa'` and `pagado < total`, whatever its age), was voided on/after the cut-off, had a
  payment taken or voided on/after the cut-off, is on a stop that is still pending or changed after the snapshot revision, is on a route
  dated on/after the cut-off, or itself changed after the snapshot revision;
- the routes and stops that matter now (dated on/after the cut-off, with a pending stop, or with a stop of a recent sale);
- **one stock total per variant**: the sum of every movement up to the snapshot, and whether stock was ever loaded, with the part from
  before the cut-off apart. The app stores it as one movement of type `saldo` ("Opening balance"). The movements themselves do not
  travel (next section).

Visibility is exactly the one of `routero_cambios_desde` (membership, profile permissions, sales scope `propias_dia` / `propias` /
`todas`, the driver's routes, costs). The window only removes rows. The SQL tests prove, for owner, dispatch, seller, two drivers and two
custom profiles (scope `propias`; deliveries + stock only), that with an unlimited window the rows are identical to the old path, that
the 90-day first sync is a subset of it, that first sync + history equals it, and that mode `ventas` returns exactly the old path's sales,
lines and payments. `test_compact_sync_pg.js` checks the same at the device level (compact + all the history = full read) for owner,
driver, seller and dispatch. Reading is not gated by the subscription plan, exactly like `routero_cambios_desde` (a read-only company can still
see and export its data); a test proves both paths return the same for a suspended plan.

## Recent stock movements: only when a screen lists them

The movements since the cut-off were more than a third of the rows of a large company, and only two places use them one by one:
Inventory → Movements and the backup. `LP.syncEntidad.loadMovements(onAdvance)` brings them when one of the two is opened
(`movementsPending()` says if they are missing): mode `movimientos`, **newest first**, so the first page already fills the first screens
of the list while the rest arrives. While they are on their way the screen says how many have come and hides the opening balances, which
still stand for them. If one page fails, the notice has a Retry button and it resumes at that page.

Nothing else changes: the stock, "out of stock" / "never loaded" and "can this product be deleted?" come from the totals
(`recientes`, `anteriores`, `unidades_anteriores` of each row). When the list is complete `settleBalances` leaves in each opening
balance only what came before the cut-off, or removes it when there was nothing. "Load older history" brings the recent ones first.

A movement is **already in the total** when its revision is `<= tope`. One exception: deleting a person's account clears `usuario_id` in
their movements, which gives those rows a new revision; they are recognised because they have no person and were created before the
snapshot (`momento`, the time of the first page).

## The "recent" window: 90 days (`DIAS_RECIENTES` in `04-entity-sync.js`)

Product choice, conservative: every preset period of Reports (today, this week, this month, last month: at most 62 days back) and every
open balance stay complete without loading anything. What is NOT on the device after the first sync: fully paid, not voided sales older
than 90 days (and their lines and payments), routes older than 90 days with every stop done, and the individual stock movements older
than 90 days (their total is in the opening balance).

What a user can notice, and how it is signalled (`LP.syncEntidad.avisoHistorial(desde)`, a yellow notice with a **Load older history**
button, keys `sy.hist.*`):

- Reports: only when the chosen period starts before the cut-off (presets never do);
- Sales list, Payments history, Inventory → Movements: while history is missing, unless the date filter starts on/after the cut-off;
- Customer detail (its sales and payments lists), Deliveries for a day before the cut-off, Settings → Backup (a backup or CSV made on this
  device would miss the older history);
- Inventory → Movements shows one "Opening balance" row per variant dated on the cut-off day;
- Customer detail hides "Delete customer" while older history is missing (the customer may have old sales; "Mark inactive" stays).

Everything else is computed from complete data: customer balances and the receivables report (open sales always come with all their
payments), stock (opening balance + newer movements = the server's total), special prices and the catalog, deliveries of the coming days,
the owner's Panel (server figures, unchanged). Ticket and receipt numbers are still assigned by the server; the first sync also sends the
highest ticket/receipt among the sales the person can see, so provisional numbers of offline sales stay in the same range as before.

## Hand-over to the incremental sync

The first page fixes `tope` (the company's `routero_senal.revision` at that moment) and `corte` (company's today − 90 days); the client
sends both back on every page. When the last page is applied the cursor becomes `tope` and the normal `routero_cambios_desde(tope)`
continues. Anything that changed after `tope` (new rows, updates, tombstones) arrives that way; rows sent by both are applied twice
idempotently. The stock total only counts movements with `revision <= tope`, so a movement written later is counted once. The page
state lives in memory with its rows (`cola().compacto[empresa|usuario]`): an interrupted first sync resumes from the same page of the
same snapshot while the tab is open; the incremental read does not start before the hand-over. Nothing is kept on the device (online-only
app, Dec 3 2026): every opening of the company starts a new first sync, and `LP.syncEntidad.abrir()` rejects — the login screen stays —
until that first read has completed.

The pages are separate calls, so the "snapshot" is not one database snapshot; it does not need to be. Every write takes its revisions
from `routero_senal` (a block per operation) with a row lock held until commit, so when the first call reads `tope` every row with a revision `<= tope` is
already committed, and every later write gets a revision `> tope` and comes again through `routero_cambios_desde(tope)`, in its current
state. A row that changes between two pages is "recent" (its revision is `> tope`), so a sale never misses its lines and payments, and
a route never misses a stop. Tombstones up to `tope` are not needed (those rows are already gone from the tables); tombstones after it
arrive through the incremental read.

Which tombstones a role receives (`routero_cambios_desde`, same rule for `routero_filas`): those of catalogue-wide entities (`config`,
`clientes`, `productos`, `variantes`, `camiones`, `movimientos`) go to every role that sees those rows (a seller learns that a product was
deleted), the route and sale tombstones keep the driver scoping. `routero_private.bajas.padre_id` holds the parent of a deleted variant
(its product) or stop (its route), so re-reading a root through `routero_filas` also returns the tombstones of its children.

A device uses the compact path only if it never received a server row for that company and person. A device that already has server
rows and goes back to revision 0 (profile change, invalid cursor) keeps the full read; older movements already counted in an opening
balance (`revision <= tope`) only join the movement list (`cubiertoPorSaldo`), so stock is never doubled. A full
read from 0 that completes also completes the history (the opening balance rows leave the list).

## An old sale that changes after the first sync (mode `ventas`)

While older history is not on the device, `routero_cambios_desde` can bring back an OLD sale the first sync left out because it changed:
a void, or the anonymization of a deleted account (`datos - vendedor…` on every sale of that person). Only the changed rows travel (the
sale and, for a void, its payments), not the unchanged lines and payments, so the device would show that paid sale as owing its whole
total. Before applying an incremental page the client looks for sales in it that were created before the cut-off and are not on the
device, and asks `routero_sync_compacto(p_empresa, 'ventas', p_ventas => ids)` (at most 200 per call, paged) for them with all their lines
and payments (current state, same visibility); they are applied with the page, gap-filling only. A network error stops the cycle before
anything is applied (the cursor does not move; retried next time). Any other error stops the cycle the same way. Sales created after the cut-off are not asked for: their rows come with them. Rows whose sale is not
on the device wait as before (`huerfanas`); a later copy of the same row now replaces the earlier one, so a payment voided later is not
resurrected as valid when the sale finally arrives.

## Older history

`LP.syncEntidad.cargarHistorial()` (the notice's button) pages `routero_sync_compacto(..., 'historial', tope, corte, ...)`: older sales
with their lines and payments, older routes and stops, older movements. It only fills gaps: a row the device already has is never
replaced by the history copy (anything newer came through `routero_cambios_desde`), and an older movement covered by the opening balance
does not change stock. A history page never runs at the same time as a sync cycle (a tombstone read by the cycle cannot be undone by an
older copy). It resumes where it stopped. When it ends the notice disappears and the device has exactly what a full read would give.
History is loaded **only on demand**; nothing downloads it in the background.

## Deploy order and errors

The migration is applied before the client that needs it is published (there is no second path for a server without the function). Any
error on a compact call (network, timeout, a server error, an unusable answer) ends the cycle: nothing is applied from that call, the
pages already received stay in memory with their rows, and the next trigger (Realtime signal, reconnect, a user action) resumes at the
saved page of the SAME snapshot, or asks page 1 again if none arrived. The only restart from revision 0 is a profile change in the
middle of the first sync. `window.ROUTERO_SIN_COMPACTO = true` forces the full read (tests).

Apply `20261126000100_routero_sync_compacto.sql` before publishing the client. The migration assumes no
earlier draft of it was applied (it creates its functions with `create function`); if one was, drop that draft's functions first.

## Known limitation of the full read (not changed here)

A full read from revision 0 (the fallback, and every device before this change) applies rows by revision. When a variant row changed
after its stock movements (for example its price), the movements arrive before the variant exists on the device and their units are not
added: that variant's stock on a new device is wrong. The compact first sync sends variants before movements and is not affected; the
incremental read after the hand-over has the same limitation for a variant created after the snapshot and edited after its first
movements. `test_compact_sync_pg.js` compares stock with the server for that reason.

## Measured (local PostgreSQL 16, `test_compact_sync_pg.js`, 3,000 sales over 2 years, 9,000 lines, 3,000 payments, ~12,000 movements)

Run of 2026-11-27, before the movements left the first sync. Since then the "compact first sync" row is smaller: `phase 7` of RESULTS.md.

|                                                   | bytes downloaded | requests | server time (inside PostgreSQL) | sales on the device |
| ------------------------------------------------- | ---------------- | -------- | ------------------------------- | ------------------- |
| full read (`routero_cambios_desde`, pages of 200) | 13,783 KB        | 140      | 13.5 s                          | 3,000               |
| compact first sync (+ 1 incremental read)         | 2,231 KB         | 6        | 0.7 s                           | 483                 |
| older history on demand, afterwards               | 11,964 KB        | 25       | 1.2 s                           | 3,000               |

The first sync is about 16 % of the bytes, 4 % of the requests and 5 % of the server time (run of 2026-11-27). Its size now depends on the last 90 days and
the open balances, not on the whole history. (The browser test, with a smaller generated company, prints 61 KB vs 1,694 KB.)
