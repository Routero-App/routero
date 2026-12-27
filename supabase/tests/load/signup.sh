#!/usr/bin/env bash
# Sign-up storm on a throwaway copy of the hosted stack: the real Supabase Auth server and the real PostgREST, on this machine.
#   bash supabase/tests/load/signup.sh                       # everything: 100 people at once, four scenarios, ~2 min
#   PEOPLE=100 MAIL_MS=1500 AUTH_POOL=10 MAIL_PER_HOUR=0 bash supabase/tests/load/signup.sh one
#   bash supabase/tests/load/signup.sh paths                 # who ends up owning an account: the three ways an email can be claimed, ~20 s
# Nothing leaves the machine: emails end in a local mail sink. It creates and deletes its own PostgreSQL cluster in $WORK.
set -euo pipefail
cd "$(dirname "$0")/../../.."
WORK="${WORK:-/tmp/routero-signup}"; PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | tail -1)}"; PGPORT_="${PGPORT_:-5436}"
AUTH_VERSION=v2.200.0; REST_VERSION=v14.12
AUTH_BIN="${AUTH_BIN:-$WORK/bin/usr/local/bin/auth}"; REST_BIN="${REST_BIN:-$WORK/bin/bin/postgrest}"
AUTH_MIGRATIONS="${AUTH_MIGRATIONS:-$(dirname "$(dirname "$AUTH_BIN")")/etc/auth/migrations}"
AS=(); [ "$(id -u)" = 0 ] && AS=(runuser -u postgres --)

# The official images, unpacked instead of run: no Docker daemon needed.
image() { # repository tag path-prefix
  local token accept='application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.docker.distribution.manifest.v2+json,application/vnd.oci.image.manifest.v1+json' m d
  token=$(curl -fsS "https://auth.docker.io/token?service=registry.docker.io&scope=repository:$1:pull" | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
  get() { curl -fsSL -H "Authorization: Bearer $token" -H "Accept: $accept" "https://registry-1.docker.io/v2/$REPO/$1"; }
  REPO=$1; m=$(get "manifests/$2")
  d=$(node -pe 'const m=JSON.parse(process.argv[1]);m.manifests?m.manifests.find(x=>x.platform.os==="linux"&&x.platform.architecture==="amd64").digest:""' "$m")
  [ -z "$d" ] || m=$(get "manifests/$d")
  for l in $(node -pe 'JSON.parse(process.argv[1]).layers.map(l=>l.digest).join(" ")' "$m"); do
    get "blobs/$l" | tar -xz -C "$WORK/bin" --wildcards "$3" 2>/dev/null || true
  done
}
mkdir -p "$WORK/bin"
[ -x "$AUTH_BIN" ] || image supabase/gotrue "$AUTH_VERSION" 'usr/local/*'
[ -x "$REST_BIN" ] || image postgrest/postgrest "$REST_VERSION" '*bin/postgrest'
[ -x "$AUTH_BIN" ] && [ -x "$REST_BIN" ] || { echo "could not get the Auth or PostgREST binaries" >&2; exit 1; }

stop() { "${AS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; }
trap stop EXIT
stop; rm -rf "$WORK/data" "$WORK/sock"; mkdir -p "$WORK/data" "$WORK/sock"
[ "$(id -u)" != 0 ] || chown postgres "$WORK" "$WORK/data" "$WORK/sock"
"${AS[@]}" "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
# Memory and connections of the hosted free instance (RESULTS.md, section 1).
cat >> "$WORK/data/postgresql.conf" <<CONF
port = $PGPORT_
unix_socket_directories = '$WORK/sock'
listen_addresses = '127.0.0.1'
max_connections = 60
shared_buffers = 224MB
work_mem = 2184kB
CONF
"${AS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -l "$WORK/data/log" -w start >/dev/null
export PG="postgres://postgres@127.0.0.1:$PGPORT_"
sql() { psql -v ON_ERROR_STOP=1 -q -X "$@"; }
sql "$PG/postgres" -c "create database plantilla" -c "create role anon" -c "create role authenticated" -c "create role service_role"
sql "$PG/plantilla" -c "create schema auth" -c "alter database plantilla set search_path = public, auth"
export AUTH_BIN REST_BIN AUTH_MIGRATIONS WORK
node supabase/tests/load/signup.js migrate
# Auth has just created its own schema, so only the rest of the test doubles (pg_net, Vault, grants) are taken from boot.sql.
{ echo "grant usage on schema auth, public to anon, authenticated; create publication supabase_realtime;"; sed -n '/^-- Doubles of the Supabase/,$p' supabase/tests/boot.sql; } | sql "$PG/plantilla"
sql "$PG/plantilla" -f supabase/tests/storage_boot.sql
for m in supabase/migrations/*.sql; do sql "$PG/plantilla" -f "$m"; done
node supabase/tests/load/signup.js "${1:-all}"
