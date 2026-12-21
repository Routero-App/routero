/* =====================================================================
   pruebas/prueba_perfiles.js — Perfiles y permisos del cliente (Node puro)
   - los permisos salen del PERFIL de la sesión (no del rol) y sin sesión se puede todo
   - el catálogo y los perfiles de ejemplo coinciden con la migración (una sola fuente de verdad)
   - alcance de ventas por PERSONA (creadaPor) y por el día de la empresa, nunca por nombre (hallazgo 3)
   - un pago desde la ficha del cliente solo se reparte entre los tickets que esa persona puede cobrar (hallazgo 4)
   - una anulación que Routero rechaza se revierte en el dispositivo (hallazgo 5)
   Uso: node pruebas/prueba_perfiles.js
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
function cierto(c, m) {
  if (!c) throw new Error(m || "condición falsa");
}
function lanza(fn, text) {
  try {
    fn();
  } catch (e) {
    if (text && e.message.indexOf(text) < 0) throw new Error("error distinto: " + e.message);
    return;
  }
  throw new Error("no lanzó error");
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
  require("./ayuda_i18n").preparar(ctx);
  [
    "public/js/02-util.js",
    "pruebas/datos-prueba/00-datos-semilla.js",
    "public/js/01-almacen.js",
    "public/js/06-permisos.js",
  ].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  });
  await ctx.LP.datos.iniciar();
  return ctx.LP;
}
var COMPANY = "e0000000-0000-4000-8000-000000000001",
  YO = "a0000000-0000-4000-8000-000000000001",
  OTRO = "a0000000-0000-4000-8000-000000000002";
function session(LP, perfil, extra) {
  LP.permisos.poner(
    Object.assign(
      { rol: null, empresaId: COMPANY, usuarioId: YO, nombre: "Ana", empresa: "E", perfil: perfil },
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

prueba(
  "Los permisos salen del perfil de la sesión, no del rol; sin perfil se usa la plantilla del rol; sin sesión se puede todo",
  async function () {
    var LP = await mundo(),
      P = LP.permisos;
    session(LP, profile(["ver:pos", "ver:ventas", "venta:crear", "venta:anular"], "propias"), { rol: "chofer" }); // rol de adorno: manda el perfil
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
      [P.puedeAnular(), P.puedeRuta({ nombre: "pos", args: [] }), P.puedeRuta({ nombre: "entregas", args: [] })],
      [true, true, false]
    );
    igual(P.puede("config:equipo"), false);
    session(LP, profile(["perfiles:editar"]));
    igual(P.puede("config:equipo"), true, "perfiles:editar abre la sección Equipo");
    LP.permisos.poner({ rol: "vendedor", empresaId: COMPANY, usuarioId: YO, nombre: "Ana" });
    igual(
      [P.puede("venta:cambiar_precio"), P.puede("venta:anular"), P.puede("costos:ver")],
      [true, false, false],
      "plantilla del vendedor como respaldo"
    );
    LP.permisos.poner(null);
    igual([P.puede("venta:anular"), P.puedeAnular(), P.alcance()], [true, true, "todas"]);
  }
);

prueba(
  "Un perfil nuevo que llega del servidor (cambios_desde) se aplica sin guardar nada en el dispositivo (regresión: 'guardar is not defined')",
  async function () {
    var LP = await mundo(),
      P = LP.permisos;
    session(LP, profile(["ver:pos", "venta:crear"]));
    var change = P.actualizar(profile(["ver:pos", "venta:crear", "venta:anular"]), {
      zona_horaria: "America/New_York",
    });
    igual(change, true, "cambiaron los permisos → hay que volver a pedir datos");
    igual([P.puede("venta:anular"), P.actual().empresaCfg.zona_horaria], [true, "America/New_York"]);
    igual(
      P.actualizar(profile(["ver:pos", "venta:crear", "venta:anular"])),
      false,
      "el mismo perfil otra vez no obliga a reiniciar el cursor"
    );
  }
);

prueba("Pantalla inicial del perfil; si no puede entrar a ella, la primera a la que sí", async function () {
  var LP = await mundo(),
    P = LP.permisos;
  session(LP, profile(["ver:pos", "ver:ventas"], "propias", "pos"));
  igual(P.inicio(), "pos");
  session(LP, profile(["ver:ventas"], "propias", "pos"));
  igual(P.inicio(), "ventas");
  session(LP, profile(["ver:entregas", "ruta:ver_propias"], "propias_dia", "entregas/chofer"));
  igual(P.inicio(), "entregas/chofer");
});

prueba("Rutas: editar/crear clientes y el catálogo se cierran por permiso, no por rol", async function () {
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

prueba("El catálogo y los perfiles de ejemplo son los mismos que en la migración", async function () {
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
    "catálogo"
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
  igual(owner.length, rows.length - 1, "el dueño tiene todo menos ruta:ver_propias");
  cierto(owner.indexOf("ruta:ver_propias") < 0);
});

/** Una venta mínima ya guardada (sin pasar por el POS): lo que importa es creadaPor, fecha y saldo. */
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

prueba(
  "Alcance de ventas por PERSONA: mismo nombre de vendedor pero otro usuario no se ve; propias_dia usa el día de la empresa",
  async function () {
    var LP = await mundo(),
      P = LP.permisos,
      now = new Date().toISOString();
    var yesterday = new Date(Date.now() - 36 * 3600 * 1000).toISOString();
    var mine = sale(LP, "CL-0000", YO, now, 1000, "Ana"),
      myYesterday = sale(LP, "CL-0000", YO, yesterday, 1000, "Ana");
    var foreign = sale(LP, "CL-0000", OTRO, now, 1000, "Ana"); // MISMO nombre de vendedor, otra persona
    var withoutOwner = sale(LP, "CL-0000", "", now, 1000, "Ana"); // sin creador conocido: nadie con alcance limitado la ve
    var ids = function () {
      return P.ventas()
        .map(function (v) {
          return v.id;
        })
        .sort();
    };
    session(LP, profile(["ver:ventas"], "propias_dia"));
    igual(ids(), [mine.id], "propias_dia: solo la mía de hoy");
    session(LP, profile(["ver:ventas"], "propias"));
    igual(ids(), [mine.id, myYesterday.id].sort(), "propias: las mías de cualquier día");
    session(LP, profile(["ver:ventas"], "todas"));
    igual(ids(), [mine.id, myYesterday.id, foreign.id, withoutOwner.id].sort(), "todas");
    // el "hoy" es el de la zona horaria de la empresa: una venta de hace 1 minuto es de hoy en cualquier zona razonable
    session(LP, profile(["ver:ventas"], "propias_dia"), { empresaCfg: { zona_horaria: "Pacific/Auckland" } });
    var todayAuck = P.diaEn(now, "Pacific/Auckland"),
      todayNY = P.diaEn(now, "America/New_York");
    cierto(/^\d{4}-\d{2}-\d{2}$/.test(todayAuck) && /^\d{4}-\d{2}-\d{2}$/.test(todayNY));
    igual(ids(), [mine.id], "con otra zona sigue viendo lo de hoy");
  }
);

prueba(
  "Un cobro desde la ficha del cliente se reparte SOLO entre los tickets que la persona puede cobrar (hallazgo 4)",
  async function () {
    var LP = await mundo(),
      D = LP.datos,
      now = new Date().toISOString();
    var old = sale(LP, "CL-0000", OTRO, new Date(Date.now() - 5000).toISOString(), 5000),
      mine = sale(LP, "CL-0000", YO, now, 3000);
    session(LP, profile(["ver:ventas", "ver:clientes", "cobro:registrar"], "propias_dia"));
    igual(D.ventasConSaldo("CL-0000").length, 2, "el cliente debe dos tickets");
    igual(
      D.ventasCobrables("CL-0000").map(function (v) {
        return v.id;
      }),
      [mine.id],
      "solo el suyo es cobrable"
    );
    var r = D.distribuirPago("CL-0000", 8000);
    igual(
      r.aplicaciones.map(function (a) {
        return [a.ventaId, a.monto];
      }),
      [[mine.id, 3000]],
      "no se reparte al ticket ajeno"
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
    // sin cobro:registrar no se cobra nada
    session(LP, profile(["ver:ventas", "ver:clientes"], "todas"));
    lanza(function () {
      D.registrarPago({ clienteId: "CL-0000", monto: 100 });
    }, "no puede recibir cobros");
    // con alcance todas se cobra lo más viejo primero, como siempre
    session(LP, profile(["ver:ventas", "cobro:registrar"], "todas"));
    igual(
      D.distribuirPago("CL-0000", 2000).aplicaciones.map(function (a) {
        return a.ventaId;
      }),
      [old.id]
    );
  }
);

prueba("Un chofer cobra los tickets de SUS rutas aunque no los haya creado (ruta:ver_propias)", async function () {
  var LP = await mundo(),
    D = LP.datos,
    v = sale(LP, "CL-0000", OTRO, new Date().toISOString(), 4000);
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
});

/** Modo Routero falso: anular encola una operación y el dispositivo la desharía si el servidor la rechaza. */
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
    opAnular: function (v, reason) {
      sent.push([v.id, reason]);
    },
    opCliente: function () {},
    opVenta: function () {},
    opAbonos: function () {},
    opEntrega: function () {},
    opRuta: function () {},
    opConfig: function () {},
    opInventario: function () {},
    opProducto: function () {},
    opClienteBaja: function () {},
  };
  return { LP: LP, enviadas: sent };
}
function ventaConLinea(LP) {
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

prueba(
  "Anular exige venta:anular y, si Routero rechaza la anulación, se revierte estado e inventario (hallazgo 5)",
  async function () {
    var m = await mundoRoutero(),
      LP = m.LP,
      D = LP.datos,
      x = ventaConLinea(LP);
    x.venta.enRoutero = true;
    var stock = function () {
        return D.variante(x.vid).variante.existencias;
      },
      before = stock();
    session(LP, profile(["ver:ventas", "venta:crear"], "todas"));
    lanza(function () {
      D.anularVenta(x.venta.id, "No debería poder");
    }, "no puede anular");
    igual([x.venta.estado, stock()], ["abierta", before], "sin permiso no se toca nada");
    session(LP, profile(["ver:ventas", "venta:crear", "venta:anular"], "todas"));
    D.anularVenta(x.venta.id, "Cliente canceló");
    igual(
      [x.venta.estado, stock(), m.enviadas.length],
      ["anulada", before + 2, 1],
      "anulada aquí, inventario devuelto, operación encolada"
    );
    cierto(D.revertirAnulacion(x.venta.id), "Routero la rechazó: se revierte");
    igual(
      [x.venta.estado, stock(), !!x.venta.anuladaAqui, x.venta.motivoAnulacion],
      ["abierta", before, false, undefined]
    );
    igual(D.revertirAnulacion(x.venta.id), false, "no hay nada más que revertir");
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
