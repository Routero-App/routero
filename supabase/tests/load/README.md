# Routero database load harness (`supabase/tests/load/`)

Measures the limits of the database layer (PostgreSQL + the `public.routero_*` RPCs) with a constant flow of requests
(open loop) and a constant flow of simulated people (closed loop), and of the sign-up path (`signup.sh`: real Supabase Auth and PostgREST, local).
Results of every run: `RESULTS.md`; the current ones are "Phase 3" and, for 1,000 people at once with live updates, "Phase 5".

**Never point it at a production project.** `run.sh` refuses any non-local host unless `CARGA_PERMITIR_REMOTO=1`, and a
`*.supabase.co` host additionally needs `CARGA_SOY_PROYECTO_DE_PRUEBA=1`. `SEED_DB=1` drops and recreates a database.

## Files

| File | What it is |
|---|---|
| `run.sh` | Single entry point: local-target guard, optional build + seed of the database, CPU pinning, runs `load.js` |
| `load.js` | The driver: modes `baseline`, `people`, `rate`, `firstsync`; pool, sampling, statistics, JSON output |
| `workload.js` | The workload definition: cadence, roles, the SQL of every request (the part to replay against another target) |
| `pgwire.js` | Minimal PostgreSQL wire client (simple query, Unix socket/TCP, trust/md5/SCRAM, optional TLS) and a FIFO pool; no npm packages |
| `signup.sh`, `signup.js` | Sign-up storm: N people create their account in the same second and enter an empty company. Downloads the official Auth and PostgREST images' binaries, starts its own PostgreSQL, sends every email to a local sink, cleans up |
| `seed.sql` | Schema `carga` (who is who for the driver) + `carga.sembrar_empresa()` (bulk history of one company) + `carga.verificar()` |
| `candidate_fix_company_zone.sql`, `candidate_indexes.sql` | Candidate fixes measured in the scratch database only. **Not migrations.** |

## Before an important launch (about 6 minutes)

```bash
bash supabase/tests/load/signup.sh            # 100 sign-ups at once in four scenarios; needs PostgreSQL 16 installed and Internet the first time
MAIL_MS=1500 AUTH_POOL=30 bash supabase/tests/load/signup.sh one      # one scenario: PEOPLE, MAIL_MS, AUTH_POOL, MAIL_PER_HOUR
MODE=people STEPS=50,100,200 STEP_S=30 COMPRESS=10 bash supabase/tests/load/run.sh      # daily use, with the database of steps 1 and 2 below
```

Compare with `RESULTS.md` "Phase 3" and add the new numbers there. What must hold: every form accepted with an email of up to 0.3 s,
as many companies as people inside, and no saturation at 100 people × 10.

## Running it

```bash
# 1) a throwaway cluster shaped like the hosted test project (PG 16 here; hosted is 17)
mkdir -p /tmp/pg3 && chown postgres /tmp/pg3
runuser -u postgres -- /usr/lib/postgresql/16/bin/initdb -D /tmp/pg3/data -U postgres
cat >> /tmp/pg3/data/postgresql.conf <<'EOF'
port = 5435
unix_socket_directories = '/tmp/pg3'
listen_addresses = ''
max_connections = 60
shared_buffers = 224MB
work_mem = 2184kB
statement_timeout = '2min'
shared_preload_libraries = 'pg_stat_statements'
track_io_timing = on
log_temp_files = 0
log_lock_waits = on
EOF
runuser -u postgres -- /usr/lib/postgresql/16/bin/pg_ctl -D /tmp/pg3/data -l /tmp/pg3/log start

# 2) build + seed (boot.sql without "create role", storage_boot.sql, every migration in name order, seed: ~2.5 GB, ~2 min)
export PGURL='postgresql://postgres@/carga?host=/tmp/pg3&port=5435'
SEED_DB=1 MODE=baseline REPEAT=3 bash supabase/tests/load/run.sh

# 3) experiments (raw output: /tmp/carga/*.json; console tables on stdout)
MODE=baseline REPEAT=10                                  bash supabase/tests/load/run.sh   # A
MODE=people STEPS=10,25,50,100,200 STEP_S=30 COMPRESS=10 bash supabase/tests/load/run.sh   # B
MODE=rate STEPS=25,50,100,200,400 STEP_S=30              bash supabase/tests/load/run.sh   # C
MODE=rate MIX=venta COMPANIES=L1 STEPS=10,25,50,100      bash supabase/tests/load/run.sh   # D one company
MODE=rate MIX=venta COMPANIES=all STEPS=50,100,200       bash supabase/tests/load/run.sh   # D spread
MODE=firstsync COMPANIES=L1 ROLE=vendedor STEPS=1,4,8    bash supabase/tests/load/run.sh   # E (FULL=1 FULL_PAGES=5 adds the old full read)
MODE=rate STEPS=70,70,70,70,70 STEP_S=60 STOP_ON_KNEE=0  bash supabase/tests/load/run.sh   # F soak
```

Parameters (environment): `PGURL`, `MODE`, `STEPS` (people or req/s per step), `STEP_S`, `POOL` (database connections shared by
everyone, default 40), `COMPRESS` (time compression of think times), `COMPANIES` (`all|large|medium|small|<tag>`), `MIX`
(`mixed|venta|lectura`, rate mode), `REALTIME` (0 disables the Realtime wake-up model), `ROLE` (firstsync), `FULL`, `FULL_PAGES`,
`REPEAT`, `SYNC_REPEAT`, `STOP_ON_KNEE` (0 = run every step), `OUT`, `TAG`, `SEED`, `PG_CPU` / `DRIVER_CPU`.

Each step reports per RPC: count, req/s, p50/p95/p99/max latency **including the wait for a pool connection**, the p95 of that wait,
average/max response bytes, errors by SQLSTATE and application states (e.g. `conflicto_o_inaccesible`); plus CPU per core
(`/proc/stat`), the driver's own CPU, the pool queue maximum, average active sessions per wait event (1 s samples of
`pg_stat_activity`), the maximum number of ungranted locks (`pg_locks`), and the deltas of commits, rollbacks, deadlocks, temp files,
buffer reads and WAL bytes.

### How a request is made

One transaction per request, the way PostgREST makes it:
`begin; set local role authenticated; select set_config('request.jwt.claims', '{"sub":…,"role":"authenticated","session_id":…}', true); select public.routero_…(…)::text; commit;`
(`auth.uid()` in `supabase/tests/boot.sql` reads `request.jwt.claim.sub` or `request.jwt.claims->>'sub'`;
`routero_private.comprobar_suscripcion` reads `session_id`, so every simulated device has its own session id, as a real login
does). The measured workload only calls `public.routero_*`; seeding writes tables directly as superuser.

### Pool model

The hosted database allows 60 connections and PostgREST uses a small pool, so all simulated people share a fixed pool of
`POOL` connections (default 40) with a FIFO queue; the queue time is part of every latency. Errors never come from running out of
connections in this model: overload shows up as queueing (latency), as it would behind PostgREST.

### CPU pinning

The machine has 2 vCPUs. `run.sh` pins the postmaster and every PostgreSQL process to core `PG_CPU` (0; new backends inherit it)
and the driver to `DRIVER_CPU` (1). Every number is therefore "per database core". The driver's CPU is reported each step
(it stayed under 11 %, so it was never the bottleneck).

## The "person" model, derived from the client

| What | Value | Source |
|---|---|---|
| Sync cycle | once on opening, on every local write, on `online` and when the tab becomes visible; no timer | `app/public/js/04-entity-sync.js` (`sync`, `online`, `visibilitychange`) |
| One cycle | `routero_acceso_plan` → send the outbox (one RPC per op) → `routero_cambios_desde` pages of 200 until `hay_mas` is false | `04-entity-sync.js:1413-1431` (`ciclo`), `18-subscriptions.js:47`, `04-entity-sync.js:1153-1186` |
| Realtime wake-up | every change of `public.routero_senal` (in publication `supabase_realtime`, migration line 4578) wakes **every device of the company** to run a cycle; cycles coalesce (one more at most while one runs) | `04-entity-sync.js:1507-1512`, `:1433-1444` (`sincronizar`/`otraVez`) |
| Outbox → RPC | `venta.confirmar` → `routero_venta_confirmar`, `abono.registrar` → `routero_abono_registrar`, customers / stops / products / config → `routero_aplicar`, routes → `routero_ruta_guardar`, … | `04-entity-sync.js:563-573` |
| Sale payload | 3–8 lines (`id, variante_id, cantidad, precio_centavos, datos`), optional `pago`, optional `asignar` (truck + driver + day + stop) | `04-entity-sync.js:428-465` (`opVenta`) |
| Payment of a balance | one `routero_abono_registrar` per ticket | `04-entity-sync.js:468-482` |
| Stop marked | `routero_aplicar('paradas', {estado, recibido_por, entregado_en})` | `04-entity-sync.js:533-559` |
| First sync | `routero_sync_compacto(…, 'inicial', …)` pages of 2000 until `siguiente` is null | `04-entity-sync.js:50`, `:1236-1270`, `COMPACT_SYNC.md` |
| App start | `routero_mis_membresias`, `routero_personalizacion` | `15-login.js:409`, `:557` |
| Owner panel | `routero_panel(empresa, periodo)` | `20-panel.js:75` |

Think times are not in the client (they are human). Working hypothesis used (`workload.js` `ROLES`, real seconds, exponential):

| Role | Actions | Writes / min |
|---|---|---|
| Seller (`vendedor`) | sale every 4 min (30 % paid at once, 40 % with a delivery), balance payment every 15 min, new customer every 60 min, customer edit every 30 min | 0.37 |
| Office (`despacho`) | sale every 10 min (50 % paid, 60 % delivery), balance payment every 10 min, customer edit every 30 min, panel every 15 min | 0.30 |
| Owner (`dueno`) | panel "hoy" every 5 min, panel "mes" every 15 min | 0 |
| Driver (`chofer`) | marks a stop every 4 min | 0.25 |

Requests: an idle person sends none. Each own write adds one RPC plus one cycle (2 RPCs), and each write anywhere in the company adds
about 1–2 cycles (2–4 RPCs) on **every** online device of that company (Realtime). For a company of D devices doing W writes/min, read
load from wake-ups ≈ 2–4 × D × W req/min: it grows with D².

Open-loop mix (`rate` mode, `MIX=mixed`), from the Nov 27 model, which still had a 20 s poll, at the seeded population: acceso_plan 43 %, cambios_desde 43 %,
venta_confirmar 6 %, aplicar_parada 3 %, abono_registrar 1.5 %, aplicar_cliente 1 %, new customer 0.5 %, panel 1 %. In open loop
each `cambios_desde` goes to a random person with that person's own cursor (so pages are realistic, sometimes larger).

Time compression: `COMPRESS=10` divides every think time by 10, so one simulated person sends the requests of
10 real people ("real-people equivalent" = people × COMPRESS). What it does not preserve: the number of distinct devices per
company (Realtime fan-out per write is per device), and the per-device cursor lag.

## Data shape (`seed.sql`)

`SEED_DB=1` builds 40 small companies (5 users, 200 customers, 300 variants, 2,000 sales over 12 months), 4 medium
(15 / 1,000 / 1,000 / 20,000) and 1 large (60 users, 5,000 customers, 3,000 variants, 100,000 sales over 14 months): 3–8 lines per
sale with their stock movements, payments by age (old sales mostly paid, recent ones 50 % paid / 20 % half / 30 % open), 1 % voided
(with reversal movements), half the sales on a driver's route (past stops delivered, today's pending), one op-log row per sale,
plan `pro` active. Revisions, counters, totals and FKs are set by hand (triggers off for the bulk part) and `carga.verificar()`
checks them; the baseline then runs a full realistic session through the RPCs on every size before anything is measured.

## HTTP mode (a hosted TEST project)

`load.js` can also drive the same workload through the API, the way the app does (`POST <API_URL>/rest/v1/rpc/routero_*` with a
user's JWT), so the API gateway, PostgREST, its pool and the network are part of what is measured. It was run against the hosted
test project on 2026-11-27 (results: `RESULTS.md`, "Phase 2").

```
API_URL=https://<test-ref>.supabase.co API_KEY=<publishable key> MODEL=/tmp/carga-remoto/modelo.json SECRET_FILE=/tmp/carga-remoto/secreto \
CARGA_PERMITIR_REMOTO=1 CARGA_SOY_PROYECTO_DE_PRUEBA=1 NODE_USE_ENV_PROXY=1 MODE=people STEPS=10,25,50 STEP_S=60 COMPRESS=10 POOL=200 \
  node supabase/tests/load/load.js
```

* **Never a production project.** Both confirmation variables are required and the pilot project's reference is refused in code.
* `MODEL`: `{ "companies": [{ id, tag, size }], "people": [{ empresa, usuario, rol, camion, n, email }] }`, exported from
  `carga.empresas` / `carga.personas` after seeding the target. Customers, variants, pending stops and the current revision are read
  through the API (the owner's compact first sync) and cached in `STATE_DIR` (default `/tmp/carga-remoto`).
* `SECRET_FILE`: the one password of the seeded test users (random, generated on the test machine, never committed or printed).
  The users must exist in the target's `auth.users` with that password's bcrypt hash and an `auth.identities` row each; `seed.sql`
  as committed creates only the simulated local rows `(id, email)`. On a hosted project replace that one insert with complete
  GoTrue rows (`instance_id`, `aud`, `role`, `encrypted_password`, `email_confirmed_at`, `raw_app_meta_data`, the four empty token
  columns) plus one `auth.identities` row per user (`provider = 'email'`, `provider_id = <user id>`).
* On Supabase `session_replication_role` can be changed with `SET LOCAL` (what `seed.sql` uses) but not with `set_config()`.
* Sign-ins are paced (`LOGIN_GAP_MS`, default 11 s) to stay under GoTrue's sign-in rate limit; tokens are cached for their lifetime.
* `EGRESS_CAP_MB` (default 1200): the harness stops when the response bytes it has ever downloaded pass the cap (free-plan
  projects have a monthly egress quota). `POOL` only caps the requests in flight on the client side.
* No database connection in this mode: CPU, wait events, WAL and locks are not sampled. Take `pg_stat_statements` and
  `pg_stat_database` before and after instead.
* Not simulated: the Realtime websocket itself (the wake-up *cycles* are simulated, the subscription load on the database is not).

## Cleaning up

`select * from carga.limpiar();` deletes everything the seed and the measured RPCs created for the seeded companies (every table with
an `empresa_id`, the companies, the `@load.test` users) and returns the counts; `select * from carga.huerfanos();` must then return
no rows; finally `drop schema carga cascade;`. Rehearsed on a local database (seed one company → clean → 0 orphans).
