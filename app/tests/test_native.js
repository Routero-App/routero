/* =====================================================================
   tests/test_native.js — Native app (Capacitor): configuration, the LP.nativo bridge and copied files (pure Node, no SDKs)
   Usage: node tests/test_native.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var ROOT = path.join(__dirname, "..");
var leerIndex = require("./helper_page").leerIndex; // the page comes from Next: app/out/index.html
// The CSP names the Supabase project of ROUTERO_SUPABASE_URL (build-time environment, or app/.env). Without one, a fake project
// stands in so the "Supabase pinned to one host" checks still run (nothing is contacted).
if (!require(path.join(ROOT, "herramientas/env-config.js")).leerEntorno().url) {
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
    throw new Error((m || "") + " expected " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "false condition");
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
  require("./helper_i18n").preparar(ctx);
  vm.runInContext(read("public/js/17-native.js"), ctx, { filename: "public/js/17-native.js" });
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

prueba("on the web LP.nativo is not active and changes nothing", function () {
  var n = cargarNativo(null);
  igual(n.LP.nativo.activo, false);
  igual(n.LP.nativo.backUrl("auth"), null);
});

prueba("destinoDeUrl: Supabase email (recovery) and PassPRNT return", function () {
  var f = cargarNativo(null).LP.nativo.destinoDeUrl;
  igual(f("app.routero://auth#access_token=abc&type=recovery", "app.routero"), {
    search: "",
    hash: "#access_token=abc&type=recovery",
  });
  // invitations are matched by the signed-in email: no deep link carries a code any more
  igual(f("app.routero://auth/?invitacion=ABC-123", "app.routero"), null, "no invitation code");
  igual(f("app.routero://invitacion/ABC-123", "app.routero"), null, "no invitation route");
  igual(f("app.routero://imprimir?lp_doc=venta~V1&lp_papel=3&passprnt_code=0", "app.routero"), {
    search: "?lp_doc=venta~V1&lp_papel=3&passprnt_code=0",
    hash: "",
  });
  igual(f("otra.app://auth#type=recovery", "app.routero"), null, "esquema ajeno");
  igual(f("app.routero://borrar-todo", "app.routero"), null, "ruta desconocida");
  igual(f("https://evil.example/auth#type=recovery", "app.routero"), null);
});

prueba("in the app: learns the scheme, opens from appUrlOpen and does not loop with the launch URL", async function () {
  var n = cargarNativo(capFalso, { lanzamiento: "app.routero://auth#access_token=a&type=recovery" });
  await tick();
  await tick();
  igual(n.LP.nativo.activo, true);
  igual(n.LP.nativo.esquema, "app.routero");
  igual(n.LP.nativo.backUrl("imprimir"), "app.routero://imprimir");
  cierto(n.recargas[0] === "https://localhost/#access_token=a&type=recovery", "navegó a " + n.recargas[0]);
  var before = n.recargas.length;
  n.listeners.appUrlOpen({ url: "app.routero://auth#access_token=a&type=recovery" }); // same address again
  igual(n.recargas.length, before, "does not repeat the same URL");
  n.listeners.appUrlOpen({ url: "app.routero://imprimir?lp_doc=pago~P1&passprnt_code=0" });
  cierto(n.recargas.indexOf("https://localhost/?lp_doc=pago~P1&passprnt_code=0") >= 0, "print return");
});

prueba("the web uses the bridge only with a guard (login, printing, launch, index and service worker)", function () {
  cierto(/LP\.nativo && LP\.nativo\.backUrl\("auth"\)/.test(read("public/js/15-login.js")), "login");
  cierto(/LP\.nativo && LP\.nativo\.backUrl\("imprimir"\)/.test(read("public/js/12-printing.js")), "printing");
  cierto(/LP\.nativo && LP\.nativo\.activo\) return/.test(read("public/js/99-boot.js")), "arranque sin SW");
  cierto(
    leerIndex().indexOf("js/17-native.js") > 0 &&
      leerIndex().indexOf("17-native.js") < leerIndex().indexOf("15-login.js"),
    "index loads 17-native before login"
  );
  cierto(/"js\/17-native\.js"/.test(read("public/sw.js")), "sw.js lo lista");
});

prueba("the PassPRNT return URL uses the app's own scheme in the app", function () {
  var R = require(path.join(ROOT, "public/js/receipt.js"));
  var u = R.urlPassPRNT("<b>x</b>", { puntos: 576, back: "app.routero://imprimir?lp_doc=venta~V1" });
  cierto(u.indexOf("starpassprnt://v1/print/nopreview?") === 0, "esquema starpassprnt");
  cierto(u.indexOf("back=" + encodeURIComponent("app.routero://imprimir?lp_doc=venta~V1")) > 0, "back codificado");
});

prueba("native-app: identity, capacitor.config, pinned versions and no secrets", function () {
  var p = require(path.join(ROOT, "native-app/scripts/verify.js")).verificar({});
  igual(p, []);
});

prueba("native-app: scheme = appId also in the generated Info.plist/Manifest (if they exist)", function () {
  var has = fs.existsSync(path.join(ROOT, "native-app/android")) || fs.existsSync(path.join(ROOT, "native-app/ios"));
  if (!has) {
    console.log("  (no generated android/ or ios/: skipped)");
    return;
  }
  igual(require(path.join(ROOT, "native-app/scripts/verify.js")).verificar({ nativo: true }), []);
});

prueba(
  "S-16: the native app carries the web CSP as <meta> (without frame-ancestors, before any script) and without datos-empresas",
  function () {
    var M = require(path.join(ROOT, "native-app/scripts/csp-meta.js")),
      C = require(path.join(ROOT, "herramientas/headers.js"));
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
      "the CSP goes before the first script"
    );
    igual(M.conCSP(h), h, "idempotente");
    cierto(
      /<meta http-equiv="Content-Security-Policy" content="[^"]+">/.test(
        M.conCSP('<!doctype html><html lang="es"><meta charset="utf-8"><title>x</title>')
      ),
      "pages without <head> (legal/)"
    );
    var pw = read("native-app/scripts/prepare-web.js");
    cierto(
      /ROUTERO_PUBLICO: "1"/.test(pw) && /withCSP\(/.test(pw) && /datos-empresas/.test(pw),
      "prepare-web.js: public build, CSP in every .html and without datos-empresas"
    );
    cierto(/Content-Security-Policy/.test(read("native-app/scripts/verify.js")), "verify.js checks the www CSP");
  }
);

prueba("native-app/www copied from dist/sitio (if already built)", function () {
  if (!fs.existsSync(path.join(ROOT, "native-app/www/index.html"))) {
    console.log("  (www/ does not exist: run npm run web in native-app; skipped)");
    return;
  }
  igual(require(path.join(ROOT, "native-app/scripts/verify.js")).verificar({ www: true }), []);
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
