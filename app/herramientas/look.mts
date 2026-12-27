/*
  app/herramientas/look.mts — Pictures of the app's screens: the real app in Chrome, signed in to the tests' simulated Supabase with the demo
  data. A tool, not a test. Nothing reaches a real server.

  Usage (from the repository root):
      node app/herramientas/look.mts --go '#/pos,#/ventas' [--size ipad,phone,small,desktop] [--role dueno|despacho|vendedor|chofer]
           [--lang en|es] [--do 'JavaScript'] [--out folder]

  --do runs in the page after each screen opens and prints what it returns. Exits 1 on console errors or requests to other servers.
*/
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { indexPath } from "../tests/helper_page.mts";
import * as L from "../tests/e2e_login.mts";

declare const LP: any; // page global of the app

const SIZES: Record<string, { width: number; height: number }> = {
  ipad: { width: 1194, height: 834 },
  phone: { width: 390, height: 844 },
  small: { width: 360, height: 740 },
  desktop: { width: 1280, height: 800 },
};
const option = (name: string, or: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : or;
};
const ROUTES = option("--go", "#/inicio").split(","),
  NAMES = option("--size", "ipad").split(","),
  ROLE = option("--role", "dueno"),
  LANGUAGE = option("--lang", "en"),
  ACTION = option("--do", ""),
  OUT = option("--out", path.join(os.tmpdir(), "routero-look"));
const unknown = NAMES.filter((n) => !SIZES[n]);
if (unknown.length)
  throw new Error(`--size: unknown ${unknown.join(", ")} (expected ${Object.keys(SIZES).join(", ")})`);

fs.mkdirSync(OUT, { recursive: true });
const url = "file://" + indexPath();
const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let failed = false;

async function look(size: string): Promise<void> {
  const company = { empresa_id: "e-1", empresa: "Sample Co", marca: { nombre: "Sample Co" }, rol: ROLE };
  const fake = new L.FakeServer({ "u@x.com": { clave: "clave1234", nombre: "Dora Owner" } }, { "u@x.com": [company] });
  const { ctx, pg, errores } = await L.newSession(
    nav,
    fake,
    `window.LP_IDIOMA_INICIAL = "${LANGUAGE}"; window.LP_SEMILLA_EJEMPLO = 4242;`
  );
  await pg.setViewportSize(SIZES[size]);
  await L.signIn(pg, url, "u@x.com", "clave1234");
  await pg.waitForSelector("body.listo");
  await pg.evaluate(() => LP.datos.cargarDemo());
  for (const route of ROUTES) {
    await pg.evaluate((r) => {
      location.hash = r;
    }, route);
    await pg.waitForTimeout(600); // the screen change is animated
    if (ACTION) {
      const answer = await pg.evaluate(ACTION);
      if (answer !== undefined) console.log(`${size} ${route} -> ${JSON.stringify(answer)}`);
      await pg.waitForTimeout(500);
    }
    const file = path.join(OUT, `${route.replace(/\W+/g, "_")}-${size}-${LANGUAGE}-${ROLE}.png`);
    await pg.screenshot({ path: file });
    const [at, extra] = await pg.evaluate(() => [
      location.hash,
      document.documentElement.scrollWidth - window.innerWidth,
    ]);
    console.log(`${file} at ${at}${Number(extra) > 0 ? ` OVERFLOWS ${extra}px` : ""}`);
  }
  if (errores.length || fake.externas.length) {
    failed = true;
    console.log(`✗ ${size}: errors ${JSON.stringify(errores)} · outside requests ${JSON.stringify(fake.externas)}`);
  }
  await ctx.close();
}

try {
  await Promise.all(NAMES.map(look));
} finally {
  await nav.close();
}
process.exit(failed ? 1 : 0);
