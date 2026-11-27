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
* **candidates**: original + `candidate_fix_zona_empresa.sql` + `candidate_indexes.sql` (scratch database only, not migrations).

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
   224 ms → 1.8 ms). Candidate `candidate_fix_zona_empresa.sql`: read the setting and validate it with `now() AT TIME ZONE z`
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
   (`04-sync-entidad.js:1507-1512`); with ~15 signal updates per sale, each sale costs ~2 extra cycles on every online device.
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
