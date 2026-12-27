#!/usr/bin/env node
"use strict";
/* Known vulnerabilities in the npm packages Routero uses: the three lock files, plus the two copies of supabase-js that no lock file
   lists (the one inside public/js/vendor/ and the one the Edge Functions import). Read only: it asks npm's public advisory list with
   package names and versions, and installs nothing in the repository.

     node herramientas/check-packages.js

   Exit 1 on any advisory of moderate severity or more that isn't in ACCEPTED, or if npm can't answer: not knowing is not a pass.
   Dependabot isn't used because it works by opening branches, and only `test` and `prod` exist (AGENTS.md, rule 3). */
const cp = require("node:child_process"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");

const ROOT = path.join(__dirname, "..");
const LOCKS = ["app", "venta", "app/native-app"];
const SEVERITIES = ["info", "low", "moderate", "high", "critical"];
const FAILS_FROM = "moderate";

/* One exact version each: with any other version the reason has to be thought again, so the entry stops counting. */
const ICONS =
  "Only @capacitor/assets uses it, to make the app's icons from our own images while building. There is no fixed version it accepts.";
const ACCEPTED = [
  { where: "app/native-app", name: "css-what", version: "6.2.2", why: ICONS },
  { where: "app/native-app", name: "domutils", version: "2.8.0", why: ICONS },
  {
    where: "app/native-app",
    name: "tar",
    version: "7.5.24",
    why: "Only @capacitor/cli uses it, to unpack the project templates it ships itself. Fixed by Capacitor 8.7, an update to try on real phones.",
  },
];

/** The advisories themselves. A package that is only listed because it depends on a vulnerable one is left out: it isn't the cause. */
function advisories(where, audit, lock) {
  const found = [];
  for (const [name, v] of Object.entries(audit.vulnerabilities)) {
    const own = v.via.filter((x) => typeof x === "object");
    if (!own.length) continue;
    const severity = SEVERITIES[Math.max(...own.map((x) => SEVERITIES.indexOf(x.severity)))];
    for (const version of new Set(v.nodes.map((n) => lock.packages[n].version)))
      found.push({ where, name, version, severity, links: own.map((x) => x.url) });
  }
  return found;
}

function judge(found, accepted) {
  const same = (a, b) => a.where === b.where && a.name === b.name && a.version === b.version;
  const serious = found.filter((f) => SEVERITIES.indexOf(f.severity) >= SEVERITIES.indexOf(FAILS_FROM));
  return {
    bad: serious.filter((f) => !accepted.some((a) => same(a, f))),
    known: serious.filter((f) => accepted.some((a) => same(a, f))),
    minor: found.filter((f) => !serious.includes(f)),
    unused: accepted.filter((a) => !found.some((f) => same(a, f))),
  };
}

function npm(args, cwd) {
  const r = cp.spawnSync("npm", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  return r;
}

function audit(where, folder) {
  const r = npm(["audit", "--package-lock-only", "--json"], folder);
  let answer = null;
  try {
    answer = JSON.parse(r.stdout);
  } catch {
    /* told below, with npm's own words */
  }
  if (!answer || !answer.vulnerabilities)
    throw new Error(`${where}: npm could not check it. ${(answer && answer.message) || r.stderr.trim().slice(0, 300)}`);
  return advisories(where, answer, JSON.parse(fs.readFileSync(path.join(folder, "package-lock.json"), "utf8")));
}

/** Packages used without a lock file: name@version → where. */
function unlocked() {
  const uses = new Map();
  const vendored = fs.readFileSync(path.join(ROOT, "app/public/js/vendor/supabase.js"), "utf8");
  // 2.0.0 is the version of the Realtime protocol, not of the library
  const versions = new Set([...vendored.matchAll(/`(2\.\d+\.\d+)`/g)].map((m) => m[1]).filter((v) => v !== "2.0.0"));
  if (versions.size !== 1)
    throw new Error("vendor/supabase.js: its version can't be read; fix the pattern in this script");
  uses.set("@supabase/supabase-js@" + [...versions][0], "app/public/js/vendor/supabase.js");
  const functions = path.join(ROOT, "supabase/functions");
  for (const file of fs.readdirSync(functions, { recursive: true })) {
    if (!/\.(ts|mjs|js)$/.test(file)) continue;
    for (const m of fs.readFileSync(path.join(functions, file), "utf8").matchAll(/["']npm:([^"']+)["']/g)) {
      if (!/^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+$/.test(m[1]))
        throw new Error(`${file}: "npm:${m[1]}" needs an exact version`);
      uses.set(m[1], "supabase/functions");
    }
  }
  return uses;
}

function auditUnlocked(spec, where) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "routero-packages-"));
  try {
    const at = spec.lastIndexOf("@");
    const dependencies = { [spec.slice(0, at)]: spec.slice(at + 1) };
    fs.writeFileSync(
      path.join(folder, "package.json"),
      JSON.stringify({ name: "check", version: "1.0.0", dependencies })
    );
    const r = npm(["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], folder);
    if (r.status !== 0) throw new Error(`${where}: npm could not read ${spec}. ${r.stderr.trim().slice(0, 300)}`);
    return audit(where, folder);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

function main() {
  const found = LOCKS.flatMap((where) => audit(where, path.join(ROOT, where)));
  for (const [spec, where] of unlocked()) found.push(...auditUnlocked(spec, where));
  const { bad, known, minor, unused } = judge(found, ACCEPTED);
  const line = (f) => `${f.where}: ${f.name} ${f.version} (${f.severity})`;
  for (const f of minor) console.log("· minor, doesn't fail: " + line(f));
  for (const f of known) console.log("· accepted: " + line(f));
  for (const f of bad) console.log(`✗ ${line(f)}\n    ${f.links.join("\n    ")}`);
  for (const a of unused)
    console.log(`· ACCEPTED lists ${a.where}: ${a.name} ${a.version}, which no longer applies: remove it`);
  if (bad.length) {
    console.log("What to do: docs/SECURITY.md, §9.");
    process.exitCode = 1;
  } else console.log("✓ No known vulnerability of moderate severity or more, apart from the accepted ones");
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error("✗ " + e.message);
    process.exitCode = 1;
  }
}

module.exports = { advisories, judge, unlocked, ACCEPTED };
