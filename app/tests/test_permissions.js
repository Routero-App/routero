/* =====================================================================
   tests/test_permissions.js — Permisos por rol del cliente (Node puro)
   Decisión: el despacho VENDE (POS) pero NO edita el catálogo (solo el dueño).
   Uso: node tests/test_permissions.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var ROOT = path.join(__dirname, "..");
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

function permissions(role) {
  var ctx = { console: console, document: { body: { classList: { toggle: function () {} } } } };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "public/js/06-permissions.js"), "utf8"), ctx, {
    filename: "public/js/06-permissions.js",
  });
  if (role) ctx.LP.permisos.poner({ rol: role, empresaId: "e", usuarioId: "u", nombre: "N" });
  return ctx.LP.permisos;
}

prueba("Despacho vende: entra al POS y a Ventas, y ve todas las ventas", function () {
  var P = permissions("despacho");
  igual(
    [P.puede("ver:pos"), P.puede("ver:ventas"), P.puede("ventas:todas"), P.puedeRuta({ nombre: "pos", args: [] })],
    [true, true, true, true]
  );
});
prueba(
  "Despacho no edita el catálogo: sin 'catalogo:editar', sin alta, sin ficha de producto y sin importar productos",
  function () {
    var P = permissions("despacho");
    igual(P.puede("catalogo:editar"), false);
    igual(P.puede("ver:catalogo"), true, "sí puede mirarlo");
    igual(P.puedeRuta({ nombre: "catalogo", args: [] }), true);
    igual(P.puedeRuta({ nombre: "catalogo", args: ["nuevo"] }), false);
    igual(P.puedeRuta({ nombre: "catalogo", args: ["un-producto"] }), false);
    igual(P.puedeRuta({ nombre: "config", args: ["importar-productos"] }), false);
  }
);
prueba("Despacho entra a cobros y ve ventas de cualquier vendedor, igual que el dueno", function () {
  ["despacho", "dueno"].forEach(function (role) {
    var P = permissions(role);
    igual(
      [P.puede("ver:pagos"), P.puedeRuta({ nombre: "pagos", args: [] }), P.puede("ventas:todas")],
      [true, true, true]
    );
  });
});
prueba("El dueño sí edita el catálogo, importa productos y ve costos", function () {
  var P = permissions("dueno");
  igual(
    [
      P.puede("catalogo:editar"),
      P.puede("costos:ver"),
      P.puedeRuta({ nombre: "catalogo", args: ["nuevo"] }),
      P.puedeRuta({ nombre: "config", args: ["importar-productos"] }),
    ],
    [true, true, true, true]
  );
});
prueba("Vendedor: vende y mira el catálogo; no lo edita; chofer no vende", function () {
  var V = permissions("vendedor"),
    C = permissions("chofer");
  igual(
    [V.puede("ver:pos"), V.puede("catalogo:editar"), V.puedeRuta({ nombre: "catalogo", args: ["nuevo"] })],
    [true, false, false]
  );
  igual([C.puede("ver:pos"), C.puede("catalogo:editar")], [false, false]);
});
prueba(
  "Importar CSV y Deshacer la última importación: clientes con config:importar + clientes:editar, productos además con catalogo:editar",
  function () {
    var D = permissions("despacho"),
      O = permissions("dueno"),
      V = permissions("vendedor");
    igual(
      [
        D.puedeRuta({ nombre: "config", args: ["importar-clientes"] }),
        D.puedeRuta({ nombre: "config", args: ["importar-productos"] }),
      ],
      [true, false],
      "despacho: clientes sí, productos no"
    );
    igual(
      [
        O.puedeRuta({ nombre: "config", args: ["importar-clientes"] }),
        O.puedeRuta({ nombre: "config", args: ["importar-productos"] }),
      ],
      [true, true]
    );
    igual(
      [V.puede("config:importar"), V.puedeRuta({ nombre: "config", args: ["importar-clientes"] })],
      [false, false],
      "el vendedor no importa ni deshace"
    );
    // las mismas reglas que usa LP.importar.puedeDeshacer (js/29-import.js)
    function canUndo(P, entity) {
      return P.puede("config:importar") && P.puede(entity === "clientes" ? "clientes:editar" : "catalogo:editar");
    }
    igual(
      [canUndo(D, "clientes"), canUndo(D, "productos"), canUndo(O, "productos"), canUndo(V, "clientes")],
      [true, false, true, false]
    );
    var src = fs.readFileSync(path.join(ROOT, "public/js/29-import.js"), "utf8");
    igual(
      /config:importar/.test(src) && /clientes:editar/.test(src) && /catalogo:editar/.test(src),
      true,
      "el código usa esos permisos"
    );
  }
);
prueba("Sin sesión (modo de siempre) se puede todo", function () {
  var P = permissions(null);
  igual([P.puede("catalogo:editar"), P.puedeRuta({ nombre: "catalogo", args: ["nuevo"] })], [true, true]);
});

(function next(i) {
  if (i >= queue.length) {
    console.log("\n" + ok + " ✓   " + bad + " ✗");
    process.exit(bad ? 1 : 0);
  }
  Promise.resolve()
    .then(queue[i][1])
    .then(
      function () {
        ok++;
        console.log("✓ " + queue[i][0]);
      },
      function (e) {
        bad++;
        console.log("✗ " + queue[i][0] + "\n    → " + (e && e.message));
      }
    )
    .then(function () {
      next(i + 1);
    });
})(0);
