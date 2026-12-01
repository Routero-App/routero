/* =====================================================================
   pruebas/prueba_personalizar.js — Personalización por empresa (Node puro)
   LP.pers (valores de fábrica, normalizar, fusionar), LP.voc (singular, plural, género, artículo) y el filtrado
   por módulos (LP.permisos): apagar un módulo lo oculta, nunca concede un permiso ni borra datos.
   Uso: node pruebas/prueba_personalizar.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var RAIZ = path.join(__dirname, "..");
var cola = [],
  ok = 0,
  mal = 0;
function prueba(n, f) {
  cola.push([n, f]);
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}

/** Un "navegador" mínimo con solo lo que usan 05-personalizar.js y 06-permisos.js. */
function cargar(pers, rol) {
  var attrs = {},
    cfg = { personalizacion: pers };
  var ctx = {
    console: console,
    localStorage: {
      getItem: function () {
        return null;
      },
      setItem: function () {},
    },
  };
  ctx.document = {
    body: { classList: { toggle: function () {} } },
    documentElement: {
      setAttribute: function (k, v) {
        attrs[k] = v;
      },
      removeAttribute: function (k) {
        delete attrs[k];
      },
      style: {},
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  ctx.LP = {
    datos: {
      config: function () {
        return cfg;
      },
    },
  };
  ["public/js/05-personalizar.js", "public/js/06-permisos.js"].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), "utf8"), ctx, { filename: f });
  });
  ctx.LP.pers.refrescar();
  if (rol) ctx.LP.permisos.poner({ rol: rol, empresaId: "e", usuarioId: "u", nombre: "N" });
  ctx.attrs = attrs;
  ctx.cfg = cfg;
  return ctx;
}

prueba(
  "Punto de venta: al tocar un producto, 'nuevo' por defecto; 'tradicional' solo desde config.modoToquePos (en el dispositivo), y nunca viaja al servidor",
  function () {
    var c = cargar(null);
    igual(c.LP.pers.modoToque(), "nuevo", "por defecto");
    c.cfg.modoToquePos = "tradicional";
    igual(c.LP.pers.modoToque(), "tradicional", "tradicional");
    c.cfg.modoToquePos = "cualquier cosa";
    igual(c.LP.pers.modoToque(), "nuevo", "valor desconocido");
    c.cfg.modoToquePos = "tradicional";
    igual(
      JSON.stringify(c.LP.pers.paraServidor(c.cfg.personalizacion)).indexOf("modoToque"),
      -1,
      "no se manda al servidor"
    );
  }
);
prueba(
  "Sin personalización todo es de fábrica: mismos nombres de siempre, todos los módulos encendidos, POS en lista",
  function () {
    var L = cargar(undefined).LP;
    igual(
      [
        L.pers.voc("cliente"),
        L.pers.voc("vehiculo"),
        L.pers.voc("unidad", { plural: true }),
        L.pers.voc("pedido", { mayus: true }),
        L.pers.voc("ruta", { plural: true, mayus: true }),
      ],
      ["cliente", "camión", "cajas", "Pedido", "Rutas"]
    );
    L.pers.MODULOS.forEach(function (m) {
      igual(L.pers.modulo(m[0]), true, m[0]);
    });
    igual(L.pers.bloqueaSinExistencias(), false);
    igual(L.pers.vistaPos().vista, "lista");
    igual(L.pers.esDeFabrica(undefined), true);
    igual(L.pers.esDeFabrica({}), true);
  }
);
prueba(
  "normalizar completa lo que falte, descarta claves y valores desconocidos y recorta palabras largas",
  function () {
    var n = cargar().LP.pers.normalizar({
      vocabulario: { cliente: { s: "Tienda", p: "Tiendas", g: "f" }, inventado: { s: "x" } },
      modulos: { inventario: false, raro: false, fotos: "no" },
      vistas: { pos: { vista: "galaxia", orden: "az" } },
      aspecto: { tema: "morado", fuente: "grande" },
      hackeo: 1,
    });
    igual(n.vocabulario.cliente, { s: "Tienda", p: "Tiendas", g: "f" });
    igual(n.vocabulario.inventado, undefined);
    igual(n.hackeo, undefined);
    igual(n.modulos.inventario, false);
    igual(n.modulos.raro, undefined);
    igual(n.modulos.fotos, true, "un valor que no es booleano vuelve al de fábrica");
    igual(n.vistas.pos.vista, "lista");
    igual(n.vistas.pos.orden, "az");
    igual(n.aspecto.tema, "claro");
    igual(n.aspecto.fuente, "grande");
    igual(n.vocabulario.producto.s, "Producto", "lo que no se tocó conserva el valor de fábrica");
    var largo = cargar().LP.pers.normalizar({ vocabulario: { cliente: { s: new Array(80).join("a") } } });
    igual(largo.vocabulario.cliente.s.length <= 30, true);
  }
);
prueba(
  "El resultado de normalizar solo trae las claves que el servidor acepta (mismas del validador SQL)",
  function () {
    var n = cargar().LP.pers.normalizar({});
    igual(Object.keys(n).sort(), ["aspecto", "campos", "modulos", "recibo", "v", "vistas", "vocabulario"]); // "campos": ver 20261123000500 y pruebas/prueba_campos.js
    igual(Object.keys(n.vistas).sort(), ["inicio", "pos", "ruta"]);
    igual(Object.keys(n.vistas.ruta).sort(), ["campos", "modo"]);
    igual(Object.keys(n.vistas.ruta.campos).sort(), ["direccion", "notas", "productos", "saldo", "telefono"]);
    igual(Object.keys(n.vistas.pos).sort(), ["existencias", "foto", "orden", "precio", "sku", "vista"]);
    // El esquema consolidado trae el validador vigente (el de la 20261121000100, que amplió el de la 20261120000100; la 20261120000300 solo lo envuelve para la plantilla)
    var sql = fs.readFileSync(path.join(RAIZ, "../supabase/migrations/20261125000500_routero_esquema.sql"), "utf8");
    Object.keys(n.vistas.pos).forEach(function (k) {
      igual(sql.indexOf("'" + k + "'") >= 0, true, "vista del POS " + k + " en el validador");
    });
    Object.keys(n.vistas.ruta.campos)
      .concat(["lista", "zona", "ruta", "modo", "campos"])
      .forEach(function (k) {
        igual(sql.indexOf("'" + k + "'") >= 0, true, "ruta " + k + " en el validador");
      });
    var modosRuta = cargar().LP.pers.MODOS_RUTA.map(function (x) {
      return x[0];
    });
    igual(modosRuta, ["lista", "zona"]);
    Object.keys(n.modulos).forEach(function (k) {
      igual(sql.indexOf("'" + k + "'") >= 0, true, "módulo " + k + " en el validador");
    });
    Object.keys(n.recibo).forEach(function (k) {
      igual(sql.indexOf("'" + k + "'") >= 0, true, "recibo " + k + " en el validador");
    });
    n.vistas.inicio.forEach(function (k) {
      igual(sql.indexOf("'" + k + "'") >= 0, true, "tarjeta " + k + " en el validador");
    });
  }
);
prueba(
  "Ruta del chofer: de fábrica igual que antes (lista; todo menos productos) y se normaliza lo dañado",
  function () {
    var P = cargar().LP.pers;
    igual(P.vistaRuta(), {
      modo: "lista",
      campos: { direccion: true, telefono: true, saldo: true, productos: false, notas: true },
    });
    igual(P.esDeFabrica({ vistas: { ruta: { modo: "lista", campos: { productos: false } } } }), true);
    igual(P.esDeFabrica({ vistas: { ruta: { modo: "zona" } } }), false);
    var n = P.normalizar({
      vistas: { ruta: { modo: "mapa", campos: { telefono: false, saldo: "no", productos: true, precio: false } } },
    }).vistas.ruta;
    igual(n, {
      modo: "lista",
      campos: { direccion: true, telefono: false, saldo: true, productos: true, notas: true },
    });
    igual(P.normalizar({ vistas: { ruta: "zona" } }).vistas.ruta.modo, "lista");
    igual(P.normalizar({ vistas: { ruta: { modo: "zona", campos: [] } } }).vistas.ruta, {
      modo: "zona",
      campos: P.defecto().vistas.ruta.campos,
    });
    var f = P.fusionar(
      { vistas: { ruta: { modo: "zona", campos: { telefono: false } } } },
      { vistas: { ruta: { campos: { saldo: false } } } }
    ).vistas.ruta;
    igual(f, {
      modo: "zona",
      campos: { direccion: true, telefono: false, saldo: false, productos: false, notas: true },
    });
  }
);
prueba(
  "Ruta del chofer: manda la personalización; el config.vistas.ruta de antes solo vale si no hay otra",
  function () {
    var c = cargar({ vistas: { ruta: { modo: "zona", campos: { telefono: false } } } });
    igual(c.LP.pers.vistaRuta().modo, "zona");
    igual(c.LP.pers.vistaRuta().campos.telefono, false);
    c.cfg.vistas = { ruta: { modo: "lista", campos: { telefono: true, productos: true } } }; // lo viejo no pisa lo nuevo
    igual(c.LP.pers.vistaRuta().modo, "zona");
    igual(c.LP.pers.vistaRuta().campos.productos, false);
    var v = cargar();
    v.cfg.vistas = { ruta: { modo: "zona", campos: { saldo: false, productos: true } } };
    igual(v.LP.pers.vistaRuta(), {
      modo: "zona",
      campos: { direccion: true, telefono: true, saldo: false, productos: true, notas: true },
    });
    var copia = v.LP.pers.vistaRuta();
    copia.modo = "lista";
    igual(v.LP.pers.vistaRuta().modo, "zona", "es una copia");
  }
);
prueba("voc: plural, mayúscula, todo en mayúsculas y artículo con el género y número correctos", function () {
  var P = cargar({
    vocabulario: { cliente: { s: "Tienda", p: "Tiendas", g: "f" }, vehiculo: { s: "Moto", p: "Motos", g: "f" } },
  }).LP.pers;
  igual(
    [
      P.voc("cliente"),
      P.voc("cliente", { plural: true }),
      P.voc("cliente", { mayus: true }),
      P.voc("cliente", { mayus: "todo", plural: true }),
    ],
    ["tienda", "tiendas", "Tienda", "TIENDAS"]
  );
  igual(
    [
      P.voc("cliente", { art: "el" }),
      P.voc("cliente", { art: "un" }),
      P.voc("cliente", { art: "del" }),
      P.voc("cliente", { art: "el", plural: true }),
      P.voc("cliente", { art: "del", plural: true }),
    ],
    ["la tienda", "una tienda", "de la tienda", "las tiendas", "de las tiendas"]
  );
  igual(P.voc("pedido", { art: "del" }), "del pedido");
  igual(P.nuevo("cliente"), "Nueva tienda");
  igual(P.nuevo("pedido"), "Nuevo pedido");
  igual(P.voc("noexiste"), "noexiste");
});
prueba("Si solo se escribe el singular, el plural se arma en español (-s, -es, z→ces)", function () {
  var P = cargar({
    vocabulario: {
      cliente: { s: "Comprador" },
      vehiculo: { s: "Reloj" },
      producto: { s: "Lápiz" },
      unidad: { s: "Bulto" },
    },
  }).LP.pers;
  igual(
    [P.voc("cliente", { plural: true }), P.voc("producto", { plural: true }), P.voc("unidad", { plural: true })],
    ["compradores", "lápices", "bultos"]
  );
});
prueba("Módulos: apagar uno lo oculta del menú y del catálogo de permisos; encender otra vez lo devuelve", function () {
  var c = cargar({ modulos: { inventario: false, entregas: false } }, "dueno");
  var P = c.LP.permisos;
  igual(P.puede("ver:inventario"), false);
  igual(P.puede("inventario:registrar"), false);
  igual(P.puede("ver:entregas"), false);
  igual(P.puedeRuta({ nombre: "inventario", args: [] }), false);
  igual(P.puede("ver:pos"), true, "lo demás sigue igual");
  igual(
    P.catalogoVisible().some(function (x) {
      return x[0] === "ver:inventario";
    }),
    false
  );
  igual(
    P.CATALOGO.some(function (x) {
      return x[0] === "ver:inventario";
    }),
    true,
    "el catálogo completo no pierde el permiso"
  );
  c.cfg.personalizacion = { modulos: { inventario: true } };
  c.LP.pers.refrescar();
  igual(P.puede("ver:inventario"), true);
});
prueba("Módulos: nunca conceden permisos (un vendedor con inventario encendido sigue sin verlo)", function () {
  var P = cargar({ modulos: { inventario: true } }, "vendedor").LP.permisos;
  igual(P.puede("ver:inventario"), false);
  igual(P.puede("config:empresa"), false);
});
prueba("Módulos: sin LP.pers cargado (otras pruebas, otras páginas) los permisos funcionan como siempre", function () {
  var ctx = { console: console, document: { body: { classList: { toggle: function () {} } } } };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  vm.runInContext(fs.readFileSync(path.join(RAIZ, "public/js/06-permisos.js"), "utf8"), ctx);
  ctx.LP.permisos.poner({ rol: "dueno", empresaId: "e", usuarioId: "u", nombre: "N" });
  igual(ctx.LP.permisos.puede("ver:inventario"), true);
});
prueba("Módulos: 'bloquear venta sin existencias' es aparte de inventario y empieza apagado", function () {
  var P = cargar({ modulos: { bloquearSinExistencias: true } }).LP.pers;
  igual(P.bloqueaSinExistencias(), true);
  igual(P.modulo("inventario"), true);
});
prueba("Aspecto: oscuro y tipografía se escriben en <html> y claro/estándar los quitan", function () {
  var c = cargar({ aspecto: { tema: "oscuro", fuente: "clasica" } });
  igual([c.attrs["data-tema"], c.attrs["data-fuente"]], ["oscuro", "clasica"]);
  c.cfg.personalizacion = {};
  c.LP.pers.refrescar();
  igual([c.attrs["data-tema"], c.attrs["data-fuente"]], [undefined, undefined]);
});
prueba("refrescar es barato: sin cambios devuelve false; con cambios true", function () {
  var c = cargar({ modulos: { fotos: false } });
  igual(c.LP.pers.refrescar(), false);
  c.cfg.personalizacion = { modulos: { fotos: true } };
  igual(c.LP.pers.refrescar(), true);
});
prueba("Inicio: las tarjetas por defecto son todas y se pueden quitar y reordenar", function () {
  var P = cargar({ vistas: { inicio: ["cartera", "ventasHoy"] } }).LP.pers;
  igual(P.tarjetasInicio(), ["cartera", "ventasHoy"]);
  igual(cargar().LP.pers.tarjetasInicio().length, cargar().LP.pers.TARJETAS.length);
});

(function correr(i) {
  if (i >= cola.length) {
    console.log("\n" + ok + " ✓, " + mal + " ✗");
    process.exit(mal ? 1 : 0);
  }
  var t = cola[i];
  try {
    t[1]();
    ok++;
    console.log("✓ " + t[0]);
  } catch (e) {
    mal++;
    console.log("✗ " + t[0] + "\n   → " + e.message);
  }
  correr(i + 1);
})(0);
