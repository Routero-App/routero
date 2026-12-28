/*
  tests/e2e_native.mts — what only happens inside the store apps, in Chrome with a fake Capacitor.
  The page is served at the app's own address (https://localhost, as on Android) and our website at app.routerodispatch.com, both from
  app/out, so origins, frames and messages are the real ones. Supabase and Cloudflare Turnstile are fake: nothing leaves the computer.

    1) sign-in with CAPTCHA: Turnstile runs in our website's page inside a frame, never in the app itself; each request carries a new
       token; a page that isn't the app gets no token
    2) the two vibrations; "Share" sends the receipt as a PNG to the phone's share sheet
    3) Settings → Printer: choose the paired Bluetooth printer; the test page reaches it as the same dots as the preview's picture,
       and each answer of the printer shows its message (the printer is fake)
    4) closing and opening the app keeps the person signed in; signing out erases the session and the shared receipt, even offline

  NOT covered: the real iPhone (capacitor://localhost), the real Turnstile and a real printer.   Usage: node tests/e2e_native.mts
*/
import path from "node:path";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { FakeServer, HOST, KEY, newSession } from "./e2e_login.mts";
import { APP, INDEX_ROOT, indexPath } from "./helper_page.mts";
import { fileOf, typeOf } from "./helper_server.mts";

declare const LP: any; // page global of the app

const CAP = path.join(APP, "tests", "screenshots");
const SITEKEY = "1x00000000000000000000AA"; // Cloudflare's public test key
const APP_URL = "https://localhost/";
const WEB = "https://app.routerodispatch.com";

const FAKE_CAPACITOR = `
window.__fono = [];
if (location.origin === "https://localhost") window.Capacitor = {
  isNativePlatform: function () { return true; },
  getPlatform: function () { return "android"; },
  Plugins: {
    App: { getInfo: function () { return Promise.resolve({ id: "app.routero" }); }, addListener: function () {},
           getLaunchUrl: function () { return Promise.resolve(null); } },
    Haptics: { impact: function (o) { __fono.push(["impact", o.style]); return Promise.resolve(); },
               notification: function (o) { __fono.push(["notification", o.type]); return Promise.resolve(); } },
    Filesystem: { rmdir: function (o) { __fono.push(["rmdir", o.path]); return Promise.reject(new Error("Folder does not exist")); },
                  writeFile: function (o) { __fono.push(["writeFile", o]); return Promise.resolve({ uri: "file:///cache/" + o.path }); } },
    ReceiptPrinter: {
      list: function () { return window.__sinPermiso ? Promise.reject({ code: "PERMISSION" }) : Promise.resolve({ printers: [
        { name: "Car", address: "AA:AA:AA:AA:AA:AA", printer: false }, { name: "WSP-i350", address: "00:11:22:33:44:55", printer: true } ] }); },
      print: function (o) { __fono.push(["print", o]); return Promise.resolve(window.__respuesta); },
      openSettings: function () { __fono.push(["bluetooth"]); return Promise.resolve(); } },
    Share: { share: function (o) { __fono.push(["share", o]); return Promise.reject(new Error("Share canceled")); } },
  },
};`;

const FAKE_TURNSTILE = `window.turnstile = (function () {
  var n = 0, op;
  function give() { setTimeout(function () { op.callback("tok-app-" + (++n)); }, 20); }
  return {
    render: function (el, o) { op = o; el.textContent = o.sitekey + " " + o.language; give(); return "w1"; },
    reset: give, remove: function () {},
  };
})();`;

/** The policy the published page carries when CAPTCHA is on (herramientas/headers.js decides it on load, from the environment). */
function captchaPolicy(): string {
  const rules = JSON.parse(
    execFileSync("node", [path.join(APP, "herramientas", "headers.js"), "--json"], {
      encoding: "utf8",
      env: {
        ...process.env,
        ROUTERO_SUPABASE_URL: "https://" + HOST,
        ROUTERO_SUPABASE_KEY: KEY,
        ROUTERO_TURNSTILE_SITEKEY: SITEKEY,
      },
    })
  );
  return rules["/native/captcha"]["Content-Security-Policy"];
}

export async function main(): Promise<void> {
  indexPath();
  const policy = captchaPolicy();
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    const fake = new FakeServer(
      { "dueno@x.com": { clave: "clave-dueno", nombre: "Dora" } },
      {
        "dueno@x.com": [
          { empresa_id: "e-1", empresa: "Harbor Fresh", rol: "dueno", marca: { nombre: "Harbor Fresh" } },
        ],
      }
    );
    fake.captcha = true;
    const {
      ctx,
      pg,
      errores: errors,
    } = await newSession(
      nav,
      fake,
      FAKE_CAPACITOR +
        `window.ROUTERO = { url: 'https://${HOST}', publishableKey: '${KEY}', captchaSiteKey: '${SITEKEY}' };`
    );
    const turnstileFrom: string[] = [];
    await ctx.route(/^https:\/\/(localhost|app\.routerodispatch\.com)\//, (route, req) => {
      const u = new URL(req.url());
      const captcha = u.origin === WEB && u.pathname === "/native/captcha";
      const f = fileOf(INDEX_ROOT, captcha ? "/native/captcha.html" : u.pathname);
      if (!f) return route.fulfill({ status: 404 });
      return route.fulfill({
        body: fs.readFileSync(f),
        contentType: typeOf(f),
        headers: captcha ? { "content-security-policy": policy } : {},
      });
    });
    await ctx.route("https://challenges.cloudflare.com/**", (route, req) => {
      turnstileFrom.push(new URL(req.frame().url()).origin);
      return route.fulfill({ contentType: "text/javascript", body: FAKE_TURNSTILE });
    });

    // ---- 0) our page can't load: a clear message and a retry, in sign-in and in sign-up ----
    let webDown = true;
    await ctx.route(/^https:\/\/app\.routerodispatch\.com\/native\/captcha\?/, (route) =>
      webDown ? route.abort("internetdisconnected") : route.fallback()
    );
    await pg.goto(APP_URL);
    const retry = pg.locator("#lg-captcha-reintentar");
    await expect(retry).toBeVisible();
    await expect(pg.locator(".lg-captcha-caido")).toContainText("No cargó la comprobación");
    assert.equal(await pg.locator(".lg-captcha-marco").count(), 0, "the browser's error page is not shown");
    await pg.fill("#lg-correo", "dueno@x.com");
    await pg.fill("#lg-clave", "clave-dueno");
    await pg.click("#lg-entrar");
    await expect(pg.locator("#lg-error")).toContainText("No cargó la comprobación");
    await expect(pg.locator("#lg-entrar")).toBeEnabled();
    await pg.click("#lg-crear");
    await expect(pg.locator("#lg-crear-ok")).toBeVisible();
    await expect(retry).toBeVisible();
    webDown = false;
    await retry.click();
    await expect(pg.frameLocator(".lg-captcha-marco").locator("#captcha")).toHaveText(SITEKEY + " es");
    await expect(pg.locator(".lg-captcha-marco")).toBeVisible();
    assert.equal(await retry.count(), 0);
    console.log(
      "  ✓ the check can't load: message, the button is free again, and Try again loads it (sign-in and sign-up)"
    );
    turnstileFrom.length = 0;

    // ---- 1) sign-in ----
    await pg.goto(APP_URL);
    const frame = pg.frameLocator(".lg-captcha-marco");
    await expect(frame.locator("#captcha")).toHaveText(SITEKEY + " es");
    await pg.fill("#lg-correo", "dueno@x.com");
    await pg.fill("#lg-clave", "mala");
    await pg.click("#lg-entrar");
    await expect(pg.locator("#lg-error")).toHaveText("Correo o contraseña incorrectos.");
    await pg.fill("#lg-clave", "clave-dueno");
    await pg.click("#lg-entrar");
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    const tokens = fake.llamadas
      .filter((c) => c[1] === "/auth/v1/token")
      .map((c) => (c[2].gotrue_meta_security || {}).captcha_token as string);
    assert.deepEqual(tokens.slice(0, 2), ["tok-app-1", "tok-app-2"], "each attempt carries its own token");
    assert.deepEqual(turnstileFrom, [WEB], "Turnstile runs in our website's page, never in the app");
    assert.equal(await pg.locator(".lg-captcha-marco").count(), 0, "the frame leaves with the sign-in screen");
    console.log("  ✓ sign-in in the app: the CAPTCHA runs in our website's frame and each attempt carries a new token");

    // a website that frames the page gets nothing (the browser refuses to show it there)
    const other = await ctx.newPage();
    await ctx.route("https://otra.example/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<iframe src="${WEB}/native/captcha?app=android&lang=en"></iframe>`,
      })
    );
    await other.goto("https://otra.example/");
    await other.waitForLoadState("load");
    assert.equal(turnstileFrom.length, 1, "another site cannot frame the CAPTCHA page");
    await other.close();
    console.log("  ✓ another website cannot show the CAPTCHA page inside it");

    // ---- 2) phone features ----
    const sale = await pg.evaluate(() => {
      const pr = LP.datos.guardarProducto({
        nombre: "Sourdough loaf",
        categoria: "General",
        activo: true,
        variantes: [{ tamano: "Unit", sabor: "", unidades: 1, precio: 650, existencias: 50, minimo: 0, activo: true }],
      });
      const v = pr.variantes[0];
      return LP.datos.registrarVenta(
        {
          tipo: "venta",
          clienteId: "CL-0000",
          lineas: [{ productoId: pr.id, varianteId: v.id, descripcion: "Sourdough loaf", cajas: 1, precio: 650 }],
          entrega: { fecha: LP.util.hoy(), camionId: "" },
        },
        { metodo: "Efectivo", recibido: 650 }
      ).venta.id;
    });
    await pg.evaluate((id) => LP.impresion.vistaPrevia({ tipo: "venta", id }), sale);
    await pg.click("#vp-compartir");
    await pg.waitForFunction(() => (window as any).__fono.some((x: any) => x[0] === "share"));
    const calls = await pg.evaluate(() => (window as any).__fono);
    const written = calls.find((x: any) => x[0] === "writeFile")[1];
    const shared = calls.find((x: any) => x[0] === "share")[1];
    assert.equal(written.directory, "CACHE");
    assert.match(written.path, /^recibos\/[A-Za-z0-9_-]+\.png$/);
    assert.equal(
      calls[calls.findIndex((x: any) => x[0] === "writeFile") - 1][0],
      "rmdir",
      "the previous receipt goes first"
    );
    assert.deepEqual(shared.files, ["file:///cache/" + written.path]);
    const png = Buffer.from(written.data, "base64");
    assert.equal(png.subarray(1, 4).toString("latin1"), "PNG");
    assert.ok(png.readUInt32BE(16) === 576 && png.readUInt32BE(20) > 300, "80 mm receipt, with its full height");
    if (process.env.ROUTERO_GUARDAR_RECIBO) fs.writeFileSync(process.env.ROUTERO_GUARDAR_RECIBO, png);
    assert.equal(await pg.locator("#toasts .toast.peligro").count(), 0, "closing the share sheet is not an error");
    console.log("  ✓ Share: the receipt goes to the share sheet as a PNG; closing the sheet shows no error");
    await pg.evaluate(() => {
      LP.nativo.vibrar("toque");
      LP.nativo.vibrar("listo");
    });
    const vib = await pg.evaluate(() => (window as any).__fono.filter((x: any) => /impact|notif/.test(x[0])));
    assert.deepEqual(vib.slice(-2), [
      ["impact", "LIGHT"],
      ["notification", "SUCCESS"],
    ]);
    console.log("  ✓ vibration: a light one for a tap, the success one for something saved");

    // ---- 3) straight to the Bluetooth printer ----
    await pg.keyboard.press("Escape");
    await pg.evaluate(() => {
      (window as any).__sinPermiso = true;
      location.hash = "#/config/impresora";
    });
    const direct = pg.locator("#sec-impresora input[name=ci-metodo][value=directa]");
    await expect(pg.locator("#ci-directa")).toBeHidden();
    await direct.check();
    await expect(pg.locator("#ci-directa-aviso")).toContainText("permiso");
    await pg.evaluate(() => ((window as any).__sinPermiso = false));
    await pg.click('[data-a="bt-lista"]');
    await expect(pg.locator("#ci-directa-cual option")).toHaveText(["Elija una impresora…", "WSP-i350", "Car"]);
    await pg.click('#sec-impresora [data-a="prueba"]');
    await expect(pg.locator("#toasts")).toContainText("Primero elija su impresora");
    await pg.selectOption("#ci-directa-cual", { label: "WSP-i350" });
    await pg.locator("#sec-impresora").screenshot({ path: path.join(CAP, "impresora-directa.png") });
    await pg.click('#sec-impresora [data-a="prueba"]');
    await expect(pg.locator("#vp-info")).toContainText("Routero (Bluetooth)");
    const answers: [object, string][] = [
      [{ sent: true, before: 0x30, after: 0x30 }, "Impreso"],
      [{ sent: true, before: -1, after: -1 }, "no lo confirmó"],
      [{ sent: false, before: 0x31, after: -1 }, "no tiene papel"],
    ];
    for (const [answer, message] of answers) {
      await pg.evaluate((a) => ((window as any).__respuesta = a), answer);
      await pg.click("#vp-imprimir");
      await expect(pg.locator("#toasts")).toContainText(message);
    }
    const job = await pg.evaluate(() => (window as any).__fono.find((x: any) => x[0] === "print")[1]);
    assert.equal(job.address, "00:11:22:33:44:55");
    const bytes = Buffer.from(job.data, "base64");
    const rows = await pg.evaluate(async () => {
      const x = LP.impresion.preparar({ tipo: "prueba" });
      return (await LP.recibo.aLienzo(x.lineas, { puntos: 576, cols: x.cfg.impresion.columnas["3"] })).height;
    });
    const feeds = Math.ceil(rows / 24);
    let bands = 0;
    for (let i = 5; i < bytes.length - 3;) {
      if (bytes[i] === 0x0a) {
        i++;
        continue;
      }
      assert.deepEqual([...bytes.subarray(i, i + 5)], [0x1b, 0x2a, 33, 576 & 255, 576 >> 8]);
      i += 5 + 576 * 3;
      bands++;
    }
    assert.ok(bands > 10 && bands <= feeds, bands + " bands with ink of " + feeds);
    if (process.env.ROUTERO_GUARDAR_TRABAJO) fs.writeFileSync(process.env.ROUTERO_GUARDAR_TRABAJO, bytes);
    console.log(
      "  ✓ direct printing: permission, choosing the printer, the test page as dots, and the printer's answers"
    );

    // ---- 4) stay signed in ----
    const erased = (p: typeof pg) => p.evaluate(() => (window as any).__fono.some((x: any) => x[0] === "rmdir"));
    const kept = await pg.evaluate(() => Object.keys(localStorage));
    assert.deepEqual(kept, ["routero-auth"], "only the session is saved on the phone");
    await pg.close(); // closing the app loses sessionStorage, as closing a tab does
    const again = await ctx.newPage();
    again.on("pageerror", (e) => errors.push(e.message));
    await again.goto(APP_URL);
    await again.waitForSelector("#nav-lateral .nav-item");
    assert.equal(await again.locator("#lg-correo").count(), 0);
    assert.ok(await erased(again), "opening the app erases the shared receipt");
    console.log("  ✓ closing and opening the app: still signed in, and the shared receipt is erased");

    await ctx.route("https://" + HOST + "/auth/v1/logout**", (route) => route.abort());
    await again.evaluate(() => ((window as any).__fono = []));
    await again.evaluate(() => (document.querySelector("#btn-salir") as HTMLElement).click());
    await again.waitForSelector("#lg-correo");
    assert.ok(await erased(again));
    assert.deepEqual(await again.evaluate(() => Object.keys(localStorage)), [], "nothing stays on the phone");
    console.log("  ✓ signing out without the server's answer: the session leaves the phone");

    assert.deepEqual(fake.externas, []);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    await nav.close();
  }
  console.log("ALL GREEN");
}

if (import.meta.main) await main();
