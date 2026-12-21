/* Company logo in Storage (pure Node): the logo no longer travels as bytes in config.marca.logo.
   - 01-store: config.marca.logo is only "storage:<company>/logo/<uuid>.<ext>" or ""; anything else is dropped.
   - 08-photo-storage: uploads (config:empresa), authenticated download into memory, nothing for another company or user.
   - receipt.js: takes the image from that in-memory copy; a logo in bytes is no longer printed.
   - wizard / customize / settings / brand: use the reference (no dataURL).
   Usage: node app/tests/test_logo.js */
"use strict";
var assert = require("node:assert/strict"),
  vm = require("node:vm"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
var ROOT = path.join(__dirname, "..");
var COMPANY = "e0000000-0000-4000-8000-000000000001",
  OTRA = "e0000000-0000-4000-8000-000000000002",
  LID = "c0000000-0000-4000-8000-000000000001";
var REF = "storage:" + COMPANY + "/logo/" + LID + ".png";
var PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
var PNG = "data:image/png;base64," + PNG_B64;
function read(f) {
  return fs.readFileSync(path.join(ROOT, f), "utf8");
}
function pngBlob(size) {
  var b = Buffer.from(PNG_B64, "base64");
  if (size) b = Buffer.concat([b, Buffer.alloc(size)]);
  return new Blob([b], { type: "image/png" });
}

function mundo(permissions) {
  var m = {
    sesion: { empresaId: COMPANY, usuarioId: "u1" },
    archivos: new Map(),
    subidas: [],
    descargas: 0,
    puede: permissions !== false,
  };
  var customer = {
    storage: {
      from: function (b) {
        assert.equal(b, "routero-fotos", "the logo goes to the same private bucket as the photos");
        return {
          upload: async function (route, blob, opts) {
            assert.equal(opts.upsert, false);
            m.subidas.push(route);
            m.archivos.set(route, blob);
            return { data: { path: route } };
          },
          download: async function (route) {
            m.descargas++;
            if (!m.archivos.has(route)) return { error: new Error("sin archivo") };
            return { data: m.archivos.get(route) };
          },
        };
      },
    },
  };
  var ctx = {
    console: console,
    Blob: Blob,
    URL: URL,
    atob: atob,
    crypto: crypto.webcrypto,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    Date: Date,
    Math: Math,
    JSON: JSON,
    document: {
      querySelectorAll: function () {
        return [];
      },
      addEventListener: function () {},
    },
    FileReader: class {
      readAsDataURL(blob) {
        blob.arrayBuffer().then((b) => {
          this.result = "data:" + blob.type + ";base64," + Buffer.from(b).toString("base64");
          this.onload();
        });
      }
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  ctx.LP = ctx.LP || {};
  Object.assign(ctx.LP, {
    util: { esc: String },
    login: {
      activo: true,
      sesion: function () {
        return m.sesion;
      },
      cliente: function () {
        return customer;
      },
    },
    syncEntidad: {
      activo: function () {
        return true;
      },
    },
    permisos: {
      puede: function (p) {
        return m.puede && p === "config:empresa";
      },
    },
  });
  ["02-util.js", "07-photos.js", "08-photo-storage.js", "receipt.js"].forEach(function (f) {
    vm.runInContext(read("public/js/" + f), ctx, { filename: f });
  });
  m.ctx = ctx;
  m.F = ctx.LP.fotosStorage;
  return m;
}

var queue = [],
  ok = 0,
  bad = 0;
function prueba(n, f) {
  queue.push([n, f]);
}

prueba(
  "The logo reference: only storage:<company>/logo/<uuid>.<webp|jpeg|png>; no bytes, links or photo paths",
  function () {
    var F = mundo().F;
    assert(F.isLogoReference(REF));
    assert(F.isLogoReference(REF.replace(".png", ".webp")));
    assert(F.isLogoReference(REF.replace(".png", ".jpeg")));
    [
      PNG,
      "https://x.test/logo.png",
      "",
      null,
      42,
      REF.replace("storage:", ""),
      REF.replace(".png", ".svg"),
      REF.replace("/logo/", "/../"),
      REF + "?token=x",
      REF.replace(LID, "nombre-libre"),
      "storage:" + COMPANY + "/productos/" + LID + "/" + LID + ".png",
    ].forEach(function (v) {
      assert.equal(F.isLogoReference(v), false, String(v));
    });
    // and the logo's path doesn't work as a catalog photo
    assert.equal(F.isReference(REF), false);
  }
);

prueba(
  "subirLogo: path <company>/logo/<uuid>.<ext>, reference ready for the brand, copy in memory, no bytes in the reference",
  async function () {
    var m = mundo();
    var ref = await m.F.subirLogo(pngBlob());
    assert(m.F.isLogoReference(ref), ref);
    assert.equal(m.subidas.length, 1);
    assert(m.subidas[0].startsWith(COMPANY + "/logo/") && m.subidas[0].endsWith(".png"), m.subidas[0]);
    assert.equal(ref, "storage:" + m.subidas[0]);
    assert.equal(ref.includes("base64"), false);
    assert.equal(m.F.logoEnMemoria(ref), PNG);
    assert.equal(await m.F.cargarLogo(ref), PNG);
    assert.equal(m.descargas, 0, "the in-memory copy works without downloading again");
    var other = await m.F.subirLogo(pngBlob());
    assert.notEqual(other, ref, "each logo has its own path (not overwritten)");
  }
);

prueba("subirLogo requires config:empresa, an allowed image type and ≤ 60 KB", async function () {
  var m = mundo(false);
  await assert.rejects(m.F.subirLogo(pngBlob()), function (e) {
    return e.code === "42501";
  });
  assert.equal(m.subidas.length, 0);
  m = mundo();
  await assert.rejects(m.F.subirLogo(pngBlob(61 * 1024)), function (e) {
    return e.code === "22023";
  });
  await assert.rejects(m.F.subirLogo(new Blob(["<svg/>"], { type: "image/svg+xml" })), function (e) {
    return e.code === "22023";
  });
  await assert.rejects(m.F.subirLogo(PNG), function (e) {
    return e.code === "22023";
  });
  assert.equal(m.subidas.length, 0);
});

prueba(
  "cargarLogo: authenticated download only once, in memory; another company, another user and old bytes do not pass",
  async function () {
    var m = mundo();
    m.archivos.set(COMPANY + "/logo/" + LID + ".png", pngBlob());
    var a = m.F.cargarLogo(REF),
      b = m.F.cargarLogo(REF);
    assert.equal(await a, PNG);
    assert.equal(await b, PNG);
    assert.equal(m.descargas, 1, "two requests at once share the download");
    assert.equal(await m.F.cargarLogo(REF), PNG);
    assert.equal(m.descargas, 1);
    assert.equal(m.F.logoEnMemoria(REF), PNG);
    // a logo in bytes or a link is neither downloaded nor accepted
    assert.equal(await m.F.cargarLogo(PNG), "");
    assert.equal(await m.F.cargarLogo("https://x.test/l.png"), "");
    assert.equal(m.descargas, 1);
    // another company's reference isn't requested
    assert.equal(await m.F.cargarLogo(REF.replace(COMPANY, OTRA)), "");
    assert.equal(m.descargas, 1);
    // another company on the device: the copy isn't shared
    m.sesion = { empresaId: OTRA, usuarioId: "u1" };
    assert.equal(m.F.logoEnMemoria(REF), "");
    m.sesion = { empresaId: COMPANY, usuarioId: "u2" };
    assert.equal(m.F.logoEnMemoria(REF), "", "another user does not see u1's copy");
    assert.equal(await m.F.cargarLogo(REF), PNG);
    assert.equal(m.descargas, 2);
    // without a session there's nothing
    m.ctx.LP.login.activo = false;
    assert.equal(m.F.logoEnMemoria(REF), "");
    assert.equal(await m.F.cargarLogo(REF), "");
  }
);

prueba(
  "Receipt: the logo comes from the in-memory copy; without a copy, with logoEnRecibo off or as bytes it is not printed",
  async function () {
    var m = mundo();
    var R = m.ctx.LP.recibo;
    var sale = {
      id: "v1",
      tipo: "venta",
      ticket: 1,
      fecha: "2026-12-05T10:00:00",
      cliente: { nombre: "Cafetería Aurora" },
      lineas: [{ descripcion: "A", cajas: 1, precio: 100, unidades: 1 }],
      subtotal: 100,
      total: 100,
      estado: "abierta",
    };
    function images(brand) {
      var cfg = {
        empresa: { nombre: "Empresa" },
        impresion: { papel: "3", columnas: { 3: 42 }, puntos: { 3: 576 } },
        marca: brand,
      };
      return R.lineasVenta(sale, { config: cfg, pagos: [], pagado: 0, saldo: 100, cols: 42 }).filter(function (l) {
        return l.tipo === "imagen" && l.etiqueta === "[logo]";
      });
    }
    assert.equal(images({ logo: REF, logoEnRecibo: true }).length, 0, "not downloaded yet: nothing is made up");
    m.archivos.set(COMPANY + "/logo/" + LID + ".png", pngBlob());
    await m.F.cargarLogo(REF);
    var l = images({ logo: REF, logoEnRecibo: true });
    assert.equal(l.length, 1);
    assert.equal(l[0].src, PNG);
    assert.equal(images({ logo: REF, logoEnRecibo: false }).length, 0);
    assert.equal(images({ logo: "", logoEnRecibo: true }).length, 0);
    assert.equal(images({ logo: PNG, logoEnRecibo: true }).length, 0, "a logo as bytes is no longer printed");
    assert.equal(images({ logo: REF.replace(COMPANY, OTRA), logoEnRecibo: true }).length, 0);
  }
);

function store() {
  var ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    Date: Date,
    Math: Math,
    JSON: JSON,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  ctx.LP_SIN_ASISTENTE = true;
  ["public/js/02-util.js", "tests/test-data/00-seed-data.js", "public/js/01-store.js"].forEach(function (f) {
    vm.runInContext(read(f), ctx, { filename: f });
  });
  return ctx.LP;
}
prueba(
  "Store: config.marca.logo only keeps a Storage reference; bytes, links and foreign paths are dropped",
  async function () {
    var cases = [
      [REF, REF, true],
      [PNG, "", false],
      ["https://x.test/logo.png", "", false],
      [REF.replace(".png", ".svg"), "", false],
      ["storage:" + COMPANY + "/productos/" + LID + "/" + LID + ".png", "", false],
      [42, "", false],
      [{ a: 1 }, "", false],
      ["", "", false],
    ];
    for (var i = 0; i < cases.length; i++) {
      var LP = store();
      await LP.datos.iniciar();
      var c = JSON.parse(JSON.stringify(LP.datos.config()));
      c.marca.logo = cases[i][0];
      c.marca.logoEnRecibo = true;
      LP.datos.importarTodo({ datos: { config: c, clientes: [], productos: [], ventas: [] } }, "reemplazar");
      var m = LP.datos.config().marca;
      assert.equal(m.logo, cases[i][1], "caso " + i);
      assert.equal(m.logoEnRecibo, cases[i][2], "caso " + i + " logoEnRecibo");
    }
  }
);

prueba("No old path: no screen or module accepts a logo as bytes or keeps a logo dataURL", function () {
  var brand = read("public/js/05-brand.js");
  assert.equal(/data:image/.test(brand), false, "05-brand.js ya no mira data:image");
  assert.equal(/toDataURL|readAsDataURL|bytesDataURL/.test(brand), false, "05-brand.js no produce dataURL");
  var receipt = read("public/js/receipt.js");
  assert.equal(/mk\.logo\.indexOf|typeof mk\.logo/.test(receipt), false);
  assert(/logoEnMemoria\(mk\.logo\)/.test(receipt));
  ["public/js/14-wizard.js", "public/js/28-config.js"].forEach(function (f) {
    var s = read(f);
    assert(/uploadChosenLogo\(/.test(s), f + " sube el logo y guarda la referencia");
    assert.equal(/reducirLogo\(/.test(s), false, f + " ya no guarda el resultado de reducirLogo");
    assert(/pintarLogo\(/.test(s), f + " pinta con LP.marca.pintarLogo (DOM)");
    assert.equal(/<img src="' \+\s*esc\((est\.)?logo\)/.test(s), false, f + " ya no arma el logo como HTML");
  });
  var pers = read("public/js/28-customize.js");
  assert(/isLogoReference\(m\.logo\)/.test(pers), "personalizar solo cuenta como logo una referencia");
  var fs8 = read("public/js/08-photo-storage.js");
  assert.equal(/data:image\/(png|jpeg);base64,\//.test(fs8), false);
});

(async function () {
  for (var i = 0; i < queue.length; i++) {
    try {
      await queue[i][1]();
      ok++;
      console.log("✓ " + queue[i][0]);
    } catch (e) {
      bad++;
      console.log("✗ " + queue[i][0] + "\n    → " + (e && e.stack ? e.stack : e));
    }
  }
  console.log("\n" + ok + " ✓   " + bad + " ✗");
  process.exit(bad ? 1 : 0);
})();
