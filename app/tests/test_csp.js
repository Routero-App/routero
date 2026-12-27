"use strict";
/* Content-Security-Policy and headers (S-04) + what gets published (S-12). Single source: herramientas/headers.js, which the
   Cloudflare Pages build writes to dist/sitio/_headers. No browser: the real walkthrough with the headers set is tests/e2e_csp.mts.
   Here: the required policy, that _headers is valid for Pages and comes from the source, that no netlify.toml with another copy
   is left to drift, that the source code doesn't need 'unsafe-inline' for scripts and that the published-site verifier catches each
   kind of problem (tested with sites built on purpose). */
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  cp = require("node:child_process");
var ROOT = path.join(__dirname, "..");
var PUB = path.join(ROOT, "public"); // the served code (js/, css/, sw.js...) lives in app/public/
var readIndex = require("./helper_page").leerIndex; // the page comes from Next: app/out/index.html
// The CSP names the Supabase project of ROUTERO_SUPABASE_URL (build-time environment or app/.env). Without one, a fake project stands in.
var E = require("../herramientas/env-config.js");
if (!E.leerEntorno().url) {
  process.env.ROUTERO_SUPABASE_URL = "https://pruebas-routero-falso.supabase.co";
  process.env.ROUTERO_SUPABASE_KEY = "sb_publishable_pruebas_falsa_0000";
}
var KEY = E.leerEntorno().key;
var V = require("../herramientas/verify-published-site.js");
var C = require("../herramientas/headers.js");

// 1) The real policy meets the requirements
assert.deepEqual(V.revisarCabeceras(C.CABECERAS), []);
var d = V.directivas(C.CABECERAS["Content-Security-Policy"]);
// S-18: connect-src and img-src name exactly the ROUTERO_SUPABASE_URL host (no *.supabase.co); the repository carries no URL or key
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
assert.equal(/\*\.supabase/.test(C.CABECERAS["Content-Security-Policy"]), false, "no *.supabase.co wildcard");
assert.deepEqual(d["script-src"], ["'self'"]);
assert.deepEqual(d["frame-ancestors"], ["'none'"]);
assert.equal(C.CARPETA, "dist/sitio");

// 1b) _headers: the generated text is valid for Cloudflare Pages and reading it back returns exactly the source
var read = C.leerHeaders(C.textoHeaders());
assert.deepEqual(read.errores, []);
assert.deepEqual(read.reglas, C.REGLAS);
assert(
  C.textoHeaders()
    .split("\n")
    .every(function (l) {
      return l.length <= 2000;
    })
);
assert(C.leerHeaders("/*\nX-Sin-Sangria: 1\n").errores.length > 0, "a header without indentation = an invalid route");
assert(C.leerHeaders("  X-A: 1\n").errores.length > 0, "cabecera sin ruta");
assert(
  C.leerHeaders("/*\n  X-A: " + "a".repeat(2000) + "\n").errores.length > 0,
  "a header longer than 2000 characters"
);
assert(
  C.leerHeaders(
    Array.from({ length: 101 }, function (_, i) {
      return "/r" + i + "\n  X-A: 1\n";
    }).join("")
  ).errores.length > 0,
  "more than 100 rules"
);

// 1c) Netlify was removed from the repository (Nov 25 2026): the only publishing configuration is Cloudflare Pages' (_headers)
assert.equal(
  fs.existsSync(path.join(ROOT, "netlify.toml")),
  false,
  "netlify.toml was removed: Cloudflare Pages uses dist/sitio/_headers"
);
assert.equal(
  fs.existsSync(path.join(ROOT, "..", "netlify.toml")),
  false,
  "netlify.toml was removed from the repository root"
);
assert.equal(
  fs.existsSync(path.join(ROOT, "..", "venta", "netlify.toml")),
  false,
  "venta/netlify.toml was removed: see docs/DEPLOYMENT.md"
);
assert.equal(fs.readFileSync(path.join(ROOT, ".node-version"), "utf8").trim(), "22");
var B = require("../herramientas/build-pages.js");
// S-12: the public build (Cloudflare Pages and native app) runs with ROUTERO_PUBLICO=1 and build.js doesn't copy datos-empresas/
assert(
  /ROUTERO_PUBLICO/.test(fs.readFileSync(path.join(ROOT, "herramientas", "build-pages.js"), "utf8")),
  "build-pages.js app pone ROUTERO_PUBLICO=1"
);
(function () {
  var dist = path.join(ROOT, "dist", "sitio"),
    old = fs.existsSync(dist);
  var pub = cp.spawnSync(process.execPath, [path.join(ROOT, "build.js")], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { ROUTERO_PUBLICO: "1" }),
    encoding: "utf8",
  });
  assert.equal(pub.status, 0, pub.stderr);
  assert.equal(
    fs.existsSync(path.join(dist, "datos-empresas")),
    false,
    "public build: dist/sitio without datos-empresas"
  );
  // build.js never reads privado/: no build (local or public) carries company photos
  var loc = cp.spawnSync(process.execPath, [path.join(ROOT, "build.js")], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { ROUTERO_PUBLICO: "" }),
    encoding: "utf8",
  });
  assert.equal(loc.status, 0, loc.stderr);
  assert.equal(fs.existsSync(path.join(dist, "datos-empresas")), false, "build local: tampoco lleva datos-empresas");
  assert.equal(
    /\.\.\/privado|["']\.\.["']\s*,\s*["']privado/.test(fs.readFileSync(path.join(ROOT, "build.js"), "utf8")),
    false,
    "build.js no lee privado/"
  );
  // publishing build without the variables fails clearly; a secret key is refused
  var withoutEnv = Object.assign({}, process.env, {
    ROUTERO_PUBLICO: "1",
    ROUTERO_SUPABASE_URL: "",
    ROUTERO_SUPABASE_KEY: "",
  });
  // Keep the copy under app/ and let Turbopack resolve shared dependencies from app/, outside the isolated fixture.
  var tmp = fs.mkdtempSync(path.join(ROOT, ".app-sin-env-"));
  try {
    fs.readdirSync(ROOT).forEach(function (n) {
      if (/^(dist|out|\.next|node_modules|pruebas|native-app|\.env)$/.test(n) || n.indexOf(".app-sin-env-") === 0)
        return;
      fs.cpSync(path.join(ROOT, n), path.join(tmp, n), {
        recursive: true,
        filter: function (f) {
          return !/(^|\/)(dist|out|\.next|node_modules|pruebas|native-app|\.env)$/.test(f);
        },
      });
    });
    var configPath = path.join(tmp, "next.config.mjs");
    var nextConfig = fs.readFileSync(configPath, "utf8");
    assert(nextConfig.includes("root: import.meta.dirname"), "the test fixture expects the app's Turbopack root");
    fs.writeFileSync(configPath, nextConfig.replace("root: import.meta.dirname", "root: " + JSON.stringify(ROOT)));
    fs.symlinkSync(
      path.join(ROOT, "node_modules"),
      path.join(tmp, "node_modules"),
      process.platform === "win32" ? "junction" : "dir"
    );
    var sin = cp.spawnSync(process.execPath, ["build.js"], { cwd: tmp, env: withoutEnv, encoding: "utf8" });
    assert.notEqual(sin.status, 0, "a public build without ROUTERO_SUPABASE_URL/KEY must fail");
    assert(/ROUTERO_SUPABASE_URL and ROUTERO_SUPABASE_KEY are required/.test(sin.stderr), sin.stderr);
    var sec = cp.spawnSync(process.execPath, ["build.js"], {
      cwd: tmp,
      env: Object.assign({}, withoutEnv, {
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
  ["herramientas/write-headers.js", "herramientas/verify-published-site.js"],
  "the app's build writes _headers and checks what is published"
);
// Cloudflare Pages compatibility shim at the repository root (old project settings): app → dist/sitio, venta → sitio-venta/dist
var shim = fs.readFileSync(path.join(ROOT, "..", "herramientas", "build-pages.js"), "utf8");
assert(/"sitio-venta", "dist"/.test(shim) && /"dist", "sitio"/.test(shim), "the shim copies to the old output folders");

// 1d) The sales website's _headers is also valid for Cloudflare Pages
(function () {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "venta-"));
  try {
    cp.execFileSync(process.execPath, [path.join(ROOT, "..", "venta", "build.js"), "--salida", dir], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    var v = C.leerHeaders(fs.readFileSync(path.join(dir, "_headers"), "utf8"));
    assert.deepEqual(v.errores, [], "sitio-venta _headers");
    assert(
      /script-src 'none'/.test(v.reglas["/*"]["Content-Security-Policy"]) &&
        v.reglas["/*"]["X-Frame-Options"] === "DENY"
    );
    assert(fs.existsSync(path.join(dir, "404.html")), "Cloudflare Pages serves 404.html for what doesn't exist");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();

// 2) The verifier rejects weak policies (each change must produce at least one problem)
function con(change) {
  var h = JSON.parse(JSON.stringify(C.CABECERAS));
  change(h);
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
  // S-18: Supabase pinned to the exact host of the configured project: no wildcard and no other project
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
  // CAPTCHA: only Turnstile's exact origin, in script-src AND frame-src together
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

// 2b) With ROUTERO_TURNSTILE_SITEKEY the generated policy names Turnstile exactly where needed, and the verifier accepts it.
// headers.js decides on load: it's evaluated in another process with the variable set (Cloudflare's test key, always passes).
(function () {
  var env = Object.assign({}, process.env, { ROUTERO_TURNSTILE_SITEKEY: "1x00000000000000000000AA" });
  var r = JSON.parse(
    cp.execFileSync(
      process.execPath,
      [
        "-e",
        'var C=require("./herramientas/headers.js"),V=require("./herramientas/verify-published-site.js"),' +
          'E=require("./herramientas/env-config.js");' +
          "console.log(JSON.stringify({captcha:C.CAPTCHA,problemas:V.revisarCabeceras(C.CABECERAS)," +
          'd:V.directivas(C.CABECERAS["Content-Security-Policy"]),texto:E.textoConfigRoutero(E.configRoutero())}))',
      ],
      { cwd: ROOT, env: env, encoding: "utf8" }
    )
  );
  assert.equal(r.captcha, true);
  assert.deepEqual(r.problemas, []);
  assert.deepEqual(r.d["script-src"], ["'self'", C.TURNSTILE]);
  assert.deepEqual(r.d["frame-src"], [C.TURNSTILE]);
  // the store apps show the widget through one page of ours: only that page may be framed, only by them, and the app itself
  // runs nothing of Cloudflare's
  var only = JSON.parse(
    cp.execFileSync(
      process.execPath,
      [
        "-e",
        'var C=require("./herramientas/headers.js"),V=require("./herramientas/verify-published-site.js"),l=C.leerHeaders(C.textoHeaders());' +
          "console.log(JSON.stringify({errores:l.errores,reglas:l.reglas,igual:JSON.stringify(l.reglas)===JSON.stringify(C.REGLAS)," +
          'meta:V.directivas(C.cspMeta()),pagina:V.directivas(C.REGLAS["/native/captcha"]["Content-Security-Policy"])}))',
      ],
      { cwd: ROOT, env: env, encoding: "utf8" }
    )
  );
  assert.deepEqual(only.errores, []);
  assert.equal(only.igual, true, "_headers with removed headers reads back the same");
  assert.deepEqual(only.pagina["frame-ancestors"], ["https://localhost", "capacitor://localhost"]);
  assert.deepEqual(only.pagina["script-src"], ["'self'", C.TURNSTILE]);
  assert("!Content-Security-Policy" in only.reglas["/native/captcha"], "the general policy is removed, not joined");
  assert("!X-Frame-Options" in only.reglas["/native/captcha"]);
  assert.deepEqual(only.meta["script-src"], ["'self'"], "the app does not load Cloudflare's script");
  assert.deepEqual(only.meta["frame-src"], ["https://app.routerodispatch.com"]);
  assert.equal(C.REGLAS["/native/captcha"], undefined, "without CAPTCHA no page may be framed");
  assert(/captchaSiteKey: "1x00000000000000000000AA"/.test(r.texto), "window.ROUTERO carries the site key");
  // the widget's SECRET key (same prefix, ~35 characters; here Cloudflare's test secret) or garbage don't get into the build
  ["1x0000000000000000000000000000000AA", "0x4AAAAAAA:secreta", "secreto", "sk_live_123"].forEach(function (bad) {
    assert.throws(function () {
      cp.execFileSync(process.execPath, ["-e", 'require("./herramientas/env-config.js").configRoutero()'], {
        cwd: ROOT,
        env: Object.assign({}, env, { ROUTERO_TURNSTILE_SITEKEY: bad }),
        stdio: "pipe",
      });
    }, "ROUTERO_TURNSTILE_SITEKEY inválida: " + bad);
  });
  assert.equal(C.CAPTCHA, false, "without the variable there is no CAPTCHA");
  assert.equal(d["frame-src"], undefined, "without CAPTCHA there is no frame-src (default-src 'self')");
})();

// 3) The source code doesn't need inline scripts or handlers
var index = readIndex();
assert.equal(
  /<script\b(?![^>]*\bsrc=)/i.test(index),
  false,
  "index.html must not have inline <script> (the CSP doesn't allow them)"
);
assert.equal(
  /<[a-z][^>]*\son[a-z]+\s*=\s*["']/i.test(index.replace(/<(style)\b[\s\S]*?<\/\1>/gi, "")),
  false,
  "index.html without inline handlers"
);
fs.readdirSync(path.join(PUB, "js"))
  .filter(function (f) {
    return /\.js$/.test(f);
  })
  .forEach(function (f) {
    var t = fs
      .readFileSync(path.join(PUB, "js", f), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1"); // without comments
    assert.equal(
      /<[a-z][^<>]*\son[a-z]+\s*=\s*["'\\]/i.test(t),
      false,
      f + ": manejador en línea (onclick=…) dentro de una plantilla HTML: la CSP lo bloquea"
    );
    assert.equal(
      /\beval\s*\(|new\s+Function\s*\(/.test(t) && f !== "receipt.js",
      false,
      f + ": eval/new Function (la CSP no permite 'unsafe-eval')"
    );
    assert.equal(/\bfetch\(\s*["']data:/.test(t), false, f + ": fetch(data:…) obligaría a abrir connect-src a data:");
  });
assert(
  /js\/00-splash\.js/.test(fs.readFileSync(path.join(ROOT, "public", "sw.js"), "utf8")),
  "the service worker must precache js/00-splash.js"
);

// 4) The published-site verifier catches each problem in sites built on purpose (compiled site: build.js)
var APPJS = "js/app.0123456789.js",
  OTHER = "js/b.0123456789.js";
function config(url, key) {
  return 'window.ROUTERO=window.ROUTERO===void 0?{url:"' + url + '",publishableKey:"' + key + '"}:window.ROUTERO;';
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
  w(APPJS, "var a=1;" + config("https://" + C.SUPABASE_HOST, KEY));
  w("_headers", C.textoHeaders());
  if (extra) extra(w, dir);
  return dir;
}
assert.deepEqual(V.revisarSitio(sitio()), [], "the correct minimal site must pass");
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
  "_redirects is an allowed file"
);
assert.deepEqual(
  V.revisarSitio(
    sitio(function (w) {
      w("js/vendor/SUPABASE-LICENSE.txt", "MIT");
      w("js/eliminar-cuenta.0123456789.js", config("https://" + C.SUPABASE_HOST, KEY));
    })
  ),
  [],
  "license and another page compiled with the same configuration"
);
assert.deepEqual(
  V.revisarSitio(
    sitio(function (w) {
      w("fonts/bricolage-grotesque-latin-wght-normal.woff2", "x");
      w("fonts/routero-mono-latin-400-normal.woff2", "x");
      w("fonts/LICENSE-bricolage-grotesque.txt", "OFL");
      w("fonts/LICENSE-ibm-plex-mono.txt", "OFL");
    })
  ),
  [],
  "our own fonts (fonts/*.woff2) and their licenses are published"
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
          config("https://" + C.SUPABASE_HOST, KEY)
      );
    },
  ],
  [
    "piloto dentro de otro archivo",
    function (w) {
      w(OTHER, "var u='https://dmvcnhnuklhkujtlykjv.supabase.co'");
    },
  ],
  [
    "clave secreta",
    function (w) {
      w(OTHER, "var k='sb_secret_abcdefghijklmnop'");
    },
  ],
  [
    "service_role con valor",
    function (w) {
      w(OTHER, "var o={service_role:'abcdefghijklmnopqrstuvwxyz'}");
    },
  ],
  [
    "JWT",
    function (w) {
      w(OTHER, "var j='eyJhbGciOiJIUzI1NiIsInR5cCI6.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoi.abcdefghijklmnop'");
    },
  ],
  [
    "llave privada",
    function (w) {
      w(OTHER, "-----BEGIN PRIVATE KEY-----");
    },
  ],
  [
    "otra URL de Supabase",
    function (w) {
      w(OTHER, "var u='https://otro.supabase.co'");
    },
  ],
  [
    "otra clave publicable",
    function (w) {
      w(OTHER, "var k='sb_publishable_zzzzzzzzzzzzzzzzzzzzzzz'");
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
      w(OTHER, "var a;\n//# sourceMappingURL=b.js.map");
    },
  ],
  [
    "audit/",
    function (w) {
      w("audit/SEGURIDAD.md", "x");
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
    "tests/",
    function (w) {
      w("tests/a.js", "x");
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
      w("privado/la-popular/00-seed-data.js", "x");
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
      w(OTHER, "var f='datos-empresas/la-popular/fotos/x.webp'");
    },
  ],
  [
    "razón social de La Popular dentro de un texto",
    function (w) {
      w(OTHER, "var n='Distribuidora La Popular'");
    },
  ],
  [
    "cliente de La Popular como ejemplo",
    function (w) {
      w(OTHER, "var c='Ej.: Pizzaria Rising Sun'");
    },
  ],
  [
    "ficha de cliente del piloto en la semilla",
    function (w) {
      w(
        APPJS,
        'LP.semilla={clientes:[{id:"CL-0000"},{id:"CL-1001",nombre:"x"}],productos:[]};' +
          config("https://" + C.SUPABASE_HOST, KEY)
      );
    },
  ],
  [
    "la configuración apunta a otro Supabase que las cabeceras",
    function (w) {
      w(APPJS, config("https://otro-proyecto.supabase.co", KEY));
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
      w(APPJS, "window.LP_SUPABASE=null;" + config("https://" + C.SUPABASE_HOST, KEY));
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
      w("js/routero-config.js", config("https://" + C.SUPABASE_HOST, KEY));
    },
  ],
  [
    "arranque publicado por separado",
    function (w) {
      w("js/99-boot.js", "var a;");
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
  "✓ CSP and headers from herramientas/headers.js → dist/sitio/_headers (valid for Cloudflare Pages; strict, no 'unsafe-inline' in scripts), the code uses no inline scripts or handlers, and the checker detects pilot keys, secrets, source maps, internal files, uncompiled files and inline scripts"
);
