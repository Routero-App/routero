/* The check of vulnerable npm packages (herramientas/check-packages.js): what makes it fail, what it lets through and that not being
   able to ask npm is a failure. The advisories are made up; nothing leaves this machine. */
"use strict";
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process");
const ROOT = path.join(__dirname, "..", "..");
const SCRIPT = path.join(ROOT, "herramientas", "check-packages.js");
const { advisories, judge, unlocked, ACCEPTED } = require(SCRIPT);

const advisory = (severity) => ({ severity, url: "https://example.test/" + severity });
const lock = {
  packages: {
    "node_modules/bad": { version: "1.0.0" },
    "node_modules/x/node_modules/bad": { version: "2.0.0" },
    "node_modules/small": { version: "3.0.0" },
    "node_modules/parent": { version: "4.0.0" },
  },
};
const answer = {
  vulnerabilities: {
    bad: {
      severity: "high",
      via: [advisory("low"), advisory("high")],
      nodes: ["node_modules/bad", "node_modules/x/node_modules/bad"],
    },
    small: { severity: "low", via: [advisory("low")], nodes: ["node_modules/small"] },
    parent: { severity: "high", via: ["bad"], nodes: ["node_modules/parent"] },
  },
};

const found = advisories("app", answer, lock);
assert.deepEqual(
  found.map((f) => `${f.name} ${f.version} ${f.severity}`),
  ["bad 1.0.0 high", "bad 2.0.0 high", "small 3.0.0 low"]
);
console.log("✓ names the vulnerable package in each version installed, not the ones that depend on it");

let r = judge(found, []);
assert.deepEqual([r.bad.length, r.known.length, r.minor.length], [2, 0, 1]);
console.log("✓ moderate or more fails; minor ones are only listed");

r = judge(found, [{ where: "app", name: "bad", version: "1.0.0", why: "x" }]);
assert.deepEqual(
  r.bad.map((f) => f.version),
  ["2.0.0"],
  "accepting one version doesn't accept another"
);
r = judge(found, [{ where: "venta", name: "bad", version: "1.0.0", why: "x" }]);
assert.equal(r.bad.length, 2, "accepting it in one folder doesn't accept it in another");
assert.equal(r.unused.length, 1);
console.log("✓ an accepted package counts only for its exact version and folder");

for (const a of ACCEPTED) {
  const packages = JSON.parse(fs.readFileSync(path.join(ROOT, a.where, "package-lock.json"), "utf8")).packages;
  const installed = Object.keys(packages).filter((k) => k.endsWith("node_modules/" + a.name));
  assert.ok(
    installed.some((k) => packages[k].version === a.version),
    `${a.where} no longer has ${a.name} ${a.version}: remove it from ACCEPTED`
  );
  for (const k of installed)
    assert.equal(packages[k].dev, true, `${a.name} is accepted as a build tool, and it now ships`);
  assert.ok(a.why.length > 20);
}
console.log("✓ what is accepted is still installed, only builds the app and says why");

const uses = [...unlocked().keys()];
assert.ok(uses.length >= 1 && uses.every((s) => /^@supabase\/supabase-js@2\.\d+\.\d+$/.test(s)), uses.join());
console.log("✓ finds the copies of supabase-js that no lock file lists");

const out = spawnSync(process.execPath, [SCRIPT], {
  encoding: "utf8",
  env: { ...process.env, npm_config_registry: "http://127.0.0.1:9", npm_config_fetch_retries: "0" },
});
assert.equal(out.status, 1, out.stdout + out.stderr);
assert.match(out.stderr, /npm could not check it/);
console.log("✓ without an answer from npm it fails");
