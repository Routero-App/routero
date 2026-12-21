/* =====================================================================
   pruebas/prueba_nativo.js — App nativa (Capacitor): configuración, puente LP.nativo y archivos copiados (Node puro, sin SDKs)
   Uso: node pruebas/prueba_nativo.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var ROOT = path.join(__dirname, "..");
var leerIndex = require("./ayuda_pagina").leerIndex; // the page comes from Next: app/out/index.html
// The CSP names the Supabase project of ROUTERO_SUPABASE_URL (build-time environment, or app/.env). Without one, a fake project
// stands in so the "Supabase pinned to one host" checks still run (nothing is contacted).
if (!require(path.join(ROOT, "herramientas/config-entorno.js")).leerEntorno().url) {
  process.env.ROUTERO_SUPABASE_URL = "https://pruebas-routero-falso.supabase.co";
  process.env.ROUTERO_SUPABASE_KEY = "sb_publishable_pruebas_falsa_0000";
}
var ok = 0,
  bad = 0,
  queue = [];
function prueba(n, f) {
  queue.push([n, f]);
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "condición falsa");
}
function read(f) {
  return fs.readFileSync(path.join(ROOT, f), "utf8");
}

function cargarNativo(capacitor, info) {
  var saved = {},
    reloads = [],
    listeners = {};
  var ctx = {
    console: console,
    setTimeout: function (f) {
      f();
    },
    Promise: Promise,
    JSON: JSON,
    encodeURIComponent: encodeURIComponent,
    sessionStorage: {
      getItem: function (k) {
        return saved[k] || null;
      },
      setItem: function (k, v) {
        saved[k] = v;
      },
    },
    navigator: {},
    document: { documentElement: { classList: { add: function () {} } } },
    location: {
      origin: "https://localhost",
      pathname: "/",
      replace: function (u) {
        reloads.push(u);
      },
      reload: function () {
        reloads.push("reload");
      },
    },
  };
  if (capacitor) {
    ctx.Capacitor = capacitor(listeners, info);
  }
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  vm.runInContext(read("public/js/17-nativo.js"), ctx, { filename: "public/js/17-nativo.js" });
  return { LP: ctx.LP, recargas: reloads, listeners: listeners };
}
function capFalso(listeners, info) {
  return {
    isNativePlatform: function () {
      return true;
    },
    getPlatform: function () {
      return "android";
    },
    Plugins: {
      App: {
        getInfo: function () {
          return Promise.resolve({ id: "app.routero" });
        },
        addListener: function (ev, cb) {
          listeners[ev] = cb;
          return Promise.resolve({});
        },
        getLaunchUrl: function () {
          return Promise.resolve(info && info.lanzamiento ? { url: info.lanzamiento } : null);
        },
      },
    },
  };
}
var tick = function () {
  return new Promise(function (r) {
    setTimeout(r, 5);
  });
};

prueba("en la web LP.nativo no está activo y no cambia nada", function () {
  var n = cargarNativo(null);
  igual(n.LP.nativo.activo, false);
  igual(n.LP.nativo.urlVuelta("auth"), null);
});

prueba("destinoDeUrl: correo de Supabase (recuperación) y regreso de PassPRNT", function () {
  var f = cargarNativo(null).LP.nativo.destinoDeUrl;
  igual(f("app.routero://auth#access_token=abc&type=recovery", "app.routero"), {
    search: "",
    hash: "#access_token=abc&type=recovery",
  });
  // invitations are matched by the signed-in email: no deep link carries a code any more
  igual(f("app.routero://auth/?invitacion=ABC-123", "app.routero"), null, "sin código de invitación");
  igual(f("app.routero://invitacion/ABC-123", "app.routero"), null, "sin ruta de invitación");
  igual(f("app.routero://imprimir?lp_doc=venta~V1&lp_papel=3&passprnt_code=0", "app.routero"), {
    search: "?lp_doc=venta~V1&lp_papel=3&passprnt_code=0",
    hash: "",
  });
  igual(f("otra.app://auth#type=recovery", "app.routero"), null, "esquema ajeno");
  igual(f("app.routero://borrar-todo", "app.routero"), null, "ruta desconocida");
  igual(f("https://evil.example/auth#type=recovery", "app.routero"), null);
});

prueba(
  "en la app: aprende el esquema, abre desde appUrlOpen y no entra en ciclo con la dirección de arranque",
  async function () {
    var n = cargarNativo(capFalso, { lanzamiento: "app.routero://auth#access_token=a&type=recovery" });
    await tick();
    await tick();
    igual(n.LP.nativo.activo, true);
    igual(n.LP.nativo.esquema, "app.routero");
    igual(n.LP.nativo.urlVuelta("imprimir"), "app.routero://imprimir");
    cierto(n.recargas[0] === "https://localhost/#access_token=a&type=recovery", "navegó a " + n.recargas[0]);
    var before = n.recargas.length;
    n.listeners.appUrlOpen({ url: "app.routero://auth#access_token=a&type=recovery" }); // misma dirección otra vez
    igual(n.recargas.length, before, "no repite la misma dirección");
    n.listeners.appUrlOpen({ url: "app.routero://imprimir?lp_doc=pago~P1&passprnt_code=0" });
    cierto(n.recargas.indexOf("https://localhost/?lp_doc=pago~P1&passprnt_code=0") >= 0, "regreso de impresión");
  }
);

prueba("la web usa el puente solo con guarda (login, impresión, arranque, índice y service worker)", function () {
  cierto(/LP\.nativo && LP\.nativo\.urlVuelta\("auth"\)/.test(read("public/js/15-login.js")), "login");
  cierto(/LP\.nativo && LP\.nativo\.urlVuelta\("imprimir"\)/.test(read("public/js/12-impresion.js")), "impresión");
  cierto(/LP\.nativo && LP\.nativo\.activo\) return/.test(read("public/js/99-arranque.js")), "arranque sin SW");
  cierto(
    leerIndex().indexOf("js/17-nativo.js") > 0 &&
      leerIndex().indexOf("17-nativo.js") < leerIndex().indexOf("15-login.js"),
    "index carga 17-nativo antes del login"
  );
  cierto(/"js\/17-nativo\.js"/.test(read("public/sw.js")), "sw.js lo lista");
});

prueba("el URL de PassPRNT de regreso usa el esquema propio en la app", function () {
  var R = require(path.join(ROOT, "public/js/recibo.js"));
  var u = R.urlPassPRNT("<b>x</b>", { puntos: 576, back: "app.routero://imprimir?lp_doc=venta~V1" });
  cierto(u.indexOf("starpassprnt://v1/print/nopreview?") === 0, "esquema starpassprnt");
  cierto(u.indexOf("back=" + encodeURIComponent("app.routero://imprimir?lp_doc=venta~V1")) > 0, "back codificado");
});

prueba("app-nativa: identidad, capacitor.config, versiones fijas y sin secretos", function () {
  var p = require(path.join(ROOT, "app-nativa/scripts/verificar.js")).verificar({});
  igual(p, []);
});

prueba("app-nativa: esquema = appId también en el Info.plist/Manifest generados (si existen)", function () {
  var has = fs.existsSync(path.join(ROOT, "app-nativa/android")) || fs.existsSync(path.join(ROOT, "app-nativa/ios"));
  if (!has) {
    console.log("  (sin android/ ni ios/ generados: se omite)");
    return;
  }
  igual(require(path.join(ROOT, "app-nativa/scripts/verificar.js")).verificar({ nativo: true }), []);
});

prueba(
  "S-16: la app nativa lleva la CSP de la web como <meta> (sin frame-ancestors, antes de cualquier script) y sin datos-empresas",
  function () {
    var M = require(path.join(ROOT, "app-nativa/scripts/csp-meta.js")),
      C = require(path.join(ROOT, "herramientas/cabeceras.js"));
    var meta = M.cspMeta();
    cierto(!/frame-ancestors/.test(meta), "un <meta> no puede fijar frame-ancestors");
    igual(
      meta.split("; "),
      C.CABECERAS["Content-Security-Policy"].split("; ").filter(function (x) {
        return !/^frame-ancestors/.test(x);
      }),
      "igual a la web menos frame-ancestors"
    );
    cierto(
      /script-src 'self';/.test(meta) &&
        !/unsafe-eval/.test(meta) &&
        /connect-src 'self' https:\/\/[a-z0-9-]+\.supabase\.co wss:\/\/[a-z0-9-]+\.supabase\.co;/.test(meta) &&
        !/\*\.supabase/.test(meta),
      "Supabase fijado a un host"
    );
    var h = M.conCSP('<!DOCTYPE html><html><head>\n<meta charset="utf-8"><script src="a.js"></script></head></html>');
    cierto(
      h.indexOf("Content-Security-Policy") > 0 && h.indexOf("Content-Security-Policy") < h.indexOf("<script"),
      "la CSP va antes del primer script"
    );
    igual(M.conCSP(h), h, "idempotente");
    cierto(
      /<meta http-equiv="Content-Security-Policy" content="[^"]+">/.test(
        M.conCSP('<!doctype html><html lang="es"><meta charset="utf-8"><title>x</title>')
      ),
      "páginas sin <head> (legal/)"
    );
    var pw = read("app-nativa/scripts/preparar-web.js");
    cierto(
      /ROUTERO_PUBLICO: "1"/.test(pw) && /withCSP\(/.test(pw) && /datos-empresas/.test(pw),
      "preparar-web.js: build público, CSP en cada .html y sin datos-empresas"
    );
    cierto(
      /Content-Security-Policy/.test(read("app-nativa/scripts/verificar.js")),
      "verificar.js comprueba la CSP del www"
    );
  }
);

prueba("app-nativa/www copiado desde dist/sitio (si ya se armó)", function () {
  if (!fs.existsSync(path.join(ROOT, "app-nativa/www/index.html"))) {
    console.log("  (www/ no existe: corra npm run web en app-nativa; se omite)");
    return;
  }
  igual(require(path.join(ROOT, "app-nativa/scripts/verificar.js")).verificar({ www: true }), []);
});

(async function () {
  for (var i = 0; i < queue.length; i++) {
    try {
      await queue[i][1]();
      ok++;
      console.log("✓ " + queue[i][0]);
    } catch (e) {
      bad++;
      console.log("✗ " + queue[i][0] + " → " + e.message);
    }
  }
  console.log("\n" + ok + " ✓, " + bad + " ✗");
  process.exit(bad ? 1 : 0);
})();
