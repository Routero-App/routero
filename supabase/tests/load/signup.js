"use strict";
/* Sign-up storm: N people create their account in the same second and go all the way into an empty company, with the requests the app
   makes (app/public/js/15-login.js, 09-legal.js, 02-preferences.js, 04-entity-sync.js). Started by signup.sh, never on its own. */
const http = require("http"), net = require("net"), crypto = require("crypto"), { spawn, execFileSync } = require("child_process");
const E = process.env, AUTH_PORT = 9998, REST_PORT = 3998, SMTP_PORT = 2598, WAIT_MS = 120000;
if (!/^postgres:\/\/postgres@127\.0\.0\.1:/.test(E.PG || "")) { console.error("refusing: only for the throwaway cluster that signup.sh starts."); process.exit(2); }
const JWT = crypto.randomBytes(32).toString("hex"), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const jwt = (o) => { const b = (x) => Buffer.from(JSON.stringify(x)).toString("base64url"), s = b({ alg: "HS256", typ: "JWT" }) + "." + b(o);
  return s + "." + crypto.createHmac("sha256", JWT).update(s).digest("base64url"); };
const psql = (db, q) => execFileSync("psql", ["-X", "-At", "-v", "ON_ERROR_STOP=1", `${E.PG}/${db}`, "-c", q], { encoding: "utf8" }).trim();

function authEnv(db, o) {
  return { PATH: E.PATH, GOTRUE_DB_DRIVER: "postgres", DB_NAMESPACE: "auth", DATABASE_URL: `${E.PG}/${db}?search_path=auth&sslmode=disable`,
    GOTRUE_DB_MIGRATIONS_PATH: E.AUTH_MIGRATIONS, GOTRUE_DB_MAX_POOL_SIZE: String(o.authPool), GOTRUE_LOG_LEVEL: "error",
    GOTRUE_API_HOST: "127.0.0.1", PORT: String(AUTH_PORT), API_EXTERNAL_URL: `http://127.0.0.1:${AUTH_PORT}`, GOTRUE_SITE_URL: "http://127.0.0.1:8000",
    GOTRUE_JWT_SECRET: JWT, GOTRUE_JWT_EXP: "3600", GOTRUE_JWT_AUD: "authenticated", GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated",
    GOTRUE_EXTERNAL_EMAIL_ENABLED: "true", GOTRUE_MAILER_AUTOCONFIRM: "false", GOTRUE_SMTP_HOST: "127.0.0.1", GOTRUE_SMTP_PORT: String(SMTP_PORT),
    GOTRUE_SMTP_ADMIN_EMAIL: "test@example.com", GOTRUE_SMTP_MAX_FREQUENCY: "60s", GOTRUE_RATE_LIMIT_EMAIL_SENT: String(o.mailPerHour || 1000000) };
}

/* The mail server: accepts every message after `delay` ms, the time a real provider takes, and hands over the confirmation link. */
function mailSink(delay) {
  const links = new Map(), waiting = new Map();
  let open = 0, most = 0;
  const server = net.createServer((c) => {
    let buf = "", data = false, to = "";
    most = Math.max(most, ++open); c.on("close", () => open--); c.on("error", () => {});
    c.write("220 sink\r\n");
    c.on("data", async (d) => {
      buf += d;
      for (;;) {
        if (data) {
          const end = buf.indexOf("\r\n.\r\n"); if (end < 0) return;
          const text = buf.slice(0, end).replace(/=\r\n/g, "").replace(/=3D/g, "=").replace(/&amp;/g, "&"); buf = buf.slice(end + 5); data = false;
          const link = (/http:\/\/[^\s"<>]+\/verify\?[^\s"<>]+/.exec(text) || [])[0];
          await sleep(delay); if (c.writable) c.write("250 ok\r\n");
          links.set(to, link); if (waiting.has(to)) waiting.get(to)(link);
          continue;
        }
        const nl = buf.indexOf("\r\n"); if (nl < 0) return;
        const line = buf.slice(0, nl); buf = buf.slice(nl + 2);
        if (/^RCPT/i.test(line)) to = /<([^>]+)>/.exec(line)[1];
        if (/^DATA/i.test(line)) { data = true; c.write("354 go\r\n"); }
        else if (/^QUIT/i.test(line)) c.end("221 bye\r\n");
        else c.write("250 ok\r\n");
      }
    });
  });
  return { open: () => new Promise((ok) => server.listen(SMTP_PORT, "127.0.0.1", ok)), close: () => server.close(), most: () => most, sent: () => links.size,
    link: (email) => links.has(email) ? Promise.resolve(links.get(email)) : new Promise((ok) => { waiting.set(email, ok); setTimeout(ok, WAIT_MS).unref(); }) };
}

async function start(bin, args, env, url) {
  const p = spawn(bin, args, { env, stdio: ["ignore", "pipe", "pipe"] }); let log = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (log = (log + d).slice(-4000)));
  for (let i = 0; i < 100; i++) {
    if (p.exitCode !== null) break;
    if (await fetch(url).then((r) => r.status < 500, () => false)) return p;
    await sleep(100);
  }
  throw new Error(`${bin} did not start:\n${log}`);
}
const agent = new http.Agent({ keepAlive: true, maxSockets: 1000 });
function request(st, step, method, url, headers, body) {
  return new Promise((ok) => {
    const t0 = performance.now(), done = (status, text, h) => { const ms = performance.now() - t0;
      const s = (st[step] = st[step] || { ms: [], errors: {} }); s.ms.push(ms);
      let o = null; try { o = JSON.parse(text); } catch (e) { /* a redirect has no JSON */ }
      const good = status >= 200 && status < 400; if (!good) { const k = `${status} ${(o && (o.error_code || o.code)) || ""}`.trim(); s.errors[k] = (s.errors[k] || 0) + 1; }
      ok({ good, data: o, location: h && h.location }); };
    const r = http.request(url, { method, agent, headers: { "Content-Type": "application/json", ...headers } }, (res) => { let t = ""; res.on("data", (d) => (t += d)); res.on("end", () => done(res.statusCode, t, res.headers)); });
    r.setTimeout(WAIT_MS, () => r.destroy(new Error("timeout"))); r.on("error", (e) => done(0, JSON.stringify({ code: e.code || e.message }))); r.end(body ? JSON.stringify(body) : undefined);
  });
}

/** One person, from the form to an empty company. Returns the time each half took, or null for a half that failed. */
async function person(st, sink, i) {
  const email = `person${i}@example.com`, t0 = performance.now(), A = `http://127.0.0.1:${AUTH_PORT}`;
  const up = await request(st, "signup", "POST", `${A}/signup`, {}, { email, password: "Prueba-" + crypto.randomUUID(), data: { nombre: "Person " + i } });
  if (!up.good) return { form: null, enter: null };
  const form = performance.now() - t0, link = await sink.link(email);
  if (!link) return { form, enter: null };
  const t1 = performance.now(), v = await request(st, "confirm link", "GET", link, {});
  const token = (/access_token=([^&]+)/.exec(v.location || "") || [])[1]; if (!token) return { form, enter: null };
  const rpc = (fn, args) => request(st, fn, "POST", `http://127.0.0.1:${REST_PORT}/rpc/routero_${fn}`, { Authorization: "Bearer " + token }, args || {});
  for (const fn of ["legal_estado", "mis_membresias", "invitaciones_pendientes"]) if (!(await rpc(fn)).good) return { form, enter: null };
  const c = await rpc("crear_empresa", { p_nombre: "Company " + i }); if (!c.good) return { form, enter: null };
  const m = await rpc("mis_membresias"), p_empresa = m.good && m.data[0] && m.data[0].empresa_id; if (!p_empresa) return { form, enter: null };
  await Promise.all([rpc("soy_operador"), rpc("mis_preferencias")]);
  if (!(await rpc("acceso_plan", { p_empresa })).good) return { form, enter: null };
  const s = await rpc("sync_compacto", { p_empresa, p_modo: "inicial", p_tope: null, p_corte: null, p_dias: 90, p_entidad: null, p_despues: null, p_limite: 1000 });
  return { form, enter: s.good ? performance.now() - t1 : null };
}
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : NaN; };
const sec = (ms) => (Number.isNaN(ms) ? "—" : (ms / 1000).toFixed(2) + " s");

async function scenario(name, o) {
  psql("postgres", "drop database if exists tormenta"); psql("postgres", "create database tormenta template plantilla");
  psql("postgres", "alter database tormenta set search_path = public, auth");
  const sink = mailSink(o.mailMs); await sink.open();
  const auth = await start(E.AUTH_BIN, ["serve"], authEnv("tormenta", o), `http://127.0.0.1:${AUTH_PORT}/health`);
  const rest = await start(E.REST_BIN, [], { PATH: E.PATH, PGRST_DB_URI: `${E.PG}/tormenta`, PGRST_DB_SCHEMAS: "public", PGRST_DB_ANON_ROLE: "anon", PGRST_JWT_SECRET: JWT,
    PGRST_DB_POOL: "10", PGRST_SERVER_HOST: "127.0.0.1", PGRST_SERVER_PORT: String(REST_PORT) }, `http://127.0.0.1:${REST_PORT}/`);
  try {
    const st = {}, t0 = performance.now(), all = await Promise.all(Array.from({ length: o.people }, (_, i) => person(st, sink, i)));
    const forms = all.filter((x) => x.form !== null).map((x) => x.form), ins = all.filter((x) => x.enter !== null).map((x) => x.enter);
    const [users, companies] = psql("tormenta", "select (select count(*) from auth.users), (select count(*) from public.empresas)").split("|").map(Number);
    console.log(`\n## ${name}\n${o.people} people at once, ${o.mailMs} ms per email, Auth pool ${o.authPool}, ${o.mailPerHour || "no"} email limit per hour`);
    console.log(`form accepted ${forms.length}/${o.people} (p50 ${sec(pct(forms, 0.5))}, p95 ${sec(pct(forms, 0.95))}) · inside the app ${ins.length}/${o.people} (after the link: p50 ${sec(pct(ins, 0.5))}, p95 ${sec(pct(ins, 0.95))}) · whole storm ${sec(performance.now() - t0)} · accounts ${users}, companies ${companies}, most emails at once ${sink.most()}, emails sent to people without an account ${Math.max(0, sink.sent() - users)}`);
    for (const [k, s] of Object.entries(st)) console.log(`  ${k.padEnd(24)} ${String(s.ms.length).padStart(4)}  p50 ${sec(pct(s.ms, 0.5)).padStart(8)}  p95 ${sec(pct(s.ms, 0.95)).padStart(8)}  max ${sec(Math.max(...s.ms)).padStart(8)}  ${Object.keys(s.errors).length ? JSON.stringify(s.errors) : ""}`);
    if (companies !== ins.length) console.log(`  ! ${companies} companies for ${ins.length} people inside`);
    return { forms: forms.length, inside: ins.length };
  } finally { auth.kill("SIGKILL"); rest.kill("SIGKILL"); sink.close(); await sleep(300); }
}

/* Who ends up owning an account. The same requests the app makes, against the real Auth server and the real rules of the database. */
async function paths() {
  psql("postgres", "drop database if exists tormenta"); psql("postgres", "create database tormenta template plantilla");
  psql("postgres", "alter database tormenta set search_path = public, auth");
  const sink = mailSink(0); await sink.open();
  const auth = await start(E.AUTH_BIN, ["serve"], authEnv("tormenta", { authPool: 5 }), `http://127.0.0.1:${AUTH_PORT}/health`);
  const A = `http://127.0.0.1:${AUTH_PORT}`, st = {};
  const call = (method, path, body, token) => request(st, path, method, A + path, token ? { Authorization: "Bearer " + token } : {}, body);
  const signUp = (email, password, data) => call("POST", "/signup", { email, password, data });
  const signIn = (email, password) => call("POST", "/token?grant_type=password", { email, password });
  const open = async (link) => { const v = await request(st, "link", "GET", link, {}); return (/access_token=([^&]+)/.exec(v.location || "") || [])[1] || null; };
  const setPassword = (token, password, nombre) => call("PUT", "/user", { password, data: { nombre } }, token);
  let failed = 0;
  const check = (text, ok) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${text}`); if (!ok) failed++; };
  try {
    console.log("\n1. A guest saves their work and proves the mailbox");
    const g = "guest@example.com", random = "Aa1!" + crypto.randomUUID();
    check("sign-up with only an email is accepted and gives no session", await signUp(g, random).then((r) => r.good && !r.data.access_token));
    check("nobody can sign in before the link is opened", !(await signIn(g, random)).good);
    const gl = await sink.link(g), gt = await open(gl);
    check("the link opens a session to choose the password", !!gt);
    check("the same link does not work a second time", !(await open(gl)));
    check("the password of the form no longer works", !(await signIn(g, random)).good);
    check("the chosen password is saved", (await setPassword(gt, "Guest-chose-this-1", "Guest")).good);
    check("and signs in, in the tab where the work is waiting", (await signIn(g, "Guest-chose-this-1")).good);

    console.log("\n2. A guest types the email of an account that already exists");
    const before = psql("tormenta", `select encrypted_password || raw_user_meta_data::text from auth.users where email = '${g}'`), sent = sink.sent();
    const again = await signUp(g, "Somebody-else-2", { nombre: "Somebody else" });
    check("the answer carries no session and no account data", again.good && !again.data.access_token && !(again.data.identities || []).length);
    check("no email is sent", sink.sent() === sent);
    check("the account did not change", psql("tormenta", `select encrypted_password || raw_user_meta_data::text from auth.users where email = '${g}'`) === before);
    check("the password typed by the guest does not sign in", !(await signIn(g, "Somebody-else-2")).good);
    check("the owner's password still does", (await signIn(g, "Guest-chose-this-1")).good);

    console.log("\n3. Somebody registered the address first, and then its owner claims it");
    const o = "owner@example.com";
    check("the stranger's sign-up is accepted, waiting for the mailbox", (await signUp(o, "Stranger-knows-3", { nombre: "Stranger" })).good);
    check("the stranger can't sign in", !(await signIn(o, "Stranger-knows-3")).good);
    const ol = await sink.link(o), ot = await open(ol);
    check("the owner opens the link that reached their mailbox", !!ot);
    check("the stranger's password died with the confirmation", !(await signIn(o, "Stranger-knows-3")).good);
    check("the only open session is the owner's", psql("tormenta", `select count(*) from auth.sessions s join auth.users u on u.id = s.user_id where u.email = '${o}'`) === "1");
    check("the owner chooses the password", (await setPassword(ot, "Owner-chose-this-4", "Owner")).good);
    check("and the stranger's name is gone", psql("tormenta", `select raw_user_meta_data ->> 'nombre' from auth.users where email = '${o}'`) === "Owner");
    check("the owner signs in", (await signIn(o, "Owner-chose-this-4")).good);
    check("the stranger still can't", !(await signIn(o, "Stranger-knows-3")).good);
  } finally { auth.kill("SIGKILL"); sink.close(); await sleep(300); }
  if (failed) throw new Error(`${failed} checks failed`);
}

(async () => {
  const mode = process.argv[2], people = Number(E.PEOPLE || 100);
  if (mode === "migrate") return void execFileSync(E.AUTH_BIN, ["migrate"], { env: authEnv("plantilla", { authPool: 5 }), stdio: ["ignore", "ignore", "inherit"] });
  if (mode === "paths") return void (await paths());
  if (mode === "one") return void (await scenario("One scenario", { people, mailMs: Number(E.MAIL_MS || 0), authPool: Number(E.AUTH_POOL || 10), mailPerHour: Number(E.MAIL_PER_HOUR || 0) }));
  await scenario("The server alone (instant email)", { people, mailMs: 0, authPool: 10 });
  await scenario("A provider that takes 0.3 s per email", { people, mailMs: 300, authPool: 10 });
  await scenario("A slow provider, 1.5 s per email", { people, mailMs: 1500, authPool: 10 });
  await scenario("Today's production limit: 100 emails an hour, 120 people", { people: 120, mailMs: 300, authPool: 10, mailPerHour: 100 });
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
