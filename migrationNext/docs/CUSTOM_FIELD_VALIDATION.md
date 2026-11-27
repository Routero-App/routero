# Custom-field value validation

The trigger `routero_private.validate_custom_field_record_values()` (in the "Per-company customization" section of `supabase/migrations/20261125000500_routero_esquema.sql`; originally migration `20261123000700_routero_custom_field_validation`) validates custom-field values when customer and product rows are inserted or updated. The definitions come from the same company's `empresas.personalizacion.campos.clientes` or `.productos` list. A field defined only for another company or entity cannot be introduced.

Changed values must match the definition's JSON type: text is a string, number is a JSON number, and yes/no is a boolean. The existing RPC validation still enforces identifier shape, value sizes and numeric bounds. Existing permissions, subscription restrictions, optimistic versions and operation replay behavior remain in place; no new public RPC or helper execution privilege is added.

Inactive definitions remain valid for writes because deactivation hides a field without deleting its values or invalidating an older offline edit. Required fields remain a form/import rule; a partial server patch does not acquire a new requirement to populate all fields.

An unchanged value already stored on the same company/entity/record may be preserved after its definition is removed or its type changes. Introducing that historical key on another row, changing its old incompatible value, or moving it to another company/record is not grandfathered. Omitted legacy keys may be removed. A patch without `campos` retains the stored map; a patch containing `campos` replaces that nested map under the existing JSONB merge semantics.

## Offline handling

An undefined or incompatible field is rejected with SQLSTATE `22023`. The client keeps the operation and its payload in the rejected queue for reconciliation; syncing definitions later does **not** automatically retry it. A rejected operation must not be described as synchronized. No stored data is backfilled or deleted by this validation.

## Verification and deployment

`supabase/pruebas/pruebas_campos_identidad.sql` exercises the real RPC on a disposable database. The existing field tests restore their definitions before writing values. `app/pruebas/prueba_sync_entidad.js` checks durable retention of a rejected offline payload. Run SQL with `PGTZ=UTC` using `supabase/pruebas/sql.sh`; never point that harness at a hosted Supabase database.

Apply the schema only to the appropriate Routero environment after review (a later change to this validation goes in a new, later-numbered migration file). The pilot database is outside this change. This validation is server-side only and does not require a new client payload.
