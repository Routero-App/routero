"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  cp = require("node:child_process");
const { validate: validate, readCollections: readCollections } = require("../src/site/collections.ts");
const root = path.join(__dirname, ".."); // venta/
const app = path.join(root, "..", "app"); // legal documents and icons shared with the web app
const origin = path.join(root, "content");
const copy = (x) => JSON.parse(JSON.stringify(x));
const feature = JSON.parse(fs.readFileSync(path.join(origin, "features", "pos.json"), "utf8"));
assert.equal(validate(feature, "features").slug, "pos");
for (const alter of [
  (r) => {
    delete r.title.es;
  },
  (r) => {
    r.slug = "../private";
  },
  (r) => {
    r.group = "private";
  },
  (r) => {
    r.status = "public";
  },
  (r) => {
    r.email = "private@example.test";
  },
  (r) => {
    r.publishAt = "invalid";
  },
  (r) => {
    r.publishAt = "2026-02-31T00:00:00Z";
  },
]) {
  const r = copy(feature);
  alter(r);
  assert.throws(() => validate(r, "features"));
}
const solution = JSON.parse(fs.readFileSync(path.join(origin, "solutions", "food-and-beverage.json"), "utf8"));
assert.equal(validate(solution, "solutions").slip.length, 2);
for (const alter of [(r) => delete r.slip, (r) => delete r.slip[0].right.es]) {
  const r = copy(solution);
  alter(r);
  assert.throws(() => validate(r, "solutions"));
}
const demo = JSON.parse(fs.readFileSync(path.join(origin, "demos", "pos.json"), "utf8"));
const noAlt = copy(demo);
delete noAlt.alt.es;
assert.throws(() => validate(noAlt, "demos"));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "routero-public-content-"));
try {
  const site = path.join(tmp, "venta");
  fs.cpSync(root, site, {
    recursive: true,
    filter: (source) =>
      !["dist", "capturas-revision", "pruebas", "node_modules", ".next", "out"].includes(path.basename(source)),
  });
  fs.cpSync(path.join(app, "legal"), path.join(tmp, "app", "legal"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "app", "public", "iconos"), { recursive: true });
  fs.symlinkSync(
    path.join(root, "node_modules"),
    path.join(site, "node_modules"),
    process.platform === "win32" ? "junction" : "dir"
  ); // Next.js, shared with the real venta/
  for (const f of ["routero-small.svg", "icono-180.png"])
    fs.copyFileSync(path.join(app, "public", "iconos", f), path.join(tmp, "app", "public", "iconos", f));
  const dir = path.join(site, "content"),
    announcements = path.join(dir, "announcements");
  const now = new Date("2026-11-25T12:00:00Z");
  const save = (slug, data) =>
    fs.writeFileSync(
      path.join(announcements, slug + ".json"),
      JSON.stringify(Object.assign(copy(feature), { slug, group: undefined }, data))
    );
  save("future", {
    publishAt: "2099-01-01T00:00:00Z",
    summary: { en: "FUTURE_PRIVATE_MARKER", es: "FUTURE_PRIVATE_MARKER" },
  });
  save("expired", {
    expiresAt: "2020-01-01T00:00:00Z",
    summary: { en: "EXPIRED_PRIVATE_MARKER", es: "EXPIRED_PRIVATE_MARKER" },
  });
  save("archived", { status: "archived", summary: { en: "ARCHIVED_PRIVATE_MARKER", es: "ARCHIVED_PRIVATE_MARKER" } });
  save("draft", { status: "draft", summary: { en: "DRAFT_PRIVATE_MARKER", es: "DRAFT_PRIVATE_MARKER" } });
  save("live", { summary: { en: "LIVE_PUBLIC_MARKER", es: "LIVE_PUBLIC_MARKER" } });
  assert.deepEqual(
    readCollections(dir, now).announcements.map((r) => r.slug),
    ["live"]
  );
  const out = path.join(tmp, "public");
  const build = () =>
    cp.execFileSync(process.execPath, [path.join(site, "build.js"), "--salida", out], { stdio: "pipe" });
  build();
  const read = (p) => fs.readFileSync(path.join(out, p), "utf8");
  assert.ok(read("resources/index.html").includes("LIVE_PUBLIC_MARKER"));
  for (const marker of [
    "FUTURE_PRIVATE_MARKER",
    "EXPIRED_PRIVATE_MARKER",
    "ARCHIVED_PRIVATE_MARKER",
    "DRAFT_PRIVATE_MARKER",
  ])
    assert.ok(!read("resources/index.html").includes(marker), marker);
  assert.ok(!fs.existsSync(path.join(out, "content")), "raw records must not be public");
  assert.ok(!read("sitemap.xml").includes("editorial-example"));
  const forms = read("contact/index.html") + read("demo/index.html");
  assert.equal((forms.match(/<form /g) || []).length, 3);
  assert.equal((forms.match(/name="terms_read"/g) || []).length, 3);
  assert.equal((forms.match(/name="privacy_permission"/g) || []).length, 3);
  assert.ok(!/checked|<script|type="(?:password|file|tel)"/.test(forms));
  assert.ok(read("_headers").includes("form-action mailto:"));
  assert.ok(read("_headers").includes("connect-src 'none'"));
  const pos = path.join(dir, "features", "pos.json");
  const edited = JSON.parse(fs.readFileSync(pos, "utf8"));
  edited.title.en = "RECORD_EDIT_MARKER";
  edited.title.es = "REGISTRO_EDITADO";
  edited.summary.en = '<img src=x onerror="alert(1)">';
  fs.writeFileSync(pos, JSON.stringify(edited));
  build();
  for (const p of ["index.html", "product/index.html"]) {
    assert.ok(read(p).includes("RECORD_EDIT_MARKER"));
    assert.ok(read(p).includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"), "record text must be escaped");
  }
  assert.ok(read("es/product/index.html").includes("REGISTRO_EDITADO"));
  const demoPath = path.join(dir, "demos", "pos.json");
  const changedDemo = JSON.parse(fs.readFileSync(demoPath, "utf8"));
  changedDemo.alt.en = "REUSABLE_DEMO_ALT";
  changedDemo.title.en = "REUSABLE_DEMO_CAPTION";
  fs.writeFileSync(demoPath, JSON.stringify(changedDemo));
  build();
  for (const p of ["index.html", "demo/index.html"]) {
    assert.ok(read(p).includes("REUSABLE_DEMO_ALT"), p);
    assert.ok(read(p).includes("REUSABLE_DEMO_CAPTION"), p);
  }
  changedDemo.status = "draft";
  fs.writeFileSync(demoPath, JSON.stringify(changedDemo));
  build();
  for (const p of ["index.html", "demo/index.html"])
    assert.ok(!read(p).includes("REUSABLE_DEMO_ALT"), "unpublished screenshot: " + p);
  const guide = path.join(dir, "guides", "before-your-route.json");
  const g = JSON.parse(fs.readFileSync(guide, "utf8"));
  g.status = "draft";
  fs.writeFileSync(guide, JSON.stringify(g));
  build();
  assert.ok(!read("get-started/index.html").includes("/resources/before-your-route/"));
  assert.ok(!fs.existsSync(path.join(out, "resources", "before-your-route")));
  console.log(
    "✓ Web: bilingual records, edits reused without templates, private drafts/future/expired, escaped HTML and forms by email only"
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
