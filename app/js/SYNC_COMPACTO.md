# Compact first sync (Notion task #11)

Code: `js/04-sync-entidad.js` (section "Compact first sync and older history"), server: `supabase/migrations/20261126000100_routero_sync_compacto.sql`
(`routero_sync_compacto`). Tests: `supabase/pruebas/pruebas_sync_compacto.sql`, `pruebas/prueba_sync_compacto.js`,
`pruebas/prueba_sync_compacto_pg.js` (large history, prints the sizes), `pruebas/e2e_sync_compacto.py` (browser, simulated Supabase).

## Problem

A new device (or one whose local data was erased) used to read `routero_cambios_desde` from revision 0: the company's whole history,
page by page. In the load test a company with 2,709 sales needed 49 pages, ~12.7 MB and ~4.3 s of server time, and it grows forever.

## What the first sync sends

`routero_sync_compacto(p_empresa, 'inicial', ...)` sends the current state, in pages of up to 1,000 rows, with the same row shape as
`routero_cambios_desde` (so the same appliers are used):

- config, every customer, the catalog (costs only with `costos:ver`), trucks, bases;
- the **recent sales**, each one in the same page as **all** its lines and payments. A sale is recent when it was created on/after the
  cut-off day, still owes money (`estado = 'activa'` and `pagado < total`, whatever its age), was voided on/after the cut-off, had a
  payment taken or voided on/after the cut-off, is on a stop that is still pending or on a route dated on/after the cut-off, or changed
  after the snapshot revision;
- the routes and stops that matter now (dated on/after the cut-off, with a pending stop, or with a stop of a recent sale);
- the stock movements created on/after the cut-off, and **one stock aggregate per variant** for every older movement
  (sum of units, and whether stock was ever loaded). The app stores it as one movement of type `saldo` ("Opening balance").

Visibility is exactly the one of `routero_cambios_desde` (membership, profile permissions, sales scope `propias_dia` / `propias` /
`todas`, the driver's routes, costs). The window only removes rows. The SQL tests prove, for owner, dispatch, seller and two drivers,
that with an unlimited window the rows are identical to the old path, that the 90-day first sync is a subset of it, and that first sync +
history equals it. Reading is not gated by the subscription plan, exactly like `routero_cambios_desde` (a read-only company can still
see and export its data); a test proves both paths return the same for a suspended plan.

## The "recent" window: 90 days (`DIAS_RECIENTES` in `04-sync-entidad.js`)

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
idempotently. The stock aggregate only counts movements with `revision <= tope`, so a movement written later is counted once. Each page
is saved in IndexedDB in the same transaction as its rows (`cola().compacto[empresa|usuario]`): an interrupted first sync resumes from the
same page of the same snapshot; the incremental read does not start before the hand-over.

A device uses the compact path only if it never received a server row for that company and person. A device that already has server
rows and goes back to revision 0 (profile change, invalid cursor) keeps the full read; older movements already counted in an opening
balance (`created < corte` and `revision <= tope`) only join the movement list (`cubiertoPorSaldo`), so stock is never doubled. A full
read from 0 that completes also completes the history (the opening balance rows leave the list).

## Older history

`LP.syncEntidad.cargarHistorial()` (the notice's button) pages `routero_sync_compacto(..., 'historial', tope, corte, ...)`: older sales
with their lines and payments, older routes and stops, older movements. It only fills gaps: a row the device already has is never
replaced by the history copy (anything newer came through `routero_cambios_desde`), and an older movement covered by the opening balance
does not change stock. A history page never runs at the same time as a sync cycle (a tombstone read by the cycle cannot be undone by an
older copy). It resumes where it stopped. When it ends the notice disappears and the device has exactly what a full read would give.
History is loaded **only on demand**; nothing downloads it in the background.

## Deploy order and fallback

The client may be published before the migration is applied (test preview and production share the database). If
`routero_sync_compacto` answers 404 / `PGRST202` / `42883`, or any non-network error, or an unusable answer, the client does the full
read from revision 0 (as before) and does not ask again until the app restarts. If it fails half-way, the full read is still correct (see
above). A network-like error or a timeout on the compact call makes the client try the full read in the same cycle: offline, that fails
too and the first sync resumes from its saved page next time; if only the compact call fails, the full read is correct.
`window.ROUTERO_SIN_COMPACTO = true` forces the full read.

Apply `20261126000100_routero_sync_compacto.sql` before or after publishing the client: either order works.

## Measured (local PostgreSQL 16, `prueba_sync_compacto_pg.js`, 3,000 sales over 2 years, 9,000 lines, 3,000 payments, ~12,000 movements)

| | bytes downloaded | requests | server time (inside PostgreSQL) | sales on the device |
|---|---|---|---|---|
| full read (`routero_cambios_desde`, pages of 200) | 13,783 KB | 140 | 16.7 s | 3,000 |
| compact first sync (+ 1 incremental read) | 2,248 KB | 6 | 1.0 s | 487 |
| older history on demand, afterwards | 11,951 KB | 25 | 1.4 s | 3,000 |

The first sync is about 16 % of the bytes, 4 % of the requests and 6 % of the server time. Its size now depends on the last 90 days and
the open balances, not on the whole history. (The browser test, with a smaller generated company, prints 61 KB vs 1,694 KB.)
