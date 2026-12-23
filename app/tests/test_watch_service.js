/* The outage alert (herramientas/watch-service.js) against a fake Routero and a fake GitHub on this machine: what it asks, when it
   opens the issue, that it opens only one, and that it closes it when everything answers again. */
"use strict";
const assert = require("node:assert/strict"),
  http = require("node:http"),
  path = require("node:path"),
  { spawn } = require("node:child_process");
const SCRIPT = path.join(__dirname, "..", "..", "herramientas", "watch-service.js");

let down = new Set(),
  issues = [],
  asked = [];
const server = http.createServer((q, r) => {
  let body = "";
  q.on("data", (d) => (body += d));
  q.on("end", () => {
    const url = q.url.split("?")[0],
      send = (code, x) => r.writeHead(code).end(typeof x === "string" ? x : JSON.stringify(x));
    asked.push(q.method + " " + url);
    if (url.startsWith("/repos/")) {
      if (q.headers.authorization !== "Bearer t") return send(401, {});
      if (q.method === "GET")
        return send(
          200,
          issues.filter((i) => i.state === "open")
        );
      if (q.method === "PATCH") return send(200, Object.assign(issues[issues.length - 1], JSON.parse(body)));
      if (url.endsWith("/comments")) return send(201, {});
      issues.push({ number: issues.length + 1, state: "open", ...JSON.parse(body) });
      return send(201, issues[issues.length - 1]);
    }
    if ([...down].some((d) => url.includes(d))) return send(503, "down");
    if (url === "/app/") return send(200, '<script src="js/app.abc123.js"></script>');
    if (url === "/app/js/app.abc123.js") return send(200, 'x="sb_publishable_test_0000"');
    if (url === "/site/") return send(200, "Routero");
    if (url === "/auth/v1/health" || url === "/rest/v1/rpc/routero_politica_borrado")
      return send(q.headers.apikey === "sb_publishable_test_0000" ? 200 : 401, {});
    send(404, "");
  });
});
function run() {
  const base = `http://127.0.0.1:${server.address().port}`;
  asked = [];
  return new Promise((ok) => {
    const p = spawn(process.execPath, [SCRIPT, "--aviso"], {
      env: {
        PATH: process.env.PATH,
        WATCH_APP: base + "/app",
        WATCH_SITE: base + "/site",
        WATCH_API: base,
        WATCH_PAUSE_MS: "5",
        GITHUB_API_URL: base,
        GITHUB_REPOSITORY: "a/b",
        GITHUB_TOKEN: "t",
      },
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => ok({ code, out }));
  });
}
(async () => {
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  let r = await run();
  assert.equal(r.code, 0, r.out);
  assert.equal((r.out.match(/✓/g) || []).length, 4, "app, site, sign-in and database are asked");
  assert.equal(issues.length, 0, "no alert when everything answers");
  console.log("✓ everything answers: four checks, no alert");

  for (const [part, name] of [
    ["/app/", "App page"],
    ["/site/", "Sales website"],
    ["/auth/", "Sign-in service"],
    ["/rest/", "Database"],
  ]) {
    down = new Set([part]);
    issues = [];
    r = await run();
    assert.equal(r.code, 1, name + " down must fail the run");
    assert.equal(issues.length, 1, name + " down must open an issue");
    assert.match(issues[0].body, new RegExp("Not answering\\*\\*: " + name));
    assert.ok(asked.filter((a) => a.includes(part)).length >= 3, "it only counts after three failures");
  }
  console.log("✓ each part down on its own opens an alert that names it");

  await run();
  assert.equal(issues.length, 1, "the same outage doesn't open a second issue");
  down = new Set();
  r = await run();
  assert.equal(r.code, 0);
  assert.equal(issues[0].state, "closed", "the alert closes when everything answers");
  console.log("✓ one alert per outage, closed when it ends");
  server.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
