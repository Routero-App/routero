#!/usr/bin/env bash
# Corre las pruebas SQL en un PostgreSQL desechable.
#   Uso: PGURL=postgres://usuario:clave@localhost:5432 bash pruebas/sql.sh
# Crea 2 bases nuevas y las borra al final:
#   - lp_piloto : boot (Auth simulado) + supabase/migrations + pruebas/sync.sql + pruebas/sheets.sql
#   - lp_routero: boot + routero-v1/20261114_routero_v1.sql + pruebas de ChatGPT y de Claude
#   - lp_login  : boot + migraciones 20261116* (v1 + login) + pruebas de ChatGPT, de Claude y pruebas_login.sql
# Nunca apuntar PGURL a un Supabase real.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PGURL:?Falta PGURL (servidor PostgreSQL desechable)}"
psqlq() { psql -v ON_ERROR_STOP=1 -q -X "$@"; }
for db in lp_piloto lp_routero lp_login; do psqlq "$PGURL/postgres" -c "drop database if exists $db" -c "create database $db"; done
trap 'for db in lp_piloto lp_routero lp_login; do psql -q -X "$PGURL/postgres" -c "drop database if exists $db" >/dev/null 2>&1 || true; done' EXIT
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
