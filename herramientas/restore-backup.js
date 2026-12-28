#!/usr/bin/env node
"use strict";
/* Opens a file made by backup.js and puts it back. ROUTERO_BACKUP_PASSPHRASE is always needed.

     node herramientas/restore-backup.js FILE --try
        Proves the file: starts its own empty PostgreSQL in a temporary folder, restores there, compares every table,
        function and permission with what the backup saw, and deletes it all. It takes no address, so it can't reach a real project.

     node herramientas/restore-backup.js FILE --into-project
        The real thing, into a NEW, EMPTY Supabase project (it refuses one that has tables or accounts; nothing is ever
        overwritten). Needs ROUTERO_RESTORE_DB_URL, ROUTERO_RESTORE_SUPABASE_URL and ROUTERO_RESTORE_STORAGE_KEY of that project.
        All of the database goes in, or nothing does. Then it uploads the files and prints what is left to do by hand.
        Steps before and after: docs/OPERATOR_MANUAL.md, "Backups". */
const crypto = require("node:crypto"),
  fs = require("node:fs"),
  net = require("node:net"),
  path = require("node:path");
const L = require("./backup-lib.js");

/** One line of `pg_restore --list`: "12; 1259 16400 TABLE DATA auth users supabase_auth_admin". */
function parseEntry(line) {
  const m = /^\d+; \d+ \d+ ([A-Z]+(?: [A-Z]+)*) (\S+) (.*) (\S+)$/.exec(line);
  return m && { line, type: m[1], schema: m[2], name: m[3], owner: m[4] };
}

function entries(dumpFile) {
  const lines = L.run(L.bin("pg_restore"), ["--list", dumpFile])
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith(";"));
  return lines.map((l) => parseEntry(l) || L.fail("could not read this entry of the dump: " + l));
}

/** What goes into a project where Supabase has already made `public`, `auth` and `storage`. */
function isOurs(e, manifest) {
  if (e.type === "DEFAULT ACL") return L.OUR_SCHEMAS.includes(e.schema) && e.owner === "postgres";
  if (e.schema === "-") return /^(SCHEMA )?(routero_private|supabase_migrations)$/.test(e.name);
  if (L.OUR_SCHEMAS.includes(e.schema)) return true;
  if (e.type === "TABLE DATA") return L.PLATFORM_DATA.includes(e.schema + "." + e.name);
  if (e.type === "POLICY") return e.schema === "storage";
  return e.type === "TRIGGER" && manifest.triggers.some(([s, t, n]) => s === e.schema && t + " " + n === e.name);
}

function toSql(dumpFile, chosen, work, name) {
  const listFile = path.join(work, name + ".list"),
    sqlFile = path.join(work, name + ".sql");
  fs.writeFileSync(listFile, chosen.map((e) => e.line).join("\n") + "\n");
  L.run(L.bin("pg_restore"), ["--use-list=" + listFile, "--file=" + sqlFile, dumpFile]);
  return sqlFile;
}

function refuseIfUsed(conn) {
  const used = L.psql(
    conn,
    `select 'tables in public' where exists (select 1 from pg_tables where schemaname = 'public')
     union all select 'schema '||nspname from pg_namespace where nspname in ('routero_private','supabase_migrations')
     union all select 'accounts' where exists (select 1 from auth.users)
     union all select 'Storage buckets' where exists (select 1 from storage.buckets);`
  ).trim();
  if (used) L.fail("the target is not empty, nothing was changed. It has: " + used.split(/\r?\n/).join(", "));
}

function restoreDatabase(conn, dir, manifest, all, work) {
  refuseIfUsed(conn);
  const sqlFile = toSql(
    path.join(dir, "database.dump"),
    all.filter((e) => isOurs(e, manifest)),
    work,
    "ours"
  );
  // A new project gives anon and authenticated full rights on every new table and function in public, and a dump only writes what it
  // grants, never what it lacks: without the revokes, a restored database would be open. The dump sets those defaults again at the end.
  // 'replica' keeps the sign-up triggers and the order of foreign keys out of the way while the rows go in.
  const before = path.join(work, "before.sql");
  fs.writeFileSync(
    before,
    `set session_replication_role = replica;
     ${["tables", "functions", "sequences"].map((k) => `alter default privileges in schema public revoke all on ${k} from anon, authenticated, service_role;`).join("\n")}\n`
  );
  // pg_dump leaves this out when it is asked for schemas; without it the app would work but stop updating live.
  const after = path.join(work, "after.sql");
  const live = manifest.facts.filter((f) => f.kind === "realtime").map((f) => f.name.split(" "));
  fs.writeFileSync(after, live.map(([pub, table]) => `alter publication ${pub} add table only ${table};\n`).join(""));
  const files = [before, sqlFile, after].map((f) => "--file=" + f);
  L.psql(conn, "", ["--single-transaction", ...files]);
  const different = L.difference(manifest.facts, L.jsonLines(L.psql(conn, L.factsSql(manifest.tables))));
  if (different.length)
    L.fail(different.length + " things differ from the backup:\n  " + different.slice(0, 40).join("\n  "));
}

function readFile(dir, f, i) {
  const body = fs.readFileSync(path.join(dir, "files", String(i)));
  if (crypto.createHash("sha256").update(body).digest("hex") !== f.sha256) L.fail("file " + (i + 1) + " is damaged");
  return body;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer().on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(String(port)));
    });
  });
}

/** A throwaway server that looks like a new Supabase project: its roles, its default permissions and its own two schemas. */
async function throwaway(dir, manifest, all, work, use) {
  const data = path.join(work, "pg"),
    pwfile = path.join(work, "pg.password"),
    password = crypto.randomBytes(24).toString("hex"),
    port = await freePort(),
    admin = {
      PGHOST: "127.0.0.1",
      PGPORT: port,
      PGUSER: "supabase_admin",
      PGPASSWORD: password,
      PGDATABASE: "postgres",
      PGSSLMODE: "disable",
    };
  fs.writeFileSync(pwfile, password, { mode: 0o600 });
  const auth = ["-A", "scram-sha-256", "--pwfile=" + pwfile];
  L.run(L.bin("initdb"), ["-D", data, "-U", "supabase_admin", ...auth, "-E", "UTF8", "--locale=C", "--no-sync"]);
  // Only this computer can connect, and only with the password made for this run.
  const settings = ["listen_addresses = '127.0.0.1'", "unix_socket_directories = ''", "port = " + port, "fsync = off"];
  fs.appendFileSync(path.join(data, "postgresql.conf"), "\n" + settings.join("\n") + "\n");
  L.run(L.bin("pg_ctl"), ["-D", data, "-w", "-l", path.join(work, "pg.log"), "start"], { stdio: "ignore" });
  try {
    const roles = manifest.roles.filter((r) => r.name !== "supabase_admin" && r.name !== "postgres");
    L.psql(
      admin,
      `create role postgres login password '${password}' createrole createdb bypassrls;
       ${roles.map((r) => `create role "${r.name}" ${r.bypassrls ? "bypassrls" : ""};`).join("\n")}
       ${roles.map((r) => `grant "${r.name}" to postgres;`).join("\n")}
       grant set on parameter session_replication_role to postgres;
       grant create on database postgres to postgres;
       grant usage, create on schema public to postgres;
       create schema extensions authorization postgres;
       create extension pgcrypto schema extensions; create extension "uuid-ossp" schema extensions;
       create publication supabase_realtime; alter publication supabase_realtime owner to postgres;
       ${["tables", "functions", "sequences"].map((k) => `alter default privileges for role postgres in schema public grant all on ${k} to anon, authenticated, service_role;`).join("\n")}`
    );
    const platform = all.filter(
      (e) =>
        !isOurs(e, manifest) &&
        (L.PLATFORM_SCHEMAS.includes(e.schema) || /^(SCHEMA )?(auth|storage)$/.test(e.name)) &&
        !["TABLE DATA", "SEQUENCE SET", "DEFAULT ACL"].includes(e.type)
    );
    L.psql(admin, "", [
      "--output=/dev/null",
      "--file=" + toSql(path.join(dir, "database.dump"), platform, work, "platform"),
    ]);
    use(Object.assign({}, admin, { PGUSER: "postgres" }));
  } finally {
    L.run(L.bin("pg_ctl"), ["-D", data, "-w", "-m", "immediate", "stop"], { stdio: "ignore" });
  }
}

async function upload(dir, manifest, supabaseUrl, key) {
  for (const [i, f] of manifest.files.entries()) {
    const r = await fetch(L.storageUrl(supabaseUrl, f), {
      method: "POST",
      headers: { apikey: key, authorization: "Bearer " + key, "content-type": f.type || "application/octet-stream" },
      body: readFile(dir, f, i),
    });
    if (!r.ok) L.fail("Storage answered " + r.status + " on file " + (i + 1) + "; the database is already restored");
  }
}

L.main(async () => {
  const [file, mode, ...rest] = process.argv.slice(2);
  if (!file || !["--try", "--into-project"].includes(mode) || rest.length)
    L.fail("usage: node herramientas/restore-backup.js FILE --try | --into-project");
  const passphrase = L.env("ROUTERO_BACKUP_PASSPHRASE");
  if (mode === "--try" && process.getuid && process.getuid() === 0)
    L.fail("PostgreSQL does not start as root: use another user");
  await L.withTempDir(async (work) => {
    const dir = path.join(work, "backup"),
      manifest = await L.unpack(path.resolve(file), passphrase, work),
      all = entries(path.join(dir, "database.dump"));
    if (mode === "--try") {
      await throwaway(dir, manifest, all, work, (conn) => restoreDatabase(conn, dir, manifest, all, work));
      manifest.files.forEach((f, i) => readFile(dir, f, i));
      console.log(
        `✓ the backup of ${manifest.taken} restores: ${manifest.facts.length} checks equal, ${manifest.files.length} files intact`
      );
      return;
    }
    const conn = L.connection(L.env("ROUTERO_RESTORE_DB_URL")),
      supabaseUrl = L.env("ROUTERO_RESTORE_SUPABASE_URL"),
      key = L.env("ROUTERO_RESTORE_STORAGE_KEY");
    L.sameProject(conn, supabaseUrl);
    restoreDatabase(conn, dir, manifest, all, work);
    await upload(dir, manifest, supabaseUrl, key);
    console.log(
      `✓ restored the backup of ${manifest.taken}: ${manifest.facts.length} checks equal, ${manifest.files.length} files uploaded`
    );
    console.log("Left by hand (docs/OPERATOR_MANUAL.md, Backups):");
    for (const j of manifest.cron)
      console.log(
        `  SQL: select cron.schedule(${L.literal(j.name)}, ${L.literal(j.schedule)}, ${L.literal(j.command)});`
      );
    console.log(
      "  Vault secrets, Edge Functions, Auth settings, and the app's Supabase address in Cloudflare and Codemagic"
    );
  });
});
