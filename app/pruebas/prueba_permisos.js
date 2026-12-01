/* =====================================================================
   pruebas/prueba_permisos.js — Permisos por rol del cliente (Node puro)
   Decisión: el despacho VENDE (POS) pero NO edita el catálogo (solo el dueño).
   Uso: node pruebas/prueba_permisos.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var RAIZ = path.join(__dirname, "..");
var ok = 0,
  mal = 0,
  cola = [];
function prueba(n, f) {
  cola.push([n, f]);
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}

function permisos(rol) {
  var ctx = { console: console, document: { body: { classList: { toggle: function () {} } } } };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  vm.runInContext(fs.readFileSync(path.join(RAIZ, "public/js/06-permisos.js"), "utf8"), ctx, {
    filename: "public/js/06-permisos.js",
  });
  if (rol) ctx.LP.permisos.poner({ rol: rol, empresaId: "e", usuarioId: "u", nombre: "N" });
  return ctx.LP.permisos;
}

prueba("Despacho vende: entra al POS y a Ventas, y ve todas las ventas", function () {
  var P = permisos("despacho");
  igual(
    [P.puede("ver:pos"), P.puede("ver:ventas"), P.puede("ventas:todas"), P.puedeRuta({ nombre: "pos", args: [] })],
    [true, true, true, true]
  );
});
prueba(
  "Despacho no edita el catálogo: sin 'catalogo:editar', sin alta, sin ficha de producto y sin importar productos",
  function () {
    var P = permisos("despacho");
    igual(P.puede("catalogo:editar"), false);
    igual(P.puede("ver:catalogo"), true, "sí puede mirarlo");
    igual(P.puedeRuta({ nombre: "catalogo", args: [] }), true);
    igual(P.puedeRuta({ nombre: "catalogo", args: ["nuevo"] }), false);
    igual(P.puedeRuta({ nombre: "catalogo", args: ["un-producto"] }), false);
    igual(P.puedeRuta({ nombre: "config", args: ["importar-productos"] }), false);
  }
);
prueba("Despacho entra a cobros y ve ventas de cualquier vendedor, igual que el dueno", function () {
  ["despacho", "dueno"].forEach(function (rol) {
    var P = permisos(rol);
    igual(
      [P.puede("ver:pagos"), P.puedeRuta({ nombre: "pagos", args: [] }), P.puede("ventas:todas")],
      [true, true, true]
    );
  });
});
prueba("El dueño sí edita el catálogo, importa productos y ve costos", function () {
  var P = permisos("dueno");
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
  var V = permisos("vendedor"),
    C = permisos("chofer");
  igual(
    [V.puede("ver:pos"), V.puede("catalogo:editar"), V.puedeRuta({ nombre: "catalogo", args: ["nuevo"] })],
    [true, false, false]
  );
  igual([C.puede("ver:pos"), C.puede("catalogo:editar")], [false, false]);
});
prueba(
  "Importar CSV y Deshacer la última importación: clientes con config:importar + clientes:editar, productos además con catalogo:editar",
  function () {
    var D = permisos("despacho"),
      O = permisos("dueno"),
      V = permisos("vendedor");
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
    // las mismas reglas que usa LP.importar.puedeDeshacer (js/29-importar.js)
    function puedeDeshacer(P, entidad) {
      return P.puede("config:importar") && P.puede(entidad === "clientes" ? "clientes:editar" : "catalogo:editar");
    }
    igual(
      [
        puedeDeshacer(D, "clientes"),
        puedeDeshacer(D, "productos"),
        puedeDeshacer(O, "productos"),
        puedeDeshacer(V, "clientes"),
      ],
      [true, false, true, false]
    );
    var src = fs.readFileSync(path.join(RAIZ, "public/js/29-importar.js"), "utf8");
    igual(
      /config:importar/.test(src) && /clientes:editar/.test(src) && /catalogo:editar/.test(src),
      true,
      "el código usa esos permisos"
    );
  }
);
prueba("Sin sesión (modo de siempre) se puede todo", function () {
  var P = permisos(null);
  igual([P.puede("catalogo:editar"), P.puedeRuta({ nombre: "catalogo", args: ["nuevo"] })], [true, true]);
});

(function siguiente(i) {
  if (i >= cola.length) {
    console.log("\n" + ok + " ✓   " + mal + " ✗");
    process.exit(mal ? 1 : 0);
  }
  Promise.resolve()
    .then(cola[i][1])
    .then(
      function () {
        ok++;
        console.log("✓ " + cola[i][0]);
      },
      function (e) {
        mal++;
        console.log("✗ " + cola[i][0] + "\n    → " + (e && e.message));
      }
    )
    .then(function () {
      siguiente(i + 1);
    });
})(0);
