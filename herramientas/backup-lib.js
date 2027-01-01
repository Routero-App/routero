"use strict";
/* Shared by backup.js and restore-backup.js: PostgreSQL's own programs, the encrypted file, and the "facts" (row counts, content
   hashes, permissions) written at backup time and read again after a restore to prove that both databases say the same. */
const cp = require("node:child_process"),
  crypto = require("node:crypto"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { pipeline } = require("node:stream/promises");

const OUR_SCHEMAS = ["public", "routero_private", "supabase_migrations"];
// Supabase creates and migrates these two schemas itself, so only these tables' rows are ours. Sessions and one-time codes are left
// out on purpose: after a restore people sign in again. storage.objects rows come back when the files are uploaded.
const PLATFORM_SCHEMAS = ["auth", "storage"];
const PLATFORM_DATA = ["auth.users", "auth.identities", "auth.mfa_factors", "storage.buckets"];
// Rebuilt by Supabase or by hand (cron, vault). Any schema outside these lists stops the backup: nobody decided if it is needed.
const IGNORED_SCHEMAS = [
  "cron",
  "extensions",
  "graphql",
  "graphql_public",
  "information_schema",
  "net",
  "pgbouncer",
  "realtime",
  "vault",
];
const FORMAT = 1;

function fail(msg) {
  throw new Error(msg);
}

function main(fn) {
  Promise.resolve()
    .then(fn)
    .catch((e) => {
      console.error("✗ " + e.message);
      process.exitCode = 1;
    });
}

function env(name) {
  return process.env[name] || fail(name + " is not set (see herramientas/README.md)");
}

/** Neither Debian nor the Windows installer puts all of PostgreSQL's programs in PATH; both keep one folder per version. Only a
   folder with every program counts: an installation can be left half there, as the 18 on Matias's PC was. */
const PROGRAMS = ["pg_dump", "pg_restore", "initdb", "pg_ctl", "postgres"];
function bin(name) {
  if (process.env.ROUTERO_PG_BIN) return path.join(process.env.ROUTERO_PG_BIN, name);
  const windows = process.platform === "win32",
    base = windows ? path.join(process.env.ProgramFiles, "PostgreSQL") : "/usr/lib/postgresql",
    exe = windows ? ".exe" : "";
  const versions = fs.existsSync(base) ? fs.readdirSync(base).sort((a, b) => Number(b) - Number(a)) : [];
  const dir = versions
    .map((v) => path.join(base, v, "bin"))
    .find((d) => PROGRAMS.every((p) => fs.existsSync(path.join(d, p + exe))));
  return dir ? path.join(dir, name + exe) : name;
}

function run(cmd, args, opts) {
  const r = cp.spawnSync(cmd, args, Object.assign({ encoding: "utf8", maxBuffer: 1 << 30 }, opts));
  if (r.error) fail("could not run " + path.basename(cmd) + ": " + r.error.message);
  if (r.status !== 0) fail(path.basename(cmd) + " failed (exit " + r.status + "):\n" + (r.stderr || "").trim());
  return r.stdout;
}

/** The connection as PG* variables, so the password never shows in the list of processes. */
function connection(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    fail("the database URL is not valid (expected postgresql://user:password@host:port/database)");
  }
  if (!/^postgres(ql)?:$/.test(u.protocol)) fail("the database URL must start with postgresql://");
  if (/YOUR-PASSWORD/i.test(decodeURIComponent(u.password)))
    fail("the database URL still says [YOUR-PASSWORD]: put the real one there");
  if (u.port === "6543") fail("that is the Transaction pooler: a backup needs the Session pooler (port 5432)");
  const local = ["localhost", "127.0.0.1"].includes(u.hostname);
  return {
    PGHOST: u.hostname,
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: u.pathname.slice(1) || "postgres",
    PGSSLMODE: local ? "prefer" : "require",
  };
}

/** The database and the Storage address must be the same Supabase project, or the photos of one would go with the data of another. */
function sameProject(conn, supabaseUrl) {
  const ref = new URL(supabaseUrl).hostname.split(".")[0];
  if (/supabase\.(com|co)$/.test(conn.PGHOST) && !(conn.PGUSER + " " + conn.PGHOST).includes(ref))
    fail("the database URL and " + supabaseUrl + " are different Supabase projects");
}

function pgEnv(conn) {
  return Object.assign({}, process.env, conn, { PGCLIENTENCODING: "UTF8" });
}

function psql(conn, sql, args) {
  return run(bin("psql"), ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"].concat(args || []), {
    input: sql,
    env: pgEnv(conn),
  });
}

function jsonLines(text) {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

/**
 * Runs `work(snapshot)` while a read-only transaction keeps that snapshot open, then `sql` inside the same transaction. Whatever
 * `work` reads with the snapshot and what `sql` returns are the same instant of the database.
 */
async function sameInstant(conn, work, sql) {
  const p = cp.spawn(bin("psql"), ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { env: pgEnv(conn) });
  let out = "",
    err = "",
    announce;
  const snapshot = new Promise((resolve) => (announce = resolve));
  const ended = new Promise((resolve, reject) => {
    p.on("error", (e) => reject(new Error("could not run psql: " + e.message)));
    p.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error("psql failed (exit " + code + "):\n" + err.trim()))
    );
  });
  p.stdin.on("error", () => {}); // psql gone: `ended` has the reason
  p.stderr.on("data", (d) => (err += d));
  p.stdout.setEncoding("utf8").on("data", (d) => {
    out += d;
    if (out.includes("\n")) announce(out.split(/\r?\n/)[0]);
  });
  p.stdin.write("begin isolation level repeatable read read only;\nselect pg_export_snapshot();\n");
  try {
    await work(await Promise.race([snapshot, ended.then(() => fail("psql closed before the backup started"))]));
  } catch (e) {
    p.kill();
    await ended.catch(() => {});
    throw e;
  }
  p.stdin.end(sql + "\nrollback;\n");
  await ended;
  return out.slice(out.indexOf("\n") + 1);
}

const ident = (s) => '"' + s.replace(/"/g, '""') + '"';
const literal = (s) => "'" + s.replace(/'/g, "''") + "'";
const list = (a) => a.map(literal).join(",");

/** Tables whose rows are kept, with their columns. */
function tables(conn) {
  return jsonLines(
    psql(
      conn,
      `select json_build_object('schema', n.nspname, 'name', c.relname,
         'columns', (select json_agg(a.attname order by a.attnum) from pg_attribute a
                     where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped))
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where c.relkind in ('r','p') and (n.nspname in (${list(OUR_SCHEMAS)}) or n.nspname||'.'||c.relname in (${list(PLATFORM_DATA)}))
       order by n.nspname, c.relname;`
    )
  );
}

/**
 * One JSON line per fact. The settings make the text of a row the same on any server. Two things only some PostgreSQL versions list
 * are left out, so that versions can be compared: the MAINTAIN permission (17: vacuum and the like) and NOT NULL as a constraint (18;
 * every column's NOT NULL is compared anyway).
 */
function factsSql(tabs) {
  const rows = tabs.map(
    (t) => `select json_build_object('kind','rows','name',${literal(t.schema + "." + t.name)},'value',
      count(*)||' '||coalesce(sum(('x'||left(md5(row(${t.columns.map((c) => "t." + ident(c)).join(",")})::text),15))::bit(60)::bigint::numeric),0))
      from ${ident(t.schema)}.${ident(t.name)} t;`
  );
  const ours = `(${list(OUR_SCHEMAS)})`;
  const acl = (column, type, owner) =>
    `(select string_agg(x, ' ' order by x) from (select (case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end)
       ||':'||a.privilege_type||a.is_grantable as x from aclexplode(coalesce(${column}, acldefault(${type}, ${owner}))) a where a.privilege_type<>'MAINTAIN') s)`;
  return `set timezone to 'UTC'; set datestyle to 'ISO, MDY'; set intervalstyle to 'postgres'; set extra_float_digits to 1;
    set bytea_output to 'hex'; set search_path to '';
    ${rows.join("\n")}
    select json_build_object('kind','table','name',n.nspname||'.'||c.relname,'value',
      c.relkind::text||' rls='||c.relrowsecurity||' '||pg_get_userbyid(c.relowner)||' '||${acl("c.relacl", "case when c.relkind='S' then 's' else 'r' end::\"char\"", "c.relowner")})
      from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ${ours} and c.relkind in ('r','p','v','m','S');
    select json_build_object('kind','column','name',c.oid::regclass::text||'.'||a.attname,'value',
      concat_ws(' ',format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity::text,a.attgenerated::text,pg_get_expr(d.adbin,d.adrelid)))
      from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
      left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
      where n.nspname in ${ours} and c.relkind in ('r','p') and a.attnum>0 and not a.attisdropped;
    select json_build_object('kind','function','name',p.oid::regprocedure::text,'value',
      md5(pg_get_functiondef(p.oid))||' '||pg_get_userbyid(p.proowner)||' '||${acl("p.proacl", "'f'", "p.proowner")})
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ${ours} and p.prokind in ('f','p');
    select json_build_object('kind','policy','name',schemaname||'.'||tablename||'.'||policyname,'value',
      md5(concat_ws('|',permissive,roles::text,cmd,qual,with_check))) from pg_catalog.pg_policies where schemaname in ${ours} or schemaname='storage';
    select json_build_object('kind','trigger','name',t.tgrelid::regclass::text||'.'||t.tgname,'value',md5(pg_get_triggerdef(t.oid))||t.tgenabled::text)
      from pg_trigger t join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=p.pronamespace where not t.tgisinternal and n.nspname in ${ours};
    select json_build_object('kind','constraint','name',k.conrelid::regclass::text||'.'||k.conname,'value',pg_get_constraintdef(k.oid)||k.convalidated)
      from pg_constraint k join pg_namespace n on n.oid=k.connamespace where n.nspname in ${ours} and k.conrelid<>0 and k.contype<>'n';
    select json_build_object('kind','index','name',schemaname||'.'||indexname,'value',indexdef) from pg_catalog.pg_indexes where schemaname in ${ours};
    select json_build_object('kind','sequence','name',schemaname||'.'||sequencename,'value',coalesce(last_value::text,'unused'))
      from pg_catalog.pg_sequences where schemaname in ${ours};
    select json_build_object('kind','realtime','name',pubname||' '||schemaname||'.'||tablename,'value','')
      from pg_catalog.pg_publication_tables where schemaname in ${ours};
  `;
}

/** Lines that differ between two lists of facts, as "kind name". Empty = the same database. */
function difference(before, after) {
  const map = (facts) => new Map(facts.map((f) => [f.kind + " " + f.name, f.value]));
  const a = map(before),
    b = map(after);
  return [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).sort();
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "routero-backup-")); // mkdtemp makes it readable only by this user
  return (
    Promise.resolve()
      .then(() => fn(dir))
      // The promise version: only it honours the retries, and Windows keeps a stopped server's folder busy for a moment.
      .finally(() => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }))
  );
}

/* The encrypted file: MAGIC, 16 bytes of salt, 12 of nonce, the compressed tar with AES-256-GCM, 16 of tag. The tag proves, before anything is
   used, that the passphrase is right and that no byte changed. */
const MAGIC = Buffer.from("ROUTERO-BACKUP-1"),
  HEADER = MAGIC.length + 16 + 12,
  TAG = 16;

function fileKey(passphrase, salt) {
  return crypto.scryptSync(passphrase, salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 });
}

async function pack(work, out, passphrase) {
  // Relative names: Git's tar for Windows takes "C:" for the name of another computer.
  run("tar", ["-czf", "backup.tar.gz", "-C", "backup", "."], { cwd: work });
  const salt = crypto.randomBytes(16),
    nonce = crypto.randomBytes(12),
    cipher = crypto.createCipheriv("aes-256-gcm", fileKey(passphrase, salt), nonce),
    unfinished = out + ".unfinished";
  try {
    fs.writeFileSync(unfinished, Buffer.concat([MAGIC, salt, nonce]), { mode: 0o600 });
    await pipeline(
      fs.createReadStream(path.join(work, "backup.tar.gz")),
      cipher,
      fs.createWriteStream(unfinished, { flags: "a" })
    );
    fs.appendFileSync(unfinished, cipher.getAuthTag());
    fs.renameSync(unfinished, out);
  } finally {
    fs.rmSync(unfinished, { force: true });
  }
}

/** Leaves the backup's files in work/backup and returns its manifest. */
async function unpack(file, passphrase, work) {
  const size = fs.statSync(file).size,
    header = Buffer.alloc(HEADER),
    tag = Buffer.alloc(TAG),
    fd = fs.openSync(file, "r");
  fs.readSync(fd, header, 0, HEADER, 0);
  fs.readSync(fd, tag, 0, TAG, Math.max(0, size - TAG));
  fs.closeSync(fd);
  if (size < HEADER + TAG || !header.subarray(0, MAGIC.length).equals(MAGIC)) fail(file + " is not a Routero backup");
  const salt = header.subarray(MAGIC.length, MAGIC.length + 16),
    decipher = crypto.createDecipheriv("aes-256-gcm", fileKey(passphrase, salt), header.subarray(MAGIC.length + 16));
  decipher.setAuthTag(tag);
  try {
    const body = fs.createReadStream(file, { start: HEADER, end: size - TAG - 1 });
    await pipeline(body, decipher, fs.createWriteStream(path.join(work, "backup.tar.gz")));
  } catch {
    fail("wrong passphrase, or the file is damaged");
  }
  fs.mkdirSync(path.join(work, "backup"));
  run("tar", ["-xzf", "backup.tar.gz", "-C", "backup"], { cwd: work });
  const manifest = JSON.parse(fs.readFileSync(path.join(work, "backup", "manifest.json"), "utf8"));
  if (manifest.format !== FORMAT) fail("this backup has format " + manifest.format + "; these scripts read " + FORMAT);
  return manifest;
}

/** A Storage object by name. Each part is encoded: a name may hold spaces or other signs. */
function storageUrl(supabaseUrl, f) {
  const name = [f.bucket, ...f.name.split("/")].map(encodeURIComponent).join("/");
  return supabaseUrl.replace(/\/$/, "") + "/storage/v1/object/" + name;
}

module.exports = {
  OUR_SCHEMAS,
  PLATFORM_SCHEMAS,
  PLATFORM_DATA,
  IGNORED_SCHEMAS,
  FORMAT,
  fail,
  main,
  env,
  bin,
  run,
  connection,
  sameProject,
  pgEnv,
  psql,
  sameInstant,
  jsonLines,
  literal,
  list,
  tables,
  factsSql,
  difference,
  withTempDir,
  pack,
  unpack,
  storageUrl,
};
