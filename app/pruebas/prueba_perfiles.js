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
function cierto(c, m) {
  if (!c) throw new Error(m || "condición falsa");
}
function lanza(fn, texto) {
  try {
    fn();
  } catch (e) {
    if (texto && e.message.indexOf(texto) < 0) throw new Error("error distinto: " + e.message);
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
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), "utf8"), ctx, { filename: f });
  });
  await ctx.LP.datos.iniciar();
  return ctx.LP;
}
var EMP = "e0000000-0000-4000-8000-000000000001",
  YO = "a0000000-0000-4000-8000-000000000001",
  OTRO = "a0000000-0000-4000-8000-000000000002";
function sesion(LP, perfil, extra) {
  LP.permisos.poner(
    Object.assign(
      { rol: null, empresaId: EMP, usuarioId: YO, nombre: "Ana", empresa: "E", perfil: perfil },
      extra || {}
    )
  );
}
function perfil(permisos, alcance, ini) {
  return {
    nombre: "Mío",
    permisos: permisos,
    alcance_ventas: alcance || "propias_dia",
    pantalla_inicial: ini || "inicio",
  };
}

prueba(
  "Los permisos salen del perfil de la sesión, no del rol; sin perfil se usa la plantilla del rol; sin sesión se puede todo",
  async function () {
    var LP = await mundo(),
      P = LP.permisos;
    sesion(LP, perfil(["ver:pos", "ver:ventas", "venta:crear", "venta:anular"], "propias"), { rol: "chofer" }); // rol de adorno: manda el perfil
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
    sesion(LP, perfil(["perfiles:editar"]));
    igual(P.puede("config:equipo"), true, "perfiles:editar abre la sección Equipo");
    LP.permisos.poner({ rol: "vendedor", empresaId: EMP, usuarioId: YO, nombre: "Ana" });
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
    sesion(LP, perfil(["ver:pos", "venta:crear"]));
    var cambio = P.actualizar(perfil(["ver:pos", "venta:crear", "venta:anular"]), { zona_horaria: "America/New_York" });
    igual(cambio, true, "cambiaron los permisos → hay que volver a pedir datos");
    igual([P.puede("venta:anular"), P.actual().empresaCfg.zona_horaria], [true, "America/New_York"]);
    igual(
      P.actualizar(perfil(["ver:pos", "venta:crear", "venta:anular"])),
      false,
      "el mismo perfil otra vez no obliga a reiniciar el cursor"
    );
  }
);

prueba("Pantalla inicial del perfil; si no puede entrar a ella, la primera a la que sí", async function () {
  var LP = await mundo(),
    P = LP.permisos;
  sesion(LP, perfil(["ver:pos", "ver:ventas"], "propias", "pos"));
  igual(P.inicio(), "pos");
  sesion(LP, perfil(["ver:ventas"], "propias", "pos"));
  igual(P.inicio(), "ventas");
  sesion(LP, perfil(["ver:entregas", "ruta:ver_propias"], "propias_dia", "entregas/chofer"));
  igual(P.inicio(), "entregas/chofer");
});

prueba("Rutas: editar/crear clientes y el catálogo se cierran por permiso, no por rol", async function () {
  var LP = await mundo(),
    P = LP.permisos;
  sesion(LP, perfil(["ver:clientes", "ver:catalogo", "ver:config", "config:importar"]));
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
  sesion(LP, perfil(["ver:clientes", "clientes:editar", "ver:config", "config:importar"]));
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
    sql = fs.readFileSync(path.join(RAIZ, "../supabase/migrations/20261125000500_routero_esquema.sql"), "utf8"),
    // 20261205000600 deletes a permission from the catalog and redefines plantilla() without it
    quitada = fs.readFileSync(
      path.join(RAIZ, "../supabase/migrations/20261205000600_routero_sin_pedidos_hoja.sql"),
      "utf8"
    ),
    // every later migration may delete permissions from the catalog too (20261220000100: config:borrar)
    carpeta = path.join(RAIZ, "../supabase/migrations"),
    borrados = fs
      .readdirSync(carpeta)
      .filter(function (f) {
        return f > "20261125000500";
      })
      .map(function (f) {
        return fs.readFileSync(path.join(carpeta, f), "utf8");
      })
      .join("\n");
  var cat = sql.split("-- CATALOGO-INICIO")[1].split("-- CATALOGO-FIN")[0],
    filas = [],
    re = /\('([a-z_:\-]+)', '([^']*)', '([^']*)', (\d+)\)/g,
    m;
  while ((m = re.exec(cat))) filas.push([m[1], m[2], m[3]]);
  filas = filas.filter(function (f) {
    return borrados.indexOf("delete from routero_private.permisos_catalogo where clave = '" + f[0] + "'") < 0;
  });
  igual(
    LP.permisos.CATALOGO.map(function (x) {
      return x.join("|");
    }),
    filas.map(function (x) {
      return x.join("|");
    }),
    "catálogo"
  );
  ["despacho", "vendedor", "chofer"].forEach(function (n) {
    var bloque = quitada.split("-- PLANTILLA " + n)[1].split("-- PLANTILLA ")[0],
      arr = bloque
        .match(/array\[([^\]]*)\]/)[1]
        .match(/'([^']+)'/g)
        .map(function (x) {
          return x.replace(/'/g, "");
        });
    igual(LP.permisos.PLANTILLAS[n].permisos, arr, "plantilla " + n);
    var alc = bloque.match(/'alcance_ventas', '([a-z_]+)'/)[1],
      ini = bloque.match(/'pantalla_inicial', '([^']+)'/)[1];
    igual(
      [LP.permisos.PLANTILLAS[n].alcance_ventas, LP.permisos.PLANTILLAS[n].pantalla_inicial],
      [alc, ini],
      "alcance e inicio de " + n
    );
  });
  var dueno = LP.permisos.PLANTILLAS.dueno.permisos;
  igual(dueno.length, filas.length - 1, "el dueño tiene todo menos ruta:ver_propias");
  cierto(dueno.indexOf("ruta:ver_propias") < 0);
});

/** Una venta mínima ya guardada (sin pasar por el POS): lo que importa es creadaPor, fecha y saldo. */
function venta(LP, cliente, creadaPor, fecha, total, nombreVendedor) {
  var v = LP.datos.armarVenta({ clienteId: cliente, lineas: [] });
  v.creadaPor = creadaPor;
  v.fecha = fecha;
  v.total = total;
  v.subtotal = total;
  v.vendedor = nombreVendedor || "Ana";
  v.estado = "abierta";
  LP.datos.ventas().push(v);
  return v;
}

prueba(
  "Alcance de ventas por PERSONA: mismo nombre de vendedor pero otro usuario no se ve; propias_dia usa el día de la empresa",
  async function () {
    var LP = await mundo(),
      P = LP.permisos,
      ahora = new Date().toISOString();
    var ayer = new Date(Date.now() - 36 * 3600 * 1000).toISOString();
    var mia = venta(LP, "CL-0000", YO, ahora, 1000, "Ana"),
      misAyer = venta(LP, "CL-0000", YO, ayer, 1000, "Ana");
    var ajena = venta(LP, "CL-0000", OTRO, ahora, 1000, "Ana"); // MISMO nombre de vendedor, otra persona
    var sinDueno = venta(LP, "CL-0000", "", ahora, 1000, "Ana"); // sin creador conocido: nadie con alcance limitado la ve
    var ids = function () {
      return P.ventas()
        .map(function (v) {
          return v.id;
        })
        .sort();
    };
    sesion(LP, perfil(["ver:ventas"], "propias_dia"));
    igual(ids(), [mia.id], "propias_dia: solo la mía de hoy");
    sesion(LP, perfil(["ver:ventas"], "propias"));
    igual(ids(), [mia.id, misAyer.id].sort(), "propias: las mías de cualquier día");
    sesion(LP, perfil(["ver:ventas"], "todas"));
    igual(ids(), [mia.id, misAyer.id, ajena.id, sinDueno.id].sort(), "todas");
    // el "hoy" es el de la zona horaria de la empresa: una venta de hace 1 minuto es de hoy en cualquier zona razonable
    sesion(LP, perfil(["ver:ventas"], "propias_dia"), { empresaCfg: { zona_horaria: "Pacific/Auckland" } });
    var hoyAuck = P.diaEn(ahora, "Pacific/Auckland"),
      hoyNY = P.diaEn(ahora, "America/New_York");
    cierto(/^\d{4}-\d{2}-\d{2}$/.test(hoyAuck) && /^\d{4}-\d{2}-\d{2}$/.test(hoyNY));
    igual(ids(), [mia.id], "con otra zona sigue viendo lo de hoy");
  }
);

prueba(
  "Un cobro desde la ficha del cliente se reparte SOLO entre los tickets que la persona puede cobrar (hallazgo 4)",
  async function () {
    var LP = await mundo(),
      D = LP.datos,
      ahora = new Date().toISOString();
    var vieja = venta(LP, "CL-0000", OTRO, new Date(Date.now() - 5000).toISOString(), 5000),
      mia = venta(LP, "CL-0000", YO, ahora, 3000);
    sesion(LP, perfil(["ver:ventas", "ver:clientes", "cobro:registrar"], "propias_dia"));
    igual(D.ventasConSaldo("CL-0000").length, 2, "el cliente debe dos tickets");
    igual(
      D.ventasCobrables("CL-0000").map(function (v) {
        return v.id;
      }),
      [mia.id],
      "solo el suyo es cobrable"
    );
    var r = D.distribuirPago("CL-0000", 8000);
    igual(
      r.aplicaciones.map(function (a) {
        return [a.ventaId, a.monto];
      }),
      [[mia.id, 3000]],
      "no se reparte al ticket ajeno"
    );
    igual(r.sobrante, 5000);
    lanza(function () {
      D.registrarPago({
        clienteId: "CL-0000",
        monto: 1000,
        aplicaciones: [{ ventaId: vieja.id, ticket: 1, monto: 1000 }],
      });
    }, "no puede cobrar");
    var p = D.registrarPago({ clienteId: "CL-0000", monto: 3000 });
    igual(
      p.aplicaciones.map(function (a) {
        return a.ventaId;
      }),
      [mia.id]
    );
    // sin cobro:registrar no se cobra nada
    sesion(LP, perfil(["ver:ventas", "ver:clientes"], "todas"));
    lanza(function () {
      D.registrarPago({ clienteId: "CL-0000", monto: 100 });
    }, "no puede recibir cobros");
    // con alcance todas se cobra lo más viejo primero, como siempre
    sesion(LP, perfil(["ver:ventas", "cobro:registrar"], "todas"));
    igual(
      D.distribuirPago("CL-0000", 2000).aplicaciones.map(function (a) {
        return a.ventaId;
      }),
      [vieja.id]
    );
  }
);

prueba("Un chofer cobra los tickets de SUS rutas aunque no los haya creado (ruta:ver_propias)", async function () {
  var LP = await mundo(),
    D = LP.datos,
    v = venta(LP, "CL-0000", OTRO, new Date().toISOString(), 4000);
  v.origen = "servidor";
  v.entrega = { fecha: "2026-11-19", camionId: "c", orden: 1, estado: "pendiente" };
  sesion(LP, perfil(["ver:entregas", "ver:pagos", "ruta:ver_propias", "cobro:registrar"], "propias_dia"));
  igual(
    D.ventasCobrables("CL-0000").map(function (x) {
      return x.id;
    }),
    [v.id]
  );
  sesion(LP, perfil(["ver:entregas", "ver:pagos", "cobro:registrar"], "propias_dia"));
  igual(D.ventasCobrables("CL-0000").length, 0, "sin ruta:ver_propias no");
});

/** Modo Routero falso: anular encola una operación y el dispositivo la desharía si el servidor la rechaza. */
async function mundoRoutero() {
  var LP = await mundo(),
    enviadas = [];
  LP.syncEntidad = {
    activo: function () {
      return true;
    },
    sincronizar: function () {
      return Promise.resolve();
    },
    opAnular: function (v, motivo) {
      enviadas.push([v.id, motivo]);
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
  return { LP: LP, enviadas: enviadas };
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
    var existencias = function () {
        return D.variante(x.vid).variante.existencias;
      },
      antes = existencias();
    sesion(LP, perfil(["ver:ventas", "venta:crear"], "todas"));
    lanza(function () {
      D.anularVenta(x.venta.id, "No debería poder");
    }, "no puede anular");
    igual([x.venta.estado, existencias()], ["abierta", antes], "sin permiso no se toca nada");
    sesion(LP, perfil(["ver:ventas", "venta:crear", "venta:anular"], "todas"));
    D.anularVenta(x.venta.id, "Cliente canceló");
    igual(
      [x.venta.estado, existencias(), m.enviadas.length],
      ["anulada", antes + 2, 1],
      "anulada aquí, inventario devuelto, operación encolada"
    );
    cierto(D.revertirAnulacion(x.venta.id), "Routero la rechazó: se revierte");
    igual(
      [x.venta.estado, existencias(), !!x.venta.anuladaAqui, x.venta.motivoAnulacion],
      ["abierta", antes, false, undefined]
    );
    igual(D.revertirAnulacion(x.venta.id), false, "no hay nada más que revertir");
  }
);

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
