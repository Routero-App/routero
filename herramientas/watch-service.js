#!/usr/bin/env node
/* =====================================================================
   herramientas/watch-service.js — Is Routero up, seen from outside? Read only: it opens the public pages and asks Supabase two
   questions anyone may ask. No account, no secret, no customer data.

     node herramientas/watch-service.js              prints the checks, exits 1 if one fails
     node herramientas/watch-service.js --aviso      also opens a GitHub issue on failure and closes it once everything answers
                                                     (.github/workflows/vigilancia.yml; needs GITHUB_TOKEN and GITHUB_REPOSITORY)
   ===================================================================== */
"use strict";

const APP = process.env.WATCH_APP || "https://app.routerodispatch.com";
const SITE = process.env.WATCH_SITE || "https://routerodispatch.com";
const GITHUB = process.env.GITHUB_API_URL || "https://api.github.com";
const TITLE = "Routero is not answering";
const TIMEOUT_MS = 20000;
const ATTEMPTS = 3;
const PAUSE_MS = Number(process.env.WATCH_PAUSE_MS || 20000);

async function get(url, options) {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return text;
}

/** The project and the public key come from the published app itself: what is checked is what customers really use. */
async function publishedProject() {
  const page = await get(APP + "/");
  const script = (/js\/app\.[\w-]+\.js/.exec(page) || [])[0];
  if (!script) throw new Error("the page has no app script");
  const code = await get(`${APP}/${script}`);
  const url = process.env.WATCH_API || (/https:\/\/[a-z0-9]{20}\.supabase\.co/.exec(code) || [])[0];
  const key = (/sb_publishable_[\w-]+/.exec(code) || [])[0];
  if (!url || !key) throw new Error("the app was published without its Supabase project");
  return { url, key };
}

async function check() {
  const results = [];
  const step = async (name, f) => {
    let error = "";
    // One lost request on the way is not an outage: only what fails three times in a row counts.
    for (let i = 0; i < ATTEMPTS; i++) {
      try {
        const value = await f();
        results.push({ name, ok: true });
        return value;
      } catch (e) {
        error = String((e.cause && e.cause.code) || e.message || e);
        if (i < ATTEMPTS - 1) await new Promise((ok) => setTimeout(ok, PAUSE_MS));
      }
    }
    results.push({ name, ok: false, error });
    return null;
  };
  const [project] = await Promise.all([
    step("App page and its code", publishedProject),
    step("Sales website", async () => {
      if (!/Routero/.test(await get(SITE + "/"))) throw new Error("it answers, but it isn't Routero's page");
    }),
  ]);
  if (project) {
    const headers = { apikey: project.key, "Content-Type": "application/json" };
    await Promise.all([
      step("Sign-in service", () => get(`${project.url}/auth/v1/health`, { headers })),
      step("Database", () =>
        get(`${project.url}/rest/v1/rpc/routero_politica_borrado`, { method: "POST", headers, body: "{}" })
      ),
    ]);
  }
  return results;
}

async function github(method, path, body) {
  const r = await fetch(`${GITHUB}/repos/${process.env.GITHUB_REPOSITORY}${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!r.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${r.status}`);
  return r.json();
}

/** One issue per outage: GitHub emails it to whoever watches the repository. It is public, so it only says which part fails. */
async function notify(results) {
  const failed = results.filter((r) => !r.ok);
  const open = (await github("GET", "/issues?state=open&labels=caida&per_page=1"))[0];
  if (failed.length && !open) {
    const lines = results.map((r) => `- ${r.ok ? "OK" : "**Not answering**"}: ${r.name}${r.ok ? "" : ` (${r.error})`}`);
    await github("POST", "/issues", {
      title: TITLE,
      labels: ["caida"],
      body: `${lines.join("\n")}\n\nWhat to look at: docs/DEPLOYMENT.md, "When an alert arrives". This closes by itself when everything answers.`,
    });
  }
  if (!failed.length && open) {
    await github("POST", `/issues/${open.number}/comments`, { body: "Everything answers again." });
    await github("PATCH", `/issues/${open.number}`, { state: "closed" });
  }
}

if (require.main === module) {
  check()
    .then(async (results) => {
      for (const r of results) console.log(`${r.ok ? "✓" : "✗"} ${r.name}${r.ok ? "" : ": " + r.error}`);
      if (process.argv.includes("--aviso")) await notify(results);
      if (results.some((r) => !r.ok)) process.exitCode = 1;
    })
    .catch((e) => {
      console.error("✗ " + e.message);
      process.exitCode = 1;
    });
}
