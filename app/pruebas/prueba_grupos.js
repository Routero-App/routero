/* =====================================================================
   pruebas/prueba_grupos.js — El mapa de las pruebas está completo (Node puro)
   pruebas/grupos.js dice qué corre en cada grupo y CI corre los grupos, así que un recorrido que no esté en el mapa no corre
   nunca. Esta prueba falla si:
     - un comando del mapa nombra un archivo que no existe;
     - hay un recorrido de navegador (pruebas/e2e_*.mts, pruebas/prueba_*.mts, pruebas/visual/*.mts) que ninguna entrada corre;
     - dos entradas se llaman igual, o falta el grupo de humo, o una prueba que vuelve a armar no está marcada con `arma`;
     - el flujo de CI deja de correr los grupos con el corredor.
   Uso: node pruebas/prueba_grupos.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path");
var APP = path.join(__dirname, ".."),
  REPO = path.join(APP, "..");
var map = require("./grupos.js");

var ok = 0,
  bad = 0;
function prueba(name, f) {
  try {
    f();
    ok++;
    console.log("✓ " + name);
  } catch (e) {
    bad++;
    console.log("✗ " + name + " → " + e.message);
  }
}
function cierto(c, m) {
  if (!c) throw new Error(m || "condición falsa");
}
function archivosDe(cmd) {
  return cmd.split(/\s+/).filter(function (p) {
    return /\.(mts|py|js|sh)$/.test(p);
  });
}

prueba("cada entrada tiene nombre único, tipo conocido y un comando cuyo archivo existe", function () {
  var seen = {};
  map.forEach(function (e) {
    cierto(e.nombre && !seen[e.nombre], "nombre repetido o vacío: " + e.nombre);
    seen[e.nombre] = true;
    cierto(["node", "navegador", "visual", "sql"].indexOf(e.tipo) >= 0, e.nombre + ": tipo desconocido " + e.tipo);
    cierto(e.cubre && e.cubre.length > 10, e.nombre + ": falta decir qué cubre");
    [e.cmd, e.cmdHumo].filter(Boolean).forEach(function (cmd) {
      var files = archivosDe(cmd);
      cierto(files.length === 1, e.nombre + ": el comando debe nombrar un archivo: " + cmd);
      cierto(fs.existsSync(path.join(REPO, files[0])), e.nombre + ": no existe " + files[0]);
    });
    if (e.cmdHumo) cierto(e.humo === true, e.nombre + ": cmdHumo sin humo");
    if (e.cmdHumo) cierto(archivosDe(e.cmdHumo)[0] === archivosDe(e.cmd)[0], e.nombre + ": cmdHumo corre otro archivo");
  });
});

prueba("ningún recorrido de navegador queda fuera del mapa", function () {
  var inMap = {};
  map.forEach(function (e) {
    inMap[archivosDe(e.cmd)[0]] = true;
  });
  var missingOnes = [];
  [
    ["app/pruebas", /^(e2e_.*|prueba_.*)\.(mts|py)$/],
    ["app/pruebas/visual", /\.(mts|py)$/],
    ["venta/pruebas", /^(e2e_.*|prueba_.*)\.(mts|py)$/],
  ].forEach(function (par) {
    fs.readdirSync(path.join(REPO, par[0])).forEach(function (f) {
      if (par[1].test(f) && !inMap[par[0] + "/" + f]) missingOnes.push(par[0] + "/" + f);
    });
  });
  cierto(!missingOnes.length, "sin clasificar en pruebas/grupos.js: " + missingOnes.join(", "));
});

prueba("las pruebas que vuelven a armar out/ o dist/ están marcadas para correr solas", function () {
  map
    .filter(function (e) {
      return e.tipo === "navegador" && /^app\/pruebas\//.test(archivosDe(e.cmd)[0]);
    })
    .forEach(function (e) {
      var font = fs.readFileSync(path.join(REPO, archivosDe(e.cmd)[0]), "utf8");
      var builds =
        /(execFileSync|spawnSync)\(\s*"node",\s*\["(build\.js|herramientas\/build-pages\.js)"/.test(font) ||
        /import \{[^}]*(asegurarSitio|reconstruirLocal)[^}]*\} from "\.\/e2e_csp\.mts"/.test(font);
      cierto(!builds || e.arma === true, e.nombre + ": corre build.js y no está marcada con arma");
      cierto(builds || !e.arma, e.nombre + ": marcada con arma y no vuelve a armar");
    });
});

prueba("el grupo de humo cubre lo que debe correr en cada pull request", function () {
  var smoke = map
    .filter(function (e) {
      return e.humo;
    })
    .map(function (e) {
      return e.nombre;
    });
  ["armado", "recorrido-index", "pos", "login", "legal", "sync-compacto", "accesibilidad", "csp"].forEach(function (n) {
    cierto(smoke.indexOf(n) >= 0, "falta en humo: " + n);
  });
});

prueba("CI corre los grupos con el corredor", function () {
  var yml = fs.readFileSync(path.join(REPO, ".github/workflows/pruebas.yml"), "utf8");
  [
    "--grupo humo --solo navegador",
    "--grupo completo --solo navegador",
    "--grupo visual",
    "supabase/pruebas/sql.sh",
  ].forEach(function (t) {
    cierto(yml.indexOf(t) >= 0, ".github/workflows/pruebas.yml ya no contiene: " + t);
  });
});

console.log(
  (bad ? "✗ " : "✓ ") + "Mapa de pruebas: " + ok + " comprobaciones en verde" + (bad ? ", " + bad + " con fallas" : "")
);
process.exit(bad ? 1 : 0);
