# Routero's database

Taken from `supabase/migrations/` (the source of truth), not from what the frontend assumes. Supabase (PostgreSQL + Auth + Storage +
Realtime + Edge Functions). Two projects: `routero-pruebas` (ref `fixeyuiplrixbinauwlg`), used by `test`, and
`routero-produccion` (ref `nmecjumlqrandgsraisx`, created on Dec 19 2026 with every migration of this repository), used by `prod`
(`SECURITY.md` §6). The repository is the source of truth: `routero-pruebas` has differences made by hand (`service_role`
permissions, migration names that are not here); the production one was loaded only from `supabase/migrations/`.

Table, column, function and key names are Spanish on purpose: they are stored data and an external contract, and they stayed as
they were when the code was translated to English (see [`GLOSSARY_ES_EN.md`](GLOSSARY_ES_EN.md)).

## 1. How it is organized

- **Consolidated schema:** `20261125000500_routero_esquema.sql` (the final state of 40 earlier migrations; its equivalence is
  tested by `supabase/tests/verify_schema.sh`). On top of it, 28 new migrations up to
  `20261221000100_routero_hardening_defensivo.sql`.
- **Changing the schema = a new file** with a later number. Never edit an applied migration (`docs/CONTRIBUTING.md`, §4.5).
- **Two schemas:**
  - `public`: business tables. Authenticated clients can only **read** (with RLS); they have no `insert/update/delete`.
  - `routero_private`: the server's internals (billing, invitations, audit, deletions, counters). Closed to `anon` and
    `authenticated`; some tables closed even to `service_role`.
- **Writes:** only through `public.routero_*` functions (`security definer`, `search_path ''`) that check membership, permission,
  plan and validity again. The main one is `routero_aplicar(empresa, op, entidad, id, version, cambios)`, idempotent by `op_id`
  (`routero_private.operaciones_aplicadas`).
- **Incremental reads:** every row carries `revision`; the client asks for `routero_cambios_desde(cursor)` and the first time
  `routero_sync_compacto` (`app/public/js/COMPACT_SYNC.md`). `public.routero_senal` (one row per company, only the revision) goes
  through Realtime to announce that there are changes: the data never travels through Realtime. Each operation moves that row
  **once**, by a block of 100 revisions, and its rows take theirs from the block (`routero_private.siguiente_revision`,
  `20261225000100`): one message per sale instead of one per row. Revisions are unique and increasing per company, but not
  consecutive; an operation that writes to the tables without `reclamar_op` still gets its own block.
  A read at the signal's own revision answers empty without looking at the tables, and no read waits for the disk (`20261226000100`).

## 2. Business tables (`public`)

All of them carry `empresa_id`, `id uuid`, `version` (> 0, concurrency control), `revision` and `datos jsonb` (an object) with the
flexible fields. Foreign keys are composite `(empresa_id, x_id)`: a row can never point to another company.

| Table                                   | What it stores                                | Own columns (besides `datos`)                                                                                                                                                      |
| --------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `empresas`                              | The distributor                               | `nombre`, `marca`, `personalizacion` (≤ 20,000 characters), `creador_id`                                                                                                           |
| `membresias`                            | Person ↔ company                              | `usuario_id`, `perfil_id`, `activa`, `rol` (inherited; the profile decides)                                                                                                        |
| `perfiles`                              | Permission profile                            | `nombre`, `color`, `permisos text[]`, `alcance_ventas` (`propias_dia`/`propias`/`todas`), `pantalla_inicial`, `plantilla`                                                          |
| `config`                                | Company settings (one row, `id = empresa_id`) | —                                                                                                                                                                                  |
| `clientes`                              | The distributor's customers                   | —                                                                                                                                                                                  |
| `productos`                             | Product                                       | —                                                                                                                                                                                  |
| `variantes`                             | A sellable presentation of a product          | `producto_id`, `precio_centavos` (≥ 0 or null), `activo`                                                                                                                           |
| `ventas`                                | Sale or quote                                 | `cliente_id`, `ticket` (unique per company), `estado` (`activa`/`anulada`), subtotal/discount/charges/total/paid in cents (≥ 0, paid ≤ total), `creada_por`, voiding, `bajo_lista` |
| `lineas_venta`                          | The lines of a sale                           | `venta_id`, `variante_id`, `cantidad` (> 0), `precio_centavos`, `precio_lista_centavos`, `bajo_lista`                                                                              |
| `pagos`                                 | Payments on a sale                            | `venta_id`, `monto_centavos` (> 0), `recibo` (unique), `estado` (`vigente`/`anulado`), `usuario_id`                                                                                |
| `movimientos`                           | Inventory                                     | `variante_id`, `unidades` (≠ 0), `tipo` (sale, voiding, receipt, adjustment, return), `revierte_id`                                                                                |
| `camiones`, `rutas`, `paradas`, `bases` | Delivery                                      | `rutas`: `camion_id`, `chofer_id`, `fecha`; `paradas`: `ruta_id`, `venta_id`, `orden` (unique per route), `estado` (`pendiente`/`entregada`/`incidencia`)                          |
| `routero_senal`                         | Revision per company (Realtime)               | `revision`                                                                                                                                                                         |
| `legal_documentos`                      | Published legal texts with their SHA-256      | `tipo`, `version`, `contenido`, `sha256`, `borrador`                                                                                                                               |
| `legal_aceptaciones`                    | Evidence of acceptance                        | `usuario_id`, accepted documents, the two checkboxes, `fecha_servidor`, `correo_confirmado`, `origen`                                                                              |

Main relations: `empresas` 1—n everything else; `ventas` 1—n `lineas_venta`, `pagos`, `paradas`, `movimientos`; `productos` 1—n
`variantes`; `rutas` n—1 `camiones` and 1—n `paradas`; `membresias` n—1 `perfiles` and `auth.users`.

## 3. Internal tables (`routero_private`)

- **Routero billing:** `planes`, `ofertas`, `ofertas_canjeadas`, `suscripciones` (plan, status, trial end, Stripe customer and
  subscription ids), `suscripcion_historial`, `suscripcion_pagos`, `pagos_retenidos`, `suscripcion_dispositivos`, `plan_historial`,
  `stripe_eventos` (webhook idempotency), `pagos` (the `habilitado` switch), `pruebas_usadas` (fingerprints).
- **Team and access:** `invitaciones` (email, profile, expiry), `operadores` (who gets into the internal panel),
  `permisos_catalogo` (the same catalog as `app/public/js/06-permissions.js`; `test_profiles.js` checks that they match), `bajas`.
- **Integrity:** `contadores` (tickets and receipts), `operaciones_aplicadas`, `auditoria` (action, entity, reason), `costos` (cost
  per variant, kept apart so that whoever lacks `costos:ver` cannot read it).
- **Legal and deletion:** `legal_vigencia`, `politica_borrado` (730 days of evidence), `borrados` (deletion queue),
  `evidencia_retenida`, `preferencias` (per-person settings, ≤ 64 KB), `zonas_horarias`, `secretos` (random salts generated when
  migrating; never in the repo).

## 4. Storage

Bucket `routero-fotos`: private, 60 KB per file, only `image/webp|jpeg|png` (`20261125000500…`, line ~783). Path
`<company uuid>/…` (logo at `<company>/logo/<uuid>.<ext>`, `20261205000700_routero_logo_storage.sql`). Restrictive policies: no
`anon`, no deleting or overwriting from the client, upload and read only with access to that company and a current plan
(`routero_private.foto_acceso*`).

## 5. Sensitive data

| Data                                                  | Where                            | Protection                                                                                                                                        |
| ----------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contact details of each distributor's customers       | `clientes.datos`                 | RLS per company + permission                                                                                                                      |
| Costs                                                 | `routero_private.costos`         | Only through a function, with `costos:ver`                                                                                                        |
| Invitee emails (there is no invitation token)         | `routero_private.invitaciones`   | Closed to the client                                                                                                                              |
| Legal evidence                                        | `legal_aceptaciones`             | Each person reads only their own                                                                                                                  |
| Account, email and IP fingerprints for the free trial | `routero_private.pruebas_usadas` | Closed even to `service_role`; the IP one is deleted after 180 days                                                                               |
| Stripe ids                                            | `routero_private.suscripciones`  | Closed to the client                                                                                                                              |
| Photos and signatures                                 | Storage `routero-fotos`          | Private bucket, no public URL                                                                                                                     |
| Accounts (email, password)                            | `auth.users` (Supabase Auth)     | Outside our schema. Two triggers of ours: legal acceptance at sign-up and `20261227000100` (a password set before confirming the email is erased) |

## 6. Access rules (summary)

- Every table in `public` has RLS and **only `SELECT` policies** (`20261125000500…`, section 7).
- Reading requires being an active member (`routero_private.es_miembro`) and also the matching permission (`puede`,
  `puede_alguno`).
- Sales and what hangs from them respect the profile's **sales scope** (`ve_venta`, `alcanza_venta`): a salesperson with
  `propias_dia` sees only their own from today; the driver sees the sales on their routes (`ve_ruta`).
- The plan rules what can be written: `routero_private.exigir_permiso` checks the permission and that the module is in the plan
  (`estado_suscripcion`); with an expired plan the company becomes read-only (`app/public/js/SUBSCRIPTIONS.md`).
- `anon` only reads `legal_documentos`.

Details of the permission model: [`SECURITY.md`](SECURITY.md).

## 7. Client ↔ server: where they don't match

Findings, not bugs in themselves, but they need to be known:

- **Shape of the data.** The client keeps 7 collections in memory (`config, clientes, productos, ventas, pagos, movimientos, meta`,
  `01-store.js`) with the variants **inside** the product and the lines **inside** the sale. The server keeps them in separate
  tables (`variantes`, `lineas_venta`). The translation lives in `04-entity-sync.js` (documented in
  `docs/SYNC_FIELDS_2026-12-03.md`). Routes, stops, trucks and bases are not collections of `LP.datos`.
- **`rol` in `membresias`** still exists with its fixed list, but the profile is what decides. A leftover to retire under rule 10.
- **The `config:borrar` permission** ("Delete everything") was removed from the catalog and the profiles in
  `20261220000100_routero_sin_borrar_todo.sql` (decided on Dec 18 2026, [`PRD.md`](PRD.md) §5). `config:respaldo` (export) and
  `config:demo` stay.
- **`public.lp_sync_signal` and the `lp_private` schema** are created in the consolidated schema and dropped in
  `20261203000300_routero_sin_piloto.sql`. A new database creates and drops them; nothing remains, but the consolidated file still
  names the pilot (`docs/CONTRIBUTING.md`, §7).
- The comment in `20261127000100_routero_sondeo_ligero.sql` describes a poll every 20 s; today the client syncs on the Realtime
  signal and on the person's own action (rule 10), and the 20,000 in `04-entity-sync.js` is the base wait before resending work the
  server refused for being overloaded.

## 8. How to test it

`PGTZ=UTC PGURL=postgres://postgres:PASSWORD@localhost:5432 bash supabase/tests/sql.sh` on a **disposable** PostgreSQL: it applies
every migration in order and runs the 48 `test_*.sql` files plus four Node tests against PostgreSQL. Never against a hosted
Supabase. See [`TESTING.md`](TESTING.md) §5 and `supabase/tests/README.md`.
