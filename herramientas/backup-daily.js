#!/usr/bin/env node
"use strict";
/* One day's backup, unattended: makes it, proves it by restoring it, and deletes the old ones. backup-windows.ps1 runs it every day on
   Matias's PC with the variables of backup.js set.
     node herramientas/backup-daily.js FOLDER COPIES      backups go to COPIES; FOLDER/last-run.txt says how the last run went
   Exits 1 if the backup could not be made or did not restore; the file is kept in that case, to look at it. */
const cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path");
const L = require("./backup-lib.js");

// The Privacy Policy promises that deleted data leaves the backups within 30 days: old files go even when the new one failed.
const KEEP_DAYS = 30;
const NAME = /^routero-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.backup$/;

function step(script, args) {
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, script), ...args], { encoding: "utf8" });
  const said = ((r.stdout || "") + (r.stderr || "")).trim();
  if (r.error || r.status !== 0) L.fail(said || script + " stopped without a message");
  return said;
}

function backups(dir) {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => NAME.test(n)) : [];
}

function deleteOld(dir) {
  const limit = Date.now() - KEEP_DAYS * 864e5;
  const old = backups(dir).filter((n) => Date.parse(n.replace(NAME, "$1T$2:$3:$4Z")) < limit);
  for (const n of old) fs.rmSync(path.join(dir, n));
  return old.length;
}

L.main(() => {
  const [folder, dir] = process.argv.slice(2);
  if (!dir || process.argv.length > 4) L.fail("usage: node herramientas/backup-daily.js FOLDER COPIES");
  const note = (text) =>
    fs.writeFileSync(path.join(folder, "last-run.txt"), new Date().toString() + "\n" + text + "\n");
  try {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (e) {
      L.fail(`${dir} can't be reached (${e.code}). Is the disk connected?`);
    }
    const before = backups(dir);
    const made = step("backup.js", [dir]);
    const file = backups(dir).find((n) => !before.includes(n)) || L.fail("backup.js left no file");
    const proven = step("restore-backup.js", [path.join(dir, file), "--try"]);
    const text = ["OK", made, proven, `${deleteOld(dir)} old backups deleted, ${backups(dir).length} kept`].join("\n");
    note(text);
    console.log(text);
  } catch (e) {
    deleteOld(dir);
    note("FAILED\n" + e.message);
    throw e;
  }
});
