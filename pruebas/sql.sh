#!/usr/bin/env bash
# Corre las pruebas SQL en un PostgreSQL desechable.
#   Uso: PGURL=postgres://usuario:clave@localhost:5432 bash pruebas/sql.sh
# Crea 2 bases nuevas y las borra al final:
#   - lp_piloto : boot (Auth simulado) + supabase/migrations + pruebas/sync.sql + pruebas/sheets.sql
#   - lp_routero: boot + routero-v1/20261114_routero_v1.sql + pruebas de ChatGPT y de Claude
#   - lp_login  : boot + migraciones 20261116* (v1 + login) + pruebas de ChatGPT, de Claude y pruebas_login.sql
#   - lp_v2     : boot + migraciones 20261116* + 20261118000100 (esquema v2) + routero-v1/pruebas_v2.sql
#   - lp_cc     : boot + todas las migraciones de Routero (incluye 20261118000200: catálogo, inventario, camiones, contadores,
#                 chofer; y 20261118000300: el despacho también vende) + routero-v1/pruebas_v2.sql (regresión) + routero-v1/pruebas_catalogo_chofer.sql
#   - lp_sync_entidad_<pid>: las mismas migraciones + el cliente de sincronización por entidad (pruebas/prueba_sync_entidad_pg.js)
# Nunca apuntar PGURL a un Supabase real.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PGURL:?Falta PGURL (servidor PostgreSQL desechable)}"
psqlq() { psql -v ON_ERROR_STOP=1 -q -X "$@"; }
for db in lp_piloto lp_routero lp_login lp_v2 lp_cc; do psqlq "$PGURL/postgres" -c "drop database if exists $db" -c "create database $db"; done
trap 'for db in lp_piloto lp_routero lp_login lp_v2 lp_cc; do psql -q -X "$PGURL/postgres" -c "drop database if exists $db" >/dev/null 2>&1 || true; done' EXIT
# Los roles anon/authenticated son globales: crearlos solo si faltan
psqlq "$PGURL/postgres" -c "do \$\$ begin create role anon; exception when duplicate_object then null; end \$\$;" \
                        -c "do \$\$ begin create role authenticated; exception when duplicate_object then null; end \$\$;" \
                        -c "do \$\$ begin create role service_role; exception when duplicate_object then null; end \$\$;"
boot() { grep -v '^create role' routero-v1/boot.sql | psqlq "$PGURL/$1"; }

echo "== Piloto (esquema de una empresa)"
boot lp_piloto
for m in supabase/migrations/*.sql; do psqlq "$PGURL/lp_piloto" -f "$m"; done
psqlq "$PGURL/lp_piloto" -c "insert into auth.users values ('11111111-1111-4111-8111-111111111111','prueba@x')"
psqlq "$PGURL/lp_piloto" -f pruebas/sync.sql
psqlq "$PGURL/lp_piloto" -f pruebas/sheets.sql
echo "✓ piloto: migraciones + sync + sheets"

echo "== Routero v1 (multiempresa)"
# La migración de supabase/migrations debe ser copia exacta del esquema v1 documentado en routero-v1/
cmp routero-v1/20261114_routero_v1.sql supabase/migrations/20261116000100_routero_v1.sql
boot lp_routero
psqlq "$PGURL/lp_routero" -f routero-v1/20261114_routero_v1.sql
psqlq "$PGURL/lp_routero" -f routero-v1/pruebas_chatgpt.sql
psqlq "$PGURL/lp_routero" -f routero-v1/pruebas_claude.sql
echo "✓ routero v1: esquema + pruebas"

echo "== Routero v1 + login (migraciones de supabase/migrations, solo las de Routero)"
for db in lp_login; do psqlq "$PGURL/postgres" -c "drop database if exists $db" -c "create database $db"; done
boot lp_login
psqlq "$PGURL/lp_login" -f supabase/migrations/20261116000100_routero_v1.sql
psqlq "$PGURL/lp_login" -f supabase/migrations/20261116000200_routero_login.sql
# la prueba de revocación de ChatGPT desactiva al único dueño a mano: aquí se corre sin el disparador del "último dueño" (esa regla se prueba en pruebas_login.sql)
psqlq "$PGURL/lp_login" -c "alter table public.membresias disable trigger ultimo_dueno"
psqlq "$PGURL/lp_login" -f routero-v1/pruebas_chatgpt.sql
psqlq "$PGURL/lp_login" -c "alter table public.membresias enable trigger ultimo_dueno"
psqlq "$PGURL/lp_login" -f routero-v1/pruebas_claude.sql
psqlq "$PGURL/lp_login" -f routero-v1/pruebas_login.sql
echo "✓ routero v1 + login: migraciones + pruebas (aislamiento, roles, invitaciones, último dueño)"

echo "== Routero v2 (RPC transaccionales: venta, abono, anulación, rutas, cambios_desde)"
boot lp_v2
for m in supabase/migrations/20261116*.sql supabase/migrations/20261118000100_*.sql; do psqlq "$PGURL/lp_v2" -f "$m"; done
psqlq "$PGURL/lp_v2" -f routero-v1/pruebas_v2.sql
echo "✓ routero v2: migraciones + pruebas (idempotencia, numeración, permisos, anulación, rutas, cambios)"

echo "== Routero v2 + catálogo/chofer (20261118000200): variantes, inventario, camiones, contadores iniciales, visibilidad del chofer"
boot lp_cc
for m in supabase/migrations/20261116*.sql supabase/migrations/20261118*.sql; do psqlq "$PGURL/lp_cc" -f "$m"; done
psqlq "$PGURL/lp_cc" -f routero-v1/pruebas_v2.sql                 # regresión: v2 sigue pasando con la migración nueva encima
psqlq "$PGURL/lp_cc" -f routero-v1/pruebas_catalogo_chofer.sql
psqlq "$PGURL/lp_cc" -f routero-v1/pruebas_despacho_abonos.sql
echo "✓ routero catálogo/chofer: migración + pruebas (permisos, aislamiento, idempotencia, contadores, chofer, lápidas)"

echo "== Routero v2: concurrencia real (sesiones psql en paralelo sobre la misma empresa)"
psqlq "$PGURL/lp_v2" <<'SQL'
insert into auth.users(id,email) values ('a1000000-0000-0000-0000-0000000000c1','conc@x.com');
insert into public.empresas(id,nombre) values ('e0000000-0000-0000-0000-0000000000c1','Concurrencia');
insert into public.membresias(empresa_id,usuario_id,rol) values ('e0000000-0000-0000-0000-0000000000c1','a1000000-0000-0000-0000-0000000000c1','dueno');
insert into public.clientes(empresa_id,id) values ('e0000000-0000-0000-0000-0000000000c1','c1000000-0000-0000-0000-0000000000c1');
insert into public.productos(empresa_id,id) values ('e0000000-0000-0000-0000-0000000000c1','b1000000-0000-0000-0000-0000000000c1');
insert into public.variantes(empresa_id,id,producto_id) values ('e0000000-0000-0000-0000-0000000000c1','d1000000-0000-0000-0000-0000000000c1','b1000000-0000-0000-0000-0000000000c1');
SQL
# $1 = op_id, $2 = id de la venta, $3 = id de la línea
conc_venta() {
  psql -v ON_ERROR_STOP=1 -q -X -t -A "$PGURL/lp_v2" <<SQL >/dev/null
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
# el mismo op_id lanzado 4 veces a la vez debe crear una sola venta
for i in 1 2 3 4; do conc_venta "0f0000ff-0000-0000-0000-000000000000" "e10000ff-0000-0000-0000-000000000000" "1a0000ff-0000-0000-0000-000000000000" & done
wait
resultado=$(psqlq -t -A "$PGURL/lp_v2" -c "select count(*)||'/'||count(distinct ticket)||'/'||min(ticket)||'-'||max(ticket) from public.ventas where empresa_id='e0000000-0000-0000-0000-0000000000c1'")
recibos=$(psqlq -t -A "$PGURL/lp_v2" -c "select count(*)||'/'||count(distinct recibo)||'/'||min(recibo)||'-'||max(recibo) from public.pagos where empresa_id='e0000000-0000-0000-0000-0000000000c1'")
[ "$resultado" = "9/9/1-9" ] || { echo "✗ tickets concurrentes: $resultado (esperado 9/9/1-9)"; exit 1; }
[ "$recibos" = "9/9/1-9" ] || { echo "✗ recibos concurrentes: $recibos (esperado 9/9/1-9)"; exit 1; }
revs=$(psqlq -t -A "$PGURL/lp_v2" -c "select count(*)=count(distinct revision) from public.movimientos where empresa_id='e0000000-0000-0000-0000-0000000000c1'")
[ "$revs" = "t" ] || { echo "✗ revisiones repetidas bajo concurrencia"; exit 1; }
echo "✓ concurrencia: 9 ventas (8 distintas + 1 op repetido 4 veces) -> tickets 1-9 y recibos 1-9 sin repetir"

echo "== Routero v2: el cliente real (js/01-almacen.js + js/04-sync-entidad.js) contra estas mismas RPC"
# crea y borra su propia base (lp_sync_entidad_<pid>); necesita Node 20 o más nuevo
node pruebas/prueba_sync_entidad_pg.js

