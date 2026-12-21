#!/usr/bin/env node
/* preparar-nativo.js — Ajusta los proyectos que genera `npx cap add android|ios` (carpetas android/ e ios/, que NO se suben al
   repositorio) con lo que Routero necesita. Es idempotente: se puede correr varias veces.
   Uso (desde app-nativa/):  node scripts/preparar-nativo.js [--android] [--ios]     (sin banderas: los dos que existan)

   Android: enlaces de la app (esquema <appId>://), consulta de Star PassPRNT, sin copia de seguridad automática del
            WebView, firma de release leyendo las variables de Codemagic (CM_KEYSTORE_PATH…), versionCode/versionName.
   iOS:     esquema de URL <appId>://, LSApplicationQueriesSchemes (starpassprnt), textos de permisos de cámara y fotos,
            ITSAppUsesNonExemptEncryption=false, número de versión y de compilación.
   Bluetooth: NO se declara ningún permiso ni NSBluetoothAlwaysUsageDescription a propósito. La app no habla con la impresora: abre la app
            Star PassPRNT (esquema starpassprnt://) y esa app maneja el Bluetooth. Si algún día se agrega un plugin Bluetooth propio,
            hay que agregar NSBluetoothAlwaysUsageDescription (iOS) y BLUETOOTH_CONNECT/BLUETOOTH_SCAN con neverForLocation (Android 12+).
   Variables opcionales: ROUTERO_VERSION_NAME (por omisión la de package.json) y ROUTERO_BUILD_NUMBER (por omisión 1). */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const APP = path.join(__dirname, "..");
const identity = require("../identidad.json");
const pkg = require("../package.json");
const versionName = process.env.ROUTERO_VERSION_NAME || pkg.version;
const build = String(parseInt(process.env.ROUTERO_BUILD_NUMBER || "1", 10) || 1);
const wants = process.argv.slice(2);
const all = !wants.includes("--android") && !wants.includes("--ios");

function read(rel) {
  return fs.readFileSync(path.join(APP, rel), "utf8");
}
function write(rel, t) {
  fs.writeFileSync(path.join(APP, rel), t);
}
function existe(rel) {
  return fs.existsSync(path.join(APP, rel));
}
function fails(m) {
  console.error("✗ " + m);
  process.exit(1);
}
function antesDe(text, brand, newOne, rel) {
  const i = text.lastIndexOf(brand);
  if (i < 0) fails(rel + ": no se encontró " + brand + " (¿cambió la plantilla de Capacitor?)");
  return text.slice(0, i) + newOne + text.slice(i);
}

/* ------------------------------ Android ------------------------------ */
function android() {
  const man = "android/app/src/main/AndroidManifest.xml",
    grd = "android/app/build.gradle";
  if (!existe(man)) {
    console.log("· android/ no existe: npx cap add android");
    return;
  }
  let t = read(man);
  if (!new RegExp('applicationId "' + identity.appId.replace(/\./g, "\\.") + '"').test(read(grd)))
    fails("android/ se generó con otro appId. Borre android/ y corra de nuevo: npx cap add android");

  if (!t.includes("routero:enlaces")) {
    t = antesDe(
      t,
      "</activity>",
      "    <!-- routero:enlaces — vuelve a la app desde el correo de Supabase y desde Star PassPRNT (esquema = appId) -->\n" +
        "            <intent-filter>\n" +
        '                <action android:name="android.intent.action.VIEW" />\n' +
        '                <category android:name="android.intent.category.DEFAULT" />\n' +
        '                <category android:name="android.intent.category.BROWSABLE" />\n' +
        '                <data android:scheme="' +
        identity.appId +
        '" />\n' +
        "            </intent-filter>\n\n        ",
      man
    );
    t = antesDe(
      t,
      "</manifest>",
      "    <!-- routero:consulta — Android 11+: permite ver si Star PassPRNT está instalada -->\n" +
        "    <queries>\n" +
        "        <intent>\n" +
        '            <action android:name="android.intent.action.VIEW" />\n' +
        '            <data android:scheme="starpassprnt" />\n' +
        "        </intent>\n" +
        "    </queries>\n",
      man
    );
    t = t.replace('android:allowBackup="true"', 'android:allowBackup="false"');
    write(man, t);
  }

  let g = read(grd);
  if (!g.includes("routero:firma")) {
    g = g
      .replace(/versionCode \d+/, "versionCode " + build)
      .replace(/versionName "[^"]*"/, 'versionName "' + versionName + '"');
    g = g.replace(
      /(\n    buildTypes \{)/,
      "\n    // routero:firma — Codemagic (android_signing) deja la llave en estas variables; sin ellas el release sale sin firmar\n" +
        "    signingConfigs {\n" +
        "        release {\n" +
        '            if (System.getenv("CM_KEYSTORE_PATH")) {\n' +
        '                storeFile file(System.getenv("CM_KEYSTORE_PATH"))\n' +
        '                storePassword System.getenv("CM_KEYSTORE_PASSWORD")\n' +
        '                keyAlias System.getenv("CM_KEY_ALIAS")\n' +
        '                keyPassword System.getenv("CM_KEY_PASSWORD")\n' +
        "            }\n" +
        "        }\n" +
        "    }$1"
    );
    g = g.replace(
      /(release \{\n)(\s+minifyEnabled false)/,
      '$1            if (System.getenv("CM_KEYSTORE_PATH")) { signingConfig signingConfigs.release }\n$2'
    );
    if (!g.includes("signingConfigs.release")) fails(grd + ": no se pudo agregar la firma de release");
    write(grd, g);
  } else {
    g = g
      .replace(/versionCode \d+/, "versionCode " + build)
      .replace(/versionName "[^"]*"/, 'versionName "' + versionName + '"');
    write(grd, g);
  }
  console.log("✓ Android listo (appId " + identity.appId + ", versión " + versionName + " build " + build + ")");
}

/* -------------------------------- iOS -------------------------------- */
function ios() {
  const plist = "ios/App/App/Info.plist",
    pbx = "ios/App/App.xcodeproj/project.pbxproj";
  if (!existe(plist)) {
    console.log("· ios/ no existe: npx cap add ios");
    return;
  }
  let p = read(plist),
    x = read(pbx);
  if (!x.includes("PRODUCT_BUNDLE_IDENTIFIER = " + identity.appId + ";"))
    fails("ios/ se generó con otro appId. Borre ios/ y corra de nuevo: npx cap add ios");

  if (!p.includes("routero:enlaces")) {
    p = antesDe(
      p,
      "</dict>\n</plist>",
      "\t<!-- routero:enlaces -->\n" +
        "\t<key>CFBundleURLTypes</key>\n\t<array>\n\t\t<dict>\n\t\t\t<key>CFBundleURLName</key>\n\t\t\t<string>" +
        identity.appId +
        "</string>\n" +
        "\t\t\t<key>CFBundleURLSchemes</key>\n\t\t\t<array>\n\t\t\t\t<string>" +
        identity.appId +
        "</string>\n\t\t\t</array>\n\t\t</dict>\n\t</array>\n" +
        "\t<key>LSApplicationQueriesSchemes</key>\n\t<array>\n\t\t<string>starpassprnt</string>\n\t</array>\n" +
        "\t<key>NSCameraUsageDescription</key>\n\t<string>Routero uses the camera only when you take a photo of a product or your company logo. / Routero usa la cámara solo cuando usted toma una foto de un producto o del logo de su empresa.</string>\n" +
        "\t<key>NSPhotoLibraryUsageDescription</key>\n\t<string>Routero uses your photos only when you choose an image for a product or your company logo. / Routero usa sus fotos solo cuando usted elige una imagen para un producto o para el logo de su empresa.</string>\n" +
        "\t<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>\n",
      plist
    );
    write(plist, p);
  }
  x = x
    .replace(/MARKETING_VERSION = [^;]+;/g, "MARKETING_VERSION = " + versionName + ";")
    .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, "CURRENT_PROJECT_VERSION = " + build + ";");
  write(pbx, x);
  console.log("✓ iOS listo (Bundle ID " + identity.appId + ", versión " + versionName + " build " + build + ")");
}

if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/.test(identity.appId))
  fails("identidad.json: appId no válido (" + identity.appId + ")");
if (all || wants.includes("--android")) android();
if (all || wants.includes("--ios")) ios();
