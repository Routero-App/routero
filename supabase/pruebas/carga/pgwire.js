/* Minimal PostgreSQL client (simple query protocol) for the load driver: no npm packages needed.
   Supports a Unix socket or TCP, trust / cleartext / md5 / SCRAM-SHA-256 authentication and optional TLS (PGSSLMODE=require).
   query(sql) resolves to { rows: [[text|null,...]], bytes, status, error } where error = { code, message } (SQLSTATE), never throws
   for SQL errors. bytes = size of the DataRow messages (what the server sent as result data). */
"use strict";
const net = require("node:net"), tls = require("node:tls"), crypto = require("node:crypto");

function parseUrl(u) {
  // postgresql://user:pass@host:port/db?host=/socket/dir&port=5435&sslmode=require
  const url = new URL(u.replace(/^postgres(ql)?:\/\/([^@/]*@)?\//, (m, a, b) => "http://" + (b || "") + "localhost/").replace(/^postgres(ql)?:/, "http:"));
  const hostless = /^postgres(ql)?:\/\/([^@/]*@)?\//.test(u);
  const q = url.searchParams;
  return {
    user: decodeURIComponent(url.username || q.get("user") || "postgres"),
    password: decodeURIComponent(url.password || q.get("password") || process.env.PGPASSWORD || ""),
    host: q.get("host") || (hostless ? "/tmp" : url.hostname),
    port: Number(q.get("port") || url.port || 5432),
    database: decodeURIComponent((url.pathname || "/").slice(1) || q.get("dbname") || "postgres"),
    ssl: (q.get("sslmode") || process.env.PGSSLMODE || "disable") !== "disable",
  };
}

class Conn {
  constructor(cfg) { this.cfg = cfg; this.buf = Buffer.alloc(0); this.waiters = []; this.cur = null; this.params = {}; }
  async connect() {
    const c = this.cfg;
    let sock = c.host.startsWith("/") ? net.createConnection({ path: c.host + "/.s.PGSQL." + c.port }) : net.createConnection({ host: c.host, port: c.port });
    await new Promise((ok, bad) => { sock.once("connect", ok); sock.once("error", bad); });
    if (c.ssl) {
      sock.write(Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]));
      const r = await new Promise((ok) => sock.once("data", ok));
      if (String.fromCharCode(r[0]) !== "S") throw new Error("server refused TLS");
      sock = tls.connect({ socket: sock, servername: c.host, rejectUnauthorized: process.env.PGSSLREJECT !== "0" });
      await new Promise((ok, bad) => { sock.once("secureConnect", ok); sock.once("error", bad); });
    }
    sock.setNoDelay(true);
    this.sock = sock;
    sock.on("data", (d) => this.onData(d));
    sock.on("error", (e) => { this.dead = e; if (this.cur) { const k = this.cur; this.cur = null; k.done({ error: { code: "08006", message: String(e.message) } }); } });
    sock.on("close", () => { this.dead = this.dead || new Error("closed"); if (this.cur) { const k = this.cur; this.cur = null; k.done({ error: { code: "08006", message: "connection closed" } }); } });
    const body = [];
    const kv = { user: c.user, database: c.database, application_name: "routero-carga", client_encoding: "UTF8" };
    for (const k in kv) body.push(k, "\0", kv[k], "\0");
    body.push("\0");
    const b = Buffer.from(body.join(""));
    const h = Buffer.alloc(8); h.writeInt32BE(b.length + 8, 0); h.writeInt32BE(196608, 4);
    sock.write(Buffer.concat([h, b]));
    await new Promise((ok, bad) => { this.startup = { ok, bad }; });
    return this;
  }
  send(type, payload) {
    const h = Buffer.alloc(5); h.write(type, 0); h.writeInt32BE(payload.length + 4, 1);
    this.sock.write(Buffer.concat([h, payload]));
  }
  onData(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (this.buf.length >= 5) {
      const len = this.buf.readInt32BE(1);
      if (this.buf.length < len + 1) break;
      const type = String.fromCharCode(this.buf[0]), msg = this.buf.subarray(5, len + 1);
      this.buf = this.buf.subarray(len + 1);
      this.onMsg(type, msg);
    }
  }
  onMsg(t, m) {
    if (this.startup) return this.onStartup(t, m);
    const k = this.cur;
    if (!k) return;
    if (t === "D") {
      k.bytes += m.length;
      const n = m.readInt16BE(0); let o = 2; const row = [];
      for (let i = 0; i < n; i++) { const l = m.readInt32BE(o); o += 4; if (l < 0) row.push(null); else { row.push(m.toString("utf8", o, o + l)); o += l; } }
      k.rows.push(row);
    } else if (t === "E") { if (!k.error) k.error = parseErr(m); }
    else if (t === "Z") { this.cur = null; k.status = String.fromCharCode(m[0]); k.done(k); }
  }
  onStartup(t, m) {
    const s = this.startup, c = this.cfg;
    if (t === "R") {
      const code = m.readInt32BE(0);
      if (code === 0) return;
      if (code === 3) return this.send("p", Buffer.from(c.password + "\0"));
      if (code === 5) {
        const salt = m.subarray(4, 8);
        const inner = crypto.createHash("md5").update(c.password + c.user).digest("hex");
        const outer = "md5" + crypto.createHash("md5").update(Buffer.concat([Buffer.from(inner), salt])).digest("hex");
        return this.send("p", Buffer.from(outer + "\0"));
      }
      if (code === 10) {
        this.nonce = crypto.randomBytes(18).toString("base64");
        this.first = "n=*,r=" + this.nonce;
        const mech = Buffer.from("SCRAM-SHA-256\0"), init = Buffer.from("n,," + this.first), l = Buffer.alloc(4); l.writeInt32BE(init.length);
        return this.send("p", Buffer.concat([mech, l, init]));
      }
      if (code === 11) {
        const sf = m.subarray(4).toString(), a = Object.fromEntries(sf.split(",").map((x) => [x[0], x.slice(2)]));
        const salted = crypto.pbkdf2Sync(c.password, Buffer.from(a.s, "base64"), Number(a.i), 32, "sha256");
        const ck = crypto.createHmac("sha256", salted).update("Client Key").digest();
        const sk = crypto.createHash("sha256").update(ck).digest();
        const fin = "c=biws,r=" + a.r, auth = this.first + "," + sf + "," + fin;
        const sig = crypto.createHmac("sha256", sk).update(auth).digest();
        const proof = Buffer.from(ck.map((x, i) => x ^ sig[i])).toString("base64");
        return this.send("p", Buffer.from(fin + ",p=" + proof));
      }
      if (code === 12) return;
      this.startup = null; return s.bad(new Error("unsupported auth " + code));
    }
    if (t === "S") { const [k, v] = m.toString().split("\0"); this.params[k] = v; return; }
    if (t === "E") { this.startup = null; const e = parseErr(m); return s.bad(new Error(e.code + " " + e.message)); }
    if (t === "Z") { this.startup = null; return s.ok(); }
  }
  query(sql) {
    return new Promise((done) => {
      if (this.dead) return done({ rows: [], bytes: 0, error: { code: "08006", message: "connection dead" } });
      this.cur = { rows: [], bytes: 0, error: null, status: null, done };
      this.send("Q", Buffer.from(sql + "\0"));
    });
  }
  close() { try { this.send("X", Buffer.alloc(0)); this.sock.end(); } catch (e) { /* ignore */ } }
}
function parseErr(m) {
  const e = {}; let o = 0;
  while (o < m.length && m[o] !== 0) { const f = String.fromCharCode(m[o]); const end = m.indexOf(0, o + 1); e[f] = m.toString("utf8", o + 1, end); o = end + 1; }
  return { code: e.C || "XX000", message: e.M || "" };
}

/* Fixed-size pool with a FIFO queue: the time spent waiting for a connection is part of the measured latency
   (this is how PostgREST's pool behaves: requests queue when every connection is busy). */
class Pool {
  constructor(url, size) { this.cfg = parseUrl(url); this.size = size; this.free = []; this.all = []; this.queue = []; }
  async open() { for (let i = 0; i < this.size; i++) { const c = await new Conn(this.cfg).connect(); this.all.push(c); this.free.push(c); } return this; }
  acquire() { return this.free.length ? Promise.resolve(this.free.pop()) : new Promise((ok) => this.queue.push(ok)); }
  release(c) { const w = this.queue.shift(); if (w) w(c); else this.free.push(c); }
  async run(sql) {
    const t0 = process.hrtime.bigint(); const c = await this.acquire(); const t1 = process.hrtime.bigint();
    let r = await c.query(sql);
    if (r.status === "E") await c.query("rollback");
    this.release(c);
    const t2 = process.hrtime.bigint();
    r.waitMs = Number(t1 - t0) / 1e6; r.ms = Number(t2 - t0) / 1e6; r.dbMs = Number(t2 - t1) / 1e6;
    return r;
  }
  get waiting() { return this.queue.length; }
  close() { this.all.forEach((c) => c.close()); }
}
module.exports = { Conn, Pool, parseUrl };
