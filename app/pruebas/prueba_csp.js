"use strict";
/* Content-Security-Policy y cabeceras (S-04) + lo que se publica (S-12). Fuente única: herramientas/cabeceras.js, que el build de
   Cloudflare Pages escribe en dist/sitio/_headers. Sin navegador: el recorrido real con las cabeceras puestas es pruebas/e2e_csp.mts.
   Aquí: la política exigida, que _headers sea válido para Pages y salga de la fuente, que no quede un netlify.toml con otra copia
   que se desincronice, que el código fuente no necesite 'unsafe-inline' para scripts y que el verificador de lo publicado detecte cada
   tipo de problema (se prueba con sitios armados a propósito). */
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  cp = require("node:child_process");
var RAIZ = path.join(__dirname, "..");
var PUB = path.join(RAIZ, "public"); // el código servido (js/, css/, sw.js...) vive en app/public/
var leerIndex = require("./ayuda_pagina").leerIndex; // the page comes from Next: app/out/index.html
// The CSP names the Supabase project of ROUTERO_SUPABASE_URL (build-time environment or app/.env). Without one, a fake project stands in.
var E = require("../herramientas/config-entorno.js");
if (!E.leerEntorno().url) {
  process.env.ROUTERO_SUPABASE_URL = "https://pruebas-routero-falso.supabase.co";
  process.env.ROUTERO_SUPABASE_KEY = "sb_publishable_pruebas_falsa_0000";
}
var CLAVE = E.leerEntorno().key;
var V = require("../herramientas/verificar-sitio-publicado.js");
var C = require("../herramientas/cabeceras.js");

// 1) La política real cumple lo exigido
assert.deepEqual(V.revisarCabeceras(C.CABECERAS), []);
var d = V.directivas(C.CABECERAS["Content-Security-Policy"]);
// S-18: connect-src e img-src nombran exactamente el host de ROUTERO_SUPABASE_URL (sin *.supabase.co); el repositorio no lleva URL ni clave
assert.equal(C.SUPABASE_HOST, E.hostSupabase());
assert.equal(
  /supabase\.(co|in)|sb_publishable_/.test(fs.readFileSync(path.join(PUB, "js", "routero-config.js"), "utf8")),
  false,
  "js/routero-config.js sin URL ni clave"
);
assert.equal(
  fs.existsSync(path.join(PUB, "js", "supabase-config.js")),
  false,
  "js/supabase-config.js (pilot sync configuration) no longer exists"
);
assert.deepEqual(d["connect-src"], ["'self'", "https://" + C.SUPABASE_HOST, "wss://" + C.SUPABASE_HOST]);
assert.deepEqual(d["img-src"], ["'self'", "data:", "blob:", "https://" + C.SUPABASE_HOST]);
assert.equal(/\*\.supabase/.test(C.CABECERAS["Content-Security-Policy"]), false, "sin comodín *.supabase.co");
assert.deepEqual(d["script-src"], ["'self'"]);
assert.deepEqual(d["frame-ancestors"], ["'none'"]);
assert.equal(C.CARPETA, "dist/sitio");

// 1b) _headers: el texto generado es válido para Cloudflare Pages y al leerlo devuelve exactamente la fuente
var leido = C.leerHeaders(C.textoHeaders());
assert.deepEqual(leido.errores, []);
assert.deepEqual(leido.reglas, C.REGLAS);
assert(
  C.textoHeaders()
    .split("\n")
    .every(function (l) {
      return l.length <= 2000;
    })
);
assert(C.leerHeaders("/*\nX-Sin-Sangria: 1\n").errores.length > 0, "cabecera sin sangría = ruta inválida");
assert(C.leerHeaders("  X-A: 1\n").errores.length > 0, "cabecera sin ruta");
assert(C.leerHeaders("/*\n  X-A: " + "a".repeat(2000) + "\n").errores.length > 0, "cabecera de más de 2000 caracteres");
assert(
  C.leerHeaders(
    Array.from({ length: 101 }, function (_, i) {
      return "/r" + i + "\n  X-A: 1\n";
    }).join("")
  ).errores.length > 0,
  "más de 100 reglas"
);

// 1c) Netlify se quitó del repositorio (25 nov 2026): la única configuración de publicación es la de Cloudflare Pages (_headers)
assert.equal(
  fs.existsSync(path.join(RAIZ, "netlify.toml")),
  false,
  "netlify.toml se quitó: Cloudflare Pages usa dist/sitio/_headers"
);
assert.equal(
  fs.existsSync(path.join(RAIZ, "..", "netlify.toml")),
  false,
  "netlify.toml se quitó de la raíz del repositorio"
);
assert.equal(
  fs.existsSync(path.join(RAIZ, "..", "venta", "netlify.toml")),
  false,
  "venta/netlify.toml se quitó: ver docs/DESPLIEGUE.md"
);
assert.equal(fs.readFileSync(path.join(RAIZ, ".node-version"), "utf8").trim(), "22");
var B = require("../herramientas/build-pages.js");
// S-12: el build público (Cloudflare Pages y app nativa) corre con ROUTERO_PUBLICO=1 y build.js no copia datos-empresas/
assert(
  /ROUTERO_PUBLICO/.test(fs.readFileSync(path.join(RAIZ, "herramientas", "build-pages.js"), "utf8")),
  "build-pages.js app pone ROUTERO_PUBLICO=1"
);
(function () {
  var dist = path.join(RAIZ, "dist", "sitio"),
    vieja = fs.existsSync(dist);
  var pub = cp.spawnSync(process.execPath, [path.join(RAIZ, "build.js")], {
    cwd: RAIZ,
    env: Object.assign({}, process.env, { ROUTERO_PUBLICO: "1" }),
    encoding: "utf8",
  });
  assert.equal(pub.status, 0, pub.stderr);
  assert.equal(fs.existsSync(path.join(dist, "datos-empresas")), false, "build público: dist/sitio sin datos-empresas");
  // build.js never reads privado/: no build (local or public) carries company photos
  var loc = cp.spawnSync(process.execPath, [path.join(RAIZ, "build.js")], {
    cwd: RAIZ,
    env: Object.assign({}, process.env, { ROUTERO_PUBLICO: "" }),
    encoding: "utf8",
  });
  assert.equal(loc.status, 0, loc.stderr);
  assert.equal(fs.existsSync(path.join(dist, "datos-empresas")), false, "build local: tampoco lleva datos-empresas");
  assert.equal(
    /\.\.\/privado|["']\.\.["']\s*,\s*["']privado/.test(fs.readFileSync(path.join(RAIZ, "build.js"), "utf8")),
    false,
    "build.js no lee privado/"
  );
  // publishing build without the variables fails clearly; a secret key is refused
  var sinEnv = Object.assign({}, process.env, {
    ROUTERO_PUBLICO: "1",
    ROUTERO_SUPABASE_URL: "",
    ROUTERO_SUPABASE_KEY: "",
  });
  // Keep the copy under app/ and let Turbopack resolve shared dependencies from app/, outside the isolated fixture.
  var tmp = fs.mkdtempSync(path.join(RAIZ, ".app-sin-env-"));
  try {
    fs.readdirSync(RAIZ).forEach(function (n) {
      if (/^(dist|out|\.next|node_modules|pruebas|app-nativa|\.env)$/.test(n) || n.indexOf(".app-sin-env-") === 0)
        return;
      fs.cpSync(path.join(RAIZ, n), path.join(tmp, n), {
        recursive: true,
        filter: function (f) {
          return !/(^|\/)(dist|out|\.next|node_modules|pruebas|app-nativa|\.env)$/.test(f);
        },
      });
    });
    var configPath = path.join(tmp, "next.config.mjs");
    var nextConfig = fs.readFileSync(configPath, "utf8");
    assert(nextConfig.includes("root: import.meta.dirname"), "the test fixture expects the app's Turbopack root");
    fs.writeFileSync(configPath, nextConfig.replace("root: import.meta.dirname", "root: " + JSON.stringify(RAIZ)));
    fs.symlinkSync(
      path.join(RAIZ, "node_modules"),
      path.join(tmp, "node_modules"),
      process.platform === "win32" ? "junction" : "dir"
    );
    var sin = cp.spawnSync(process.execPath, ["build.js"], { cwd: tmp, env: sinEnv, encoding: "utf8" });
    assert.notEqual(sin.status, 0, "build público sin ROUTERO_SUPABASE_URL/KEY debe fallar");
    assert(/ROUTERO_SUPABASE_URL and ROUTERO_SUPABASE_KEY are required/.test(sin.stderr), sin.stderr);
    var sec = cp.spawnSync(process.execPath, ["build.js"], {
      cwd: tmp,
      env: Object.assign({}, sinEnv, {
        ROUTERO_SUPABASE_URL: "https://x-y.supabase.co",
        ROUTERO_SUPABASE_KEY: "sb_secret_abcdefghijklmnop",
      }),
      encoding: "utf8",
    });
    assert.notEqual(sec.status, 0);
    assert(/SECRET or service_role/.test(sec.stderr), sec.stderr);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})();
assert.deepEqual(
  B.PASOS.app
    .map(function (p) {
      return p[0];
    })
    .slice(-2),
  ["herramientas/escribir-cabeceras.js", "herramientas/verificar-sitio-publicado.js"],
  "el build de la app escribe _headers y verifica lo publicado"
);
// Cloudflare Pages compatibility shim at the repository root (old project settings): app → dist/sitio, venta → sitio-venta/dist
var shim = fs.readFileSync(path.join(RAIZ, "..", "herramientas", "build-pages.js"), "utf8");
assert(
  /"sitio-venta", "dist"/.test(shim) && /"dist", "sitio"/.test(shim),
  "el shim copia a las carpetas de salida antiguas"
);

// 1d) El _headers de la web de venta también es válido para Cloudflare Pages
(function () {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "venta-"));
  try {
    cp.execFileSync(process.execPath, [path.join(RAIZ, "..", "venta", "build.js"), "--salida", dir], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    var v = C.leerHeaders(fs.readFileSync(path.join(dir, "_headers"), "utf8"));
    assert.deepEqual(v.errores, [], "sitio-venta _headers");
    assert(
      /script-src 'none'/.test(v.reglas["/*"]["Content-Security-Policy"]) &&
        v.reglas["/*"]["X-Frame-Options"] === "DENY"
    );
    assert(fs.existsSync(path.join(dir, "404.html")), "Cloudflare Pages sirve 404.html para lo que no existe");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();

// 2) El verificador rechaza políticas flojas (cada cambio debe producir al menos un problema)
function con(cambio) {
  var h = JSON.parse(JSON.stringify(C.CABECERAS));
  cambio(h);
  return V.revisarCabeceras(h);
}
var CSP = C.CABECERAS["Content-Security-Policy"];
[
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("script-src 'self'", "script-src 'self' https://cdn.example.com");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("connect-src 'self'", "connect-src 'self' https://api.example.com");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("connect-src 'self'", "connect-src 'self' https:");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("; frame-ancestors 'none'", "");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("object-src 'none'", "object-src 'self'");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("default-src 'self'", "default-src *");
  },
  function (h) {
    delete h["Content-Security-Policy"];
  },
  function (h) {
    delete h["X-Content-Type-Options"];
  },
  function (h) {
    h["Referrer-Policy"] = "no-referrer-when-downgrade";
  },
  function (h) {
    delete h["Strict-Transport-Security"];
  },
  function (h) {
    h["Permissions-Policy"] = "camera=*, microphone=*";
  },
  // S-18: Supabase fijado al host exacto del proyecto configurado: ni comodín ni otro proyecto
  function (h) {
    h["Content-Security-Policy"] = CSP.replace(/https:\/\/[a-z0-9-]+\.supabase\.co/g, "https://*.supabase.co");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace(
      /connect-src 'self' https:\/\/[a-z0-9-]+\.supabase\.co wss:\/\/[a-z0-9-]+\.supabase\.co/,
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co"
    );
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace(
      "connect-src 'self'",
      "connect-src 'self' https://otro-proyecto.supabase.co"
    );
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("img-src 'self'", "img-src 'self' https://otro-proyecto.supabase.co");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace(" wss://" + C.SUPABASE_HOST, "");
  },
  // CAPTCHA: solo el origen exacto de Turnstile, en script-src Y frame-src a la vez
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("script-src 'self'", "script-src 'self' " + C.TURNSTILE);
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("object-src", "frame-src " + C.TURNSTILE + "; object-src");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace(
      "script-src 'self'",
      "script-src 'self' https://*.cloudflare.com"
    ).replace("object-src", "frame-src https://*.cloudflare.com; object-src");
  },
  function (h) {
    h["Content-Security-Policy"] = CSP.replace("script-src 'self'", "script-src 'self' " + C.TURNSTILE).replace(
      "object-src",
      "frame-src " + C.TURNSTILE + " https://otro.example.com; object-src"
    );
  },
].forEach(function (c, i) {
  assert(con(c).length > 0, "la política floja #" + i + " debe rechazarse");
});

// 2b) Con ROUTERO_TURNSTILE_SITEKEY la política generada nombra Turnstile exactamente donde hace falta, y el verificador la acepta.
// cabeceras.js decide al cargarse: se evalúa en otro proceso con la variable puesta (clave de prueba de Cloudflare, siempre pasa).
(function () {
  var env = Object.assign({}, process.env, { ROUTERO_TURNSTILE_SITEKEY: "1x00000000000000000000AA" });
  var r = JSON.parse(
    cp.execFileSync(
      process.execPath,
      [
        "-e",
        'var C=require("./herramientas/cabeceras.js"),V=require("./herramientas/verificar-sitio-publicado.js"),' +
          'E=require("./herramientas/config-entorno.js");' +
          "console.log(JSON.stringify({captcha:C.CAPTCHA,problemas:V.revisarCabeceras(C.CABECERAS)," +
          'd:V.directivas(C.CABECERAS["Content-Security-Policy"]),texto:E.textoConfigRoutero(E.configRoutero())}))',
      ],
      { cwd: RAIZ, env: env, encoding: "utf8" }
    )
  );
  assert.equal(r.captcha, true);
  assert.deepEqual(r.problemas, []);
  assert.deepEqual(r.d["script-src"], ["'self'", C.TURNSTILE]);
  assert.deepEqual(r.d["frame-src"], [C.TURNSTILE]);
  assert(/captchaSiteKey: "1x00000000000000000000AA"/.test(r.texto), "window.ROUTERO lleva la clave del sitio");
  // la clave SECRETA del widget (mismo prefijo, ~35 caracteres; aquí la secreta de prueba de Cloudflare) o basura no entran en el build
  ["1x0000000000000000000000000000000AA", "0x4AAAAAAA:secreta", "secreto", "sk_live_123"].forEach(function (mala) {
    assert.throws(function () {
      cp.execFileSync(process.execPath, ["-e", 'require("./herramientas/config-entorno.js").configRoutero()'], {
        cwd: RAIZ,
        env: Object.assign({}, env, { ROUTERO_TURNSTILE_SITEKEY: mala }),
        stdio: "pipe",
      });
    }, "ROUTERO_TURNSTILE_SITEKEY inválida: " + mala);
  });
  assert.equal(C.CAPTCHA, false, "sin la variable no hay CAPTCHA");
  assert.equal(d["frame-src"], undefined, "sin CAPTCHA no hay frame-src (default-src 'self')");
})();

// 3) El código fuente no necesita scripts ni manejadores en línea
var index = leerIndex();
assert.equal(
  /<script\b(?![^>]*\bsrc=)/i.test(index),
  false,
  "index.html no debe tener <script> en línea (la CSP no los permite)"
);
assert.equal(
  /<[a-z][^>]*\son[a-z]+\s*=\s*["']/i.test(index.replace(/<(style)\b[\s\S]*?<\/\1>/gi, "")),
  false,
  "index.html sin manejadores en línea"
);
fs.readdirSync(path.join(PUB, "js"))
  .filter(function (f) {
    return /\.js$/.test(f);
  })
  .forEach(function (f) {
    var t = fs
      .readFileSync(path.join(PUB, "js", f), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1"); // sin comentarios
    assert.equal(
      /<[a-z][^<>]*\son[a-z]+\s*=\s*["'\\]/i.test(t),
      false,
      f + ": manejador en línea (onclick=…) dentro de una plantilla HTML: la CSP lo bloquea"
    );
    assert.equal(
      /\beval\s*\(|new\s+Function\s*\(/.test(t) && f !== "recibo.js",
      false,
      f + ": eval/new Function (la CSP no permite 'unsafe-eval')"
    );
    assert.equal(/\bfetch\(\s*["']data:/.test(t), false, f + ": fetch(data:…) obligaría a abrir connect-src a data:");
  });
assert(
  /js\/00-splash\.js/.test(fs.readFileSync(path.join(RAIZ, "public", "sw.js"), "utf8")),
  "el service worker debe precargar js/00-splash.js"
);

// 4) El verificador de lo publicado detecta cada problema en sitios armados a propósito (sitio compilado: build.js)
var APPJS = "js/app.0123456789.js",
  OTRO = "js/b.0123456789.js";
function config(url, clave) {
  return 'window.ROUTERO=window.ROUTERO===void 0?{url:"' + url + '",publishableKey:"' + clave + '"}:window.ROUTERO;';
}
function sitio(extra) {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "sitio-"));
  function w(rel, txt) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), txt);
  }
  w("index.html", '<!DOCTYPE html><html><body><script src="' + APPJS + '"></script></body></html>');
  w("sw.js", "var x=1;");
  w("manifest.webmanifest", "{}");
  w("robots.txt", "User-agent: *\nDisallow: /\n");
  w(APPJS, "var a=1;" + config("https://" + C.SUPABASE_HOST, CLAVE));
  w("_headers", C.textoHeaders());
  if (extra) extra(w, dir);
  return dir;
}
assert.deepEqual(V.revisarSitio(sitio()), [], "el sitio mínimo correcto debe pasar");
assert.deepEqual(
  V.revisarSitio(
    sitio(function (w, dir) {
      fs.rmSync(path.join(dir, "robots.txt"));
    })
  ),
  ["falta robots.txt"],
  "an app site without robots.txt is rejected"
);
assert.deepEqual(
  V.revisarSitio(
    sitio(function (w) {
      w("_redirects", "/viejo / 301\n");
    })
  ),
  [],
  "_redirects es un archivo permitido"
);
assert.deepEqual(
  V.revisarSitio(
    sitio(function (w) {
      w("js/vendor/SUPABASE-LICENSE.txt", "MIT");
      w("js/eliminar-cuenta.0123456789.js", config("https://" + C.SUPABASE_HOST, CLAVE));
    })
  ),
  [],
  "licencia y otra página compilada con la misma configuración"
);
assert.deepEqual(
  V.revisarSitio(
    sitio(function (w) {
      w("fonts/bricolage-grotesque-latin-wght-normal.woff2", "x");
      w("fonts/ibm-plex-mono-latin-400-normal.woff2", "x");
      w("fonts/LICENSE-bricolage-grotesque.txt", "OFL");
      w("fonts/LICENSE-ibm-plex-mono.txt", "OFL");
    })
  ),
  [],
  "las tipografías propias (fonts/*.woff2) y sus licencias se publican"
);
[
  [
    "script dentro de fonts/",
    function (w) {
      w("fonts/x.js", "var a=1;");
    },
  ],
  [
    "página dentro de fonts/",
    function (w) {
      w("fonts/x.html", "x");
    },
  ],
  [
    "texto que no es una licencia conocida dentro de fonts/",
    function (w) {
      w("fonts/notas.txt", "x");
    },
  ],
  [
    "tipografía en una subcarpeta de fonts/",
    function (w) {
      w("fonts/otra/a.woff2", "x");
    },
  ],
  [
    "licencia de fuentes fuera de fonts/",
    function (w) {
      w("css/LICENSE-ibm-plex-mono.txt", "x");
    },
  ],
].forEach(function (c) {
  var r = V.revisarSitio(sitio(c[1]));
  assert(r.length > 0, "debe rechazarse: " + c[0]);
});
[
  [
    "clave del piloto",
    function (w) {
      w(
        APPJS,
        'window.OTRO = { url: "https://dmvcnhnuklhkujtlykjv.supabase.co", publishableKey: "sb_publishable_rzHzMgkmntjtmC_H4a7RXg__Ynl4zgG" };' +
          config("https://" + C.SUPABASE_HOST, CLAVE)
      );
    },
  ],
  [
    "piloto dentro de otro archivo",
    function (w) {
      w(OTRO, "var u='https://dmvcnhnuklhkujtlykjv.supabase.co'");
    },
  ],
  [
    "clave secreta",
    function (w) {
      w(OTRO, "var k='sb_secret_abcdefghijklmnop'");
    },
  ],
  [
    "service_role con valor",
    function (w) {
      w(OTRO, "var o={service_role:'abcdefghijklmnopqrstuvwxyz'}");
    },
  ],
  [
    "JWT",
    function (w) {
      w(OTRO, "var j='eyJhbGciOiJIUzI1NiIsInR5cCI6.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoi.abcdefghijklmnop'");
    },
  ],
  [
    "llave privada",
    function (w) {
      w(OTRO, "-----BEGIN PRIVATE KEY-----");
    },
  ],
  [
    "otra URL de Supabase",
    function (w) {
      w(OTRO, "var u='https://otro.supabase.co'");
    },
  ],
  [
    "otra clave publicable",
    function (w) {
      w(OTRO, "var k='sb_publishable_zzzzzzzzzzzzzzzzzzzzzzz'");
    },
  ],
  [
    "source map (archivo)",
    function (w) {
      w(APPJS + ".map", "{}");
    },
  ],
  [
    "source map (referencia)",
    function (w) {
      w(OTRO, "var a;\n//# sourceMappingURL=b.js.map");
    },
  ],
  [
    "auditoria/",
    function (w) {
      w("auditoria/SEGURIDAD.md", "x");
    },
  ],
  [
    "routero-v1/",
    function (w) {
      w("routero-v1/a.sql", "x");
    },
  ],
  [
    "supabase/",
    function (w) {
      w("supabase/migrations/a.sql", "x");
    },
  ],
  [
    "pruebas/",
    function (w) {
      w("pruebas/a.js", "x");
    },
  ],
  [
    "herramientas/",
    function (w) {
      w("herramientas/a.js", "x");
    },
  ],
  [
    "privado/",
    function (w) {
      w("privado/la-popular/00-datos-semilla.js", "x");
    },
  ],
  [
    "datos-empresas con algo que no es foto",
    function (w) {
      w("datos-empresas/la-popular/notas.md", "x");
    },
  ],
  [
    "fotos de La Popular en lo publicado",
    function (w) {
      w("datos-empresas/la-popular/fotos/V-agua-deer-park.webp", "x");
    },
  ],
  [
    "fotos de otra empresa real en lo publicado",
    function (w) {
      w("datos-empresas/otra-empresa/fotos/a.webp", "x");
    },
  ],
  [
    "ruta con la-popular fuera de datos-empresas",
    function (w) {
      w("js/la-popular/a.js", "var a;");
    },
  ],
  [
    "ruta de las fotos de La Popular dentro de un script",
    function (w) {
      w(OTRO, "var f='datos-empresas/la-popular/fotos/x.webp'");
    },
  ],
  [
    "razón social de La Popular dentro de un texto",
    function (w) {
      w(OTRO, "var n='Distribuidora La Popular'");
    },
  ],
  [
    "cliente de La Popular como ejemplo",
    function (w) {
      w(OTRO, "var c='Ej.: Pizzaria Rising Sun'");
    },
  ],
  [
    "ficha de cliente del piloto en la semilla",
    function (w) {
      w(
        APPJS,
        'LP.semilla={clientes:[{id:"CL-0000"},{id:"CL-1001",nombre:"x"}],productos:[]};' +
          config("https://" + C.SUPABASE_HOST, CLAVE)
      );
    },
  ],
  [
    "la configuración apunta a otro Supabase que las cabeceras",
    function (w) {
      w(APPJS, config("https://otro-proyecto.supabase.co", CLAVE));
    },
  ],
  [
    "_headers con comodín de Supabase",
    function (w) {
      w(
        "_headers",
        C.textoHeaders()
          .split("https://" + C.SUPABASE_HOST)
          .join("https://*.supabase.co")
          .split("wss://" + C.SUPABASE_HOST)
          .join("wss://*.supabase.co")
      );
    },
  ],
  [
    "datos-empresas manifiesto",
    function (w) {
      w("datos-empresas/la-popular/fotos/manifiesto.json", "{}");
    },
  ],
  [
    ".env",
    function (w) {
      w(".env", "A=1");
    },
  ],
  [
    "script en línea",
    function (w) {
      w(
        "index.html",
        '<!DOCTYPE html><html><body><script src="' + APPJS + '"></script><script>alert(1)</script></body></html>'
      );
    },
  ],
  [
    "manejador en línea",
    function (w) {
      w("legal/a.html", '<!DOCTYPE html><a href="#" onclick="x()">a</a>');
    },
  ],
  [
    "script de otro origen",
    function (w) {
      w(
        "index.html",
        '<!DOCTYPE html><script src="' + APPJS + '"></script><script src="https://cdn.example.com/a.js"></script>'
      );
    },
  ],
  [
    "LP_SUPABASE reintroducido (la sincronización del piloto ya no existe)",
    function (w) {
      w(APPJS, "window.LP_SUPABASE=null;" + config("https://" + C.SUPABASE_HOST, CLAVE));
    },
  ],
  [
    "sin clave publicable",
    function (w) {
      w(APPJS, "window.ROUTERO=null;");
    },
  ],
  [
    "configuración publicada por separado",
    function (w) {
      w("js/routero-config.js", config("https://" + C.SUPABASE_HOST, CLAVE));
    },
  ],
  [
    "arranque publicado por separado",
    function (w) {
      w("js/99-arranque.js", "var a;");
    },
  ],
  [
    "archivo fuente sin compilar",
    function (w) {
      w("js/10-app.js", "var a;");
    },
  ],
  [
    "hoja de estilos sin compilar",
    function (w) {
      w("css/app.css", "a{}");
    },
  ],
  [
    "index.html sin el archivo compilado",
    function (w) {
      w("index.html", '<!DOCTYPE html><script src="js/10-app.js"></script>');
    },
  ],
  [
    "sin _headers",
    function (w, dir) {
      fs.rmSync(path.join(dir, "_headers"));
    },
  ],
  [
    "_headers distinto de la fuente",
    function (w) {
      w("_headers", C.textoHeaders().replace("X-Frame-Options: DENY", "X-Frame-Options: SAMEORIGIN"));
    },
  ],
  [
    "_headers con CSP floja",
    function (w) {
      w("_headers", C.textoHeaders().replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"));
    },
  ],
  [
    "_headers con caché inmutable para index.html",
    function (w) {
      w(
        "_headers",
        C.textoHeaders().replace(
          "/index.html\n  Cache-Control: no-cache",
          "/index.html\n  Cache-Control: " + C.INMUTABLE
        )
      );
    },
  ],
  [
    "_headers mal formado",
    function (w) {
      w("_headers", C.textoHeaders() + "Cabecera-Sin-Ruta\n");
    },
  ],
  [
    "otro archivo con guion bajo",
    function (w) {
      w("_worker.js", "export default {}");
    },
  ],
].forEach(function (c) {
  var r = V.revisarSitio(sitio(c[1]));
  assert(r.length > 0, "debe detectarse: " + c[0]);
});

console.log(
  "✓ CSP y cabeceras de herramientas/cabeceras.js → dist/sitio/_headers (válido para Cloudflare Pages; estricta, sin 'unsafe-inline' en scripts), el código no usa scripts ni manejadores en línea, y el verificador detecta claves del piloto, secretos, source maps, archivos internos, archivos sin compilar y scripts en línea"
);
