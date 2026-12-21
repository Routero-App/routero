/* =====================================================================
   tests/test_profiles.js — Client profiles and permissions (pure Node)
   - permissions come from the session's PROFILE (not the role) and without a session everything is allowed
   - the catalog and the sample profiles match the migration (a single source of truth)
   - sales scope by PERSON (creadaPor) and by the company's day, never by name (finding 3)
   - a payment from the customer record is only split among the tickets that person can collect (finding 4)
   - a void Routero rejects is reverted on the device (finding 5)
   Usage: node tests/test_profiles.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var ROOT = path.join(__dirname, "..");
var ok = 0,
  bad = 0,
  queue = [];
function check(n, f) {
  queue.push([n, f]);
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " expected " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "false condition");
}
function lanza(fn, text) {
  try {
    fn();
  } catch (e) {
    if (text && e.message.indexOf(text) < 0) throw new Error("error distinto: " + e.message);
    return;
  }
  throw new Error("did not throw");
}

async function mundo() {
  var ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    Date: Date,
    Math: Math,
    JSON: JSON,
    Intl: Intl,
    document: { body: { classList: { toggle: function () {} } } },
  };
  ctx.window = ctx;
  ctx.LP_SIN_ASISTENTE = true;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  [
    "public/js/02-util.js",
    "tests/test-data/00-seed-data.js",
    "public/js/01-store.js",
    "public/js/06-permissions.js",
  ].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  });
  await ctx.LP.datos.iniciar();
  return ctx.LP;
}
var COMPANY = "e0000000-0000-4000-8000-000000000001",
  YO = "a0000000-0000-4000-8000-000000000001",
  OTHER = "a0000000-0000-4000-8000-000000000002";
function session(LP, profileValue, extra) {
  LP.permisos.poner(
    Object.assign(
      { rol: null, empresaId: COMPANY, usuarioId: YO, nombre: "Ana", empresa: "E", perfil: profileValue },
      extra || {}
    )
  );
}
function profile(permissions, scope, start) {
  return {
    nombre: "Mío",
    permisos: permissions,
    alcance_ventas: scope || "propias_dia",
    pantalla_inicial: start || "inicio",
  };
}

check(
  "Permissions come from the session's profile, not the role; with no profile the role's template is used; without a session everything is allowed",
  async function () {
    var LP = await mundo(),
      P = LP.permisos;
    session(LP, profile(["ver:pos", "ver:ventas", "venta:crear", "venta:anular"], "propias"), { rol: "chofer" }); // decorative role: the profile wins
    igual(
      [
        P.puede("ver:pos"),
        P.puede("venta:anular"),
        P.puede("venta:cambiar_precio"),
        P.puede("ver:entregas"),
        P.puede("ventas:todas"),
      ],
      [true, true, false, false, false]
    );
    igual(
      [P.canVoid(), P.puedeRuta({ nombre: "pos", args: [] }), P.puedeRuta({ nombre: "entregas", args: [] })],
      [true, true, false]
    );
    igual(P.puede("config:equipo"), false);
    session(LP, profile(["perfiles:editar"]));
    igual(P.puede("config:equipo"), true, "perfiles:editar opens the Team section");
    LP.permisos.poner({ rol: "vendedor", empresaId: COMPANY, usuarioId: YO, nombre: "Ana" });
    igual(
      [P.puede("venta:cambiar_precio"), P.puede("venta:anular"), P.puede("costos:ver")],
      [true, false, false],
      "plantilla del vendedor como respaldo"
    );
    LP.permisos.poner(null);
    igual([P.puede("venta:anular"), P.canVoid(), P.alcance()], [true, true, "todas"]);
  }
);

check(
  "A new profile arriving from the server (cambios_desde) is applied without saving anything on the device (regression: 'guardar is not defined')",
  async function () {
    var LP = await mundo(),
      P = LP.permisos;
    session(LP, profile(["ver:pos", "venta:crear"]));
    var change = P.actualizar(profile(["ver:pos", "venta:crear", "venta:anular"]), {
      zona_horaria: "America/New_York",
    });
    igual(change, true, "permissions changed → data must be requested again");
    igual([P.puede("venta:anular"), P.actual().empresaCfg.zona_horaria], [true, "America/New_York"]);
    igual(
      P.actualizar(profile(["ver:pos", "venta:crear", "venta:anular"])),
      false,
      "the same profile again does not force a cursor reset"
    );
  }
);

check("Profile's start screen; if it cannot enter it, the first one it can", async function () {
  var LP = await mundo(),
    P = LP.permisos;
  session(LP, profile(["ver:pos", "ver:ventas"], "propias", "pos"));
  igual(P.inicio(), "pos");
  session(LP, profile(["ver:ventas"], "propias", "pos"));
  igual(P.inicio(), "ventas");
  session(LP, profile(["ver:entregas", "ruta:ver_propias"], "propias_dia", "entregas/chofer"));
  igual(P.inicio(), "entregas/chofer");
});

check("Routes: editing/creating customers and the catalog are closed by permission, not by role", async function () {
  var LP = await mundo(),
    P = LP.permisos;
  session(LP, profile(["ver:clientes", "ver:catalogo", "ver:config", "config:importar"]));
  igual(
    [
      P.puedeRuta({ nombre: "clientes", args: ["nuevo"] }),
      P.puedeRuta({ nombre: "clientes", args: ["CL-1", "editar"] }),
      P.puedeRuta({ nombre: "clientes", args: ["CL-1"] }),
    ],
    [false, false, true]
  );
  igual(
    [
      P.puedeRuta({ nombre: "config", args: ["importar-clientes"] }),
      P.puedeRuta({ nombre: "config", args: ["importar-productos"] }),
    ],
    [false, false]
  );
  session(LP, profile(["ver:clientes", "clientes:editar", "ver:config", "config:importar"]));
  igual(
    [
      P.puedeRuta({ nombre: "clientes", args: ["nuevo"] }),
      P.puedeRuta({ nombre: "config", args: ["importar-clientes"] }),
    ],
    [true, true]
  );
});

check("The catalog and the sample profiles are the same as in the migration", async function () {
  var LP = await mundo(),
    sql = fs.readFileSync(path.join(ROOT, "../supabase/migrations/20261125000500_routero_esquema.sql"), "utf8"),
    // 20261205000600 deletes a permission from the catalog and redefines plantilla() without it
    removed = fs.readFileSync(
      path.join(ROOT, "../supabase/migrations/20261205000600_routero_sin_pedidos_hoja.sql"),
      "utf8"
    ),
    // every later migration may delete permissions from the catalog too (20261220000100: config:borrar)
    folder = path.join(ROOT, "../supabase/migrations"),
    deletedOnes = fs
      .readdirSync(folder)
      .filter(function (f) {
        return f > "20261125000500";
      })
      .map(function (f) {
        return fs.readFileSync(path.join(folder, f), "utf8");
      })
      .join("\n");
  var cat = sql.split("-- CATALOGO-INICIO")[1].split("-- CATALOGO-FIN")[0],
    rows = [],
    re = /\('([a-z_:\-]+)', '([^']*)', '([^']*)', (\d+)\)/g,
    m;
  while ((m = re.exec(cat))) rows.push([m[1], m[2], m[3]]);
  rows = rows.filter(function (f) {
    return deletedOnes.indexOf("delete from routero_private.permisos_catalogo where clave = '" + f[0] + "'") < 0;
  });
  igual(
    LP.permisos.CATALOGO.map(function (x) {
      return x.join("|");
    }),
    rows.map(function (x) {
      return x.join("|");
    }),
    "catalog"
  );
  ["despacho", "vendedor", "chofer"].forEach(function (n) {
    var block = removed.split("-- PLANTILLA " + n)[1].split("-- PLANTILLA ")[0],
      arr = block
        .match(/array\[([^\]]*)\]/)[1]
        .match(/'([^']+)'/g)
        .map(function (x) {
          return x.replace(/'/g, "");
        });
    igual(LP.permisos.PLANTILLAS[n].permisos, arr, "plantilla " + n);
    var alc = block.match(/'alcance_ventas', '([a-z_]+)'/)[1],
      start = block.match(/'pantalla_inicial', '([^']+)'/)[1];
    igual(
      [LP.permisos.PLANTILLAS[n].alcance_ventas, LP.permisos.PLANTILLAS[n].pantalla_inicial],
      [alc, start],
      "alcance e inicio de " + n
    );
  });
  var owner = LP.permisos.PLANTILLAS.dueno.permisos;
  igual(owner.length, rows.length - 1, "the owner has everything except ruta:ver_propias");
  cierto(owner.indexOf("ruta:ver_propias") < 0);
});

/** A minimal sale already saved (without going through the POS): what matters is creadaPor, date and balance. */
function sale(LP, customer, createdBy, date, total, sellerName) {
  var v = LP.datos.armarVenta({ clienteId: customer, lineas: [] });
  v.creadaPor = createdBy;
  v.fecha = date;
  v.total = total;
  v.subtotal = total;
  v.vendedor = sellerName || "Ana";
  v.estado = "abierta";
  LP.datos.ventas().push(v);
  return v;
}

check(
  "Sales scope by PERSON: same seller name but another user is not seen; propias_dia uses the company's day",
  async function () {
    var LP = await mundo(),
      P = LP.permisos,
      now = new Date().toISOString();
    var yesterday = new Date(Date.now() - 36 * 3600 * 1000).toISOString();
    var mine = sale(LP, "CL-0000", YO, now, 1000, "Ana"),
      myYesterday = sale(LP, "CL-0000", YO, yesterday, 1000, "Ana");
    var foreign = sale(LP, "CL-0000", OTHER, now, 1000, "Ana"); // SAME seller name, another person
    var withoutOwner = sale(LP, "CL-0000", "", now, 1000, "Ana"); // no known creator: nobody with a limited scope sees it
    var ids = function () {
      return P.ventas()
        .map(function (v) {
          return v.id;
        })
        .sort();
    };
    session(LP, profile(["ver:ventas"], "propias_dia"));
    igual(ids(), [mine.id], "propias_dia: only mine from today");
    session(LP, profile(["ver:ventas"], "propias"));
    igual(ids(), [mine.id, myYesterday.id].sort(), "propias: mine from any day");
    session(LP, profile(["ver:ventas"], "todas"));
    igual(ids(), [mine.id, myYesterday.id, foreign.id, withoutOwner.id].sort(), "todas");
    // "today" is the company's time zone's: a sale from 1 minute ago is today in any reasonable zone
    session(LP, profile(["ver:ventas"], "propias_dia"), { empresaCfg: { zona_horaria: "Pacific/Auckland" } });
    var todayAuck = P.dayIn(now, "Pacific/Auckland"),
      todayNY = P.dayIn(now, "America/New_York");
    cierto(/^\d{4}-\d{2}-\d{2}$/.test(todayAuck) && /^\d{4}-\d{2}-\d{2}$/.test(todayNY));
    igual(ids(), [mine.id], "with another zone it still sees today's");
  }
);

check(
  "A payment from the customer sheet is spread ONLY across the tickets the person can collect (finding 4)",
  async function () {
    var LP = await mundo(),
      D = LP.datos,
      now = new Date().toISOString();
    var old = sale(LP, "CL-0000", OTHER, new Date(Date.now() - 5000).toISOString(), 5000),
      mine = sale(LP, "CL-0000", YO, now, 3000);
    session(LP, profile(["ver:ventas", "ver:clientes", "cobro:registrar"], "propias_dia"));
    igual(D.salesWithBalance("CL-0000").length, 2, "the customer owes two tickets");
    igual(
      D.ventasCobrables("CL-0000").map(function (v) {
        return v.id;
      }),
      [mine.id],
      "only theirs is collectable"
    );
    var r = D.distributePayment("CL-0000", 8000);
    igual(
      r.aplicaciones.map(function (a) {
        return [a.ventaId, a.monto];
      }),
      [[mine.id, 3000]],
      "it is not spread to someone else's ticket"
    );
    igual(r.sobrante, 5000);
    lanza(function () {
      D.registrarPago({
        clienteId: "CL-0000",
        monto: 1000,
        aplicaciones: [{ ventaId: old.id, ticket: 1, monto: 1000 }],
      });
    }, "no puede cobrar");
    var p = D.registrarPago({ clienteId: "CL-0000", monto: 3000 });
    igual(
      p.aplicaciones.map(function (a) {
        return a.ventaId;
      }),
      [mine.id]
    );
    // without cobro:registrar nothing is collected
    session(LP, profile(["ver:ventas", "ver:clientes"], "todas"));
    lanza(function () {
      D.registrarPago({ clienteId: "CL-0000", monto: 100 });
    }, "no puede recibir cobros");
    // with scope todas the oldest is collected first, as always
    session(LP, profile(["ver:ventas", "cobro:registrar"], "todas"));
    igual(
      D.distributePayment("CL-0000", 2000).aplicaciones.map(function (a) {
        return a.ventaId;
      }),
      [old.id]
    );
  }
);

check(
  "A driver collects the tickets of THEIR routes even if they did not create them (ruta:ver_propias)",
  async function () {
    var LP = await mundo(),
      D = LP.datos,
      v = sale(LP, "CL-0000", OTHER, new Date().toISOString(), 4000);
    v.origen = "servidor";
    v.entrega = { fecha: "2026-11-19", camionId: "c", orden: 1, estado: "pendiente" };
    session(LP, profile(["ver:entregas", "ver:pagos", "ruta:ver_propias", "cobro:registrar"], "propias_dia"));
    igual(
      D.ventasCobrables("CL-0000").map(function (x) {
        return x.id;
      }),
      [v.id]
    );
    session(LP, profile(["ver:entregas", "ver:pagos", "cobro:registrar"], "propias_dia"));
    igual(D.ventasCobrables("CL-0000").length, 0, "sin ruta:ver_propias no");
  }
);

/** Fake Routero mode: voiding queues an operation and the device would undo it if the server rejects it. */
async function mundoRoutero() {
  var LP = await mundo(),
    sent = [];
  LP.syncEntidad = {
    activo: function () {
      return true;
    },
    sincronizar: function () {
      return Promise.resolve();
    },
    voidOp: function (v, reason) {
      sent.push([v.id, reason]);
    },
    customerOp: function () {},
    saleOp: function () {},
    creditsOp: function () {},
    deliveryOp: function () {},
    routeOp: function () {},
    opConfig: function () {},
    inventoryOp: function () {},
    productOp: function () {},
    customerDeactivateOp: function () {},
  };
  return { LP: LP, enviadas: sent };
}
function saleWithLine(LP) {
  var p = LP.datos.productos().filter(function (x) {
      return x.variantes.some(function (v) {
        return !v.sinPrecio && v.precio > 0;
      });
    })[0],
    vv = p.variantes.filter(function (v) {
      return !v.sinPrecio && v.precio > 0;
    })[0];
  var r = LP.datos.registrarVenta(
    {
      clienteId: "CL-0000",
      lineas: [
        {
          productoId: p.id,
          varianteId: vv.id,
          descripcion: "x",
          cajas: 2,
          precio: vv.precio,
          unidades: vv.unidades,
          oz: vv.oz,
        },
      ],
    },
    null
  );
  return { venta: r.venta, vid: vv.id };
}

check(
  "Void requires venta:anular and, if Routero rejects the void, state and inventory are reverted (finding 5)",
  async function () {
    var m = await mundoRoutero(),
      LP = m.LP,
      D = LP.datos,
      x = saleWithLine(LP);
    x.venta.enRoutero = true;
    var stock = function () {
        return D.variante(x.vid).variante.existencias;
      },
      before = stock();
    session(LP, profile(["ver:ventas", "venta:crear"], "todas"));
    lanza(function () {
      D.anularVenta(x.venta.id, "No debería poder");
    }, "no puede anular");
    igual([x.venta.estado, stock()], ["abierta", before], "without permission nothing is touched");
    session(LP, profile(["ver:ventas", "venta:crear", "venta:anular"], "todas"));
    D.anularVenta(x.venta.id, "Cliente canceló");
    igual(
      [x.venta.estado, stock(), m.enviadas.length],
      ["anulada", before + 2, 1],
      "voided here, inventory returned, operation queued"
    );
    cierto(D.revertVoid(x.venta.id), "Routero rejected it: it is reverted");
    igual(
      [x.venta.estado, stock(), !!x.venta.anuladaAqui, x.venta.motivoAnulacion],
      ["abierta", before, false, undefined]
    );
    igual(D.revertVoid(x.venta.id), false, "there is nothing more to revert");
  }
);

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
