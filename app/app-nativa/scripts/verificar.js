#!/usr/bin/env node
/* verificar.js — Comprobaciones SIN SDKs (corren en cualquier computadora y en GitHub/Codemagic).
   Uso (desde app-nativa/):  node scripts/verificar.js [--www] [--nativo]
     (sin banderas)  identidad.json, capacitor.config.js, package.json con versiones fijas, .gitignore sin secretos
     --www           además: www/ existe, trae index.html y todo lo que index.html pide, y NO trae sw.js
     --nativo        además: android/ e ios/ (si existen) usan el mismo appId, esquema, permisos y llaves de firma por variables,
                     y enlazan el plugin de impresión del sistema (@capgo/capacitor-printer)
   Devuelve la lista de problemas; sale con código 1 si hay alguno. También lo usa pruebas/prueba_nativo.js. */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const APP = path.join(__dirname, "..");
const RAIZ = path.join(APP, "..");
const rel = (...p) => path.join(APP, ...p);
const leer = (...p) => fs.readFileSync(rel(...p), "utf8");

function verificar(op) {
  op = op || {};
  const m = [];
  const mal = (t) => m.push(t);

  // identidad
  let id;
  try {
    id = JSON.parse(leer("identidad.json"));
  } catch (e) {
    mal("identidad.json no se puede leer: " + e.message);
    return m;
  }
  if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/.test(id.appId || ""))
    mal("identidad.json: appId no válido (minúsculas, números y puntos; 2+ partes)");
  if (!id.appName || id.appName.length > 30) mal("identidad.json: appName vacío o de más de 30 letras");

  // capacitor.config.js
  let cfg;
  try {
    delete require.cache[rel("capacitor.config.js")];
    cfg = require(rel("capacitor.config.js"));
  } catch (e) {
    mal("capacitor.config.js no carga: " + e.message);
    return m;
  }
  if (cfg.appId !== id.appId) mal("capacitor.config.js: appId distinto al de identidad.json");
  if (cfg.appName !== id.appName) mal("capacitor.config.js: appName distinto al de identidad.json");
  if (cfg.webDir !== "www") mal('capacitor.config.js: webDir debe ser "www"');
  if (cfg.server && cfg.server.url)
    mal("capacitor.config.js: server.url no es para producción (la app debe llevar sus archivos)");
  if (cfg.server && cfg.server.cleartext) mal("capacitor.config.js: server.cleartext no debe usarse");

  // package.json: versiones fijas, todas las de @capacitor en la misma versión mayor.menor.parche donde corresponde
  const pk = JSON.parse(leer("package.json"));
  const todas = Object.assign({}, pk.dependencies, pk.devDependencies);
  Object.keys(todas).forEach((k) => {
    if (!/^\d+\.\d+\.\d+$/.test(todas[k]))
      mal("package.json: " + k + " debe llevar versión exacta (sin ^ ni ~): " + todas[k]);
  });
  ["core", "android", "ios"].forEach((k) => {
    if (todas["@capacitor/cli"] !== todas["@capacitor/" + k])
      mal("package.json: @capacitor/" + k + " y @capacitor/cli deben ser la misma versión");
  });
  if (!fs.existsSync(rel("package-lock.json"))) mal("falta package-lock.json (Codemagic usa npm ci)");
  // System printing (js/12-impresion-sistema.js): AirPrint / Android print framework through @capgo/capacitor-printer
  if (!todas["@capgo/capacitor-printer"])
    mal("package.json: missing @capgo/capacitor-printer (system printing, js/12-impresion-sistema.js)");
  else if (!/^8\./.test(todas["@capgo/capacitor-printer"]))
    mal("package.json: @capgo/capacitor-printer must be the 8.x line (Capacitor 8)");
  else {
    try {
      const lock = JSON.parse(leer("package-lock.json"));
      const v = lock.packages && lock.packages["node_modules/@capgo/capacitor-printer"];
      if (!v || v.version !== todas["@capgo/capacitor-printer"])
        mal(
          "package-lock.json: @capgo/capacitor-printer is not " +
            todas["@capgo/capacitor-printer"] +
            " (run npm install in app-nativa)"
        );
    } catch (e) {
      /* the missing lock file is reported above */
    }
  }

  // nada secreto en el repositorio
  const gi = leer(".gitignore");
  ["*.keystore", "*.jks", "*.p8", "*.p12", "*.mobileprovision", "android/", "ios/", "www/"].forEach((x) => {
    if (!gi.includes(x)) mal(".gitignore de app-nativa no excluye " + x);
  });

  // imágenes fuente
  ["icon-only", "icon-foreground", "icon-background", "splash", "splash-dark"].forEach((n) => {
    if (!fs.existsSync(rel("assets", n + ".png"))) mal("falta assets/" + n + ".png (node scripts/generar-recursos.js)");
  });

  // codemagic.yaml (en la raíz del repositorio) debe usar el mismo appId y no llevar secretos
  const cmPath = path.join(APP, "..", "..", "codemagic.yaml");
  if (fs.existsSync(cmPath)) {
    const cm = fs.readFileSync(cmPath, "utf8");
    if (!cm.includes("bundle_identifier: " + id.appId))
      mal("codemagic.yaml: bundle_identifier debe ser " + id.appId + " (igual que identidad.json)");
    if (/BEGIN (RSA |EC |)PRIVATE KEY|-----BEGIN|AIza[0-9A-Za-z_-]{20}/.test(cm))
      mal("codemagic.yaml parece llevar una llave o secreto escrito");
  }

  if (op.www) {
    const www = rel("www");
    if (!fs.existsSync(path.join(www, "index.html"))) mal("www/index.html no existe: corra npm run web");
    else {
      if (fs.existsSync(path.join(www, "sw.js"))) mal("www/sw.js no debe existir dentro de la app");
      const html = fs.readFileSync(path.join(www, "index.html"), "utf8");
      const pedidos = [];
      html.replace(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi, (_, u) => {
        if (!/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u))
          pedidos.push(decodeURIComponent(u.split(/[?#]/)[0]).replace(/^\.\//, ""));
        return _;
      });
      pedidos.forEach((p) => {
        if (!fs.existsSync(path.join(www, p))) mal("www no tiene " + p + " (lo pide index.html)");
      });
      // Compiled site (build.js): the app is one js/app.<hash>.js that carries js/17-nativo.js and the generated configuration
      const appJS = pedidos.find((p) => /^js\/app\.[0-9a-f]{10}\.js$/.test(p));
      if (!appJS) mal("index.html no carga el archivo compilado js/app.<hash>.js (node build.js)");
      else if (fs.existsSync(path.join(www, appJS))) {
        const js = fs.readFileSync(path.join(www, appJS), "utf8");
        if (!/LP\.nativo\s*=/.test(js)) mal(appJS + " no lleva js/17-nativo.js");
        if (!/LP_SUPABASE\s*=\s*null/.test(js) || !/ROUTERO\s*=[^;]*sb_publishable_/.test(js))
          mal(
            "www no tiene la configuración con inicio de sesión de Routero (build con ROUTERO_PUBLICO=1 y ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY)"
          );
      }
      ["js/supabase-config.js", "js/routero-config.js", "js/99-arranque.js"].forEach((p) => {
        if (fs.existsSync(path.join(www, p)))
          mal("www/" + p + " no debe existir por separado (va dentro del archivo compilado)");
      });
      ["legal/privacidad.html", "legal/terminos.html"].forEach((p) => {
        if (!fs.existsSync(path.join(www, p))) mal("www no tiene " + p);
      });
      // S-16: sin cabeceras HTTP, la CSP viaja como <meta> en cada página (la misma de la web, sin frame-ancestors)
      const esperada = require(path.join(RAIZ, "herramientas", "cabeceras.js")).cspMeta();
      (function paginas(dir) {
        fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
          const f = path.join(dir, e.name);
          if (e.isDirectory()) return paginas(f);
          if (!/\.html$/i.test(e.name)) return;
          const t = fs.readFileSync(f, "utf8"),
            m = /<meta\s+http-equiv\s*=\s*"Content-Security-Policy"\s+content\s*=\s*"([^"]*)"/i.exec(t);
          const r = path.relative(www, f);
          if (!m) mal("www/" + r + " no lleva la Content-Security-Policy como <meta> (node scripts/preparar-web.js)");
          else if (m[1] !== esperada)
            mal("www/" + r + ": la CSP no es la de herramientas/cabeceras.js (sin frame-ancestors)");
          else if (/frame-ancestors/i.test(m[1])) mal("www/" + r + ": frame-ancestors no funciona en <meta>");
          else if (t.search(/<script\b/i) >= 0 && t.search(/<script\b/i) < t.search(/Content-Security-Policy/i))
            mal("www/" + r + ": la CSP debe ir antes de cualquier <script>");
        });
      })(www);
      // S-12: la app de las tiendas no lleva fotos ni datos de empresas reales
      if (fs.existsSync(path.join(www, "datos-empresas")))
        mal(
          "www/datos-empresas existe: la app nativa no debe llevar datos de empresas reales (corra npm run web: usa ROUTERO_PUBLICO=1)"
        );
    }
  }

  if (op.nativo) {
    const man = rel("android/app/src/main/AndroidManifest.xml"),
      grd = rel("android/app/build.gradle");
    if (fs.existsSync(man)) {
      const t = fs.readFileSync(man, "utf8"),
        g = fs.readFileSync(grd, "utf8");
      if (!t.includes('<data android:scheme="' + id.appId + '" />'))
        mal("AndroidManifest: falta el esquema " + id.appId + " (node scripts/preparar-nativo.js)");
      if (!t.includes('android:scheme="starpassprnt"')) mal("AndroidManifest: falta <queries> de starpassprnt");
      const ajustes = rel("android/capacitor.settings.gradle");
      if (fs.existsSync(ajustes) && !fs.readFileSync(ajustes, "utf8").includes(":capgo-capacitor-printer"))
        mal("android/capacitor.settings.gradle: the printer plugin is not linked (npx cap sync android)");
      if (/BLUETOOTH_(CONNECT|SCAN)|android\.permission\.BLUETOOTH\b/.test(t))
        mal(
          "AndroidManifest: Bluetooth permissions are declared but the app does not use Bluetooth (TIENDAS.md, sec. 7)"
        );
      const vg = path.join(APP, "android", "variables.gradle");
      if (fs.existsSync(vg)) {
        const v = fs.readFileSync(vg, "utf8");
        [/targetSdkVersion\s*=\s*(\d+)/, /compileSdkVersion\s*=\s*(\d+)/].forEach((re) => {
          const m2 = re.exec(v);
          if (!m2 || +m2[1] < 36)
            mal(
              "android/variables.gradle: targetSdk y compileSdk deben ser 36 o más (Google Play, apps nuevas desde 31-ago-2026)"
            );
        });
      }
      if (!g.includes('applicationId "' + id.appId + '"'))
        mal("build.gradle: applicationId distinto de identidad.json");
      if (!/CM_KEYSTORE_PATH/.test(g)) mal("build.gradle: sin firma de release por variables de Codemagic");
      if (/storePassword\s+["'][^$]/.test(g)) mal("build.gradle: hay una contraseña escrita en el archivo");
    }
    const plist = rel("ios/App/App/Info.plist");
    if (fs.existsSync(plist)) {
      const t = fs.readFileSync(plist, "utf8");
      [
        "NSCameraUsageDescription",
        "NSPhotoLibraryUsageDescription",
        "LSApplicationQueriesSchemes",
        "CFBundleURLSchemes",
        "ITSAppUsesNonExemptEncryption",
      ].forEach((k) => {
        if (!t.includes(k)) mal("Info.plist: falta " + k + " (node scripts/preparar-nativo.js)");
      });
      if (!t.includes("<string>" + id.appId + "</string>")) mal("Info.plist: el esquema de URL no es " + id.appId);
      if (/NSBluetooth(Always|Peripheral)UsageDescription/.test(t))
        mal("Info.plist: Bluetooth usage text is declared but the app does not use Bluetooth (TIENDAS.md, sec. 7)");
      const spm = rel("ios/App/CapApp-SPM/Package.swift"),
        pod = rel("ios/App/Podfile");
      const ios =
        (fs.existsSync(spm) ? fs.readFileSync(spm, "utf8") : "") +
        (fs.existsSync(pod) ? fs.readFileSync(pod, "utf8") : "");
      if (ios && !/CapgoCapacitorPrinter/.test(ios)) mal("ios: the printer plugin is not linked (npx cap sync ios)");
    }
  }
  return m;
}

module.exports = { verificar };
if (require.main === module) {
  const a = process.argv.slice(2);
  const problemas = verificar({ www: a.includes("--www"), nativo: a.includes("--nativo") });
  if (problemas.length) {
    problemas.forEach((p) => console.error("✗ " + p));
    process.exit(1);
  }
  console.log("✓ app-nativa verificada" + (a.length ? " (" + a.join(" ") + ")" : ""));
}
