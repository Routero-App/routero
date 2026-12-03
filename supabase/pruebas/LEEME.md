# Database tests

Everything here runs against a throwaway local PostgreSQL. Never point `PGURL` at a hosted Supabase project.

| File | What it is |
|---|---|
| `sql.sh` | Runs every SQL test against the schema: it applies EVERY file in `../migrations/` in name order (the consolidated baseline `20261125000500_routero_esquema.sql` first, then each later migration). Usage: `PGTZ=UTC PGURL=postgres://postgres:PASSWORD@localhost:5432 bash supabase/pruebas/sql.sh` |
| `boot.sql`, `storage_boot.sql` | Simulate Supabase's `auth` and `storage` schemas so the schema file loads on plain PostgreSQL |
| `pruebas_*.sql` | One test file per feature (profiles, customization, bases, subscriptions, Stripe, security reviews, single-column keys…). `pruebas_chatgpt`, `pruebas_claude`, `pruebas_login`, `pruebas_v2`, `pruebas_catalogo_chofer`, `pruebas_hallazgos` and `pruebas_legal` are the older v1/login/v2/catalogue/findings/legal tests, restored for the complete schema (assertions that a later migration deliberately changed were rewritten and say which migration in a comment) |
| `pruebas_indices.sql` | Every foreign key in `public` and `routero_private` has an index that starts with its columns (same order; partial indexes count), and `public.membresias` has its primary key (migration `20261203000100`, Supabase advisor `unindexed_foreign_keys` and `no_primary_key`) |
| `pruebas_rls_initplan.sql` | Policy `evidencia_propia` on `public.legal_aceptaciones` calls `(select auth.uid())` (evaluated once per statement, no bare `auth.uid()`), and still shows each user only their own rows (migration `20261203000200`, Supabase advisor `auth_rls_initplan`) |
| `pruebas_costos_cascade.sql` | `routero_private.costos` foreign key to `public.variantes` is ON DELETE CASCADE (deleting a variant deletes only its own cost row); `lineas_venta` and `movimientos` foreign keys to `variantes` stay NO ACTION (migration `20261203000400`) |
| `pruebas_sin_piloto.sql` | The La Popular pilot is gone (migration `20261203000300`): no schema `lp_private`, no `public.lp_*` function, no `public.lp_sync_signal`; `routero_senal` and `routero_sync_compacto` remain |
| `verificar_esquema.sh` | Proof that the single schema file equals the 40 original migrations (read from git history, commit `f850122`) plus `delta_llaves.sql`. Needs the git history, so it runs in a clone, not in a plain copy of the files |
| `delta_llaves.sql` | Upgrade script for a database built from the 40 original migrations: primary key `(empresa_id, id)` → `(id)` plus `unique (empresa_id, id)` on 16 tables |

The Node tests that drive the real client code against PostgreSQL live in `app/pruebas/` (`prueba_sync_entidad_pg.js`, `prueba_bases_pg.js`, `prueba_plantillas_sql.js`, `prueba_sync_compacto_pg.js`); `sql.sh` runs them at the end.
