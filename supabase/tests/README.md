# Database tests

Everything here runs against a throwaway local PostgreSQL. Never point `PGURL` at a hosted Supabase project.

| File | What it is |
|---|---|
| `sql.sh` | Runs every SQL test against the schema: it applies EVERY file in `../migrations/` in name order (the consolidated baseline `20261125000500_routero_esquema.sql` first, then each later migration). Usage: `PGTZ=UTC PGURL=postgres://postgres:PASSWORD@localhost:5432 bash supabase/tests/sql.sh` |
| `boot.sql`, `storage_boot.sql` | Simulate Supabase's `auth` and `storage` schemas so the schema file loads on plain PostgreSQL |
| `pruebas_*.sql` | One test file per feature (profiles, customization, bases, subscriptions, Stripe, security reviews, single-column keys…). `pruebas_chatgpt`, `pruebas_claude`, `pruebas_login`, `pruebas_v2`, `pruebas_catalogo_chofer`, `pruebas_hallazgos` and `pruebas_legal` are the older v1/login/v2/catalogue/findings/legal tests, restored for the complete schema (assertions that a later migration deliberately changed were rewritten and say which migration in a comment) |
| `test_indexes.sql` | Every foreign key in `public` and `routero_private` has an index that starts with its columns (same order; partial indexes count), and `public.membresias` has its primary key (migration `20261203000100`, Supabase advisor `unindexed_foreign_keys` and `no_primary_key`) |
| `test_closed_doors.sql` | Reads the catalog, so tables and functions added later are covered: RLS on every public table, no table written by the browser's roles, what `anon` can read or call, `search_path` on every security definer; then the owner of one company reads every table and must get no row of another |
| `test_one_signal.sql` | One live-update message per operation (migration `20261225000100`): counts the UPDATEs of `public.routero_senal` for a sale, its resend and a refused sale; revisions unique, readable from the cursor and page by page; more than 100 rows, two companies and an undone part |
| `test_driver_read.sql` | A driver's `routero_cambios_desde` (migration `20261227160100`): from every cursor of a small company, exactly the rows and revisions the rule says, also after a route changes hands |
| `test_cheap_read.sql` | The cheaper `routero_cambios_desde` (migration `20261226000100`) answers the same: what each kind of person sees, the empty answer at the cursor, the refusals, the plan; a write still waits for the disk and a read doesn't |
| `test_rls_initplan.sql` | Policy `evidencia_propia` on `public.legal_aceptaciones` calls `(select auth.uid())` (evaluated once per statement, no bare `auth.uid()`), and still shows each user only their own rows (migration `20261203000200`, Supabase advisor `auth_rls_initplan`) |
| `test_costs_cascade.sql` | `routero_private.costos` foreign key to `public.variantes` is ON DELETE CASCADE (deleting a variant deletes only its own cost row); `lineas_venta` and `movimientos` foreign keys to `variantes` stay NO ACTION (migration `20261203000400`) |
| `test_no_pilot.sql` | The La Popular pilot is gone (migration `20261203000300`): no schema `lp_private`, no `public.lp_*` function, no `public.lp_sync_signal`; `routero_senal` and `routero_sync_compacto` remain |
| `verify_schema.sh` | Proof that the single schema file equals the 40 original migrations (read from git history, commit `35bd726`) plus `delta_keys.sql`. Needs the git history, so it runs in a clone, not in a plain copy of the files |
| `delta_keys.sql` | Upgrade script for a database built from the 40 original migrations: primary key `(empresa_id, id)` → `(id)` plus `unique (empresa_id, id)` on 16 tables |

The Node tests that drive the real client code against PostgreSQL live in `app/tests/` (`test_entity_sync_pg.js`, `test_bases_pg.js`, `test_templates_sql.js`, `test_compact_sync_pg.js`); `sql.sh` runs them at the end.
