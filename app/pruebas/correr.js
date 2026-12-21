/* Corre las pruebas y resume.

   Uso (desde cualquier carpeta):
     node pruebas/correr.js                     las pruebas de Node de la app (pruebas/prueba_*.js y pruebas/prueba_*.test.mjs, estas de node:test): lo de siempre
     node pruebas/correr.js --grupo humo        lo que corre en cada pull request: Node + los recorridos de navegador de humo
     node pruebas/correr.js --grupo completo    lo que bloquea el paso de test a prod: Node + todos los recorridos de navegador
     node pruebas/correr.js --grupo visual      revisiones visuales (informativas)
     node pruebas/correr.js --grupo sql         pruebas SQL en un PostgreSQL desechable (necesita PGURL)

   Opciones (con --grupo):
     --lista              muestra qué correría, en orden, y no corre nada
     --solo node|navegador   solo esa parte del grupo (CI corre cada una en su job)
     --trabajadores N     recorridos de navegador a la vez (por omisión 1). Los que vuelven a armar out/ o dist/ corren siempre solos
     --artefactos DIR     dónde dejar el registro de cada prueba (por omisión, una carpeta temporal fuera del repositorio)
     --sin-armar          no correr `node build.js` antes de los recorridos de navegador (ya está armado)

   Qué hay en cada grupo: pruebas/grupos.js. Los recorridos de navegador son TypeScript (.mts) que Node corre directamente, con
   Playwright (npm ci en app/ y venta/) y Google Chrome. */
"use strict";
var fs = require("fs"),
  os = require("os"),
  path = require("path"),
  cp = require("child_process");

var REPO = path.join(__dirname, "..", "..");
var GROUPS = ["humo", "completo", "visual", "sql"];
/* Qué archivos de pruebas/ son pruebas de Node de la app: prueba_*.js y prueba_*.test.mjs (node:test). Un solo patrón, para correr y para listar. */
var PATRON_NODE = /^prueba_.*(\.test\.mjs|\.js)$/;
function archivosNode() {
  return fs
    .readdirSync(__dirname)
    .filter(function (f) {
      return PATRON_NODE.test(f);
    })
    .sort();
}

/* ---------------- Pruebas de Node de la app: como siempre ---------------- */
function correrNode() {
  var files = archivosNode();
  var failures = 0;
  files.forEach(function (f) {
    var r = cp.spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8" });
    var output = (r.stdout || "") + (r.stderr || "");
    var ok = (output.match(/^✓/gm) || []).length,
      bad = (output.match(/^✗/gm) || []).length;
    var summary =
      output
        .trim()
        .split("\n")
        .filter(function (l) {
          return /✓|✗/.test(l);
        })
        .pop() || "";
    if (/\.test\.mjs$/.test(f)) {
      /* node:test, sin terminal, imprime TAP: "# pass N" y "# fail N" */
      var tap = function (key) {
        var m = output.match(new RegExp("^# " + key + " (\\d+)$", "m"));
        return m ? parseInt(m[1], 10) : 0;
      };
      ok = tap("pass");
      bad = tap("fail");
      summary = "node:test";
    }
    console.log(
      (r.status === 0 ? "OK   " : "FALLA") +
        "  " +
        f +
        "  →  " +
        summary.trim() +
        (ok + bad ? "  (" + ok + " pruebas ✓, " + bad + " ✗)" : "")
    );
    if (r.status !== 0) {
      failures++;
      console.log(
        output
          .split("\n")
          .filter(function (l) {
            return /✗|→|Error|^not ok|^\s+error:/.test(l);
          })
          .join("\n")
      );
    }
  });
  return { archivos: files.length, fallos: failures };
}

/* ---------------- Argumentos ---------------- */
function leerArgumentos(argv) {
  var op = { grupo: null, lista: false, solo: null, trabajadores: 1, artefactos: null, armar: true };
  for (var i = 0; i < argv.length; i++) {
    var a = argv[i];
    if (a === "--grupo") op.grupo = argv[++i];
    else if (a === "--lista") op.lista = true;
    else if (a === "--solo") op.solo = argv[++i];
    else if (a === "--trabajadores") op.trabajadores = parseInt(argv[++i], 10);
    else if (a === "--artefactos") op.artefactos = argv[++i];
    else if (a === "--sin-armar") op.armar = false;
    else throw new Error("opción desconocida: " + a);
  }
  if (op.grupo !== null && GROUPS.indexOf(op.grupo) < 0)
    throw new Error("--grupo debe ser uno de: " + GROUPS.join(", "));
  if (op.grupo === null && (op.lista || op.solo || op.artefactos || argv.indexOf("--trabajadores") >= 0 || !op.armar))
    throw new Error("esa opción necesita --grupo (" + GROUPS.join(", ") + ")");
  if (op.solo !== null && ["node", "navegador"].indexOf(op.solo) < 0)
    throw new Error("--solo debe ser node o navegador");
  if (!(op.trabajadores >= 1)) throw new Error("--trabajadores debe ser un número mayor que 0");
  return op;
}

/* Las entradas de pruebas/grupos.js que tocan a un grupo, con el comando que les corresponde en él. */
function entradasDe(group, only) {
  var map = require("./grupos.js");
  return map
    .filter(function (e) {
      if (group === "visual" || group === "sql") return e.tipo === group;
      if (e.tipo !== "node" && e.tipo !== "navegador") return false;
      if (only && e.tipo !== only) return false;
      return group === "completo" || e.humo === true;
    })
    .map(function (e) {
      return Object.assign({}, e, { cmd: group === "humo" && e.cmdHumo ? e.cmdHumo : e.cmd });
    });
}
function seconds(ms) {
  return (ms / 1000).toFixed(1) + " s";
}

/* Corre un comando con la raíz del repositorio como carpeta, guarda su salida en `registro` y resuelve { estado, ms, salida }. */
function correrComando(cmd, record) {
  return new Promise(function (resolve) {
    var t0 = Date.now(),
      chunks = [];
    var h = cp.spawn(cmd, { cwd: REPO, shell: true, env: process.env });
    h.stdout.on("data", function (d) {
      chunks.push(d);
    });
    h.stderr.on("data", function (d) {
      chunks.push(d);
    });
    h.on("close", function (state) {
      var output = Buffer.concat(chunks).toString("utf8");
      fs.writeFileSync(record, output);
      resolve({ estado: state === null ? 1 : state, ms: Date.now() - t0, salida: output });
    });
  });
}

/* Corre las entradas con `trabajadores` a la vez, en el orden del mapa. Una entrada con `arma` espera a que no quede ninguna
   corriendo y corre sola: vuelve a armar out/ o dist/, que las demás están leyendo. */
function correrEntradas(entries, workers, folder) {
  var results = [],
    queue = entries.slice(),
    activeOnes = 0,
    building = false;
  return new Promise(function (finish) {
    function next() {
      if (!queue.length && !activeOnes) return finish(results);
      while (queue.length && !building && activeOnes < workers) {
        if (queue[0].arma && activeOnes) return; // espera a quedar sola
        var e = queue.shift();
        if (e.arma) building = true;
        activeOnes++;
        throwIt(e);
      }
    }
    function throwIt(e) {
      var record = path.join(folder, e.nombre + ".log");
      correrComando(e.cmd, record).then(function (r) {
        results.push({ entrada: e, estado: r.estado, ms: r.ms, registro: record });
        console.log((r.estado === 0 ? "OK   " : "FALLA") + "  " + e.nombre + "  (" + seconds(r.ms) + ")  " + e.cmd);
        if (r.estado !== 0) {
          var cola40 = r.salida.trimEnd().split("\n").slice(-40).join("\n");
          console.log(cola40.replace(/^/gm, "    "));
          console.log("    registro completo: " + record);
        }
        activeOnes--;
        if (e.arma) building = false;
        next();
      });
    }
    next();
  });
}

function listar(op, entries, withNode) {
  console.log("Grupo " + op.grupo + (op.solo ? " (solo " + op.solo + ")" : "") + ": qué correría, en orden\n");
  if (withNode) {
    console.log(
      "  node       app-node            node app/pruebas/correr.js   (" +
        archivosNode().length +
        " archivos pruebas/prueba_*.js y prueba_*.test.mjs)"
    );
  }
  entries.forEach(function (e) {
    console.log(
      "  " +
        (e.tipo + "         ").slice(0, 10) +
        " " +
        (e.nombre + "                   ").slice(0, 19) +
        " " +
        e.cmd +
        (e.arma ? "   [corre sola: vuelve a armar]" : "")
    );
  });
  console.log("\n" + (entries.length + (withNode ? 1 : 0)) + " entradas. Detalle de cada una: pruebas/grupos.js");
}

async function correrGrupo(op) {
  var entries = entradasDe(op.grupo, op.solo);
  var withNode = (op.grupo === "humo" || op.grupo === "completo") && op.solo !== "navegador";
  if (op.lista) return listar(op, entries, withNode);

  var folder = op.artefactos
    ? path.resolve(op.artefactos)
    : fs.mkdtempSync(path.join(os.tmpdir(), "routero-pruebas-" + op.grupo + "-"));
  fs.mkdirSync(folder, { recursive: true });
  var t0 = Date.now(),
    failures = 0,
    results = [];

  if (withNode) {
    console.log("== Pruebas de Node de la app");
    var rn = correrNode();
    failures += rn.fallos;
  }
  var fromNode = entries.filter(function (e) {
    return e.tipo !== "navegador";
  });
  var fromBrowser = entries.filter(function (e) {
    return e.tipo === "navegador";
  });
  if (fromNode.length) {
    console.log(
      "== " + (op.grupo === "visual" ? "Revisiones visuales" : op.grupo === "sql" ? "SQL" : "Otras pruebas de Node")
    );
    results = results.concat(await correrEntradas(fromNode, 1, folder));
  }
  if (fromBrowser.length) {
    if (op.armar) {
      console.log("== Armado previo: node app/build.js");
      var ra = await correrComando("node app/build.js", path.join(folder, "armado-previo.log"));
      if (ra.estado !== 0) {
        console.log(ra.salida.trimEnd().split("\n").slice(-20).join("\n"));
        console.log("\nEl armado falló: no se corren los recorridos de navegador");
        process.exit(1);
      }
    }
    console.log("== Recorridos de navegador (" + fromBrowser.length + ", " + op.trabajadores + " a la vez)");
    results = results.concat(await correrEntradas(fromBrowser, op.trabajadores, folder));
  }
  var bad = results.filter(function (r) {
    return r.estado !== 0;
  });
  failures += bad.length;
  console.log(
    "\n" +
      (failures
        ? failures + " con fallas" + (bad.length ? ": " + bad.map((r) => r.entrada.nombre).join(", ") : "")
        : "Todo en verde") +
      "  (grupo " +
      op.grupo +
      (op.solo ? ", solo " + op.solo : "") +
      ", " +
      seconds(Date.now() - t0) +
      "; registros en " +
      folder +
      ")"
  );
  process.exit(failures ? 1 : 0);
}

var options;
try {
  options = leerArgumentos(process.argv.slice(2));
} catch (e) {
  console.error(
    "✗ " +
      e.message +
      "\n  Uso: node pruebas/correr.js [--grupo humo|completo|visual|sql] [--lista] [--solo node|navegador] [--trabajadores N] [--artefactos DIR] [--sin-armar]"
  );
  process.exit(2);
}
if (options.grupo === null) {
  var r = correrNode();
  console.log(r.fallos ? "\n" + r.fallos + " archivo(s) con fallas" : "\nTodo en verde");
  process.exit(r.fallos ? 1 : 0);
} else {
  correrGrupo(options);
}
