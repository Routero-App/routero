/* Logo de la empresa en Storage (Node puro): el logo ya no viaja como bytes en config.marca.logo.
   - 01-almacen: config.marca.logo solo es "storage:<empresa>/logo/<uuid>.<ext>" o ""; lo demás se descarta.
   - 08-fotos-storage: sube (config:empresa), descarga autenticada en memoria, nada para otra empresa o usuario.
   - recibo.js: toma la imagen de esa copia en memoria; un logo en bytes ya no se imprime.
   - asistente / personalizar / configuración / marca: usan la referencia (sin dataURL).
   Uso: node app/pruebas/prueba_logo.js */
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
        assert.equal(b, "routero-fotos", "el logo va al mismo bucket privado que las fotos");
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
  require("./ayuda_i18n").preparar(ctx);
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
  ["02-util.js", "07-fotos.js", "08-fotos-storage.js", "recibo.js"].forEach(function (f) {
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
  "La referencia del logo: solo storage:<empresa>/logo/<uuid>.<webp|jpeg|png>; nada de bytes, enlaces ni rutas de fotos",
  function () {
    var F = mundo().F;
    assert(F.esReferenciaLogo(REF));
    assert(F.esReferenciaLogo(REF.replace(".png", ".webp")));
    assert(F.esReferenciaLogo(REF.replace(".png", ".jpeg")));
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
      assert.equal(F.esReferenciaLogo(v), false, String(v));
    });
    // y la ruta del logo no sirve como foto del catálogo
    assert.equal(F.esReferencia(REF), false);
  }
);

prueba(
  "subirLogo: ruta <empresa>/logo/<uuid>.<ext>, referencia lista para la marca, copia en memoria, sin bytes en la referencia",
  async function () {
    var m = mundo();
    var ref = await m.F.subirLogo(pngBlob());
    assert(m.F.esReferenciaLogo(ref), ref);
    assert.equal(m.subidas.length, 1);
    assert(m.subidas[0].startsWith(COMPANY + "/logo/") && m.subidas[0].endsWith(".png"), m.subidas[0]);
    assert.equal(ref, "storage:" + m.subidas[0]);
    assert.equal(ref.includes("base64"), false);
    assert.equal(m.F.logoEnMemoria(ref), PNG);
    assert.equal(await m.F.cargarLogo(ref), PNG);
    assert.equal(m.descargas, 0, "la copia en memoria sirve sin volver a descargar");
    var other = await m.F.subirLogo(pngBlob());
    assert.notEqual(other, ref, "cada logo tiene su propia ruta (no se sobrescribe)");
  }
);

prueba("subirLogo exige config:empresa, un tipo de imagen permitido y ≤ 60 KB", async function () {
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
  "cargarLogo: descarga autenticada una sola vez, en memoria; otra empresa, otro usuario y los bytes viejos no pasan",
  async function () {
    var m = mundo();
    m.archivos.set(COMPANY + "/logo/" + LID + ".png", pngBlob());
    var a = m.F.cargarLogo(REF),
      b = m.F.cargarLogo(REF);
    assert.equal(await a, PNG);
    assert.equal(await b, PNG);
    assert.equal(m.descargas, 1, "dos pedidos a la vez comparten la descarga");
    assert.equal(await m.F.cargarLogo(REF), PNG);
    assert.equal(m.descargas, 1);
    assert.equal(m.F.logoEnMemoria(REF), PNG);
    // un logo en bytes o un enlace no se descarga ni se acepta
    assert.equal(await m.F.cargarLogo(PNG), "");
    assert.equal(await m.F.cargarLogo("https://x.test/l.png"), "");
    assert.equal(m.descargas, 1);
    // la referencia de otra empresa no se pide
    assert.equal(await m.F.cargarLogo(REF.replace(COMPANY, OTRA)), "");
    assert.equal(m.descargas, 1);
    // otra empresa en el dispositivo: la copia no se comparte
    m.sesion = { empresaId: OTRA, usuarioId: "u1" };
    assert.equal(m.F.logoEnMemoria(REF), "");
    m.sesion = { empresaId: COMPANY, usuarioId: "u2" };
    assert.equal(m.F.logoEnMemoria(REF), "", "otro usuario no ve la copia de u1");
    assert.equal(await m.F.cargarLogo(REF), PNG);
    assert.equal(m.descargas, 2);
    // sin sesión no hay nada
    m.ctx.LP.login.activo = false;
    assert.equal(m.F.logoEnMemoria(REF), "");
    assert.equal(await m.F.cargarLogo(REF), "");
  }
);

prueba(
  "Recibo: el logo sale de la copia en memoria; sin copia, con logoEnRecibo apagado o en bytes no se imprime",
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
    assert.equal(images({ logo: REF, logoEnRecibo: true }).length, 0, "aún no se descargó: no se inventa nada");
    m.archivos.set(COMPANY + "/logo/" + LID + ".png", pngBlob());
    await m.F.cargarLogo(REF);
    var l = images({ logo: REF, logoEnRecibo: true });
    assert.equal(l.length, 1);
    assert.equal(l[0].src, PNG);
    assert.equal(images({ logo: REF, logoEnRecibo: false }).length, 0);
    assert.equal(images({ logo: "", logoEnRecibo: true }).length, 0);
    assert.equal(images({ logo: PNG, logoEnRecibo: true }).length, 0, "un logo en bytes ya no se imprime");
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
  require("./ayuda_i18n").preparar(ctx);
  ctx.LP_SIN_ASISTENTE = true;
  ["public/js/02-util.js", "pruebas/datos-prueba/00-datos-semilla.js", "public/js/01-almacen.js"].forEach(function (f) {
    vm.runInContext(read(f), ctx, { filename: f });
  });
  return ctx.LP;
}
prueba(
  "Almacén: config.marca.logo solo conserva una referencia de Storage; bytes, enlaces y rutas ajenas se descartan",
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

prueba("Sin camino viejo: ninguna pantalla ni módulo acepta un logo en bytes ni conserva dataURL de logo", function () {
  var brand = read("public/js/05-marca.js");
  assert.equal(/data:image/.test(brand), false, "05-marca.js ya no mira data:image");
  assert.equal(/toDataURL|readAsDataURL|bytesDataURL/.test(brand), false, "05-marca.js no produce dataURL");
  var receipt = read("public/js/recibo.js");
  assert.equal(/mk\.logo\.indexOf|typeof mk\.logo/.test(receipt), false);
  assert(/logoEnMemoria\(mk\.logo\)/.test(receipt));
  ["public/js/14-asistente.js", "public/js/28-config.js"].forEach(function (f) {
    var s = read(f);
    assert(/subirLogoElegido\(/.test(s), f + " sube el logo y guarda la referencia");
    assert.equal(/reducirLogo\(/.test(s), false, f + " ya no guarda el resultado de reducirLogo");
    assert(/pintarLogo\(/.test(s), f + " pinta con LP.marca.pintarLogo (DOM)");
    assert.equal(/<img src="' \+\s*esc\((est\.)?logo\)/.test(s), false, f + " ya no arma el logo como HTML");
  });
  var pers = read("public/js/28-personalizar.js");
  assert(/esReferenciaLogo\(m\.logo\)/.test(pers), "personalizar solo cuenta como logo una referencia");
  var fs8 = read("public/js/08-fotos-storage.js");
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
