/* =====================================================================
   tests/test_backup_pg.js — The backup and its restore (herramientas/backup.js, restore-backup.js) against REAL PostgreSQL
   Usage: PGURL=postgres://user:pass@localhost:5432 node tests/test_backup_pg.js
   Without PGURL it is skipped (supabase/tests/sql.sh runs it). NEVER point PGURL at a real Supabase: it creates and drops databases.
   A database that looks like a Supabase project (its roles, open default permissions, sign-in and Storage tables with generated
   columns) gets the full Routero schema, a company and two photos. It is backed up, proven with --try, and restored with
   --into-project into a second, empty one. It also checks what must be refused, and the daily run; on Windows, where the daily run
   lives, that goes through backup-windows.ps1, with the secrets kept and the task scheduled as on Matias's PC.
   ===================================================================== */
"use strict";
const PGURL = process.env.PGURL;
if (!PGURL) {
  console.log("(skipped: PGURL is missing, test against real PostgreSQL)");
  process.exit(0);
}
const cp = require("node:child_process"),
  fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const ROOT = path.join(__dirname, "..", ".."),
  SQL = path.join(ROOT, "supabase"),
  SOURCE = "lp_backup_" + process.pid,
  TARGET = "lp_restore_" + process.pid,
  WORK = fs.mkdtempSync(path.join(os.tmpdir(), "routero-test-")),
  PASSPHRASE = "a passphrase only for this test",
  MARK = "Matias Private Bakery";
const OWNERS = [
  ["auth", "supabase_auth_admin"],
  ["storage", "supabase_storage_admin"],
];
const url = (db) => PGURL.replace(/\/$/, "") + "/" + db;
const lib = require(path.join(ROOT, "herramientas", "backup-lib.js"));

function psql(db, sql) {
  const r = cp.spawnSync(lib.bin("psql"), ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", url(db)], {
    input: sql,
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error("psql: " + r.stderr.trim());
  return r.stdout.trim();
}
function ok(cond, msg) {
  assert.ok(cond, msg);
  console.log("✓ " + msg);
}

/** PostgreSQL refuses to start as root, and local sandboxes often are root. */
const asUser = process.getuid && process.getuid() === 0 ? { uid: 65534, gid: 65534 } : {};
function tool(script, args, env, opts) {
  return new Promise((resolve) => {
    const p = cp.spawn(process.execPath, [path.join(ROOT, "herramientas", script), ...args], {
      cwd: "/",
      env: Object.assign({}, process.env, { ROUTERO_BACKUP_PASSPHRASE: PASSPHRASE, TMPDIR: "/tmp" }, env),
      ...opts,
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code, out }));
  });
}

/** What Supabase has made in a new project, as seen in routero-produccion on Dec 28 2026 (only what matters to a restore). */
function platform(db) {
  psql("postgres", `create database ${db};`);
  const boot = fs.readFileSync(path.join(SQL, "tests/boot.sql"), "utf8").replace(/^create role.*$/gm, "");
  psql(db, boot + fs.readFileSync(path.join(SQL, "tests/storage_boot.sql"), "utf8"));
  psql(
    db,
    `alter table auth.users add column phone_confirmed_at timestamptz,
       add column confirmed_at timestamptz generated always as (least(email_confirmed_at, phone_confirmed_at)) stored;
     create type auth.factor_type as enum ('totp','webauthn','phone');
     create table auth.identities (provider_id text not null, user_id uuid not null references auth.users(id) on delete cascade,
       identity_data jsonb not null, provider text not null, email text generated always as (lower(identity_data->>'email')) stored,
       id uuid primary key default gen_random_uuid(), unique (provider_id, provider));
     create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
     create table auth.mfa_factors (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, factor_type auth.factor_type not null);
     create table auth.refresh_tokens (id bigserial primary key, token text, session_id uuid references auth.sessions(id));
     alter table storage.objects add column metadata jsonb,
       add column path_tokens text[] generated always as (string_to_array(name, '/')) stored;
     alter table auth.users enable row level security;
     ${OWNERS.map(
       ([schema, owner]) => `do $$ declare t text; begin
       for t in select format('%I.%I', schemaname, tablename) from pg_tables where schemaname = '${schema}' loop
         execute 'alter table '||t||' owner to ${owner}; grant all on '||t||' to postgres, service_role'; end loop; end $$;
       grant usage on schema ${schema} to postgres, ${owner};`
     ).join("\n")}
     alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
     alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
     alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;`
  );
}

const USER = "b5000000-0000-4000-8000-00000000000a",
  PHOTOS = { "one/two words.jpg": Buffer.from([255, 216, 0, 1, 2]), "logo.png": Buffer.from("png bytes") };

function company() {
  for (const m of fs.readdirSync(path.join(SQL, "migrations")).sort())
    psql(SOURCE, fs.readFileSync(path.join(SQL, "migrations", m), "utf8"));
  psql(
    SOURCE,
    `create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[]);
     insert into supabase_migrations.schema_migrations values ('20261228000000', array['select 1; -- it''s "quoted"']);
     insert into auth.users(id,email,encrypted_password) values ('${USER}','matias@example.com','$2a$10$hash');
     insert into auth.identities(provider_id,user_id,identity_data,provider) values ('${USER}','${USER}','{"email":"Matias@example.com"}','email');
     insert into auth.sessions values (gen_random_uuid(),'${USER}');
     insert into auth.refresh_tokens(token,session_id) select 'a-live-session', id from auth.sessions;
     select set_config('request.jwt.claim.sub','${USER}',false);
     select routero_private.crear_empresa('${MARK}');
     insert into public.clientes(empresa_id,id) select id, gen_random_uuid() from public.empresas, generate_series(1,300);
     insert into storage.buckets(id,name) values ('routero-fotos','routero-fotos') on conflict do nothing;
     ${Object.keys(PHOTOS)
       .map(
         (n) =>
           `insert into storage.objects(bucket_id,name,metadata) values ('routero-fotos','${n}','{"mimetype":"image/test"}');`
       )
       .join("\n")}`
  );
}

/** Stand-in for the Storage API: serves the source's photos and keeps what a restore uploads. */
function storage() {
  const uploaded = {};
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url).replace("/storage/v1/object/routero-fotos/", "");
    if (req.headers.apikey !== "test-storage-key") return res.writeHead(401).end();
    if (req.method === "GET") return PHOTOS[name] ? res.end(PHOTOS[name]) : res.writeHead(404).end();
    const parts = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", () => {
      uploaded[name] = { body: Buffer.concat(parts), type: req.headers["content-type"] };
      res.end("{}");
    });
  });
  return new Promise((r) =>
    server.listen(0, "127.0.0.1", () => r({ server, uploaded, url: "http://127.0.0.1:" + server.address().port }))
  );
}

/** The daily run in a folder that already has an old backup and a recent one. */
async function daily(env) {
  const folder = path.join(WORK, "Routero backup"),
    kept = path.join(WORK, "Routero copies", "Database"),
    name = (days) =>
      "routero-" + new Date(Date.now() - days * 864e5).toISOString().slice(0, 19).replace(/:/g, "-") + "Z.backup";
  fs.mkdirSync(folder);
  fs.mkdirSync(kept, { recursive: true });
  for (const n of [name(31), name(29), "my notes.txt"]) fs.writeFileSync(path.join(kept, n), "x");
  if (asUser.uid) cp.spawnSync("chown", ["-R", asUser.uid + ":" + asUser.gid, folder, path.dirname(kept)]);
  const run =
    process.platform === "win32"
      ? (e, to = kept) => windowsDaily(folder, to, e)
      : (e, to = kept) => tool("backup-daily.js", [folder, to], e, asUser);

  const good = await run(env);
  ok(good.code === 0 && /restores: \d{3,} checks equal/.test(good.out), "the daily run makes a backup and proves it");
  const left = fs.readdirSync(kept);
  ok(
    left.length === 3 && !left.includes(name(31)) && left.includes("my notes.txt"),
    "it deletes backups older than 30 days and nothing else"
  );
  ok(/^.*\nOK\n/.test(fs.readFileSync(path.join(folder, "last-run.txt"), "utf8")), "last-run.txt says OK");
  const bad = await run({ ...env, ROUTERO_BACKUP_STORAGE_KEY: "an old key" });
  const said = fs.readFileSync(path.join(folder, "last-run.txt"), "utf8");
  ok(bad.code === 1 && /FAILED\n.*Storage answered 401/s.test(said), "a daily run that fails says so, with the reason");
  // A folder inside a file can't be made on any system, like one on a disk that is not connected.
  const gone = await run(env, path.join(kept, "my notes.txt", "Database"));
  ok(
    gone.code === 1 &&
      /FAILED\n.*Is the disk connected\?/.test(fs.readFileSync(path.join(folder, "last-run.txt"), "utf8")),
    "without the disk it fails and says so in the other folder"
  );
}

function windowsDaily(folder, copies, env) {
  const script = path.join(ROOT, "herramientas", "backup-windows.ps1"),
    test = path.join(WORK, "daily.ps1"),
    q = (s) => "'" + s.replace(/'/g, "''") + "'";
  const [shown, password] = [
    env.ROUTERO_BACKUP_DB_URL.replace(/:[^:@/]+@/, ":[YOUR-PASSWORD]@"),
    new URL(PGURL).password,
  ];
  fs.writeFileSync(
    test,
    `. ${q(script)} -FunctionsOnly -Folder ${q(folder)} -Copies ${q(copies)}
     Test-Tools
     $real = $env:ProgramFiles
     $env:ProgramFiles = ${q(path.join(WORK, "half"))}
     New-Item -ItemType File -Force (Join-Path $env:ProgramFiles 'PostgreSQL\\18\\bin\\pg_dump.exe') | Out-Null
     $refused = ''
     try { Test-Tools } catch { $refused = $_.Exception.Message }
     $env:ProgramFiles = $real
     if ($refused -notmatch 'missing or incomplete') { throw 'a PostgreSQL left half installed is accepted' }
     foreach ($f in $Scripts) { Copy-Item (Join-Path ${q(path.dirname(script))} $f) $Folder -Force }
     $passphrase = New-Passphrase
     if ($passphrase -notmatch '^([a-z2-9]{6}-){3}[a-z2-9]{6}$') { throw "odd passphrase: $passphrase" }
     if ((Join-Connection 'a:[YOUR-PASSWORD]@b' 'p@ss/1') -ne 'a:p%40ss%2F1@b') { throw 'the password is not encoded' }
     Save-Secrets (Join-Connection ${q(shown)} ${q(password)}) ${q(env.ROUTERO_BACKUP_STORAGE_KEY)} $passphrase
     if ((Get-Content (Join-Path $Folder 'secrets.xml') -Raw).Contains($passphrase)) { throw 'the passphrase is in clear' }
     $TaskName = 'Routero backup test'
     Register-Daily
     $task = Get-ScheduledTask -TaskName $TaskName
     Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
     if (-not $task.Settings.StartWhenAvailable) { throw 'a missed day is not made up for' }
     exit (Invoke-Daily ${q(env.ROUTERO_BACKUP_SUPABASE_URL)})
`
  );
  return new Promise((resolve) => {
    // PowerShell 7, which starts this on GitHub, leaves a module path that breaks Windows PowerShell. Matias's double-click has none.
    const { PSModulePath: _, ...clean } = process.env;
    const p = cp.spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", test], { env: clean });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => {
      if (/throw|Exception/.test(out)) console.log(out);
      resolve({ code, out: out.replace(/\r/g, "") });
    });
  });
}

async function main() {
  for (const r of ["anon", "authenticated", "service_role", ...OWNERS.map((o) => o[1])])
    psql("postgres", `do $$ begin create role ${r}; exception when duplicate_object then null; end $$;`);
  platform(SOURCE);
  platform(TARGET);
  company();
  const api = await storage();
  try {
    const env = {
      ROUTERO_BACKUP_DB_URL: url(SOURCE),
      ROUTERO_BACKUP_SUPABASE_URL: api.url,
      ROUTERO_BACKUP_STORAGE_KEY: "test-storage-key",
    };
    const made = await tool("backup.js", [WORK], env);
    ok(made.code === 0, "the backup runs: " + made.out.trim().split("\n").pop().trim());
    ok(!made.out.includes(MARK) && !made.out.includes("matias@"), "its output has counts, no names or emails");
    const file = path.join(WORK, fs.readdirSync(WORK)[0]),
      files = () => fs.readdirSync(WORK).filter((n) => /^routero-/.test(n));
    const bytes = fs.readFileSync(file);
    ok(!bytes.includes(MARK) && !bytes.includes("PGDMP"), "the file is encrypted");
    fs.chmodSync(WORK, 0o755);
    fs.chmodSync(file, 0o644);

    const tried = await tool("restore-backup.js", [file, "--try"], {}, asUser);
    ok(
      tried.code === 0 && /restores: \d{3,} checks equal, 2 files intact/.test(tried.out),
      "--try: " + tried.out.trim()
    );

    const wrong = await tool(
      "restore-backup.js",
      [file, "--try"],
      { ROUTERO_BACKUP_PASSPHRASE: "not the right passphrase" },
      asUser
    );
    ok(
      wrong.code === 1 && /wrong passphrase, or the file is damaged/.test(wrong.out),
      "another passphrase does not open it"
    );

    const into = {
      ROUTERO_RESTORE_DB_URL: url(TARGET),
      ROUTERO_RESTORE_SUPABASE_URL: api.url,
      ROUTERO_RESTORE_STORAGE_KEY: "test-storage-key",
    };
    const restored = await tool("restore-backup.js", [file, "--into-project"], into);
    ok(restored.code === 0, "restored into an empty project: " + restored.out.trim().split("\n")[0]);
    ok(psql(TARGET, "select count(*) from public.clientes") === "300", "its 300 customers are there");
    ok(
      psql(TARGET, "select encrypted_password from auth.users") === "$2a$10$hash" &&
        psql(TARGET, "select email from auth.identities") === "matias@example.com",
      "accounts keep their password"
    );
    ok(psql(TARGET, "select count(*) from auth.sessions") === "0", "open sessions are not kept: people sign in again");
    ok(
      psql(
        TARGET,
        "select count(*) from pg_trigger where tgrelid='auth.users'::regclass and tgname like 'routero_%'"
      ) === "2" && psql(TARGET, "select count(*) from pg_policies where schemaname='storage'") === "7",
      "Routero's own triggers and photo rules on Supabase's tables are back"
    );
    ok(
      psql(TARGET, "select has_table_privilege('anon','public.ventas','select')") === "f" &&
        psql(TARGET, "select has_table_privilege('authenticated','public.ventas','insert')") === "f",
      "the project's open default permissions did not leak into the tables"
    );
    for (const [name, body] of Object.entries(PHOTOS))
      assert.ok(
        api.uploaded[name] && api.uploaded[name].body.equals(body) && api.uploaded[name].type === "image/test",
        name
      );
    ok(true, "both photos are uploaded byte for byte");

    const again = await tool("restore-backup.js", [file, "--into-project"], into);
    ok(again.code === 1 && /not empty, nothing was changed/.test(again.out), "a project with data is refused");

    const conn = lib.connection(url(TARGET)),
      facts = () => lib.jsonLines(lib.psql(conn, lib.factsSql(lib.tables(conn)))),
      before = facts();
    psql(TARGET, "grant select on public.ventas to anon; update public.empresas set nombre = 'Other';");
    assert.deepEqual(lib.difference(before, facts()), ["rows public.empresas", "table public.ventas"]);
    ok(true, "the comparison sees one changed row and one extra permission");

    await daily(env);

    psql(SOURCE, "create schema something_new;");
    const unknown = await tool("backup.js", [WORK], env);
    ok(
      unknown.code === 1 && /nobody has decided about: something_new/.test(unknown.out),
      "an unknown schema stops the backup"
    );
    psql(
      SOURCE,
      "drop schema something_new; insert into storage.objects(bucket_id,name) values ('routero-fotos','lost.jpg');"
    );
    const lost = await tool("backup.js", [WORK], env);
    ok(lost.code === 1 && /Storage answered 404/.test(lost.out), "a photo that can't be read stops the backup");
    ok(files().length === 1, "a stopped backup leaves no file behind");
  } finally {
    api.server.close();
  }
}

main()
  .catch((e) => {
    console.error("✗ " + e.message);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const db of [SOURCE, TARGET]) psql("postgres", `drop database if exists ${db};`);
    fs.rmSync(WORK, { recursive: true, force: true });
  });
