#!/usr/bin/env bash
# Single entry point of the Routero database load harness. See README.md.
#   PGURL=postgresql://postgres@/carga?host=/tmp/pg3&port=5435 MODE=people STEPS=10,25,50 STEP_S=30 POOL=40 COMPRESS=10 \
#     bash supabase/pruebas/carga/run.sh
# Extra: SEED_DB=1 (re)creates database $DB on the server of PGURL (boot + migrations + seed), PG_CPU / DRIVER_CPU pin the
# PostgreSQL server and this driver to different cores (default 0 and 1, only when the server is local and pids are visible).
# Refuses to run against a non-local host unless CARGA_PERMITIR_REMOTO=1 (never point it at a production project).
set -euo pipefail
cd "$(dirname "$0")/../../.."
: "${PGURL:=postgresql://postgres@/carga?host=/tmp/pg3&port=5435}"
export PGURL
host=$(node -e 'const {parseUrl}=require("./supabase/pruebas/carga/pgwire.js");console.log(parseUrl(process.env.PGURL).host)')
case "$host" in
  /*|localhost|127.0.0.1|::1) ;;
  *) if [ "${CARGA_PERMITIR_REMOTO:-}" != "1" ]; then
       echo "refusing: target host '$host' is not local. Set CARGA_PERMITIR_REMOTO=1 only for a throwaway test project." >&2; exit 2; fi
     case "$host" in *supabase.co|*supabase.com) [ "${CARGA_SOY_PROYECTO_DE_PRUEBA:-}" = "1" ] || {
       echo "refusing: Supabase host. Also set CARGA_SOY_PROYECTO_DE_PRUEBA=1 to confirm it is a test project." >&2; exit 2; } ;; esac ;;
esac

if [ "${SEED_DB:-0}" = "1" ]; then
  : "${DB:=carga}"
  base="${PGURL%%\?*}"; base="${base%/*}"; qs=""; [[ "$PGURL" == *\?* ]] && qs="?${PGURL#*\?}"
  admin="$base/postgres$qs"; target="$base/$DB$qs"
  P() { PGOPTIONS='-c statement_timeout=0' psql -v ON_ERROR_STOP=1 -q -X "$@"; }
  P "$admin" -c "drop database if exists $DB" -c "create database $DB"
  for r in anon authenticated service_role; do P "$admin" -c "do \$\$ begin create role $r; exception when duplicate_object then null; end \$\$;"; done
  grep -v '^create role' supabase/pruebas/boot.sql | P "$target"
  P "$target" -f supabase/pruebas/storage_boot.sql
  for m in supabase/migrations/*.sql; do P "$target" -f "$m"; done
  P "$target" -c "create extension if not exists pg_stat_statements" 2>/dev/null || true
  P "$target" -f supabase/pruebas/carga/seed.sql
  # data shape: SMALL x (5 users, 200 customers, 300 variants, 2k sales), MEDIUM x (15, 1000, 1000, 20k), LARGE x (60, 5000, 3000, 100k, 14 months)
  for i in $(seq 1 "${SMALL:-40}"); do echo "select carga.sembrar_empresa('S$i','small',5,200,300,2000,12);"; done | P "$target" -At >/dev/null
  for i in $(seq 1 "${MEDIUM:-4}"); do echo "select carga.sembrar_empresa('M$i','medium',15,1000,1000,20000,12);"; done | P "$target" -At >/dev/null
  for i in $(seq 1 "${LARGE:-1}"); do echo "select carga.sembrar_empresa('L$i','large',60,5000,3000,100000,14);"; done | P "$target" -At >/dev/null
  P "$target" -c "vacuum analyze" -c "select * from carga.verificar()"
  PGURL="$target"; export PGURL
fi

# CPU pinning: the database on PG_CPU, this driver on DRIVER_CPU (2 vCPU machine: one core each)
if [[ "$host" == /* ]] && command -v taskset >/dev/null; then
  pm=$(psql -X -At "$PGURL" -c "select pid from pg_stat_activity where backend_type='checkpointer'" 2>/dev/null || true)
  if [ -n "$pm" ]; then
    ppid_=$(ps -o ppid= -p "$pm" | tr -d ' ')
    for p in $ppid_ $(pgrep -P "$ppid_"); do taskset -p -c "${PG_CPU:-0}" "$p" >/dev/null 2>&1 || true; done
  fi
  exec taskset -c "${DRIVER_CPU:-1}" node supabase/pruebas/carga/carga.js
fi
exec node supabase/pruebas/carga/carga.js
