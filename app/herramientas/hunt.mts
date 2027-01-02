/*
  app/herramientas/hunt.mts — Walks the real app and the sales site in Chrome at phone size and reports only what a person would trip over:
  buttons, links and fields that something else covers, text that is cut off, pages wider than the screen, and console errors.
  The app is signed in to the tests' simulated Supabase with the demo data. Nothing reaches a real server.

  Usage (from the repository root):
      node app/herramientas/hunt.mts [app|site] [--size phone,small,ipad] [--role dueno,despacho,vendedor,chofer] [--lang en|es]

  The site is read from venta/dist (`node venta/build.js` first). The app's screens are found by following its own links, one of each kind.
  Exits 1 if it finds something. It looks at screens at rest: it opens no dialogs and submits no forms (the tests do).
*/
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { indexPath } from "../tests/helper_page.mts";
import { staticServer } from "../tests/helper_server.mts";
import * as L from "../tests/e2e_login.mts";

declare const LP: any; // page global of the app

const SIZES: Record<string, { width: number; height: number }> = {
  phone: { width: 390, height: 844 },
  small: { width: 360, height: 740 },
  ipad: { width: 1194, height: 834 },
};
const option = (name: string, or: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : or;
};
const ONLY = ["app", "site"].find((w) => process.argv[2] === w),
  NAMES = option("--size", "phone").split(","),
  ROLES = option("--role", "dueno").split(","),
  LANGUAGE = option("--lang", "en"),
  SITE = path.resolve(import.meta.dirname, "..", "..", "venta", "dist");
const KNOWN_ROLES = ["dueno", "despacho", "vendedor", "chofer"],
  wrong = ROLES.filter((r) => !KNOWN_ROLES.includes(r));
if (wrong.length) throw new Error(`--role: unknown ${wrong.join(", ")} (expected ${KNOWN_ROLES.join(", ")})`);
if (process.argv[2] && !ONLY && !process.argv[2].startsWith("--"))
  throw new Error(`unknown "${process.argv[2]}" (expected app, site or nothing for both)`);
const unknown = NAMES.filter((n) => !SIZES[n]);
if (unknown.length)
  throw new Error(`--size: unknown ${unknown.join(", ")} (expected ${Object.keys(SIZES).join(", ")})`);
if (ONLY !== "app" && !fs.existsSync(path.join(SITE, "index.html")))
  throw new Error("venta/dist is missing: node venta/build.js");

const START = ["inicio", "pos", "ventas", "clientes", "catalogo", "inventario", "entregas", "entregas/chofer"]
  .concat("pagos", "reportes", "config")
  .map((r) => "#/" + r);

let seen = 0;
const faults: string[] = [];

/** Runs in the page. Scrolls to each control, like a finger would, and asks the browser what is really on top of it. */
function inspect(): { controls: number; faults: string[] } {
  const found: string[] = [];
  const say = (e: Element) => {
    const label = (e as HTMLElement).innerText || e.getAttribute("aria-label") || e.getAttribute("placeholder") || "";
    return `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""} "${label.trim().replace(/\s+/g, " ").slice(0, 50)}"`;
  };
  const wide = document.documentElement.scrollWidth - innerWidth;
  if (wide > 1) found.push(`the page is ${wide}px wider than the screen`);

  const root = [...document.querySelectorAll(".modal-capa:not(.cerrando)")].pop() ?? document.body; // what is under a dialog is not in use
  const controls = [
    ...root.querySelectorAll<HTMLElement>(
      "button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button]"
    ),
  ].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.offsetWidth > 1);
  for (const e of controls) {
    e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const box = [...e.getClientRects()].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!box || box.bottom <= 0 || box.right <= 0) continue; // parked off screen until it gets the focus ("Skip to main content")
    const labels = [...((e as HTMLInputElement).labels ?? [])];
    const above = [0.5, 0.2, 0.8].map((x) => {
      const top = document.elementFromPoint(box.left + box.width * x, box.top + box.height / 2);
      return top && (e.contains(top) || labels.some((l) => l.contains(top))) ? null : (top ?? document.body);
    });
    const covers = above.filter((x) => x !== null);
    if (covers.length)
      found.push(`${covers.length === 3 ? "covered" : "partly covered"}: ${say(e)} by ${say(covers[0])}`);
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement!;
    if (!n.nodeValue!.trim() || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const text = range.getBoundingClientRect();
    if (!text.width) continue;
    for (let a: Element | null = parent; a && a !== document.body; a = a.parentElement) {
      const style = getComputedStyle(a),
        box = a.getBoundingClientRect();
      if (box.width <= 2 || box.height <= 2) break; // text only for screen readers
      if (/auto|scroll/.test(style.overflowX + style.overflowY)) break; // the rest is reached by scrolling
      if (!/hidden|clip/.test(style.overflowX + style.overflowY)) continue;
      const cut = Math.max(text.right - box.right, box.left - text.left, text.bottom - box.bottom, box.top - text.top);
      if (cut > 4)
        found.push(`cut ${Math.round(cut)}px: ${say(parent)}${style.textOverflow === "ellipsis" ? " (…)" : ""}`);
      break;
    }
  }
  scrollTo(0, 0);
  return { controls: controls.length, faults: [...new Set(found)] };
}

async function hunt(pg: Page, where: string): Promise<void> {
  const r = await pg.evaluate(inspect);
  seen += r.controls;
  for (const f of r.faults) faults.push(`${where}  ${f}`);
}

const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });

async function walkApp(size: string, role: string): Promise<number> {
  const company = { empresa_id: "e-1", empresa: "Sample Co", marca: { nombre: "Sample Co" }, rol: role };
  const fake = new L.FakeServer({ "u@x.com": { clave: "clave1234", nombre: "Matias" } }, { "u@x.com": [company] });
  const { ctx, pg, errores } = await L.newSession(
    nav,
    fake,
    `window.LP_IDIOMA_INICIAL = "${LANGUAGE}"; window.LP_SEMILLA_EJEMPLO = 4242;`
  );
  await pg.setViewportSize(SIZES[size]);
  await L.signIn(pg, "file://" + indexPath(), "u@x.com", "clave1234");
  await pg.waitForSelector("body.listo");
  await pg.evaluate(() => LP.datos.cargarDemo());
  const kind = (r: string) => r.replace(/\?.*/, "").replace(/\/[^/]*\d[^/]*/g, "/:id");
  const queue = [...START];
  const known = new Set(queue.map(kind)),
    visited = new Set<string>(),
    reported = new Set<string>();
  for (const route of queue) {
    await pg.evaluate((r) => {
      LP.ui.closeModals();
      location.hash = r;
    }, route);
    await pg.waitForTimeout(450); // the screen change is animated
    const at = kind(await pg.evaluate(() => location.hash));
    await pg.evaluate(() => document.getElementById("toasts")!.replaceChildren()); // notices leave on their own
    if (visited.has(at)) continue; // a role without permission is sent elsewhere
    visited.add(at);
    await hunt(pg, `${size} ${role} ${at}`);
    const links = await pg.evaluate(() =>
      [...document.querySelectorAll('#contenido a[href^="#/"]')].map((a) => a.getAttribute("href")!)
    );
    const dead = await pg.evaluate((all) => all.filter((l) => !LP.ui.opens(l)), links);
    for (const l of new Set(dead.map(kind)))
      if (!reported.has(l)) {
        reported.add(l); // a menu repeats the same link on every screen
        faults.push(`${size} ${role} ${at}  links to ${l}, which this role can't open`);
      }
    for (const l of links)
      if (!known.has(kind(l))) {
        known.add(kind(l));
        queue.push(l);
      }
  }
  for (const e of [...errores, ...fake.externas.map(String)]) faults.push(`${size} app  ${e}`);
  await ctx.close();
  return visited.size;
}

async function walkSite(size: string): Promise<number> {
  const server = await staticServer(SITE);
  const pg = await nav.newPage({ viewport: SIZES[size] });
  const pages = fs
    .readdirSync(SITE, { recursive: true, encoding: "utf8" })
    .filter((f) => path.basename(f) === "index.html" && f.startsWith("es" + path.sep) === (LANGUAGE === "es"));
  let at = "";
  pg.on("pageerror", (e) => faults.push(`${size} ${at}  ${e.message}`));
  pg.on("console", (m) => m.type() === "error" && faults.push(`${size} ${at}  ${m.text()}`));
  for (const page of pages) {
    at = "/" + page.replace("index.html", "");
    await pg.goto(server.url + at.slice(1));
    await hunt(pg, `${size} ${at}`);
  }
  await pg.close();
  await server.cerrar();
  return pages.length;
}

const jobs: Promise<number>[] = [];
for (const size of NAMES) {
  if (ONLY !== "site") ROLES.forEach((role) => jobs.push(walkApp(size, role)));
  if (ONLY !== "app") jobs.push(walkSite(size));
}
try {
  const screens = (await Promise.all(jobs)).reduce((a, b) => a + b, 0);
  faults.forEach((f) => console.log(f));
  console.log(`${screens} screens, ${seen} controls, ${faults.length} faults`);
} finally {
  await nav.close();
}
process.exit(faults.length ? 1 : 0);
