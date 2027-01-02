#!/usr/bin/env node
/* =====================================================================
   herramientas/ci-status.js — GitHub's checks on a commit in a few lines instead of 30 KB of JSON (READ ONLY)
   Usage: node herramientas/ci-status.js [commit]     (default: the tip of origin/test in this clone)
   One line when everything is green. Otherwise one line per check that failed or is still running and, for a failed one, the
   lines of its log that say why. Needs `gh` signed in. Exit 0 = all green; 1 = something failed; 2 = still running.
   It asks once: waiting for CI is the caller's job (GitHub's notice, or a later look), never a loop here.
   ===================================================================== */
"use strict";
var cp = require("node:child_process");

// GitHub adds the jobs little by little and Cloudflare's checks come on their own: without this one, "all green" would be too early
var LAST_JOB = "Recorridos en Chrome"; // its name in .github/workflows/pruebas.yml

function run(cmd, args) {
  return cp.execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
}
/** The lines of a job's log that explain a failure: the ones that name an error, without the timestamps. */
function reasons(log) {
  return log
    .split("\n")
    .map(function (l) {
      return l.replace(/^\S+Z /, "").replace(/\x1b\[[0-9;]*m/g, "");
    })
    .filter(function (l) {
      return /##\[error\]|AssertionError|Error:|✗|FAILED|not ok/.test(l);
    })
    .slice(0, 12);
}
/** What to print and the exit code, from GitHub's list of check runs. `logOf(id)` gives a failed job's log. */
function report(commit, checks, logOf) {
  var failed = checks.filter(function (c) {
    return c.status === "completed" && !/^(success|skipped|neutral)$/.test(c.conclusion);
  });
  var running = checks.filter(function (c) {
    return c.status !== "completed";
  });
  var out = [];
  failed.forEach(function (c) {
    out.push("FAILED   " + c.name + " (" + c.conclusion + ")");
    if (c.app && c.app.slug === "github-actions")
      reasons(logOf(c.id)).forEach(function (l) {
        out.push("           " + l.slice(0, 300));
      });
  });
  running.forEach(function (c) {
    out.push("RUNNING  " + c.name);
  });
  var complete = checks.some(function (c) {
    return c.name === LAST_JOB;
  });
  var code = failed.length ? 1 : running.length || !complete ? 2 : 0;
  out.push(
    commit.slice(0, 7) +
      ": " +
      (checks.length ? ["all green", "failed", "still running"][code] : "no checks yet") +
      " (" +
      checks.length +
      " checks)"
  );
  return { text: out.join("\n"), code: code };
}
module.exports = { report: report, LAST_JOB: LAST_JOB };

if (require.main === module) {
  var commit = run("git", ["rev-parse", process.argv[2] || "origin/test"]);
  var repo = run("git", ["remote", "get-url", "origin"])
    .replace(/^.*github\.com[:/]/, "")
    .replace(/\.git$/, "");
  var answer = JSON.parse(run("gh", ["api", "repos/" + repo + "/commits/" + commit + "/check-runs?per_page=100"]));
  var r = report(commit, answer.check_runs, function (id) {
    return run("gh", ["api", "repos/" + repo + "/actions/jobs/" + id + "/logs"]);
  });
  console.log(r.text);
  process.exitCode = r.code;
}
