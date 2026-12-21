/* =====================================================================
   tests/test_permissions.js — Client per-role permissions (pure Node)
   Decision: dispatch SELLS (POS) but does NOT edit the catalog (only the owner).
   Usage: node tests/test_permissions.js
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

prueba("Dispatch sells: enters the POS and Sales, and sees all sales", function () {
  var P = permissions("despacho");
  igual(
    [P.puede("ver:pos"), P.puede("ver:ventas"), P.puede("ventas:todas"), P.puedeRuta({ nombre: "pos", args: [] })],
    [true, true, true, true]
  );
});
prueba(
  "Dispatch does not edit the catalog: no 'catalogo:editar', no create, no product sheet and no product import",
  function () {
    var P = permissions("despacho");
    igual(P.puede("catalogo:editar"), false);
    igual(P.puede("ver:catalogo"), true, "but can look at it");
    igual(P.puedeRuta({ nombre: "catalogo", args: [] }), true);
    igual(P.puedeRuta({ nombre: "catalogo", args: ["nuevo"] }), false);
    igual(P.puedeRuta({ nombre: "catalogo", args: ["un-producto"] }), false);
    igual(P.puedeRuta({ nombre: "config", args: ["importar-productos"] }), false);
  }
);
prueba("Dispatch enters collections and sees any seller's sales, same as the owner", function () {
  ["despacho", "dueno"].forEach(function (role) {
    var P = permissions(role);
    igual(
      [P.puede("ver:pagos"), P.puedeRuta({ nombre: "pagos", args: [] }), P.puede("ventas:todas")],
      [true, true, true]
    );
  });
});
prueba("The owner does edit the catalog, imports products and sees costs", function () {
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
prueba("Seller: sells and views the catalog; does not edit it; driver does not sell", function () {
  var V = permissions("vendedor"),
    C = permissions("chofer");
  igual(
    [V.puede("ver:pos"), V.puede("catalogo:editar"), V.puedeRuta({ nombre: "catalogo", args: ["nuevo"] })],
    [true, false, false]
  );
  igual([C.puede("ver:pos"), C.puede("catalogo:editar")], [false, false]);
});
prueba(
  "Import CSV and Undo the last import: customers with config:importar + clientes:editar, products also with catalogo:editar",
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
      "dispatch: customers yes, products no"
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
    // the same rules LP.importar.canUndo uses (js/29-import.js)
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
      "the code uses those permissions"
    );
  }
);
prueba("Without a session (classic mode) everything is allowed", function () {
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
