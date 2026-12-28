#!/usr/bin/env bash
# SQL tests against the consolidated schema, on throwaway PostgreSQL databases.
#   Usage: PGURL=postgres://user:pass@localhost:5432 bash supabase/tests/sql.sh
# Paths (re-point here if the folders move):
DIR_MIGRACIONES=supabase/migrations                                 # every *.sql in it is applied, in name order (baseline schema first)
DIR_SQL=supabase/tests                                                # test_*.sql and boot.sql
DIR_PRUEBAS=supabase/tests                                               # storage_boot.sql
DIR_APP=app/tests                                                # Node *_pg.js tests (they drive the real client code in app/public/js)
#
# Creates and drops 2 databases (every one = boot + every file in DIR_MIGRACIONES):
#   lp_final : all Routero SQL tests, one after another, plus the lock-order check
#   lp_conc  : real concurrency (parallel psql sessions)
# The Node tests create their own database (lp_sync_entidad_<pid>, lp_bases_<pid>) from the same file.
# Never point PGURL at a real Supabase project.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${PGURL:?Falta PGURL (servidor PostgreSQL desechable)}"
psqlq() { psql -v ON_ERROR_STOP=1 -q -X "$@"; }
DBS="lp_final lp_conc"
for db in $DBS; do psqlq "$PGURL/postgres" -c "drop database if exists $db" -c "create database $db"; done
trap 'for db in $DBS; do psql -q -X "$PGURL/postgres" -c "drop database if exists $db" >/dev/null 2>&1 || true; done' EXIT
# anon/authenticated/service_role are cluster-wide roles: create them only if missing
for r in anon authenticated service_role; do psqlq "$PGURL/postgres" -c "do \$\$ begin create role $r; exception when duplicate_object then null; end \$\$;"; done
# boot = simulated Supabase auth + storage schemas (the real ones come with Supabase) + every migration in name order
boot() { grep -v '^create role' "$DIR_SQL/boot.sql" | psqlq "$PGURL/$1"; psqlq "$PGURL/$1" -f "$DIR_PRUEBAS/storage_boot.sql"; for m in "$DIR_MIGRACIONES"/*.sql; do psqlq "$PGURL/$1" -f "$m"; done; }

# Lock order. Hallazgo 8: with the fix, venta_anular asks for the routero_senal row BEFORE taking the sale, same order as ruta_guardar (no deadlock).
# S1 holds the signal row; S2 (anular) must wait on it; the probe tries to lock the sale row without waiting: "libre" = the sale is not locked yet.
orden_bloqueos() {   # $1 = database; prints "libre" or "bloqueada"
  local db="$1" E=e0000000-0000-0000-0000-0000000000b8 U=a1000000-0000-0000-0000-0000000000b8
  psqlq "$PGURL/$db" >/dev/null <<SQL
insert into auth.users(id,email) values ('$U','b8@x.com');
insert into public.empresas(id,nombre) values ('$E','Bloqueos');
insert into public.membresias(empresa_id,usuario_id,rol) values ('$E','$U','dueno');
insert into public.clientes(empresa_id,id) values ('$E','c8000000-0000-0000-0000-0000000000b8');
insert into public.productos(empresa_id,id) values ('$E','b8000000-0000-0000-0000-0000000000b8');
insert into public.variantes(empresa_id,id,producto_id) values ('$E','d8000000-0000-0000-0000-0000000000b8','b8000000-0000-0000-0000-0000000000b8');
SQL
  psqlq "$PGURL/$db" >/dev/null <<SQL
set role authenticated; select set_config('request.jwt.claim.sub','$U',false);
select public.routero_venta_confirmar('$E','0f800000-0000-0000-0000-0000000000b8', jsonb_build_object('id','e1800000-0000-0000-0000-0000000000b8','cliente_id','c8000000-0000-0000-0000-0000000000b8',
  'lineas', jsonb_build_array(jsonb_build_object('id','1a800000-0000-0000-0000-0000000000b8','variante_id','d8000000-0000-0000-0000-0000000000b8','cantidad',1,'precio_centavos',100)),
  'pago', jsonb_build_object('id','a3800000-0000-0000-0000-0000000000b8','monto_centavos',50))) \gset
SQL
  # S1 takes the signal and holds it; S2 (void) must be left waiting; the probe tries to take the sale's row without waiting
  ( psql -X -q -v ON_ERROR_STOP=1 "$PGURL/$db" -c "begin" -c "select 1 from public.routero_senal where empresa_id='$E' for update" -c "select pg_sleep(5)" -c "rollback" >/dev/null 2>&1 ) &
  local s1=$!; sleep 1
  ( psql -X -q "$PGURL/$db" >/dev/null 2>&1 <<SQL
set role authenticated; select set_config('request.jwt.claim.sub','$U',false); set lock_timeout = '3500ms';
select public.routero_venta_anular('$E','0b800000-0000-0000-0000-0000000000b8','e1800000-0000-0000-0000-0000000000b8','prueba de orden de bloqueos');
SQL
  ) &
  local s2=$!
  for i in $(seq 1 30); do
    esp=$(psql -X -q -t -A "$PGURL/$db" -c "select count(*) from pg_stat_activity where wait_event_type = 'Lock' and query like '%routero_venta_anular%'")
    [ "$esp" -ge 1 ] && break; sleep 0.2
  done
  [ "$esp" -ge 1 ] || { echo "no se pudo observar la espera"; wait $s1 $s2; return 1; }
  if psql -X -q -t -A "$PGURL/$db" -c "set lock_timeout='500ms'" -c "select 1 from public.ventas where id='e1800000-0000-0000-0000-0000000000b8' for update nowait" >/dev/null 2>&1; then echo libre; else echo bloqueada; fi
  wait $s1 $s2 || true
}

echo "== Routero: pruebas SQL sobre el esquema completo (una sola base, en orden)"
boot lp_final
t() { psqlq "$PGURL/lp_final" -f "$DIR_SQL/$1.sql"; }
t test_chatgpt
t test_claude
t test_login
echo "✓ v1 and login (restored): company isolation, per-profile permissions, invitations, brand, last-manager rules, anonymous and revoked access"
t test_password_after_email
echo "✓ password chosen after the mailbox is proven (20261227000100): one written before the confirmation stops working; confirmed accounts are untouched"
t test_v2
t test_driver_catalog
echo "✓ v2 and catalogue/driver (restored): sales, payments, cancellations, routes, cambios_desde, numbering, idempotency, driver visibility with tombstones"
t test_photo_storage
t test_dispatch_credits
t test_legal
echo "✓ legal (restored): acceptance evidence is attributed, timestamped and immutable, not readable across users, anonymous refused"
t test_profiles
t test_findings
echo "✓ review findings 1-3, 6, 7, 9, 12, 13 (restored; 4 and 5 are UI, 8 is the lock-order check below, 10 and 11 were migration-time)"
t test_customization
t test_special_price
echo "✓ personalización: solo config:empresa guarda, validación estricta (claves, tipos, valores, tamaño), versión, aislamiento entre empresas, mis_membresias, sin escritura directa, permisos de las funciones"
t test_pilot_import
echo "✓ traer datos del piloto: categoría del producto (forma, permisos, tamaños, aislamiento, funciones cerradas)"
PLANTILLAS_PGURL="$PGURL/lp_final" node "$DIR_APP/test_templates_sql.js"
t test_route_customization
t test_fields
t test_identity_fields
echo "✓ campos personalizados (20261123000500 y 20261123000600: los de productos exigen además catalogo:editar): la definición viaja en la personalización (solo config:empresa, validación estricta), los valores en datos.campos de clientes y productos (clientes:editar / catalogo:editar, claves, tipos y tamaños), sin perder valores al editar otro campo, funciones cerradas"
t test_panel
t test_bases
echo "✓ bases (20261121000500): alta/edición con versión e idempotencia, validación estricta, una predeterminada por tipo, permisos y aislamiento, camiones con base de salida/estacionamiento, RLS y cambios_desde (el chofer solo recibe los camiones de sus rutas), funciones cerradas, cascada"
t test_compact_sync
echo "✓ compact sync (20261126000100): the first sync sends the recent state (open, recently paid or voided sales, pending stops) with all their lines and payments plus one stock aggregate per variant; same visibility as cambios_desde for every role (unlimited window = row by row, 90-day window is a subset, first sync + history = the old path), paging, another company, inactive member, no session, seller, driver, custom profiles (scope propias; deliveries only), suspended plan, hand-over to cambios_desde(tope); mode ventas (complete an old sale the incremental feed brings back) with the same visibility; sin_lista fields as in cambios_desde"
t test_unique_key
t test_indexes
echo "✓ foreign-key indexes (20261203000100): every foreign key in public and routero_private has a covering index, public.membresias has its primary key"
t test_rls_initplan
echo "✓ RLS initplan (20261203000200): evidencia_propia on legal_aceptaciones evaluates (select auth.uid()) once per statement (no bare auth.uid()), SELECT only; the owner sees only their row, another user, no session and anon see none"
t test_costs_cascade
t test_complete_data
echo "✓ every attribute travels (20261203000900): clientes, productos and config accept exactly the contract keys (docs/SYNC_FIELDS_2026-12-03.md) with types, ranges and sizes, partial edits keep the rest (shallow merge), nested groups replace whole, the old validar_cambios_sin_* chain is gone and the validator stays closed"
echo "✓ costos cascade (20261203000400): deleting a variant deletes its cost row (only its own); lineas_venta and movimientos foreign keys to variantes stay NO ACTION"
t test_no_pilot
echo "✓ sin piloto: no lp_private, no lp_* functions or lp_sync_signal, routero_senal and routero_sync_compacto remain"
t test_no_delete_all
echo "✓ sin borrar todo (20261220000100): config:borrar is gone from the catalog, the templates and every profile; perfil_guardar refuses it (22023); config:respaldo and config:demo stay"
t test_preferences
echo "✓ preferencias (20261203000700): per-person jsonb through routero_mis_preferencias / routero_guardar_preferencia (create, merge, overwrite, remove with null), key and size validation, isolation between people, no session and anon refused, table and private helper closed, row goes with the Auth user"
t test_catalog_delete
echo "✓ catálogo borrar (20261205000100): desde/sugerido fuera del contrato y de las filas; routero_producto_borrar / routero_variante_borrar borran de verdad (presentaciones, movimientos, costos) con lápidas en cambios_desde, idempotentes, ya borrado = aplicada; con ventas se rechaza (22023) y se puede desactivar; permisos, aislamiento, anon y ayudantes cerrados"
t test_on_the_way
echo "✓ en camino (20261205000200): el chofer pone la parada en camino y cambios_desde lo trae; solo ruta:editar vuelve a pendiente; una parada en camino está abierta (una por venta, se puede quitar de la ruta, va en el primer sync, cuenta como pendiente en el panel); evidencia solo con entregada"
t test_sync_plan
echo "✓ plan and rows in the read (20261205000500): routero_cambios_desde carries plan (= routero_acceso_plan, every role) and empresa.personalizacion_version; routero_filas returns only the asked ids with the visibility of cambios_desde for every role (same function), children of the root, tombstones, strict arguments, other company and anon refused"
echo "✓ llave (id) única: una empresa no puede reusar un id de otra en clientes, productos, variantes, camiones, rutas, ventas (línea y pago), abonos ni perfiles; la RPC no lo aplica, lo de la otra queda idéntico y no se ve"
t test_one_signal
echo "✓ one signal per operation (20261225000100): an 8-line paid sale sends one live-update message, its resend and a refused sale none; revisions stay unique, readable from the cursor and page by page; big operations, two companies and undone parts take their own block"
t test_cheap_read
echo "✓ cheaper incremental read (20261226000100): same bases, trucks, profile and plan for five kinds of person, empty answer at the cursor, outsiders and deactivated people refused, writes still wait for the disk"
t test_driver_read
echo "✓ a driver's incremental read (20261227160100): from every cursor, exactly the rows and revisions of their routes, also after one changes hands"
t test_light_poll
echo "✓ cheaper poll (20261127000100): zona_empresa gives the old answer for every zone name, for invalid values and for a zone missing from the copy, without reading the time-zone database on the usual call; saving the zone stays strict; the two poll indexes exist"
t test_delete_account
t test_event_deletion
echo "✓ deletion worker by event: inserting a pendiente row wakes the worker once (no wake-up on updates), refuses without Vault secrets with a neutral message; daily sweep capped at 50; no per-minute cron"
t test_subscriptions
t test_billing
t test_stripe
echo "✓ cobro con Stripe (20261125000100 y 000200): precios nuevos y planes de fundador ocultos; apagado no deja crear checkout; consentimiento, permiso, plan propio, personas adicionales y precios de Stripe exigidos; webhook solo service role, idempotente, activa con invoice.paid (pago registrado una vez), cliente ajeno ignorado, cancelación a solo lectura; el operador guarda los campos nuevos"
t test_delivery_evidence
t test_security
echo "✓ seguridad (20261123000100): la numeración respeta el solo lectura del plan, service_role sigue pudiendo, ninguna RPC con p_empresa responde a un ajeno"
t test_single_trial
echo "✓ una sola prueba gratis (20261123000300): una por cuenta de por vida (aunque borre la empresa), máximo 2 por IP cada 180 días (solo huellas con sal), sin cabecera o sin sal no se bloquea, el dueño no se la salta, el operador sí concede, eliminar empresa/cuenta no borra el registro"
t test_trial_available
echo "✓ trial available before creating (20261203001000): routero_prueba_disponible answers null / cuenta (same person, +tag or dotted email) / ip (third account from one network, 180-day window) with the same single decision function as consumir_prueba, read-only (pruebas_usadas unchanged), no session and anon refused, only authenticated can run it"
t test_security_2
echo "✓ seguridad 2 (20261123000800): perfiles:editar no equivale a dueño (subconjunto de los propios permisos; el creador y el perfil Dueño sí pueden todo), la prueba gratis también se recuerda por correo normalizado (Gmail sin puntos/+etiqueta) y sobrevive a eliminar la cuenta, ip_cliente prefiere cf-connecting-ip, la marca se valida (tipos, largos, < >, logo solo como referencia de Storage), tope de 5 empresas por creador"
t test_security_3
echo "✓ seguridad 3 (20261123000900): el perfil Dueño solo lo toca el dueño (aunque otro perfil cubra sus permisos), aceptar invitación revisa a quien invitó, +etiqueta fuera en todos los correos, ip_cliente usa el último x-forwarded-for y falla cerrado (cubo desconocida), marca con sitioWeb/email/teléfono válidos"
t test_closed_doors
echo "✓ closed doors: read from the catalog, so new tables and functions are covered: RLS everywhere, the browser writes no table, without a session only the legal texts and the deletion policy, every security definer has search_path; the owner of company B reads every table and gets no row of company A"
echo "✓ eliminación: propietario, último gestor, aislamiento, Storage/Auth, reintentos y retención"
echo "✓ panel: permisos, aislamiento, periodos, cobros, rutas y módulos"
echo "✓ personalización de la ruta del chofer (20261121000100): vistas.ruta (modo lista/zona y cinco campos booleanos) se acepta y se guarda; modos, campos, claves y tipos inválidos se rechazan con 22023 sin cambiar la versión; la plantilla sigue validándose"
t test_email_invitation
echo "✓ invitations by email (20261205000800): no code and no token_hash anywhere; the pending list shows only the open invitations addressed to the signed-in confirmed email (unconfirmed sees none); accept by id creates the membership and marks it accepted, another email's / expired / second accept / unknown id = 22023 (one message), decline deletes, the owner cancels, inviting again refreshes (one open row per company + email), the inviter's permission is re-checked on accept, anon refused, no code-based function left"
t test_logo_storage
echo "✓ logo en Storage (20261205000700): ruta <empresa>/logo/<uuid>.<ext> en routero-fotos; subir exige config:empresa y el prefijo propio (sin sobrescribir ni borrar), los miembros activos leen, ajenos/revocados/anon no; guardar_marca solo acepta '' o storage:<empresa>/logo/... con el objeto ya subido (22023 con otra empresa, data URL, enlace https, objeto ausente, carpeta de fotos); una ruta de logo no sirve de foto; la migración borra los logos que no son referencia"
r=$(orden_bloqueos lp_final)
[ "$r" = "libre" ] || { echo "✗ venta_anular debe pedir la señal ANTES que la venta: $r"; exit 1; }
echo "✓ hallazgo 8: venta_anular y ruta_guardar piden primero la fila de routero_senal (mismo orden: sin interbloqueo)"

echo "== Concurrencia real (sesiones psql en paralelo sobre la misma empresa)"
boot lp_conc
psqlq "$PGURL/lp_conc" <<'SQL'
insert into auth.users(id,email) values ('a1000000-0000-0000-0000-0000000000c1','conc@x.com');
insert into public.empresas(id,nombre) values ('e0000000-0000-0000-0000-0000000000c1','Concurrencia');
insert into public.membresias(empresa_id,usuario_id,rol) values ('e0000000-0000-0000-0000-0000000000c1','a1000000-0000-0000-0000-0000000000c1','dueno');
insert into public.clientes(empresa_id,id) values ('e0000000-0000-0000-0000-0000000000c1','c1000000-0000-0000-0000-0000000000c1');
insert into public.productos(empresa_id,id) values ('e0000000-0000-0000-0000-0000000000c1','b1000000-0000-0000-0000-0000000000c1');
insert into public.variantes(empresa_id,id,producto_id) values ('e0000000-0000-0000-0000-0000000000c1','d1000000-0000-0000-0000-0000000000c1','b1000000-0000-0000-0000-0000000000c1');
SQL
# $1 = op_id, $2 = sale id, $3 = line id
conc_venta() {
  psql -v ON_ERROR_STOP=1 -q -X -t -A "$PGURL/lp_conc" <<SQL >/dev/null
set role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-0000-0000-0000000000c1',false);
select public.routero_venta_confirmar('e0000000-0000-0000-0000-0000000000c1', '$1',
  jsonb_build_object('id','$2','cliente_id','c1000000-0000-0000-0000-0000000000c1',
    'lineas', jsonb_build_array(jsonb_build_object('id','$3','variante_id','d1000000-0000-0000-0000-0000000000c1','cantidad',1,'precio_centavos',100)),
    'pago', jsonb_build_object('id','$3','monto_centavos',50)));
SQL
}
for i in 1 2 3 4 5 6 7 8; do
  conc_venta "0f00000$i-0000-0000-0000-000000000000" "e100000$i-0000-0000-0000-000000000000" "1a00000$i-0000-0000-0000-000000000000" &
done
wait
# the same op_id launched 4 times at once must create a single sale
for i in 1 2 3 4; do conc_venta "0f0000ff-0000-0000-0000-000000000000" "e10000ff-0000-0000-0000-000000000000" "1a0000ff-0000-0000-0000-000000000000" & done
wait
resultado=$(psqlq -t -A "$PGURL/lp_conc" -c "select count(*)||'/'||count(distinct ticket)||'/'||min(ticket)||'-'||max(ticket) from public.ventas where empresa_id='e0000000-0000-0000-0000-0000000000c1'")
recibos=$(psqlq -t -A "$PGURL/lp_conc" -c "select count(*)||'/'||count(distinct recibo)||'/'||min(recibo)||'-'||max(recibo) from public.pagos where empresa_id='e0000000-0000-0000-0000-0000000000c1'")
[ "$resultado" = "9/9/1-9" ] || { echo "✗ tickets concurrentes: $resultado (esperado 9/9/1-9)"; exit 1; }
[ "$recibos" = "9/9/1-9" ] || { echo "✗ recibos concurrentes: $recibos (esperado 9/9/1-9)"; exit 1; }
revs=$(psqlq -t -A "$PGURL/lp_conc" -c "select count(*)=count(distinct revision) from public.movimientos where empresa_id='e0000000-0000-0000-0000-0000000000c1'")
[ "$revs" = "t" ] || { echo "✗ revisiones repetidas bajo concurrencia"; exit 1; }
echo "✓ concurrencia: 9 ventas (8 distintas + 1 op repetido 4 veces) -> tickets 1-9 y recibos 1-9 sin repetir"

echo "== El cliente real (public/js/01-store.js + public/js/04-entity-sync.js) contra estas mismas RPC"
# creates and drops its own database (lp_sync_entidad_<pid>); needs Node 20 or newer
node "$DIR_APP/test_entity_sync_pg.js"

echo "== Bases: el cliente real sincroniza bases y asignaciones de camión entre dispositivos (y otra empresa no las ve)"
node "$DIR_APP/test_bases_pg.js"

echo "== Compact first sync: the real client against routero_sync_compacto with a generated history of thousands of sales (sizes printed)"
node "$DIR_APP/test_compact_sync_pg.js"

echo "== Weekly trial summary (herramientas/trial-summary.sql): totals and rows from real company creation, read-only, fails loudly"
node "$DIR_APP/test_trial_summary_pg.js"

echo "== Backup (herramientas/backup.js, restore-backup.js): a Supabase-like database with photos, backed up, proven and restored"
node "$DIR_APP/test_backup_pg.js"
