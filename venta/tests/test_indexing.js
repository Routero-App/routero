"use strict";
// What Google needs to index the built sales site: every sitemap URL is a real, indexable page that names itself as canonical,
// and nothing on the site sends the crawler to a missing page, a redirect or Cloudflare's /cdn-cgi/l/email-protection.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const root = path.join(__dirname, ".."); // venta/
const SITE = "https://routerodispatch.com"; // written out on purpose: the test must notice if config.json moves to http or www

const decode = (s) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");
/** Attributes of every <name …> in the markup, with lower-case names. */
const tags = (markup, name) =>
  [...markup.matchAll(new RegExp("<" + name + "\\s([^>]*)>", "gi"))].map((m) =>
    Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => [a[1].toLowerCase(), decode(a[2])]))
  );
const alternates = (links) =>
  links
    .filter((l) => l.hreflang)
    .map((l) => l.hreflang + " " + l.href)
    .sort()
    .join("\n");

/** Every problem found in a built site folder, one line each. */
function problems(dist) {
  const found = [];
  const read = (rel) => fs.readFileSync(path.join(dist, rel), "utf8");
  const isFile = (rel) => fs.existsSync(path.join(dist, rel)) && fs.statSync(path.join(dist, rel)).isFile();
  const htmlFiles = fs
    .readdirSync(dist, { recursive: true })
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => f.endsWith(".html"));

  const sitemap = new Map(
    [...read("sitemap.xml").matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => [
      decode(/<loc>([^<]*)<\/loc>/.exec(m[1])[1]),
      alternates(tags(m[1], "xhtml:link")),
    ])
  );
  if (!sitemap.size) found.push("sitemap.xml lists no URL");
  for (const url of sitemap.keys()) {
    if (!url.startsWith(SITE + "/") || !url.endsWith("/")) found.push("sitemap: not a final URL: " + url);
    else if (!isFile(url.slice(SITE.length + 1) + "index.html")) found.push("sitemap: no built page for " + url);
  }

  if (/^\s*Disallow:\s*\S/im.test(read("robots.txt"))) found.push("robots.txt blocks part of the site");
  if (/x-robots-tag/i.test(read("_headers"))) found.push("_headers sends X-Robots-Tag");

  for (const file of htmlFiles) {
    const html = read(file);
    const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(html);
    if (!body || !body[1].startsWith("<!--email_off-->") || !body[1].trimEnd().endsWith("<!--/email_off-->"))
      found.push(file + ": lost its email_off comments");
    if (html.includes("/cdn-cgi/l/email-protection")) found.push(file + ": links to /cdn-cgi/l/email-protection");

    for (const { href } of tags(html, "a")) {
      if (!href || /^(#|mailto:|tel:)/.test(href)) continue;
      const target = new URL(href, SITE + "/" + file.replace(/index\.html$/, ""));
      if (target.hostname.replace(/^www\./, "") !== new URL(SITE).hostname) continue;
      if (target.origin !== SITE) found.push(file + ": link redirects (http or www): " + href);
      else if (isFile(target.pathname.slice(1)) && !target.pathname.endsWith(".html")) continue;
      else if (!target.pathname.endsWith("/")) found.push(file + ": link redirects (not a final URL): " + href);
      else if (!isFile(target.pathname.slice(1) + "index.html")) found.push(file + ": link to a missing page: " + href);
    }

    if (file === "404.html") continue; // served with status 404 for any address: it has no URL of its own
    const url = SITE + "/" + file.replace(/index\.html$/, "");
    const noindex = tags(html, "meta").some((m) => /^(robots|googlebot)$/i.test(m.name) && /noindex/i.test(m.content));
    if (noindex && sitemap.has(url)) found.push(file + ": is in the sitemap with noindex");
    if (!noindex && !sitemap.has(url)) found.push(file + ": is indexable but not in the sitemap");
    const links = tags(html, "link");
    const canonicals = links.filter((l) => l.rel === "canonical").map((l) => l.href);
    if (canonicals.length !== 1 || canonicals[0] !== url)
      found.push(file + ": canonical is not its own URL: " + (canonicals.join(", ") || "none"));
    const own = alternates(links);
    if (!["en", "es", "x-default"].every((l) => own.split("\n").some((a) => a.startsWith(l + " "))))
      found.push(file + ": lacks an en/es/x-default hreflang tag");
    if (sitemap.has(url) && own !== sitemap.get(url)) found.push(file + ": hreflang tags do not match the sitemap");
  }
  return found;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "routero-indexing-"));
try {
  const dist = path.join(tmp, "dist");
  const env = { ...process.env };
  for (const k of ["APP_URL", "SITE_URL", "BUY_URL"]) delete env[k]; // check what config.json publishes
  cp.execFileSync(process.execPath, [path.join(root, "build.js"), "--salida", dist], { stdio: "pipe", env });
  assert.deepEqual(problems(dist), []);

  // Break a copy of the site in each way: a check that cannot fail protects nothing.
  const pricing = "pricing/index.html";
  const breakages = [
    ["no built page for", (d) => fs.rmSync(path.join(d, pricing))],
    ["with noindex", edit(pricing, "<head>", '<head><meta name="robots" content="noindex"/>')],
    [
      "canonical is not its own URL",
      edit(pricing, 'rel="canonical" href="' + SITE, 'rel="canonical" href="https://www.x.test'),
    ],
    [
      "hreflang tags do not match",
      edit("sitemap.xml", 'hreflang="es" href="' + SITE + '/es/pricing/"', 'hreflang="es" href="' + SITE + '/es/"'),
    ],
    ["lacks an en/es/x-default", edit(pricing, 'hrefLang="x-default"', 'hrefLang="fr"')],
    ["link to a missing page", edit(pricing, 'href="/faq/"', 'href="/nope/"')],
    ["link redirects (not a final URL)", edit(pricing, 'href="/faq/"', 'href="/faq"')],
    ["link redirects (http or www)", edit(pricing, 'href="/faq/"', 'href="https://www.routerodispatch.com/faq/"')],
    ["lost its email_off comments", edit(pricing, "<!--/email_off-->", "")],
    ["links to /cdn-cgi/", edit(pricing, 'href="/faq/"', 'href="/cdn-cgi/l/email-protection"')],
    ["robots.txt blocks", edit("robots.txt", "Allow: /", "Disallow: /pricing/")],
  ];
  function edit(file, from, to) {
    return (d) => {
      const f = path.join(d, file);
      const before = fs.readFileSync(f, "utf8");
      assert.ok(before.includes(from), file + " no longer contains " + from);
      fs.writeFileSync(f, before.replaceAll(from, to));
    };
  }
  for (const [expected, damage] of breakages) {
    const copy = path.join(tmp, "broken");
    fs.cpSync(dist, copy, { recursive: true });
    damage(copy);
    assert.ok(
      problems(copy).some((p) => p.includes(expected)),
      "not detected: " + expected
    );
    fs.rmSync(copy, { recursive: true });
  }
  console.log(
    "✓ Web: sitemap pages exist and are indexable, own canonical, hreflang as in the sitemap, final internal links, email_off kept"
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
