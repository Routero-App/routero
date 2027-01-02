/* tests/test_ci_status.js — herramientas/ci-status.js: what it says and how it exits for green, running, failed and no checks. */
"use strict";
var assert = require("node:assert");
var C = require("../../herramientas/ci-status.js");

var SHA = "0123456789abcdef";
function check(name, status, conclusion, slug) {
  return { id: 7, name: name, status: status, conclusion: conclusion, app: { slug: slug || "github-actions" } };
}
var log = "2027-01-02T10:00:00.0Z fine\n2027-01-02T10:00:01.0Z \x1b[31mAssertionError [ERR]: 2 !== 3\x1b[0m\n";
var green = [check("Recorridos en Chrome", "completed", "success"), check("Visual", "completed", "skipped")];

assert.deepStrictEqual(C.report(SHA, green), { text: "0123456: all green (2 checks)", code: 0 });

var running = C.report(SHA, green.concat(check("Chrome", "in_progress", null)));
assert.strictEqual(running.code, 2);
assert.match(running.text, /^RUNNING {2}Chrome\n0123456: still running/);

// a failure wins over what is still running, and brings the reason without timestamps or colors
var failed = C.report(SHA, [check("Chrome", "queued", null), check("SQL", "completed", "failure")], function (id) {
  assert.strictEqual(id, 7);
  return log;
});
assert.strictEqual(failed.code, 1);
assert.match(failed.text, /^FAILED {3}SQL \(failure\)\n +AssertionError \[ERR\]: 2 !== 3\nRUNNING/);

// another app's check (Cloudflare Pages) has no job log to read
var pages = C.report(SHA, [check("Cloudflare Pages", "completed", "failure", "cloudflare")], function () {
  throw new Error("asked for a log that does not exist");
});
assert.strictEqual(pages.code, 1);

// Cloudflare answered and GitHub Actions has not started: not green yet
assert.strictEqual(C.report(SHA, [check("Cloudflare Pages", "completed", "success", "cloudflare")]).code, 2);
var workflow = require("node:fs").readFileSync(__dirname + "/../../.github/workflows/pruebas.yml", "utf8");
assert.ok(workflow.includes("name: " + C.LAST_JOB + "\n"), "the job it waits for still has that name");

// a push GitHub hasn't picked up yet is not green
assert.strictEqual(C.report(SHA, []).code, 2);
console.log("OK test_ci_status");
