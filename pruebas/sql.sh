#!/usr/bin/env bash
# Corre las pruebas SQL en un PostgreSQL desechable.
#   Uso: PGURL=postgres://usuario:clave@localhost:5432 bash pruebas/sql.sh
# Crea 2 bases nuevas y las borra al final:
#   - lp_piloto : boot (Auth simulado) + supabase/migrations + pruebas/sync.sql + pruebas/sheets.sql
#   - lp_routero: boot + routero-v1/20261114_routero_v1.sql + pruebas de ChatGPT y de Claude
# Nunca apuntar PGURL a un Supabase real.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PGURL:?Falta PGURL (servidor PostgreSQL desechable)}"
psqlq() { psql -v ON_ERROR_STOP=1 -q -X "$@"; }
for db in lp_piloto lp_routero; do psqlq "$PGURL/postgres" -c "drop database if exists $db" -c "create database $db"; done
trap 'for db in lp_piloto lp_routero; do psql -q -X "$PGURL/postgres" -c "drop database if exists $db" >/dev/null 2>&1 || true; done' EXIT
# Los roles anon/authenticated son globales: crearlos solo si faltan
psqlq "$PGURL/postgres" -c "do \$\$ begin create role anon; exception when duplicate_object then null; end \$\$;" \
                        -c "do \$\$ begin create role authenticated; exception when duplicate_object then null; end \$\$;"
boot() { grep -v '^create role' routero-v1/boot.sql | psqlq "$PGURL/$1"; }

echo "== Piloto (esquema de una empresa)"
boot lp_piloto
for m in supabase/migrations/*.sql; do psqlq "$PGURL/lp_piloto" -f "$m"; done
psqlq "$PGURL/lp_piloto" -c "insert into auth.users values ('11111111-1111-4111-8111-111111111111','prueba@x')"
psqlq "$PGURL/lp_piloto" -f pruebas/sync.sql
psqlq "$PGURL/lp_piloto" -f pruebas/sheets.sql
echo "✓ piloto: migraciones + sync + sheets"

echo "== Routero v1 (multiempresa)"
boot lp_routero
psqlq "$PGURL/lp_routero" -f routero-v1/20261114_routero_v1.sql
psqlq "$PGURL/lp_routero" -f routero-v1/pruebas_chatgpt.sql
psqlq "$PGURL/lp_routero" -f routero-v1/pruebas_claude.sql
echo "✓ routero v1: esquema + pruebas"
