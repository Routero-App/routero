#!/usr/bin/env node
/* Routero database load driver. Run it through run.sh (local-target guard, CPU pinning, sampling). Modes:
     baseline   one request at a time, every RPC, per company size                    (experiment A)
     people     closed loop: N simulated people with the client's cadence, step list   (experiment B, F)
     rate       open loop: fixed arrival rate of the mixed workload, step list          (experiment C, D)
     firstsync  N new devices doing the compact first sync at once (+ optional full read) (experiment E)
   Parameters come from the environment (see README.md). Output: a JSON file per run in OUT (default /tmp/carga). */
"use strict";
const fs = require("node:fs"), path = require("node:path");
const { Pool, Conn, parseUrl } = require("./pgwire.js");
const W = require("./workload.js");

const E = process.env;
const PGURL = E.PGURL || "postgresql://postgres@/carga?host=/tmp/pg3&port=5435";
const MODE = E.MODE || "people";
const POOL = Number(E.POOL || 40);
const STEP_S = Number(E.STEP_S || 30);
const STEPS = String(E.STEPS || "10").split(",").map(Number);
const K = Number(E.COMPRESS || 1);                 // time compression: 10 = every think time divided by 10
const MIXCO = E.COMPANIES || "all";                 // all | large | medium | small | <etiqueta> (one company)
const MIX = E.MIX || "mixed";                       // rate mode: mixed | venta | lectura
const REALTIME = E.REALTIME !== "0";
const OUT = E.OUT || "/tmp/carga";
const TAG = E.TAG || MODE;
const SEED = Number(E.SEED || 42);
// HTTP transport (hosted TEST project only): API_URL=https://<ref>.supabase.co API_KEY=<publishable key> MODEL=<json> SECRET_FILE=<file>
const API = (E.API_URL || "").replace(/\/+$/, ""), HTTP = !!API;
const STATE = E.STATE_DIR || "/tmp/carga-remoto";
const EGRESS_CAP = Number(E.EGRESS_CAP_MB || 1200) * 1048576;      // response bytes (decompressed) this harness may ever download from the target
let rs = SEED >>> 0;
const rnd = () => { rs ^= rs << 13; rs >>>= 0; rs ^= rs >>> 17; rs ^= rs << 5; rs >>>= 0; return rs / 4294967296; };
const expo = (mean) => -Math.log(1 - rnd()) * mean;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const now = () => Date.now();

/* ---------------- stats ---------------- */
class Stats {
  constructor() { this.by = {}; this.t0 = now(); }
  rec(name, r) {
    const s = this.by[name] = this.by[name] || { n: 0, lat: [], wait: [], err: {}, bytes: 0, maxBytes: 0, app: {} };
    s.n++; s.lat.push(r.ms); s.wait.push(r.waitMs);
    if (r.error) s.err[r.error.code] = (s.err[r.error.code] || 0) + 1;
    const b = r.payload || 0; s.bytes += b; if (b > s.maxBytes) s.maxBytes = b;
    if (r.appState) s.app[r.appState] = (s.app[r.appState] || 0) + 1;
  }
  summary() {
    const secs = (now() - this.t0) / 1000, out = {};
    let tot = 0;
    for (const k of Object.keys(this.by).sort()) {
      const s = this.by[k]; tot += s.n;
      out[k] = { n: s.n, rps: +(s.n / secs).toFixed(2), p50: pct(s.lat, 50), p95: pct(s.lat, 95), p99: pct(s.lat, 99), max: pct(s.lat, 100),
                 wait_p95: pct(s.wait, 95), err: s.err, app: s.app, avgBytes: s.n ? Math.round(s.bytes / s.n) : 0, maxBytes: s.maxBytes };
    }
    return { secs: +secs.toFixed(1), total: tot, rps: +(tot / secs).toFixed(1), rpc: out };
  }
}
function lastInt(text, key, dflt) {
  const i = text ? text.lastIndexOf('"' + key + '":') : -1;
  if (i < 0) return dflt;
  const v = parseInt(text.slice(i + key.length + 3), 10);
  return Number.isFinite(v) ? v : dflt;
}
function hayMas(text) { const h = text.lastIndexOf('"hay_mas":'); return h >= 0 && /^"hay_mas": ?true/.test(text.slice(h, h + 16)); }
function pct(a, p) { if (!a.length) return null; const b = Float64Array.from(a).sort(); return +b[Math.min(b.length - 1, Math.ceil(p / 100 * b.length) - 1)].toFixed(1); }

/* ---------------- system / database sampling ---------------- */
function cpuTimes() {
  return fs.readFileSync("/proc/stat", "utf8").split("\n").filter((l) => /^cpu\d* /.test(l)).map((l) => {
    const f = l.trim().split(/\s+/), v = f.slice(1).map(Number); return { cpu: f[0], idle: v[3] + v[4], total: v.reduce((a, b) => a + b, 0) };
  });
}
function cpuUtil(a, b) { const r = {}; a.forEach((x, i) => { const dt = b[i].total - x.total; r[x.cpu] = dt ? +(100 * (1 - (b[i].idle - x.idle) / dt)).toFixed(1) : 0; }); return r; }
let mon;
async function dbSnap() {
  if (!mon) return { commit: 0, rollback: 0, deadlocks: 0, temp_files: 0, temp_bytes: 0, blks_read: 0, blks_hit: 0, lsn: "0/0", size: 0 };
  const r = await mon.query(`select xact_commit, xact_rollback, deadlocks, temp_files, temp_bytes, blks_read, blks_hit, pg_current_wal_lsn()::text,
     (select count(*) from pg_stat_activity where application_name='routero-carga' and state='active' and pid<>pg_backend_pid()),
     pg_database_size(current_database()) from pg_stat_database where datname=current_database()`);
  const v = r.rows[0];
  return { commit: +v[0], rollback: +v[1], deadlocks: +v[2], temp_files: +v[3], temp_bytes: +v[4], blks_read: +v[5], blks_hit: +v[6], lsn: v[7], size: +v[9] };
}
async function walDiff(a, b) { if (!mon) return 0; const r = await mon.query(`select pg_wal_lsn_diff('${b}','${a}')`); return +r.rows[0][0]; }
function sampler(bucket) {
  let stop = false;
  (async () => {
    while (!stop) {
      const r = !mon ? {} : await mon.query(`select coalesce(wait_event_type||':'||wait_event,'CPU'), count(*) from pg_stat_activity
         where application_name='routero-carga' and state='active' and pid<>pg_backend_pid() group by 1;
         select count(*) from pg_locks where not granted;`);
      if (r.rows) for (const row of r.rows) {
        if (row.length === 2) bucket.waits[row[0]] = (bucket.waits[row[0]] || 0) + Number(row[1]);
        else bucket.lockWaitMax = Math.max(bucket.lockWaitMax || 0, Number(row[0]));
      }
      bucket.samples++;
      bucket.poolWaitMax = Math.max(bucket.poolWaitMax || 0, pool.waiting);
      await sleep(1000);
    }
  })();
  return () => { stop = true; };
}
async function measure(label, fn, extra) {
  const st = new Stats(), sb = { waits: {}, samples: 0 };
  const c0 = cpuTimes(), d0 = await dbSnap(), u0 = process.cpuUsage(), t0 = now();
  const stopS = sampler(sb);
  await fn(st);
  stopS();
  const c1 = cpuTimes(), d1 = await dbSnap(), u1 = process.cpuUsage(u0), el = (now() - t0) / 1000;
  const res = Object.assign({ label }, extra || {}, st.summary(), {
    cpu: cpuUtil(c0, c1), driverCpuPct: +(100 * (u1.user + u1.system) / 1e6 / el).toFixed(1),
    db: { commits: d1.commit - d0.commit, rollbacks: d1.rollback - d0.rollback, deadlocks: d1.deadlocks - d0.deadlocks, temp_files: d1.temp_files - d0.temp_files,
          temp_bytes: d1.temp_bytes - d0.temp_bytes, blks_read: d1.blks_read - d0.blks_read, blks_hit: d1.blks_hit - d0.blks_hit,
          wal_bytes: await walDiff(d0.lsn, d1.lsn), size_bytes: d1.size },
    waits: Object.fromEntries(Object.entries(sb.waits).map(([k, v]) => [k, +(v / Math.max(1, sb.samples)).toFixed(2)]).sort((a, b) => b[1] - a[1])),
    lockWaitMax: sb.lockWaitMax || 0, poolQueueMax: sb.poolWaitMax || 0 });
  print(res);
  return res;
}
function print(r) {
  console.log(`\n== ${r.label}: ${r.total} req in ${r.secs}s = ${r.rps} req/s | cpu ${JSON.stringify(r.cpu)} driver ${r.driverCpuPct}% | pool queue max ${r.poolQueueMax} | lock waits max ${r.lockWaitMax} | deadlocks ${r.db.deadlocks} | WAL ${(r.db.wal_bytes / 1048576).toFixed(1)} MB | temp ${r.db.temp_bytes}`);
  console.log("   waits (avg active sessions): " + JSON.stringify(r.waits));
  console.log("   " + "rpc".padEnd(26) + "n".padStart(7) + "rps".padStart(8) + "p50".padStart(8) + "p95".padStart(8) + "p99".padStart(8) + "max".padStart(9) + "  qwait95  avgB    maxB  errors/app");
  for (const [k, s] of Object.entries(r.rpc)) {
    console.log("   " + k.padEnd(26) + String(s.n).padStart(7) + String(s.rps).padStart(8) + String(s.p50).padStart(8) + String(s.p95).padStart(8) + String(s.p99).padStart(8) +
      String(s.max).padStart(9) + String(s.wait_p95).padStart(9) + String(s.avgBytes).padStart(7) + String(s.maxBytes).padStart(8) + "  " +
      (Object.keys(s.err).length ? JSON.stringify(s.err) : "") + (Object.keys(s.app).length ? JSON.stringify(s.app) : ""));
  }
}

/* ---------------- HTTP transport (PostgREST, as the real app) ---------------- */
/** Same contract as pgwire.Pool.run(): { rows: [[text]], error: { code }, ms, waitMs }. `size` caps the requests in flight on OUR side
    (browser-like); the real queueing happens in the API gateway / PostgREST pool and is part of `ms`. */
class HttpPool {
  constructor(size) { this.size = size; this.active = 0; this.queue = []; this.file = path.join(STATE, "egress.json");
    try { this.bytes = JSON.parse(fs.readFileSync(this.file, "utf8")).bytes || 0; } catch (e) { this.bytes = 0; } this.bytes0 = this.bytes; }
  async run(req) {
    const t0 = process.hrtime.bigint();
    if (this.active >= this.size) await new Promise((ok) => this.queue.push(ok));
    this.active++;
    const t1 = process.hrtime.bigint(), r = { rows: [], status: "C" };
    try {
      if (this.bytes > EGRESS_CAP) { stopping = true; throw Object.assign(new Error("egress cap"), { code: "EGRESS_CAP" }); }
      const res = await fetch(`${API}/rest/v1/rpc/${req.fn}`, { method: "POST", body: JSON.stringify(req.args),
        headers: { apikey: E.API_KEY, Authorization: "Bearer " + req.p.token, "Content-Type": "application/json" }, signal: AbortSignal.timeout(130000) });
      const text = await res.text();
      this.bytes += Buffer.byteLength(text);
      if (res.ok) r.rows = [[text]];
      else { let code = "HTTP" + res.status; try { const o = JSON.parse(text); if (o && o.code) code = String(o.code); } catch (e) { /* not JSON */ }
        r.status = "E"; r.error = { code, message: text.slice(0, 200) }; }
    } catch (e) { r.status = "E"; r.error = { code: e.code || "NET_" + ((e.cause && e.cause.code) || e.name) }; }
    this.active--; const w = this.queue.shift(); if (w) w();
    const t2 = process.hrtime.bigint();
    r.waitMs = Number(t1 - t0) / 1e6; r.ms = Number(t2 - t0) / 1e6; r.dbMs = Number(t2 - t1) / 1e6;
    return r;
  }
  get waiting() { return this.queue.length; }
  close() { fs.mkdirSync(STATE, { recursive: true }); fs.writeFileSync(this.file, JSON.stringify({ bytes: this.bytes }));
    console.log(`egress (decompressed response bytes): this run ${((this.bytes - this.bytes0) / 1048576).toFixed(1)} MB, total ${(this.bytes / 1048576).toFixed(1)} MB of ${EGRESS_CAP / 1048576} MB cap`); }
}
/** Password sign-in of every test user (GoTrue), paced under the sign-in rate limit; tokens are cached in STATE_DIR (mode 600) so the
    next run does not sign in again. The password is read from SECRET_FILE and never printed. */
async function signIn(persons) {
  const file = path.join(STATE, "tokens.json");
  let cache = {}; try { cache = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { /* first run */ }
  const pw = fs.readFileSync(E.SECRET_FILE, "utf8").trim(), gap = Number(E.LOGIN_GAP_MS || 11000);
  for (const p of persons) {
    const c = cache[p.email];
    if (c && c.exp - 600 > Date.now() / 1000) { p.token = c.token; continue; }
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: E.API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ email: p.email, password: pw }) });
      const o = await res.json().catch(() => ({}));
      if (res.ok && o.access_token) { p.token = o.access_token; cache[p.email] = { token: o.access_token, exp: Math.floor(Date.now() / 1000) + (o.expires_in || 3600) };
        fs.writeFileSync(file, JSON.stringify(cache), { mode: 0o600 }); break; }
      if (res.status === 429 && attempt < 8) { console.log(`   sign-in rate limit (429), waiting 60 s`); await sleep(60000); continue; }
      throw new Error(`sign-in failed for test user n=${p.n}: HTTP ${res.status} ${o.error_code || o.code || ""} ${o.msg || o.error_description || ""}`);
    }
    process.stdout.write(".");
    await sleep(gap);
  }
}
/** HTTP model: who is who comes from MODEL (json exported from carga.empresas / carga.personas); customers, variants, pending stops and
    the current revision come from the API itself (the owner's compact first sync), cached in STATE_DIR except the revision. */
async function loadModelHttp() {
  const m = JSON.parse(fs.readFileSync(E.MODEL, "utf8")), persons = [];
  for (const c of m.companies) companies[c.id] = { id: c.id, tag: c.tag, size: c.size, rev: 0, today: null, people: [], customers: [], variants: [], trucks: [], routeIds: {}, stops: {}, credit: [], custVer: {} };
  for (const x of m.people) {
    const co = companies[x.empresa]; if (!co) continue;
    const p = { empresa: x.empresa, usuario: x.usuario, rol: x.rol, camion: x.camion, n: x.n, email: x.email, co, session: W.uuid(), cursor: 0, running: null, again: false, ops: [] };
    co.people.push(p); persons.push(p); if (p.rol === "chofer") co.trucks.push({ camion: p.camion, chofer: p.usuario });
  }
  await signIn(persons);
  pool = new HttpPool(4);
  const file = path.join(STATE, "model-cache.json");
  let cache = {}; try { cache = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { /* first run */ }
  for (const co of Object.values(companies)) {
    const owner = co.people.find((p) => p.rol === "dueno");
    if (!cache[co.id]) {
      const c = { customers: [], variants: [], stops: {} }, rutas = {}, par = [];
      let stt = null;
      for (let k = 0; k < 400; k++) {
        const r = await pool.run(W.RPC.sync_compacto(owner, stt));
        if (r.error) throw new Error("model: first sync failed for " + co.tag + ": " + r.error.code + " " + (r.error.message || ""));
        const o = JSON.parse(r.rows[0][0]);
        for (const x of o.cambios || []) {
          if (x.entidad === "clientes") c.customers.push({ id: x.id });
          else if (x.entidad === "variantes" && x.fila.activo !== false) c.variants.push({ id: x.id, precio: Number(x.fila.precio_centavos) || 100 });
          else if (x.entidad === "rutas") rutas[x.id] = x.fila;
          else if (x.entidad === "paradas" && x.fila.estado === "pendiente") par.push(x);
        }
        if (!stt) stt = { tope: o.tope, corte: o.corte };
        stt.sig = o.siguiente && o.siguiente.entidad ? o.siguiente : null;
        if (!stt.sig) break;
      }
      const ayer = new Date(Date.parse(stt.corte) + 89 * 86400000).toISOString().slice(0, 10);
      for (const x of par) { const ru = rutas[x.fila.ruta_id]; if (ru && ru.chofer_id && ru.fecha >= ayer) (c.stops[ru.chofer_id] = c.stops[ru.chofer_id] || []).push({ id: x.id, version: Number(x.fila.version) || 1 }); }
      cache[co.id] = c; fs.mkdirSync(STATE, { recursive: true }); fs.writeFileSync(file, JSON.stringify(cache));
    }
    Object.assign(co, { customers: cache[co.id].customers.slice(), variants: cache[co.id].variants, stops: JSON.parse(JSON.stringify(cache[co.id].stops)) });
    const r = await pool.run(W.RPC.sync_compacto(owner, null, 1));       // one row: the current revision ("tope") and the cut-off date
    if (r.error) throw new Error("model: revision of " + co.tag + ": " + r.error.code);
    const o = JSON.parse(r.rows[0][0]);
    co.rev = Number(o.tope); co.today = new Date(Date.parse(o.corte) + 90 * 86400000).toISOString().slice(0, 10);
    co.people.forEach((p) => { p.cursor = co.rev; });
  }
  pool.close();
}

/* ---------------- model state ---------------- */
let pool, companies = {}, people = [];
async function loadModel() {
  const r = await mon.query(`select e.empresa_id, e.etiqueta, e.tamano, s.revision, (now() at time zone 'America/New_York')::date::text
      from carga.empresas e join public.routero_senal s using (empresa_id);
    select empresa_id, usuario_id, rol, camion_id, n from carga.personas order by empresa_id, n;
    select c.empresa_id, c.id from carga.clientes c;
    select v.empresa_id, v.id, v.precio from carga.variantes v;
    select r.empresa_id, r.chofer_id, p.id, p.version from public.paradas p join public.rutas r on r.empresa_id=p.empresa_id and r.id=p.ruta_id
      where p.estado='pendiente' and r.fecha >= (now() at time zone 'America/New_York')::date - 1;`);
  // rows of the 5 statements arrive concatenated; split by shape
  for (const row of r.rows) {
    if (row.length === 5 && /^\d+$/.test(row[3]) && /^\d{4}-/.test(row[4]))
      companies[row[0]] = { id: row[0], tag: row[1], size: row[2], rev: +row[3], today: row[4], people: [], customers: [], variants: [], trucks: [], routeIds: {}, stops: {}, credit: [], custVer: {} };
  }
  for (const row of r.rows) {
    const co = companies[row[0]]; if (!co) continue;
    if (row.length === 5 && /^\d+$/.test(row[4]) && !/^\d{4}-/.test(row[4]) && (row[2] === "dueno" || row[2] === "vendedor" || row[2] === "despacho" || row[2] === "chofer")) {
      const p = { empresa: row[0], usuario: row[1], rol: row[2], camion: row[3], n: +row[4], co, session: W.uuid(), cursor: co.rev, running: null, again: false, ops: [] };
      co.people.push(p); if (p.rol === "chofer") co.trucks.push({ camion: p.camion, chofer: p.usuario });
    } else if (row.length === 2) co.customers.push({ id: row[1] });
    else if (row.length === 3) co.variants.push({ id: row[1], precio: +row[2] });
    else if (row.length === 4) (co.stops[row[1]] = co.stops[row[1]] || []).push({ id: row[2], version: +row[3] });
  }
}
function pickCompanies() {
  const all = Object.values(companies);
  if (MIXCO === "all") return all;
  if (["large", "medium", "small"].includes(MIXCO)) return all.filter((c) => c.size === MIXCO);
  return all.filter((c) => c.tag === MIXCO);
}
/** People for a step: the rosters of the chosen companies, shuffled with the fixed SEED (so N people keep the real role mix and
    are spread over the companies; the same N gives the same people every run). More people than the rosters = extra devices. */
function choosePeople(n) {
  const all = []; pickCompanies().forEach((co) => co.people.forEach((p) => all.push(p)));
  let r = 12345;
  const rr = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; };
  for (let i = all.length - 1; i > 0; i--) { const k = Math.floor(rr() * (i + 1)); [all[i], all[k]] = [all[k], all[i]]; }
  const out = [];
  for (let i = 0; out.length < n; i++) {
    const p0 = all[i % all.length];
    out.push(i < all.length ? p0 : Object.assign({}, p0, { session: W.uuid(), cursor: p0.co.rev, running: null, again: false, ops: [] }));
  }
  return out;
}

/* ---------------- requests ---------------- */
async function call(st, name, sql) {
  const r = await pool.run(sql);
  const last = r.rows.length ? r.rows[r.rows.length - 1][0] : null;
  r.text = last; r.payload = last ? Buffer.byteLength(last) : 0;
  if (!r.error && last && name !== "cambios_desde" && name !== "sync_compacto") {
    const m = /"estado": ?"([a-z_]+)"/.exec(last.length > 2000 ? last.slice(0, 2000) : last);
    if (m && m[1] !== "ok" && m[1] !== "aplicada") r.appState = m[1];
  }
  if (st) st.rec(name, r);
  return r;
}
async function readChanges(st, p) {
  for (let page = 0; page < 10; page++) {
    const r = await call(st, "cambios_desde", W.RPC.cambios_desde(p, p.cursor));
    if (r.error || !r.text) return;
    const rev = lastInt(r.text, "revision", p.cursor);
    if (rev > p.cursor) p.cursor = rev;
    if (!hayMas(r.text)) return;
  }
}
/** One client cycle (sync/sync-entidad.js ciclo): plan check, send the outbox, read the changes. */
async function cycle(st, p) {
  await call(st, "acceso_plan", W.RPC.acceso_plan(p));
  let wrote = false;
  while (p.ops.length) {
    const op = p.ops.shift(), r = await call(st, op.name, op.sql(p));
    if (!r.error && op.after) op.after(r);
    if (!r.error) wrote = true;
  }
  await readChanges(st, p);
  if (wrote && REALTIME) realtime(st, p.co);
}
function sincronizar(st, p) {
  if (p.running) { p.again = true; return p.running; }
  p.running = (async () => { try { do { p.again = false; await cycle(st, p); } while (p.again && !stopping); } finally { p.running = null; } })();
  return p.running;
}
/** Every committed write bumps routero_senal, which is in the supabase_realtime publication: every online device of the company
    is woken (sync/sync-entidad.js:1509-1511) and runs a cycle (coalesced like sincronizar(): one more at most while one is running). */
function realtime(st, co) {
  setTimeout(() => { if (!stopping) for (const d of co.online || []) sincronizar(st, d); }, W.CADENCE.realtimeDelayMs / K);
}

/* ---------------- actions ---------------- */
function opSale(p, paidShare, delivShare) {
  const s = W.buildSale(p, p.co, rnd, { paid: rnd() < paidShare, delivery: rnd() < delivShare });
  return { name: "venta_confirmar", sql: (pp) => W.RPC.venta_confirmar(pp, s.venta), after: (r) => {
    if (s.paid < s.total) p.co.credit.push({ id: s.venta.id, owner: p.usuario, saldo: s.total - s.paid });
    if (s.venta.asignar) { const c = s.venta.asignar.chofer_id; (p.co.stops[c] = p.co.stops[c] || []).push({ id: s.venta.asignar.parada_id, version: 1 }); }
  } };
}
function opAbono(p) {
  const i = p.co.credit.findIndex((c) => c.owner === p.usuario || p.rol === "despacho");
  if (i < 0) return null;
  const c = p.co.credit.splice(i, 1)[0], monto = Math.max(1, Math.floor(c.saldo / 2));
  return { name: "abono_registrar", sql: (pp) => W.RPC.abono_registrar(pp, { id: W.uuid(), venta_id: c.id, monto_centavos: monto,
    datos: { metodo: "efectivo", referencia: "", nota: "", vendedor: "Seller", fecha: new Date().toISOString(), cobro_id: W.uuid() } }) };
}
function opCustomer(p, isNew) {
  const co = p.co;
  if (isNew) { const id = W.uuid(); return { name: "aplicar_cliente_nuevo", sql: (pp) => W.RPC.aplicar(pp, "clientes", id, 0, { nombre: "New customer", activo: true, telefono: "555" }),
    after: (r) => { co.customers.push({ id }); co.custVer[id] = 1; } }; }
  const c = co.customers[Math.floor(rnd() * co.customers.length)], v = co.custVer[c.id] || 1;
  return { name: "aplicar_cliente", sql: (pp) => W.RPC.aplicar(pp, "clientes", c.id, co.custVer[c.id] || v, { telefono: "555-" + Math.floor(rnd() * 9999) }),
    after: (r) => { const m = /"version": ?(\d+)/.exec(r.text || ""); if (m) co.custVer[c.id] = +m[1]; } };
}
function opStop(p) {
  const l = p.co.stops[p.usuario] || [];
  if (!l.length) return null;
  const s = l.shift();
  return { name: "aplicar_parada", sql: (pp) => W.RPC.aplicar(pp, "paradas", s.id, s.version, { estado: "entregada", recibido_por: "Front desk", entregado_en: new Date().toISOString() }),
    after: (r) => { const m = /"version": ?(\d+)/.exec(r.text || ""); if (m) { s.version = +m[1]; l.push(s); } } };
}
function opProduct(p) {
  return { name: "aplicar_producto", sql: (pp) => W.RPC.aplicar(pp, "productos", "00000000-0000-0000-0000-000000000000", 0, { nombre: "x" }) };
}

/** A person's life in the closed loop: poll timer + action timers (exponential think times), all divided by K. */
function live(st, p, untilMs) {
  const R = W.ROLES[p.rol], timers = [];
  const every = (meanS, fn) => { if (!meanS) return; const tick = () => { if (stopping || now() > untilMs) return; fn(); timers.push(setTimeout(tick, expo(meanS * 1000 / K))); }; timers.push(setTimeout(tick, expo(meanS * 1000 / K))); };
  const act = (op) => { if (op) { p.ops.push(op); sincronizar(st, p); } };
  // first poll at a random phase of the interval, then every INTERVALO
  const poll = () => { if (stopping || now() > untilMs) return; sincronizar(st, p); timers.push(setTimeout(poll, W.CADENCE.pollSeconds * 1000 / K)); };
  timers.push(setTimeout(poll, rnd() * W.CADENCE.pollSeconds * 1000 / K));
  every(R.sale, () => act(opSale(p, R.salePaidShare, R.saleDeliveryShare)));
  every(R.abono, () => act(opAbono(p)));
  every(R.newCustomer, () => act(opCustomer(p, true)));
  every(R.editCustomer, () => act(opCustomer(p, false)));
  every(R.stop, () => act(opStop(p)));
  every(R.panel, () => call(st, "panel_hoy", W.RPC.panel(p, "hoy")));
  every(R.panelMonth, () => call(st, "panel_mes", W.RPC.panel(p, "mes")));
  return () => timers.forEach(clearTimeout);
}
let stopping = false;

/* ---------------- modes ---------------- */
async function modePeople() {
  const results = [];
  for (const n of STEPS) {
    const ps = choosePeople(n);
    Object.values(companies).forEach((c) => { c.online = []; });
    ps.forEach((p) => { p.co.online.push(p); p.ops = []; p.again = false; });
    stopping = false;
    const res = await measure(`people=${n} (x${K} compression = ${n * K} real-people equivalent) pool=${POOL} companies=${MIXCO}`, async (st) => {
      const until = now() + STEP_S * 1000, stops = ps.map((p) => live(st, p, until));
      await sleep(STEP_S * 1000);
      stopping = true; stops.forEach((f) => f());
      await Promise.all(ps.map((p) => p.running).filter(Boolean));
    }, { people: n, compression: K, realEquivalent: n * K, pool: POOL, companies: MIXCO, realtime: REALTIME });
    results.push(res);
    const inter = ["venta_confirmar", "cambios_desde", "acceso_plan", "abono_registrar", "aplicar_parada", "aplicar_cliente"].map((k) => res.rpc[k]).filter(Boolean);
    const errs = Object.values(res.rpc).reduce((a, s) => a + Object.values(s.err).reduce((x, y) => x + y, 0), 0);
    if (E.STOP_ON_KNEE !== "0" && (inter.some((s) => s.p95 > 500) || errs > 0)) { console.log(`   -> stop: p95 > 500 ms or errors (${errs})`); break; }
    await sleep(2000);
  }
  return results;
}
/** Open-loop mix, derived from the person model: per person per real minute (see README.md "Request mix"). */
function mixWeights() {
  if (MIX === "venta") return [["venta_confirmar", 1]];
  if (MIX === "lectura") return [["cambios_desde", 1], ["acceso_plan", 1]];
  return [["acceso_plan", 0.43], ["cambios_desde", 0.43], ["venta_confirmar", 0.06], ["abono_registrar", 0.015], ["aplicar_parada", 0.03],
          ["aplicar_cliente", 0.01], ["aplicar_cliente_nuevo", 0.005], ["panel_hoy", 0.01]];
}
async function modeRate() {
  const results = [], w = mixWeights(), totalW = w.reduce((a, x) => a + x[1], 0);
  const cos = pickCompanies();
  const ps = []; cos.forEach((c) => c.people.forEach((p) => ps.push(p)));
  const byRole = (rol) => ps.filter((p) => p.rol === rol);
  const sellers = ps.filter((p) => p.rol === "vendedor" || p.rol === "despacho"), drivers = byRole("chofer"), owners = byRole("dueno");
  for (const rate of STEPS) {
    stopping = false;
    const res = await measure(`rate=${rate}/s mix=${MIX} pool=${POOL} companies=${MIXCO}`, async (st) => {
      const until = now() + STEP_S * 1000, inflight = new Set();
      let next = now();
      while (now() < until) {
        next += expo(1000 / rate);
        const d = next - now(); if (d > 1) await sleep(d);
        let x = rnd() * totalW, name = w[0][0];
        for (const [k, v] of w) { if ((x -= v) <= 0) { name = k; break; } }
        let p, op = null, sql = null;
        if (name === "venta_confirmar") { p = sellers[Math.floor(rnd() * sellers.length)]; op = opSale(p, 0.3, 0.4); }
        else if (name === "abono_registrar") { p = sellers[Math.floor(rnd() * sellers.length)]; op = opAbono(p) || opSale(p, 0.3, 0.4); }
        else if (name === "aplicar_parada") { p = drivers[Math.floor(rnd() * drivers.length)]; op = opStop(p); if (!op) continue; }
        else if (name === "aplicar_cliente" || name === "aplicar_cliente_nuevo") { p = sellers[Math.floor(rnd() * sellers.length)]; op = opCustomer(p, name === "aplicar_cliente_nuevo"); }
        else if (name === "panel_hoy") { p = owners[Math.floor(rnd() * owners.length)]; sql = W.RPC.panel(p, "hoy"); }
        else { p = ps[Math.floor(rnd() * ps.length)]; }
        let pr;
        if (op) pr = call(st, op.name, op.sql(p)).then((r) => { if (!r.error && op.after) op.after(r); });
        else if (sql) pr = call(st, name, sql);
        else if (name === "acceso_plan") pr = call(st, name, W.RPC.acceso_plan(p));
        else pr = (async () => { const r = await call(st, "cambios_desde", W.RPC.cambios_desde(p, p.cursor)); const v = lastInt(r.text, "revision", p.cursor); if (v > p.cursor) p.cursor = v; })();
        inflight.add(pr); pr.finally(() => inflight.delete(pr));
        if (inflight.size > 20000) break;   // the database is far behind: stop this step
      }
      stopping = true;
      await Promise.all([...inflight]);
    }, { rate, mix: MIX, pool: POOL, companies: MIXCO });
    results.push(res);
    if (E.STOP_ON_KNEE !== "0" && (res.rps < rate * 0.8 || Object.values(res.rpc).some((s) => s.p95 > 2000))) { console.log("   -> stop: throughput < 80% of offered or p95 > 2 s"); break; }
    await sleep(3000);
  }
  return results;
}
async function modeFirstSync() {
  const results = [], cos = pickCompanies(), co = cos.sort((a, b) => b.people.length - a.people.length)[0];
  const rol = E.ROLE || "dueno";
  for (const n of STEPS) {
    const base = co.people.filter((p) => p.rol === rol)[0] || co.people[0];
    const devs = Array.from({ length: n }, () => Object.assign({}, base, { session: W.uuid() }));
    const per = [];
    const res = await measure(`firstsync devices=${n} role=${rol} company=${co.tag} (${co.people.length} users) pool=${POOL}${E.FULL === "1" ? " + full read (first " + (E.FULL_PAGES || 20) + " pages)" : ""}`, async (st) => {
      await Promise.all(devs.map(async (d) => {
        const t0 = now(); let pages = 0, bytes = 0, rows = 0, stt = null;
        for (let i = 0; i < 400; i++) {
          const r = await call(st, "sync_compacto", W.RPC.sync_compacto(d, stt));
          pages++; bytes += r.payload;
          if (r.error || !r.text) break;
          const o = JSON.parse(r.text); rows += (o.cambios || []).length;
          if (!stt) stt = { tope: o.tope, corte: o.corte };
          stt.sig = o.siguiente && o.siguiente.entidad ? o.siguiente : null;
          if (!stt.sig) break;
        }
        let full = null;
        if (E.FULL === "1") {
          const t1 = now(); let fb = 0, fp = 0, cur = 0, fr = 0;
          for (; fp < Number(E.FULL_PAGES || 20); fp++) {
            const r = await call(st, "cambios_desde_full", W.RPC.cambios_desde(d, cur)); fb += r.payload;
            if (r.error || !r.text) break;
            cur = lastInt(r.text, "revision", cur);
            fr += (r.text.match(/"entidad": ?"/g) || []).length;
            if (!hayMas(r.text)) { fp++; break; }
          }
          full = { pages: fp, bytes: fb, rows: fr, ms: now() - t1 };
        }
        per.push({ ms: now() - t0, pages, bytes, rows, full });
      }));
    }, { devices: n, role: rol, company: co.tag });
    const ms = per.map((x) => x.ms);
    res.perDevice = { pages: per[0].pages, rows: per[0].rows, bytes: per[0].bytes, ms_p50: pct(ms, 50), ms_max: pct(ms, 100), full: per[0].full };
    console.log("   per device: " + JSON.stringify(res.perDevice));
    results.push(res);
    await sleep(2000);
  }
  return results;
}
async function modeBaseline() {
  const results = [], N = Number(E.REPEAT || 20);
  for (const size of ["small", "medium", "large"]) {
    const co = Object.values(companies).filter((c) => c.size === size).sort((a, b) => b.people.length - a.people.length)[0];
    if (!co) continue;
    const role = (r) => co.people.find((p) => p.rol === r);
    const owner = role("dueno"), seller = role("vendedor"), driver = role("chofer"), office = role("despacho") || owner;
    co.online = [];
    const res = await measure(`baseline size=${size} company=${co.tag} (${co.people.length} users, ${co.customers.length} customers, ${co.variants.length} variants)`, async (st) => {
      for (let i = 0; i < N; i++) {
        await call(st, "acceso_plan", W.RPC.acceso_plan(seller));
        await call(st, "mis_membresias", W.RPC.mis_membresias(seller));
        await call(st, "personalizacion", W.RPC.personalizacion(seller));
        for (const [nm, p] of [["cambios_desde/seller", seller], ["cambios_desde/owner", owner], ["cambios_desde/driver", driver]]) {
          const r = await call(st, nm, W.RPC.cambios_desde(p, Math.max(0, co.rev - 50)));   // a poll that finds the last ~50 changes
        }
        if (HTTP) await readChanges(null, owner);       // HTTP: catch the cursor up first, then the poll that finds nothing
        await call(st, "cambios_desde/owner_idle", W.RPC.cambios_desde(owner, HTTP ? owner.cursor : "(select revision from public.routero_senal where empresa_id = " + W.q(co.id) + ")"));
        for (const [paid, del] of [[false, false], [true, false], [false, true]]) {
          const op = opSale(seller, paid ? 1 : 0, del ? 1 : 0); const r = await call(st, "venta_confirmar" + (paid ? "+pago" : "") + (del ? "+entrega" : ""), op.sql(seller)); if (!r.error) op.after(r);
        }
        const ab = opAbono(seller); if (ab) await call(st, "abono_registrar", ab.sql(seller));
        const cu = opCustomer(seller, false); const rc = await call(st, "aplicar_cliente", cu.sql(seller)); cu.after(rc);
        const cn = opCustomer(seller, true); const rn = await call(st, "aplicar_cliente_nuevo", cn.sql(seller)); cn.after(rn);
        const so = opStop(driver); if (so) { const rs2 = await call(st, "aplicar_parada", so.sql(driver)); so.after(rs2); }
        await call(st, "panel_hoy", W.RPC.panel(owner, "hoy"));
        if (i < 5) await call(st, "panel_mes", W.RPC.panel(owner, "mes"));
        if (i < Number(E.SYNC_REPEAT || 1)) {
          let stt = null;
          for (let k = 0; k < 400; k++) {
            const r = await call(st, "sync_compacto_page/" + "owner", W.RPC.sync_compacto(office, stt));
            if (r.error || !r.text) break; const o = JSON.parse(r.text);
            if (!stt) stt = { tope: o.tope, corte: o.corte }; stt.sig = o.siguiente && o.siguiente.entidad ? o.siguiente : null; if (!stt.sig) break;
          }
          stt = null;
          for (let k = 0; k < 400; k++) {
            const r = await call(st, "sync_compacto_page/seller", W.RPC.sync_compacto(seller, stt));
            if (r.error || !r.text) break; const o = JSON.parse(r.text);
            if (!stt) stt = { tope: o.tope, corte: o.corte }; stt.sig = o.siguiente && o.siguiente.entidad ? o.siguiente : null; if (!stt.sig) break;
          }
          await call(st, "cambios_desde_from0/owner", W.RPC.cambios_desde(owner, 0));
        }
      }
    }, { size, company: co.tag });
    results.push(res);
  }
  return results;
}

(async () => {
  let cfg;
  if (HTTP) {
    // Hosted targets: a TEST project only, said twice on purpose; the pilot project is refused outright.
    if (E.CARGA_PERMITIR_REMOTO !== "1" || E.CARGA_SOY_PROYECTO_DE_PRUEBA !== "1") { console.error("refusing: API_URL needs CARGA_PERMITIR_REMOTO=1 and CARGA_SOY_PROYECTO_DE_PRUEBA=1 (test project only)."); process.exit(2); }
    if (/dmvcnhnuklhkujtlykjv/.test(API)) { console.error("refusing: that is the pilot project."); process.exit(2); }
    if (!E.API_KEY || !E.MODEL || !E.SECRET_FILE) { console.error("API_URL also needs API_KEY, MODEL and SECRET_FILE."); process.exit(2); }
    W.useHttp(true);
    cfg = { host: new URL(API).host, port: 443, database: "rest" };
    await loadModelHttp();
    pool = new HttpPool(MODE === "baseline" ? 1 : POOL);
  } else {
    cfg = parseUrl(PGURL);
    mon = await new Conn(cfg).connect();
    await mon.query("set application_name = 'routero-carga-monitor'");
    await loadModel();
    pool = await new Pool(PGURL, MODE === "baseline" ? 1 : POOL).open();
  }
  console.log(`target ${cfg.host}:${cfg.port}/${cfg.database} mode=${MODE} pool=${pool.size} companies=${Object.keys(companies).length} people=${Object.values(companies).reduce((a, c) => a + c.people.length, 0)}`);
  let results;
  if (MODE === "people") results = await modePeople();
  else if (MODE === "rate") results = await modeRate();
  else if (MODE === "firstsync") results = await modeFirstSync();
  else if (MODE === "baseline") results = await modeBaseline();
  else throw new Error("unknown MODE " + MODE);
  fs.mkdirSync(OUT, { recursive: true });
  const f = path.join(OUT, `${TAG}-${new Date().toISOString().replace(/[:.]/g, "")}.json`);
  fs.writeFileSync(f, JSON.stringify({ mode: MODE, env: { POOL, STEP_S, STEPS, K, MIXCO, MIX, REALTIME }, results }, null, 1));
  console.log("\nsaved " + f);
  pool.close(); if (mon) mon.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
