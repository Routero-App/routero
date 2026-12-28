#!/usr/bin/env node
"use strict";
/* Full backup of a Routero database (rows, tables, functions, permissions, accounts) and its Storage files, in ONE encrypted file.
     node herramientas/backup.js FOLDER      writes FOLDER/routero-YYYY-MM-DDTHH-MM-SSZ.tar.gpg

   Environment (all secret except the second; never in the repository):
     ROUTERO_BACKUP_DB_URL        Supabase → Connect → Session pooler, with the database password in it
     ROUTERO_BACKUP_SUPABASE_URL  https://<project>.supabase.co
     ROUTERO_BACKUP_STORAGE_KEY   a secret key of the project (Settings → API keys), to download the photos
     ROUTERO_BACKUP_PASSPHRASE    encrypts the file; without it no backup can be opened

   It only reads. It prints counts, never rows. Prove each file with restore-backup.js --try. */
const crypto = require("node:crypto"),
  fs = require("node:fs"),
  path = require("node:path");
const L = require("./backup-lib.js");

/** Rows Supabase owns are left out; what remains must be a decision, so an unknown schema stops the backup. */
function survey(conn) {
  const [s] = L.jsonLines(
    L.psql(
      conn,
      `select json_build_object(
        'server', current_setting('server_version'),
        'schemas', (select json_agg(nspname order by 1) from pg_namespace where nspname !~ '^pg_'),
        'platform', (select json_agg(schemaname||'.'||tablename order by 1) from pg_tables where schemaname in (${L.list(L.PLATFORM_SCHEMAS)})),
        'roles', (select json_agg(json_build_object('name', rolname, 'bypassrls', rolbypassrls) order by rolname) from pg_roles where rolname !~ '^pg_'),
        'triggers', (select json_agg(json_build_array(tn.nspname, c.relname, t.tgname) order by t.tgname) from pg_trigger t
           join pg_class c on c.oid = t.tgrelid join pg_namespace tn on tn.oid = c.relnamespace
           join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
           where not t.tgisinternal and tn.nspname in (${L.list(L.PLATFORM_SCHEMAS)}) and pn.nspname in (${L.list(L.OUR_SCHEMAS)})));`
    )
  );
  const known = [...L.OUR_SCHEMAS, ...L.PLATFORM_SCHEMAS, ...L.IGNORED_SCHEMAS];
  const unknown = s.schemas.filter((n) => !known.includes(n));
  if (unknown.length) L.fail("schemas nobody has decided about: " + unknown.join(", ") + " (lists in backup-lib.js)");
  const missing = [
    ...L.OUR_SCHEMAS.filter((n) => !s.schemas.includes(n)),
    ...L.PLATFORM_DATA.filter((t) => !s.platform.includes(t)),
  ];
  if (missing.length) L.fail("this is not a Routero database, it lacks: " + missing.join(", "));
  s.cron = s.schemas.includes("cron")
    ? L.jsonLines(
        L.psql(
          conn,
          "select json_build_object('name', jobname, 'schedule', schedule, 'command', command) from cron.job;"
        )
      )
    : [];
  return s;
}

/** The dump and the facts read one same snapshot: a sale made meanwhile is in both or in neither. */
function dump(conn, dir, s, tabs) {
  const skipped = s.platform.filter((t) => !L.PLATFORM_DATA.includes(t));
  const args = ["-Fc", "--file=" + path.join(dir, "database.dump")]
    .concat([...L.OUR_SCHEMAS, ...L.PLATFORM_SCHEMAS].map((n) => "--schema=" + n))
    .concat(skipped.map((t) => "--exclude-table-data=" + t));
  const quoted = [L.bin("pg_dump"), ...args].map((a) => "'" + a.replace(/'/g, "'\\''") + "'").join(" ");
  const out = L.psql(
    conn,
    `begin isolation level repeatable read read only;
     select pg_export_snapshot() as snapshot \\gset
     \\setenv ROUTERO_SNAPSHOT :snapshot
     \\! ${quoted} --snapshot="$ROUTERO_SNAPSHOT"
     \\if :SHELL_ERROR
       do $$ begin raise exception 'pg_dump failed (its message is above)'; end $$;
     \\endif
     ${L.factsSql(tabs)}
     select json_build_object('kind','file','bucket',bucket_id,'name',name,'type',metadata->>'mimetype') from storage.objects order by bucket_id, name;
     rollback;`
  );
  const lines = L.jsonLines(out);
  return { facts: lines.filter((l) => l.kind !== "file"), files: lines.filter((l) => l.kind === "file") };
}

/** Saved under their position in the list: a name from the database never becomes a path on this computer. */
async function download(files, dir, supabaseUrl, key) {
  fs.mkdirSync(path.join(dir, "files"));
  for (const [i, f] of files.entries()) {
    const r = await fetch(L.storageUrl(supabaseUrl, f), { headers: { apikey: key, authorization: "Bearer " + key } });
    if (!r.ok) L.fail("Storage answered " + r.status + " for file " + (i + 1) + " of " + files.length);
    const body = Buffer.from(await r.arrayBuffer());
    f.sha256 = crypto.createHash("sha256").update(body).digest("hex");
    fs.writeFileSync(path.join(dir, "files", String(i)), body);
  }
}

L.main(async () => {
  const folder = process.argv[2];
  if (!folder || process.argv.length > 3) L.fail("usage: node herramientas/backup.js FOLDER");
  const conn = L.connection(L.env("ROUTERO_BACKUP_DB_URL")),
    supabaseUrl = L.env("ROUTERO_BACKUP_SUPABASE_URL"),
    key = L.env("ROUTERO_BACKUP_STORAGE_KEY"),
    passphrase = L.env("ROUTERO_BACKUP_PASSPHRASE");
  if (passphrase.length < 16 || /\n/.test(passphrase))
    L.fail("ROUTERO_BACKUP_PASSPHRASE needs 16 characters or more, in one line");
  L.sameProject(conn, supabaseUrl);
  const taken = new Date().toISOString();
  const out = path.resolve(folder, "routero-" + taken.slice(0, 19).replace(/:/g, "-") + "Z.tar.gpg");
  fs.mkdirSync(folder, { recursive: true });

  await L.withTempDir(async (work) => {
    const dir = path.join(work, "backup");
    fs.mkdirSync(dir);
    const s = survey(conn),
      tabs = L.tables(conn),
      { facts, files } = dump(conn, dir, s, tabs);
    await download(files, dir, supabaseUrl, key);
    const manifest = {
      format: L.FORMAT,
      taken,
      supabaseUrl,
      server: s.server,
      roles: s.roles,
      triggers: s.triggers || [],
    };
    Object.assign(manifest, { cron: s.cron, tables: tabs, facts, files });
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
    L.pack(dir, out, passphrase, work);
    const rows = facts.filter((f) => f.kind === "rows").reduce((n, f) => n + Number(f.value.split(" ")[0]), 0);
    console.log("✓ " + out);
    console.log(
      `  ${tabs.length} tables, ${rows} rows, ${files.length} files, ${fs.statSync(out).size} bytes encrypted`
    );
  });
});
