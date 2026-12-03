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
   Playwright (npm ci en app/ y venta/) y Google Chrome. Solo fotos-emparejar usa Python 3 (sin paquetes): su intérprete se
   elige con la variable PYTHON (por omisión python3). */
"use strict";
var fs = require("fs"),
  os = require("os"),
  path = require("path"),
  cp = require("child_process");

var REPO = path.join(__dirname, "..", "..");
var GRUPOS = ["humo", "completo", "visual", "sql"];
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
  var archivos = archivosNode();
  var fallos = 0;
  archivos.forEach(function (f) {
    var r = cp.spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8" });
    var salida = (r.stdout || "") + (r.stderr || "");
    var bien = (salida.match(/^✓/gm) || []).length,
      malas = (salida.match(/^✗/gm) || []).length;
    var resumen =
      salida
        .trim()
        .split("\n")
        .filter(function (l) {
          return /✓|✗/.test(l);
        })
        .pop() || "";
    if (/\.test\.mjs$/.test(f)) {
      /* node:test, sin terminal, imprime TAP: "# pass N" y "# fail N" */
      var tap = function (clave) {
        var m = salida.match(new RegExp("^# " + clave + " (\\d+)$", "m"));
        return m ? parseInt(m[1], 10) : 0;
      };
      bien = tap("pass");
      malas = tap("fail");
      resumen = "node:test";
    }
    console.log(
      (r.status === 0 ? "OK   " : "FALLA") +
        "  " +
        f +
        "  →  " +
        resumen.trim() +
        (bien + malas ? "  (" + bien + " pruebas ✓, " + malas + " ✗)" : "")
    );
    if (r.status !== 0) {
      fallos++;
      console.log(
        salida
          .split("\n")
          .filter(function (l) {
            return /✗|→|Error|^not ok|^\s+error:/.test(l);
          })
          .join("\n")
      );
    }
  });
  return { archivos: archivos.length, fallos: fallos };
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
  if (op.grupo !== null && GRUPOS.indexOf(op.grupo) < 0)
    throw new Error("--grupo debe ser uno de: " + GRUPOS.join(", "));
  if (op.grupo === null && (op.lista || op.solo || op.artefactos || argv.indexOf("--trabajadores") >= 0 || !op.armar))
    throw new Error("esa opción necesita --grupo (" + GRUPOS.join(", ") + ")");
  if (op.solo !== null && ["node", "navegador"].indexOf(op.solo) < 0)
    throw new Error("--solo debe ser node o navegador");
  if (!(op.trabajadores >= 1)) throw new Error("--trabajadores debe ser un número mayor que 0");
  return op;
}

/* Las entradas de pruebas/grupos.js que tocan a un grupo, con el comando que les corresponde en él. */
function entradasDe(grupo, solo) {
  var mapa = require("./grupos.js");
  return mapa
    .filter(function (e) {
      if (grupo === "visual" || grupo === "sql") return e.tipo === grupo;
      if (e.tipo !== "node" && e.tipo !== "navegador") return false;
      if (solo && e.tipo !== solo) return false;
      return grupo === "completo" || e.humo === true;
    })
    .map(function (e) {
      return Object.assign({}, e, { cmd: grupo === "humo" && e.cmdHumo ? e.cmdHumo : e.cmd });
    });
}
function comando(cmd) {
  return cmd.replace(/^python /, (process.env.PYTHON || "python3") + " ");
}
function segundos(ms) {
  return (ms / 1000).toFixed(1) + " s";
}

/* Corre un comando con la raíz del repositorio como carpeta, guarda su salida en `registro` y resuelve { estado, ms, salida }. */
function correrComando(cmd, registro) {
  return new Promise(function (resolver) {
    var t0 = Date.now(),
      trozos = [];
    var h = cp.spawn(comando(cmd), { cwd: REPO, shell: true, env: process.env });
    h.stdout.on("data", function (d) {
      trozos.push(d);
    });
    h.stderr.on("data", function (d) {
      trozos.push(d);
    });
    h.on("close", function (estado) {
      var salida = Buffer.concat(trozos).toString("utf8");
      fs.writeFileSync(registro, salida);
      resolver({ estado: estado === null ? 1 : estado, ms: Date.now() - t0, salida: salida });
    });
  });
}

/* Corre las entradas con `trabajadores` a la vez, en el orden del mapa. Una entrada con `arma` espera a que no quede ninguna
   corriendo y corre sola: vuelve a armar out/ o dist/, que las demás están leyendo. */
function correrEntradas(entradas, trabajadores, carpeta) {
  var resultados = [],
    cola = entradas.slice(),
    activas = 0,
    armando = false;
  return new Promise(function (terminar) {
    function siguiente() {
      if (!cola.length && !activas) return terminar(resultados);
      while (cola.length && !armando && activas < trabajadores) {
        if (cola[0].arma && activas) return; // espera a quedar sola
        var e = cola.shift();
        if (e.arma) armando = true;
        activas++;
        lanzar(e);
      }
    }
    function lanzar(e) {
      var registro = path.join(carpeta, e.nombre + ".log");
      correrComando(e.cmd, registro).then(function (r) {
        resultados.push({ entrada: e, estado: r.estado, ms: r.ms, registro: registro });
        console.log((r.estado === 0 ? "OK   " : "FALLA") + "  " + e.nombre + "  (" + segundos(r.ms) + ")  " + e.cmd);
        if (r.estado !== 0) {
          var cola40 = r.salida.trimEnd().split("\n").slice(-40).join("\n");
          console.log(cola40.replace(/^/gm, "    "));
          console.log("    registro completo: " + registro);
        }
        activas--;
        if (e.arma) armando = false;
        siguiente();
      });
    }
    siguiente();
  });
}

function listar(op, entradas, conNode) {
  console.log("Grupo " + op.grupo + (op.solo ? " (solo " + op.solo + ")" : "") + ": qué correría, en orden\n");
  if (conNode) {
    console.log(
      "  node       app-node            node app/pruebas/correr.js   (" +
        archivosNode().length +
        " archivos pruebas/prueba_*.js y prueba_*.test.mjs)"
    );
  }
  entradas.forEach(function (e) {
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
  console.log("\n" + (entradas.length + (conNode ? 1 : 0)) + " entradas. Detalle de cada una: pruebas/grupos.js");
}

async function correrGrupo(op) {
  var entradas = entradasDe(op.grupo, op.solo);
  var conNode = (op.grupo === "humo" || op.grupo === "completo") && op.solo !== "navegador";
  if (op.lista) return listar(op, entradas, conNode);

  var carpeta = op.artefactos
    ? path.resolve(op.artefactos)
    : fs.mkdtempSync(path.join(os.tmpdir(), "routero-pruebas-" + op.grupo + "-"));
  fs.mkdirSync(carpeta, { recursive: true });
  var t0 = Date.now(),
    fallos = 0,
    resultados = [];

  if (conNode) {
    console.log("== Pruebas de Node de la app");
    var rn = correrNode();
    fallos += rn.fallos;
  }
  var deNode = entradas.filter(function (e) {
    return e.tipo !== "navegador";
  });
  var deNavegador = entradas.filter(function (e) {
    return e.tipo === "navegador";
  });
  if (deNode.length) {
    console.log(
      "== " + (op.grupo === "visual" ? "Revisiones visuales" : op.grupo === "sql" ? "SQL" : "Otras pruebas de Node")
    );
    resultados = resultados.concat(await correrEntradas(deNode, 1, carpeta));
  }
  if (deNavegador.length) {
    if (op.armar) {
      console.log("== Armado previo: node app/build.js");
      var ra = await correrComando("node app/build.js", path.join(carpeta, "armado-previo.log"));
      if (ra.estado !== 0) {
        console.log(ra.salida.trimEnd().split("\n").slice(-20).join("\n"));
        console.log("\nEl armado falló: no se corren los recorridos de navegador");
        process.exit(1);
      }
    }
    console.log("== Recorridos de navegador (" + deNavegador.length + ", " + op.trabajadores + " a la vez)");
    resultados = resultados.concat(await correrEntradas(deNavegador, op.trabajadores, carpeta));
  }
  var malas = resultados.filter(function (r) {
    return r.estado !== 0;
  });
  fallos += malas.length;
  console.log(
    "\n" +
      (fallos
        ? fallos + " con fallas" + (malas.length ? ": " + malas.map((r) => r.entrada.nombre).join(", ") : "")
        : "Todo en verde") +
      "  (grupo " +
      op.grupo +
      (op.solo ? ", solo " + op.solo : "") +
      ", " +
      segundos(Date.now() - t0) +
      "; registros en " +
      carpeta +
      ")"
  );
  process.exit(fallos ? 1 : 0);
}

var opciones;
try {
  opciones = leerArgumentos(process.argv.slice(2));
} catch (e) {
  console.error(
    "✗ " +
      e.message +
      "\n  Uso: node pruebas/correr.js [--grupo humo|completo|visual|sql] [--lista] [--solo node|navegador] [--trabajadores N] [--artefactos DIR] [--sin-armar]"
  );
  process.exit(2);
}
if (opciones.grupo === null) {
  var r = correrNode();
  console.log(r.fallos ? "\n" + r.fallos + " archivo(s) con fallas" : "\nTodo en verde");
  process.exit(r.fallos ? 1 : 0);
} else {
  correrGrupo(opciones);
}
