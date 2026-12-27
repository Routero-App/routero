# Routero database load test: results of phase 1 (local PostgreSQL)

Date: 2026-11-27. Harness and method: `README.md` in this folder. Raw output: `/tmp/carga/` on the test machine (not committed).
**Every number in sections 2–8 was MEASURED locally, from a single run per step (30 s steps, 60 s for the soak) unless stated.**
Section 9 is EXTRAPOLATION to the hosted instance and is labelled as such.

## 1. Environment

| | Local run | Hosted test project (reported) |
|---|---|---|
| PostgreSQL | **16.15** (17 not installed here) | 17.12 |
| max_connections / shared_buffers / work_mem / statement_timeout | 60 / 224 MB / 2184 kB / 2 min | same |
| fsync / synchronous_commit | on / on | on / on |
| CPU | 2 vCPU VM; **PostgreSQL pinned to core 0**, driver pinned to core 1 (`taskset`) | small shared-CPU instance |
| Disk | virtio block device (`/dev/vda`, a VM virtual disk; host storage unknown) | network storage |
| Client | the harness's own wire client over a Unix socket, pool of 40 connections, FIFO queue | PostgREST pool behind the API gateway |

All throughput figures are **per database core**. The driver used 1–11 % of its core in every step (never the bottleneck).
Extensions available and used: `pg_stat_statements`, `pgstattuple` (shipped with PG 16).

Seeded database (`seed.sql`, `carga.verificar()` = 0 problems): 45 companies, 320 users, 260,000 sales, 1.43 M sale lines,
1.44 M stock movements, 239 k payments, 128 k stops, 23.7 k routes, 260 k op-log rows; **2.46 GB** (lineas_venta 857 MB,
movimientos 756 MB, operaciones_aplicadas 355 MB, ventas 259 MB, pagos 131 MB, paradas 58 MB).

Two schema states were measured:

* **original**: the schema exactly as in `supabase/migrations` at HEAD;
* **candidates**: original + `candidate_fix_company_zone.sql` + `candidate_indexes.sql` (scratch database only, not migrations).

## 2. A. Price of one request (single client, original schema, `A_baseline.txt`, 10 repetitions)

ms, p50 / p95. Payload = response bytes.

| RPC | small (5 users) | medium (15) | large (60) | typical payload |
|---|---|---|---|---|
| `acceso_plan` | 1.1 / 4.5 | 1.4 / 6.4 | 1.4 / 1.8 | 0.6 KB |
| `cambios_desde`, owner, nothing new | 28.5 / 41 | 26 / 42 | 27 / 38 | 1 KB |
| `cambios_desde`, seller, last ~50 changes | 30 / 51 | 37 / 51 | **87 / 131** | up to 118 KB |
| `cambios_desde`, driver, last ~50 changes | 36 / 72 | 75 / 113 | **170 / 247** | 15–65 KB |
| `cambios_desde` from revision 0 (one page of 200) | 179 | 1,862 | **8,695** | 68 KB |
| `venta_confirmar` (credit / + payment / + delivery) | 12 / 13 / 12 | 11 / 11 / 13 | 13 / 12 / 16 | 0.9 KB |
| `abono_registrar` | 28 | 28 | 36 | 0.3 KB |
| `aplicar` customer / new customer / stop | 3.6 / 3.5 / 3.0 | 3.4 / 2.8 / 2.7 | 3.5 / 3.1 / 2.7 | 0.06 KB |
| `panel` hoy / mes | 56 / 58 | 311 / 375 | **669 / 717** | 1–21 KB |
| `sync_compacto` page (1000 rows), owner | 70 / 196 | 76 / 349 | 139 / **1,700** | 0.6–0.96 MB |
| `sync_compacto` page, seller | 41 / 52 | 78 / 110 | 231 / 461 | 0.5 MB |
| `mis_membresias` / `personalizacion` | 2.7 / 0.4 | 2.2 / 0.5 | 1.7 / 0.4 | 0.5 KB |

Whole first sync of one device of the large company: owner 279 pages ≈ **190 MB**, seller 130–151 pages ≈ **79 MB**
(150 k rows: 137 k of them are the company's stock movements of the last 90 days).

## 3. B. People ramp (closed loop, think times ×10 compressed, pool 40, all 45 companies, Realtime wake-ups on)

`B_people_orig.txt` (original) and `B_people_fix.txt` (candidates). Interactive p95 in ms. "Real equiv." = people × 10.

| State | People (real equiv.) | req/s | DB core CPU | `cambios_desde` p50 / p95 | `venta_confirmar` p95 | `acceso_plan` p95 | Pool queue max | Result |
|---|---|---|---|---|---|---|---|---|
| original | 10 (100) | 12 | 22 % | 41 / 140 | 45 | 7 | 0 | ok |
| original | 25 (250) | 35 | 60 % | 104 / 306 | 163 | 9 | 0 | ok |
| original | 50 (500) | 54 | **99.7 %** | 886 / **3,483** | 1,203 | 88 | 7 | **saturated** |
| candidates | 50 (500) | 71 | 61 % | 16 / 233 | 115 | 16 | 0 | ok |
| candidates | 100 (1000) | 127 | **99.9 %** | 78 / **2,071** | 717 | 22 | 0 | **saturated** |

No errors (no SQLSTATE at all) in any step; no deadlocks. What saturated: the single database core (CPU), with
`LWLock:BufferMapping` (reading pages not in shared_buffers) as the main wait in the saturated steps.

Top statements, original (`B_top_statements.txt`): `routero_private.zona_empresa` (via `hoy_empresa`) 167 ms/call under load and
**the largest total time of all statements**, above `cambios_desde` itself; then `routero_panel`.
With the candidates (`B_fix_top_statements.txt`): the driver CTE `with par as (…)` inside `cambios_desde` is 95 % of the total.

## 4. C. Constant request flow (open loop, mixed workload, pool 40)

`C_rate_orig.txt`, `C_rate_fix.txt`. Latency includes the pool queue.

| State | Offered req/s | Served req/s | DB CPU | `cambios_desde` p50 / p95 | `venta_confirmar` p95 | Pool queue max |
|---|---|---|---|---|---|---|
| original | 25 | 25.8 | 51 % | 69 / 270 | 118 | 0 |
| original | 50 | **44.1** | 99 % | 3,044 / 7,867 | 4,387 | 174 |
| candidates | 50 | 51.7 | 33 % | 8 / 69 | 47 | 0 |
| candidates | 100 | 101.8 | 71 % | 18 / 195 | 167 | 0 |
| candidates | 200 | **142.1** | 99.8 % | 6,624 / 11,567 | 11,510 | 1,601 |

Knee / ceiling: **original ≈ 25–35 req/s knee, ≈ 44 req/s ceiling. Candidates ≈ 100 req/s knee, ≈ 140 req/s ceiling.**
Beyond the ceiling the database does not fail: the queue grows without bound (11 s p95 after 40 s). No errors, no deadlocks.

## 5. D. Contention: one company vs many (`MIX=venta`, only `venta_confirmar`, candidates state)

`D_one.txt`, `D_spread.txt`.

| Where | Offered sales/s | Served | p50 / p95 ms | Main waits (avg sessions) | Lock waiters max |
|---|---|---|---|---|---|
| one company (L1) | 10 | 9.4 | 15 / 29 | CPU 0.06 | 0 |
| one company (L1) | 25 | 24.3 | 16 / 38 | `Lock:transactionid` 0.06, `Lock:advisory` 0.03 | 2 |
| one company (L1) | 50 | **39.8** | 913 / 5,684 | **`Lock:transactionid` 19**, `LWLock:LockManager` 3.4, `Lock:tuple` 2.5 | 39 |
| all companies | 50 | 48.8 | 38 / 152 | CPU 1.5 | 3 |
| all companies | 100 | **59** | 8,341 / 19,262 | `Lock:transactionid` 28, `Lock:tuple` 3.4, `MultiXactMemberSLRU` | 38 |

**One company tops out at ≈ 40 sales/s** (≈ 25 sales/s with good latency): every sale of a company serialises on the company's
`routero_senal` row (`bloquear_senal`, then one `siguiente_revision` UPDATE of the same row **per row written** by the
`marcar_revision` triggers: about 12–20 updates of that row per sale), plus the per-company counters row and the advisory lock of
`comprobar_suscripcion` (taken by the `plan_guard` trigger on every row). Spread over companies the ceiling is ≈ 59 sales/s, set by
CPU/WAL (≈ 85 KB of WAL per sale including full-page images), and a third of that load still landed in the large company.
Integrity under concurrency: 3,739 sales confirmed concurrently in L1 have 3,739 distinct, gap-free tickets; no duplicate
revision; deadlocks 0 (`pg_stat_database.deadlocks` before/after); no serialization errors.

## 6. E. First-sync storm (large company, seller profile, candidates state)

`E_firstsync.txt`. Each device: 151 pages, 150,184 rows, **79.5 MB**.

| Devices at once | Time per device (p50 / max) | Pages/s served | DB CPU | `sync_compacto` page p50 / p95 |
|---|---|---|---|---|
| 1 | 4.9 s | 31 | 89 % | 24 / 41 ms |
| 4 | 17.7 / 17.8 s | 34 | 99 % | 95 / 142 ms |
| 8 | 32.5 / 33.4 s | 36 | 100 % | 178 / 232 ms |

The core serves ≈ 35 pages/s ≈ **19 MB/s of JSON**, whatever the concurrency: N simultaneous first syncs take N × 4–5 s each and
block the core for everyone else meanwhile. In the original state a seller page was ~10× slower (231 ms p50 single client).
The old full read from revision 0 costs **8.7 s per page of 200 rows** in the large company (≈ 7,000 pages for its 1.4 M rows):
it is not usable at that size; the compact path is two to three orders of magnitude cheaper.

## 7. F. Soak (70 req/s mixed ≈ 70 % of the candidates' knee, 5 × 60 s, candidates state)

`F_soak.txt`, `F_before.txt`, `F_after.txt`, `F_vmstat.txt`. (A first soak was interrupted by a server restart after 3 minutes,
`F_soak_interrupted.txt`; its three completed minutes showed 70–71.5 req/s at 43–47 % CPU, no queue, no errors.)

| Minute | Served req/s | DB CPU | `cambios_desde` p50 / p95 / p99 | `venta_confirmar` p50 / p95 | `acceso_plan` p95 | WAL MB | Errors |
|---|---|---|---|---|---|---|---|
| 1 | 71.5 | 47 % | 10.5 / 101 / 267 | 24 / 87 | 5.4 | 51.8 | 0 |
| 2 | 70.8 | 43 % | 8.6 / 89 / 223 | 18 / 64 | 4.4 | 37.5 | 0 |
| 3 | 70.0 | 46 % | 9.7 / 107 / 215 | 21 / 68 | 4.6 | 30.6 | 0 |
| 4 | 68.8 | 47 % | 10.0 / 100 / 269 | 18 / 58 | 5.0 | 55.9 | 0 |
| 5 | 69.2 | 46 % | 9.0 / 93 / 191 | 19 / 60 | 4.7 | 42.3 | 0 |

No latency drift over 5 minutes, pool queue always 0, 0 deadlocks. Over the 5 minutes: **WAL 218 MB (≈ 0.7 MB/s,
≈ 2.6 GB/hour at 70 req/s)**; temp files 99 / **758 MB** (sorts over work_mem); database +6 MB (2,520 → 2,526 MB);
`routero_senal` 45 rows, 19 k updates in 5 min, all HOT, size stable at 1.8 MB (1,835 dead tuples, autovacuum keeps up);
`suscripcion_dispositivos` 18.7 k HOT updates; `contadores` 2 k HOT updates. Host memory flat (≈ 1.1 GB used, 6.9 GB available),
no swap; vmstat shows ~1 % iowait. A 5-minute soak cannot show bloat over days.

## 8. Payload sizes (egress)

| Call | Largest response seen |
|---|---|
| `sync_compacto` page (owner, large company) | 958 KB (279 pages ≈ 190 MB per first sync) |
| `sync_compacto` page (seller) | 578 KB (≈ 79 MB per first sync, large company) |
| `cambios_desde` page of 200 | 120 KB |
| `cambios_desde` with nothing new | 1 KB (≈ 0.1 req/s per device → ≈ 260 MB per device per month from polling alone) |
| `panel` mes (large) | 21 KB |

## 9. Limits found

MEASURED (local, one PG core, single runs):

| Limit | Original schema | With the candidate fixes |
|---|---|---|
| People overall (all companies, client cadence, Realtime on) | ≈ 250–350 real people (knee), saturated at 500 | ≈ 500–700 (knee), saturated at 1,000 |
| Mixed requests/s | knee ≈ 25–35, ceiling ≈ 44 | knee ≈ 100, ceiling ≈ 140 |
| Sales/s in ONE company | (not measured on original) | ≈ 25 with p95 < 40 ms, ceiling ≈ 40 |
| Sales/s spread over companies | — | ceiling ≈ 59 |
| First syncs at once (large company, seller) | — | serialised: ≈ 35 pages/s; 8 at once = 33 s each |
| Errors / deadlocks under any load | 0 / 0 | 0 / 0 |

EXTRAPOLATION to the hosted instance (not measured): a small shared-CPU instance has a fraction of a dedicated core and network
storage, so expect the same knees or lower (×0.5–1); PostgREST, JWT verification, the pooler and Realtime add their own cost that
this test does not include. With the current schema, a few hundred simultaneously active devices is the order of magnitude where
polling alone fills the database.

What saturates first, and why: **the CPU, spent on reads that return nothing.** 86 % of all requests are the 20-second poll
(`acceso_plan` + `cambios_desde`), and in the original schema an idle `cambios_desde` costs ≈ 27 ms because of `zona_empresa`
(section 10.1); after that fix the cost moves to the seller and driver visibility CTEs, which scan the company's whole history on
every poll. Writes are cheap (10–40 ms) until many land in one company, where the per-company signal row serialises them.

## 10. Findings and candidate fixes (prioritised)

1. **`routero_private.zona_empresa()` walks the whole time-zone database on every call.** It validates the setting with
   `EXISTS (SELECT … FROM pg_catalog.pg_timezone_names …)`, a set-returning function that reads every zone. It runs inside every
   `cambios_desde` (`hoy_empresa`) and several times per `routero_panel`. Evidence: top statement by total time in the people ramp
   (686 s total, 167 ms/call under load, more than `cambios_desde` itself); single call 11 ms → 0.09 ms with the candidate (`EXPLAIN ANALYZE` on 20 calls:
   224 ms → 1.8 ms). Candidate `candidate_fix_company_zone.sql`: read the setting and validate it with `now() AT TIME ZONE z`
   inside an exception block (difference: accepts POSIX strings such as `EST5EDT`; stricter alternative: validate once when the
   config is saved and trust it). Effect, together with 2: mixed knee 25–35 → 100 req/s, ceiling 44 → 140 req/s; people knee
   ×2; idle poll 27 ms → 6 ms (owner, large company).
2. **No index for the seller scope (`ventas.creada_por`) or the driver join (`rutas.chofer_id`).** The `sv` CTE of
   `cambios_desde` (and the compact sync) filters `ventas` by `creada_por` and day with no index: every seller poll reads every sale
   of the company. Evidence: seller poll in the large company 42 ms → 10 ms with
   `create index on public.ventas (empresa_id, creada_por, creada_en)`; driver poll 107 → 74 ms with
   `create index on public.rutas (empresa_id, chofer_id)` (`candidate_indexes.sql`; measured with `/tmp/carga/poll_cost.sh`,
   20 calls each, psql overhead included).
3. **The driver's poll re-reads the driver's whole history.** The `par` CTE takes every stop of every route of the driver ever
   (`greatest(p.revision, r.revision) > p_revision` cannot use an index) and joins sales, lines and payments. With the indexes it
   is still 74 ms per idle poll in the large company and the top statement (95 % of total time) after fix 1; it grows forever with
   history. Needs a design change (e.g. restrict to routes that are pending or changed after the cursor, or store the effective
   revision on the stop row).
4. **One company serialises on `routero_senal`.** Every written row bumps the signal row (`marcar_revision` →
   `siguiente_revision`, ≈ 12–20 updates of the same row per sale) and each of those UPDATEs is a Realtime change event. Ceiling
   ≈ 40 sales/s per company with lock waits (`Lock:transactionid`) at 50/s; fine for the companies of today, the first wall for a
   large one. Candidate direction: take the revision once per transaction (one bump per RPC, rows of the same RPC share or
   derive from it), which also cuts Realtime events per sale from ~15 to 1.
5. **Realtime fan-out multiplies the polling.** Every change of `routero_senal` wakes every device of the company
   (`04-entity-sync.js:1507-1512`); with ~15 signal updates per sale, each sale costs ~2 extra cycles on every online device.
   For a 60-device company with ~20 writes/min that is ≈ 40–80 req/s of reads, more than everything measured in section 4 can
   take. (The closed-loop runs used the real mix of 45 companies, where this is small; the large-company case is computed, not
   measured.) Candidate direction: debounce the wake-up on the client (e.g. 2–5 s) and/or one signal update per transaction.
6. **The first sync is heavy and grows with activity, and the seller gets the whole company's stock movements.** 79 MB / 150 k
   rows for a seller (137 k are 90-day stock movements of the company), 190 MB for the owner; ≈ 4.9 s of database CPU per seller
   device; 8 new devices at once lock the core for 33 s. Candidate directions: send stock as aggregates for profiles without
   `ver:inventario`, smaller window for movements, gzip at the API (egress).
7. **`routero_panel` is the most expensive interactive call** (≈ 670 ms in the large company, p95 18 s when the core is saturated).
   Candidate direction: indexes on the period filters or a cached daily summary.
8. **Per-row plan checks.** The `plan_guard` trigger runs `comprobar_suscripcion` (advisory lock + `estado_suscripcion`, which
   counts memberships and devices, + an UPDATE of `suscripcion_dispositivos`) on **every row** written: ~15 times per sale.
   Visible as 1,418 calls in a run with 109 sales, `Lock:advisory` waits, and 100 k HOT updates of `suscripcion_dispositivos`.
   Candidate: check once per RPC (the RPCs already call `exigir_permiso`).
9. **Sorts spill to disk** with work_mem = 2 MB during compact sync / panel (2 GB of temp files in the large baseline).
10. **The op log keeps every request forever** (`operaciones_aplicadas`, ≈ 1.4 KB per op, 355 MB for 260 k sales): needs a
    retention policy.

No wrong result, deadlock or error under concurrency was found: 0 SQLSTATE errors in every run, 0 deadlocks, gap-free and unique
tickets/receipts under 40–60 concurrent sales per second, unique revisions. `aplicar` on a customer edited concurrently correctly
answers `conflicto_o_inaccesible` (2 of 10 in the baseline, because the harness reused a stale version), not an error.

## 11. What a local run cannot tell

* Network latency client ↔ API ↔ database (us-east-1), TLS, HTTP/2, the API gateway.
* PostgREST cost (JSON parsing, JWT verification, its own pool size and queue), Supabase Auth (token refresh writes), the
  Supavisor pooler, API rate limits.
* **Realtime's own database load**: postgres_changes with RLS checks `senal_propia` (`es_miembro`) per change per subscriber.
* PostgreSQL 17 vs 16 planner/executor differences.
* Shared CPU (steal time, burst credits) and network storage latency (fsync cost is higher there; WAL ≈ 85 KB per sale).
* Real think times: the role cadences are a working hypothesis (README), not telemetry.
* Long-term growth: autovacuum behaviour over days, index bloat over months.

---

# Phase 2: the same workload against the hosted test project, through the API (27 Nov 2026)

**Every number in this part was MEASURED on `routero-pruebas`, from a single run per step (20–45 s steps).** Latencies are what the
client saw: they include about 50 ms of network per request (the cheapest call, `personalizacion`, has p50 50–54 ms with under 1 ms of
database time). Raw output: `/tmp/carga-remoto/` on the test machine (not committed).

## P2.1 Environment

| | |
|---|---|
| Target | Supabase **free plan**, smallest instance (0.5 GB RAM, shared CPU), PostgreSQL 17.12, us-east-1, schema = `test` branch incl. the compact sync |
| API path | gateway → PostgREST (**pool of 10 database connections**) → PostgreSQL; role `authenticated` has `statement_timeout = 8s` |
| Driver | `load.js` in HTTP mode from a cloud VM through an HTTPS proxy; never above 7 % of a core |
| Seed | 7 companies (6 small: 5 users / 200 customers / 300 variants / 1,000 sales; 1 medium "M1": 15 / 1,000 / 1,000 / 10,000), 45 users, 16,000 sales, 160 MB |
| Sign-in | 45 password sign-ins, one every 11 s: no rate limit hit |
| Not exercised | the Realtime websocket (its wake-up cycles are simulated), real devices |

## P2.2 Price of one request (single client, p50 / p95 ms, network included)

| RPC | small | medium (M1) |
|---|---|---|
| `personalizacion` (network floor) | 50 / 66 | 54 / 66 |
| `acceso_plan` | 52 / 110 | 52 / 111 |
| `cambios_desde`, owner, nothing new | **151 / 164** | **151 / 162** |
| `cambios_desde`, seller, last ~50 changes | 218 / 597 | 204 / 551 |
| `cambios_desde`, driver, last ~50 changes | 171 / 340 | 225 / 1,189 |
| `cambios_desde` from revision 0 (one page) | 861 | 3,395 |
| `venta_confirmar` (credit / + payment / + delivery) | 129 / 103 / 104 | 122 / 114 / 124 |
| `abono_registrar` | 161 / 179 | 164 / 193 |
| `aplicar` customer / new customer / stop | 68 / 67 / 54 | 58 / 62 / 68 |
| `panel` hoy / mes | 263 / 270 | 420 (p95 1,520) / 352 |
| `sync_compacto` page (1,000 rows), owner / seller | 416 / 275 | 322 / 257 |

A poll that finds nothing costs about 100 ms of server time here, against 27 ms on the local core: this instance is roughly 3–4 times
slower per request than the phase 1 machine.

## P2.3 People ramp (closed loop, think times ×10 compressed, all 7 companies)

| People (real equiv.) | req/s | `cambios_desde` p50 / p95 | `venta_confirmar` p95 | `acceso_plan` p95 | Result |
|---|---|---|---|---|---|
| 10 (100) | 12.9 | 201 / 446 | 404 | 403 | ok, close to the 500 ms line |
| 25 (250) | 23.8 | 1,143 / **2,630** | 3,343 | 1,591 | **saturated** |

## P2.4 Constant request flow (open loop, mixed workload)

| Offered req/s | Served req/s | `cambios_desde` p50 / p95 | `venta_confirmar` p50 / p95 | Errors | Result |
|---|---|---|---|---|---|
| 5 | 5.4 | 193 / 556 | 269 / 421 | 0 | ok |
| 10 | 9.6 | 186 / 673 | 264 / 475 | 0 | ok |
| 15 | 14.8 | 369 / **3,893** | 344 / 3,023 | 0 | **knee** |
| 25 (40 s) | 21.9 | 1,116 / 6,915 (max 16 s) | 743 / 8,066 | 0 | saturated: **ceiling ≈ 22 req/s** |
| 30 (20 s, 615 requests) | 5.5 | median ≈ 55 s | median ≈ 52 s | **84 (14 %)**: 62 × HTTP 504 `PGRST003` (no pool connection in time), 22 × `57014` (statement timeout) | **collapse**: 112 s to answer 20 s of arrivals |
| 40 (40 s) | — | — | — | PostgREST logged 504s for 4 minutes | did not finish in 5 minutes; run cut |

* During saturation 6–9 of PostgREST's 10 connections were active and all on CPU; no lock waits, no deadlocks: **CPU-bound**, as locally.
* **Unlike the local run, past the ceiling the hosted stack fails**: requests wait for one of the 10 pool connections, statements
  running longer than 8 s are cancelled (their work is wasted), and throughput drops to about a quarter of the ceiling.
* Recovery: one minute after the overload stopped, 5 req/s were served at normal latency again (`cambios_desde` p50 213 ms).

## P2.5 Sales in ONE company (M1, only `venta_confirmar`)

| Offered sales/s | Served | p50 / p95 ms | Result |
|---|---|---|---|
| 4 | 4.5 | 126 / 475 | ok |
| 10 | 8.8 | 123 / 387 | ok |
| 16 | 13.8 | 669 / 10,425 | saturated |

1,025 sales were confirmed through the API during phase 2: no duplicate ticket number in any company, 0 deadlocks.

## P2.6 First-sync storm (M1, seller: 22,316 rows, 11.4 MB, 23 pages)

| Devices at once | Time per device | Notes |
|---|---|---|
| 1 | 12.5 s | page p50 402 ms |
| 4 | 20.7 s | page p95 2.2 s |
| 8 | 47 s | page p95 7.3 s; **one page hit the 8 s statement timeout** (that device's sync fails and must retry) |

## P2.7 Database counters over the whole phase

8,118 commits, 114 rollbacks, 0 deadlocks, 250 MB of temp files. Share of statement time (`pg_stat_statements`, before/after):
`cambios_desde` 56 %, `venta_confirmar` 18 %, `acceso_plan` 4 %, `panel` 4 %. Response bytes downloaded by the harness: 225 MB
(decompressed), mostly first syncs.

## P2.8 What this means

* **Today's test project (free plan) is comfortable up to about 10 requests per second, which the person model puts at roughly
  80–100 people using the app at the same time; its ceiling is about 22 requests per second (about 170 people) with multi-second
  waits; beyond that it returns errors.** One company can confirm about 9 sales per second comfortably.
* The limit is the instance's CPU, and the same finding as phase 1 dominates it: the 20-second poll. The phase 1 candidates
  (`zona_empresa`, two indexes) were **not** applied here; locally they tripled the ceiling. How much they give on this instance is
  not measured.
* A bigger instance moves the limit; so does a larger PostgREST pool. Neither was tested.

## P2.9 Cleanup (verified)

`carga.limpiar()` removed the 7 companies, 45 users and every row they owned (17,031 sales, 93,159 lines, 96,132 movements, 15,076
payments, 17,245 op-log rows, 38 device rows…); `carga.huerfanos()` returned no rows; companies, users, sales, customers and
memberships are back at their counts from before the test (10 / 12 / 2 / 6 / 11); `VACUUM FULL` brought the database from 137 MB
back to 18 MB (17 MB before); schema `carga` dropped. The test password and tokens were deleted from the test machine.

---

# Phase 3: the poll fix as a migration, measured on the hosted test project (27 Nov 2026)

Migration `20261127000100_routero_sondeo_ligero.sql` (on `test`, applied to `routero-pruebas`): `zona_empresa()` looks the zone up in
a copy of the zone names and only falls back to `pg_timezone_names` for a name missing from the copy (same answers as before, tests in
`supabase/tests/test_light_poll.sql`), plus the two poll indexes. It replaces the two phase 1 candidates.

Same seed as phase 2 (7 companies, 45 users, 16,000 sales), same harness, **one run per step**.

## P3.1 Price of one request (single client, p50 ms, network of about 60 ms included)

| RPC | Before (phase 2) | After |
|---|---|---|
| `cambios_desde`, owner, nothing new | 151 | **65** |
| `cambios_desde`, seller, last ~50 changes (small / medium) | 218 / 204 | 142 / 112 |
| `cambios_desde`, driver (small / medium) | 171 / 225 | 104 / 129 |
| `panel` hoy (small / medium) | 263 / 420 | 74 / 301 |
| `sync_compacto` page, seller (small / medium) | 275 / 257 | 137 / 157 |
| `venta_confirmar` | 122–129 | 104–135 |

On the server `zona_empresa` for the project's 10 real companies went from 42.9 ms to 2.2 ms in one statement.

## P3.2 Old and new function under the same conditions (A/B, minutes apart, 30 s steps, mixed workload)

The old definition was put back for two steps and the migration's definition restored afterwards (checked by md5).

| Offered req/s | Function | `cambios_desde` p50 / p95 | `venta_confirmar` p50 / p95 | Errors |
|---|---|---|---|---|
| 12 | new | 86 / 402 | 197 / 555 | 0 |
| 12 | **old** | **208 / 596** | 157 / 317 | 0 |
| 12 | new (again) | 77 / 190 | 140 / 202 | 0 |
| 18 | **old** | **1,166 / 5,002** | 1,075 / 5,225 | 0 |
| 18 | new | 82 / 403 | 160 / 470 | 0 |

At 18 requests per second the old function is saturated and the new one is not.

## P3.3 Request-rate ramp with the fix

| Offered req/s | Served | `cambios_desde` p50 / p95 | `venta_confirmar` p50 / p95 | Errors | Notes |
|---|---|---|---|---|---|
| 10 | 10.3 | 82 / 309 | 137 / 251 | 0 | |
| 15 | 14.6 | 72 / 153 | 131 / 245 | 0 | |
| 20 | 8.5 | 79 / 30,319 | 140 / 38,916 | 10 × `57014` | **one stall of about 30 s** (statement timeouts; the log shows a 6.4 s wait for a row lock); cause not identified |
| 20 (repeated twice) | 19.8 / 19.8 | 91 / 387 and 78 / 212 | 191 / 443 and 166 / 401 | 0 | the stall did not happen again |
| 25 | 23.5 | 98 / 5,536 | 225 / 5,340 | 0 | knee |
| 28 | 28.4 | 318 / 4,442 | 960 / 6,136 | 0 | saturated |
| 30 | 27 | 1,807 / 6,145 | 2,503 / 7,532 | 0 | saturated |

* **The database is no longer what saturates.** At 28 req/s only 1 of PostgREST's 10 connections was active; the gateway's own logs
  show the time is spent in the API layer in front of the database (upstream service time p95 2–4 s). Before the fix 6–9 connections
  were busy on CPU at 22 req/s.
* So on this instance the comfortable rate went from about 10 to about 20 requests per second, and the ceiling from about 22 to about
  27. The fix removes far more database work than that (phase 1: three times the ceiling), but here the small shared instance's API
  layer becomes the limit.

## P3.4 Results that vary over time on this instance (not explained)

After about 25 minutes of load in this phase the same project answered much worse for a while:

* a people ramp (10 → 35 people, ×10) collapsed: 8.8 req/s with poll p95 2.9 s at 10 people, then about 1–3 req/s with dozens of
  statement timeouts in every kind of request (sales and panel included);
* a probe at 15 req/s right after gave poll p95 2.9 s, where the same rate had given 153 ms twenty minutes earlier;
* a few minutes later the A/B steps of P3.2 were normal again.

This is consistent with a small burstable instance running out of CPU allowance under sustained load, but that was **not confirmed**:
the instance's CPU metrics are not visible from here. The people ramp of this phase is therefore not comparable with phase 2's and is
not used. Practical reading: on the free plan the short-burst numbers above cannot be sustained for long.

## P3.5 Cleanup

`carga.limpiar()` removed the second seed (16,591 sales, 45 users, 7 companies…), `carga.huerfanos()` returned no rows and the counts
equal those from before the phase; `VACUUM FULL` run. The migration stays applied on the test project.


---

# Phase 3: today's app, without the 20 s poll, and 100 sign-ups at once (23 Dec 2026, local)

**Every number was MEASURED on one machine (4 vCPU), one run per row.** Phases 1 and 2 measured an app that asked the server every 20 s
and lacked the indexes and the time-zone fix; all three changed since, so for daily use this phase replaces them.

## P3.1 Daily use (same data as phase 1, database pinned to one core, think times ×10 compressed, 30 s steps)

| People (real equiv.) | req/s | DB core CPU | `cambios_desde` p50 / p95 | `venta_confirmar` p95 | Errors | Result | Phase 1, original |
|---|---|---|---|---|---|---|---|
| 50 (500) | 22 | 19 % | 17 / 203 ms | 124 ms | 0 | ok | saturated (99.7 %) |
| 100 (1,000) | 68 | 55 % | 42 / 400 ms | 191 ms | 0 | ok | not reached |
| 200 (2,000) | 202 | 100 % | 247 / 820 ms | 2.3 s | 0 | **saturated** | not reached |
| 320 (3,200) | 176 | 100 % | 1.2 / 2.6 s | 2.7 s | 0 | saturated | not reached |

The hosted free instance was 3–4 times slower per request in phase 2, so its limit is lower than this one; it was not measured again.

## P3.2 One hundred people create their account in the same second (`signup.sh`)

Real Supabase Auth v2.200.0 and PostgREST 14.12 with the hosted sizes (Auth 10 connections, PostgREST 10), emails to a local sink that
takes as long as the row says. "Inside" = email confirmed, company created and first sync finished.

| Scenario | Form accepted | Form p50 / p95 | Inside | Errors |
|---|---|---|---|---|
| Instant email | 100 / 100 | 2.1 / 2.6 s | 100 | 0 |
| 0.3 s per email | 100 / 100 | 3.5 / 5.0 s | 100 | 0 |
| **1.5 s per email** | **50 / 100** | 5.8 / 9.0 s | 50 | 50 × HTTP 504 at 10 s; 5 people got an email for an account that doesn't exist |
| 1.5 s per email, Auth with 20 connections | 100 / 100 | 6.4 / 9.6 s | 100 | 0 |
| 1.5 s per email, Auth with 30 connections | 100 / 100 | 5.0 / 7.9 s | 100 | 0 |
| 120 people, limit of 100 emails an hour (today's production setting) | 100 / 120 | 3.8 / 5.3 s | 100 | 20 × HTTP 429 |

* **Routero's own part holds.** Creating the company, permissions, plan and first sync: p95 under 0.1 s each, 0 errors, as many
  companies as people inside in every scenario.
* **What breaks is the email.** Auth keeps a database connection busy while it sends each one and gives up after 10 s, so with 10
  connections the limit is about 10 × 10 s ÷ seconds per email.
* **Fixed in the app:** both refusals used to read "Too many attempts" or a generic error with the server's text. Now the person is told
  Routero is busy and their details are fine, and the form keeps what they typed (`app/tests/test_login_resend.js`).
* **Not applied, Matías's settings:** more Auth connections, a higher hourly email limit, a mail provider made for this.

What this can't tell: how long Gmail takes per email and how many connections it accepts at once, the real network, Supabase's per-address
limits (100 people behind 100 addresses don't reach them; 100 in one office would).


---

# Phase 4: 1,000 people at once, before and after "one message per operation" (24 and 25 Dec 2026, local)

**Every number was MEASURED on one machine (4 vCPU), one 40 s run per row** (the half-core rows twice, with different random seeds).
Real Supabase images: PostgreSQL 17.6, PostgREST 14.12, Auth 2.200.0 and Realtime 2.51.11, the first three sharing one processor cap.
143 invented companies (5, 15 or 50 people), 1,000 devices already open, each with its live channel, normal working pace.

**The cause.** Every row a sale writes took its revision with its own UPDATE of `routero_senal`, and each UPDATE is a Realtime message to
every device of the company: 7 for a 3-line sale, 16 for 7 lines with payment, 19 for 8 lines with payment and delivery. Migration
`20261225000100` makes it 1 in the three cases (`supabase/tests/test_one_signal.sql`).

| Processor (live channels without the Free limit) | Code | Messages/s | Processor used | Colleague sees the change p50 / p95 | Changes that arrived in the run | Sale saved p50 / p95 | Sales waiting for a resend at the end |
|---|---|---|---|---|---|---|---|
| 1 core | before | 522 | 1.00 (full) | 7.8 / 12.9 s | 1,486 of 1,541 | 37 / 614 ms | 0 of 129 |
| 1 core | after | 52 | 0.61 | **0.4 / 1.5 s** | 1,552 of 1,552 | 32 / 944 ms | 0 of 129 |
| 2 cores | before | 519 | 1.31 | 1.7 / 3.9 s | 1,363 of 1,363 | 24 / 269 ms | 2 of 134 |
| 2 cores | after | 42 | 0.49 | **0.2 / 0.3 s** | 1,360 of 1,360 | 19 / 64 ms | 0 of 128 |
| Half a core | before | 111 and 172 | full | 11.8 / 32.4 and 9.1 / 30.3 s | 917 of 1,366 and 1,195 of 1,570 | 0.3 / 2.8 and 0.4 / 1.9 s | 4 of 134 and 3 of 138 |
| Half a core | after | 41 and 52 | full | 2.7 / 10.5 and 5.4 / 10.7 s | 1,011 of 1,215 and 1,180 of 1,340 | **0.9 / 7.0 and 1.4 / 7.7 s** | **8 of 127 and 18 of 130** |
| 1 core, 4 times the pace | before | 344 | full | 10.5 / 32.5 s | 3,679 of 5,686 | 53 / 406 ms | 0 of 536 |
| 1 core, 4 times the pace | after | 135 | full | 5.7 / 16.7 s | 4,905 of 5,353 | **0.4 / 3.7 s** | **19 of 564** |

* **Below the limit it is better in everything that matters:** a colleague sees a sale in under half a second instead of 8, with less
  processor.
* **With the processor already full, saving a sale is slower than before.** The old flood of messages held the updates back, and
  that left room for the sales; now every colleague reads at the same moment and competes with them. It happened in both half-core
  runs and at 4 times the pace. No sale was lost or duplicated: the refused ones stay on the device and are resent by themselves.
* **Today's Free plan** (0.27 of a core, 200 live devices): at the normal pace, sale p50 0.7 to 0.5 s and p95 2.0 to 2.5 s; at twice the
  pace both versions refuse sales. The plan is the limit there, not the messages.

**Resending.** With the real client code: a sale refused with a 504 used to stay on the device until another action or message (20 simulated
minutes, 0 requests); now it is sent by itself when the wait ends (45 s in a real-time run). `app/tests/test_retries.js`.

**Tried in the harness, not in the app:** each device waiting a random 0 to 3 s before reading. With 1 core, sales were saved in 22 / 43 ms
(p50 / p95) and colleagues saw them in 1.4 / 2.9 s; with half a core it didn't help (one run: sales 2.2 / 10.3 s, 16 of 139 waiting). What is
missing with a full processor is capacity or a cheaper read, not order.

What this can't tell: the hosted server's real speed, the network, or a real phone.


---

# Phase 5: a cheaper incremental read (26 Dec 2026 UTC, local)

Phase 4 left one thing worse than before: with the processor full, saving a sale got slower, because every colleague reads at the same
moment. Migration `20261226000100` makes that read (`routero_cambios_desde`) cheaper. **Same machine, stack and method as phase 4**, one
run per row.

**Where the time went.** The subscription state was planned again on every call, the permissions were looked up three more times, a
17-branch query ran even with nothing new, and each read waited for the disk because it locks the membership row. The lock stays; the
rest is gone.

| Processor per read, PostgREST included (1,600 reads, twice) | Before | After |
|---|---|---|
| With changes to bring | 3.7 and 3.8 ms | 2.4 ms |
| Nothing new | 3.7 and 3.8 ms | 1.3 ms |

**Same answers:** 4,000 answers (1,000 people, 4 cursors: nothing new, a little, a lot, everything) are byte for byte identical.

"prod" is the code published on Dec 23; "now" has the changes of phases 4 and 5.

| 1,000 people | Code | Sale saved p50 / p95 | Colleague sees the change p50 / p95 | Changes that arrived in the run | Processor |
|---|---|---|---|---|---|
| Half a core, normal pace | prod | 143 / 1,563 ms | 11.4 / 26.3 s | 788 of 1,158 | full |
| Half a core, normal pace | phase 4 | 577 / 2,357 ms | 1.4 / 6.7 s | 1,192 of 1,202 | 0.47 |
| Half a core, normal pace | now | 213 / 1,300 ms | 1.1 / 2.9 s | 1,204 of 1,204 | 0.40 |
| Half a core, another seed | now | 264 / 866 ms | 0.9 / 2.5 s | 1,324 of 1,324 | 0.46 |
| Free plan (0.27 core, 200 live), twice the pace | prod | 818 / 2,209 ms | 12.4 / 32.9 s | 641 of 2,703 | full |
| Free plan (0.27 core, 200 live), twice the pace | now | 366 / 1,046 ms | 1.8 / 28.9 s | 707 of 2,130 | full |
| 1 core, 4 times the pace | prod | 45 / 553 ms | 9.0 / 29.2 s | 3,247 of 5,673 | full |
| 1 core, 4 times the pace | now | **199 / 1,724 ms** | 2.6 / 5.3 s | 4,960 of 4,960 | full |

* **The slowdown of phase 4 is gone at half a core and on the Free plan's size:** the slowest sales save faster than on `prod`.
* **It remains at 4 times the normal pace on a full core:** the slowest 5 % take 1.7 s instead of 0.6 s, and in exchange every colleague
  gets every change. No sale was refused for good, lost or duplicated in any run.
* **Trap when repeating this:** a run that ends saturated leaves its messages queued in Realtime and spoils the next one. Restart Realtime
  between runs. Two rows measured without that were thrown away and repeated; phase 4 didn't restart it, so its "after" rows that follow a
  "before" one may look worse than they are.


---

# Phase 6: opening the app costs a third (26 Dec 2026 UTC, local)

Phase 4 left another door open: 60 to 100 people opening the app in the same half minute saturate a small server. Nearly all of that work
is the first read of the company (`routero_sync_compacto`). Migration `20261226000200` makes it cheaper: each row is written as text once
instead of being built as jsonb, copied with its whole page once per table and turned into text again; and what a driver may see is looked
up once, not per sale.

**Same answers:** 36 of 36 whole first reads are identical (five companies, one person per role, current state and older history).

| Whole first read, server time | Before | After |
|---|---|---|
| 150 sales: owner / seller / driver | 74 / 33 / 54 ms | 21 / 10 / 19 ms |
| 800 sales: owner / seller / driver | 276 / 128 / 51 ms | 87 / 43 / 11 ms |
| 2,000 sales, owner | 347 ms | 115 ms |
| 4,000 sales, owner | 991 ms | 341 ms |
| 20,000 sales: owner / driver | 3,941 / 851 ms | 1,844 / 252 ms |

**Opening the app at once.** 0.27 of a core (the size of the Free plan), everyone opens within 30 s and the run ends 15 s later. Two runs
per row, the second with other people and the order of the versions swapped.

| People | Code | Inside at the end | Gave an error | Time to open, p50 |
|---|---|---|---|---|
| 60 | before | 44 and 46 | 4 and 3 | 8.7 and 7.3 s |
| 60 | after | **60 and 60** | **0 and 0** | 4.3 and 1.0 s |
| 100 | before | 22 and 24 | 40 and 33 | 16.8 and 7.6 s |
| 100 | after | 42 and 51 | 15 and 10 | 12.7 and 8.4 s |

* **60 people at once now fit.** 100 still don't: twice as many get in, but the processor is full. That is the plan's size.
* **Not measured:** typing the password. Its cost is Supabase Auth's own hashing, which our code can't make cheaper; people who already
  have a session don't pay it.
* The live updates' socket was refused by the local stack in all of these runs, before and after, so they are not part of the numbers.


---

# Phase 7: the first read without stock movements, and the driver's read (27 Dec 2026, local)

**Every number was MEASURED on one machine (4 vCPU)**, PostgreSQL 16, the seed of steps 1 and 2 of the README. Migrations `20261227160000`
and `20261227160100`.

| Whole first read | Rows' pages | JSON | Compressed | Server time |
|---|---|---|---|---|
| 20,000 sales, owner | 33 → 19 | 40.4 → 26.7 MB | 6.9 → 3.8 MB | 2.7 → 2.3 s |
| 20,000 sales, seller | 16 → 2 | 14.8 → 1.1 MB | 3.3 → 0.16 MB | 1.0 → 0.13 s |
| 20,000 sales, driver | 4 → 4 | 5.0 → 5.0 MB | 0.7 → 0.7 MB | 0.4 → 0.4 s |
| 2,000 sales, owner | 4 → 3 | 4.2 → 2.8 MB | 0.66 → 0.37 MB | 0.19 → 0.16 s |

| Incremental read with something new, median of 7 | Before | After |
|---|---|---|
| Driver, 2,000 sales | 10.9 ms | 5.1 ms |
| Driver, 20,000 sales | 40.1 ms | 5.0 ms |
| Driver, 100,000 sales | 61.1 ms | 3.4 ms |
| Seller, any size | 1 to 2 ms | 2 to 3 ms |

**Same answers for the driver:** 648 reads compared between the old and the new function (every driver of five companies; as a plain driver, one who
also sees their own sales and one who also edits routes; random cursors and page sizes, and reads of given rows), 73,181 rows, 0 differences.

* The people-at-once runs of phase 6 were not repeated: each opening now asks the server for less, so they should improve; that is an inference, not a measurement.
