/* =====================================================================
   pruebas/prueba_fotos.js — Fotos de referencia de productos (Node puro)
   · LP.fotos.validar: solo https, rutas del paquete de datos y data: de imagen pequeña
   · foto efectiva: presentación → producto → enlace https; archivo único sin rutas
   · fusionarSemilla completa fotos SOLO donde no hay foto propia (ni quitada a propósito)
   · el paquete de fotos de la empresa es coherente (archivos, pesos, ids, origen del emparejamiento)
   Uso: node pruebas/prueba_fotos.js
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

function contexto(op) {
  op = op || {};
  var ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    Date: Date,
    Math: Math,
    JSON: JSON,
    URL: URL,
  };
  if (op.sinFotos) ctx.LP_SIN_FOTOS = true;
  ctx.window = ctx;
  ctx.LP_SIN_ASISTENTE = true;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  var archivos = ["public/js/02-util.js", "../privado/la-popular/00-datos-semilla.js"];
  if (op.semilla) archivos.splice(1, 1);
  archivos.forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), "utf8"), ctx, { filename: f });
  });
  if (op.semilla) op.semilla(ctx);
  ["public/js/01-almacen.js", "public/js/07-fotos.js"].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), "utf8"), ctx, { filename: f });
  });
  return ctx.LP;
}
var PNG1 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

prueba("validar(): acepta https, rutas del paquete de datos y data: de imagen pequeña", function () {
  var F = contexto().fotos;
  igual(F.validar("https://ejemplo.com/a.png"), "https://ejemplo.com/a.png");
  igual(
    F.validar("datos-empresas/la-popular/fotos/V-soda-7-up.webp"),
    "datos-empresas/la-popular/fotos/V-soda-7-up.webp"
  );
  igual(F.validar("datos-empresas/otra-empresa/fotos/x.jpg"), "datos-empresas/otra-empresa/fotos/x.jpg");
  igual(F.validar(PNG1), PNG1);
  igual(F.validar("data:image/webp;base64,UklGRg=="), "data:image/webp;base64,UklGRg==");
});
prueba("validar(): rechaza javascript:, data: arbitrarios, rutas raras y enlaces no seguros", function () {
  var F = contexto().fotos;
  [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    'data:image/png;base64,AAA"onerror="x',
    "data:image/png,hola",
    "http://ejemplo.com/a.png",
    "https://usuario:clave@ejemplo.com/a.png",
    "//ejemplo.com/a.png",
    "/etc/passwd",
    "fotos/x.webp",
    "datos-empresas/../js/x.webp",
    "datos-empresas/la-popular/fotos/../x.webp",
    "datos-empresas/la-popular/fotos/a/b.webp",
    "datos-empresas/La Popular/fotos/x.webp",
    "datos-empresas/la-popular/fotos/x.svg",
    "datos-empresas/la-popular/fotos/x.webp?x=1",
    'datos-empresas/la-popular/fotos/x.webp"onerror="y',
    "file:///etc/passwd",
    "blob:https://a/b",
    "",
    "   ",
    null,
    undefined,
    42,
    {},
    [],
  ].forEach(function (v) {
    igual(F.validar(v), "", "debía rechazar " + JSON.stringify(v));
  });
  var grande = "data:image/png;base64," + new Array(100000).join("A");
  igual(F.validar(grande), "", "data: demasiado grande");
  var casiGrande = "data:image/webp;base64," + new Array(85000).join("A"); // ~63 KB decodificados: pasa el tope de 60 KB
  igual(F.validar(casiGrande), "", "data: sobre el tope de 60 KB");
});
prueba("fuente(): presentación → producto → enlace https; sin foto = vacío", function () {
  var F = contexto().fotos,
    R1 = "datos-empresas/x/fotos/p.webp",
    R2 = "datos-empresas/x/fotos/v.webp";
  igual(F.fuente({ foto: R1 }, { foto: R2 }), R2, "la presentación usa la suya");
  igual(F.fuente({ foto: R1 }, {}), R1, "si no tiene, la del producto");
  igual(F.fuente({ foto: R1 }, { foto: "javascript:x" }), R1, "una foto inválida no cuenta");
  igual(F.fuente({ fotoUrl: "https://a.com/p.png" }, {}), "https://a.com/p.png");
  igual(F.fuente({ nombre: "x" }, {}), "");
  igual(F.fuente(null, null), "");
});
prueba("archivo único: las rutas del paquete no se piden (LP_SIN_FOTOS), pero las fotos propias sí", function () {
  var F = contexto({ sinFotos: true }).fotos;
  igual(F.fuente({ foto: "datos-empresas/x/fotos/p.webp" }, {}), "");
  igual(F.fuente({ foto: "datos-empresas/x/fotos/p.webp" }, { foto: PNG1 }), PNG1);
  igual(F.fuente({ foto: PNG1 }, {}), PNG1);
  cierto(
    /sin-foto/.test(F.miniaturaHtml({ nombre: "A", foto: "datos-empresas/x/fotos/p.webp" }, {}, 48)),
    "marcador neutro"
  );
});
prueba("miniaturaHtml(): lazy, async, tamaño fijo y escapa el nombre", function () {
  var F = contexto().fotos;
  var h = F.miniaturaHtml({ nombre: 'A"<b>', foto: "datos-empresas/x/fotos/p.webp" }, {}, 48);
  cierto(
    /loading="lazy"/.test(h) && /decoding="async"/.test(h) && /width="48"/.test(h) && /height="48"/.test(h),
    "atributos"
  );
  cierto(h.indexOf('A"<b>') < 0 && h.indexOf("&lt;b&gt;") > 0, "escapado");
  cierto(/class="foto-mini sin-foto"/.test(F.miniaturaHtml({ nombre: "B" }, {}, 48)), "marcador sin foto");
});

/* ---------- fusión de la semilla ---------- */
function semillaConFotos(ctx) {
  ctx.LP = ctx.LP || {};
  ctx.LP.semilla = {
    config: { categorias: ["Sodas"], empresa: {} },
    clientes: [],
    productos: [
      {
        id: "P-a",
        nombre: "A",
        categoria: "Sodas",
        activo: true,
        foto: "datos-empresas/x/fotos/a.webp",
        variantes: [
          { id: "V-a1", tamano: "", sabor: "", precio: 100, foto: "datos-empresas/x/fotos/a1.webp" },
          { id: "V-a2", tamano: "2", sabor: "", precio: 100 },
        ],
      },
      {
        id: "P-b",
        nombre: "B",
        categoria: "Sodas",
        activo: true,
        foto: "datos-empresas/x/fotos/b.webp",
        variantes: [{ id: "V-b1", tamano: "", sabor: "", precio: 100, foto: "datos-empresas/x/fotos/b1.webp" }],
      },
      {
        id: "P-c",
        nombre: "C",
        categoria: "Sodas",
        activo: true,
        foto: "datos-empresas/x/fotos/c.webp",
        variantes: [{ id: "V-c1", tamano: "", sabor: "", precio: 100 }],
      },
      {
        id: "P-d",
        nombre: "D",
        categoria: "Sodas",
        activo: true,
        foto: "datos-empresas/x/fotos/d.webp",
        variantes: [{ id: "V-d1", tamano: "", sabor: "", precio: 100, foto: "datos-empresas/x/fotos/d1.webp" }],
      },
    ],
  };
}
function datosGuardados() {
  function pr(id, ex, vars) {
    var p = { id: id, nombre: id, categoria: "Sodas", activo: true, variantes: vars };
    for (var k in ex) p[k] = ex[k];
    return p;
  }
  function va(id, ex) {
    var v = { id: id, tamano: "", sabor: "", precio: 100, existencias: 0, activo: true };
    for (var k in ex) v[k] = ex[k];
    return v;
  }
  return [
    pr("P-a", {}, [va("V-a1"), va("V-a2")]), // sin fotos: debe completarse
    pr("P-b", { foto: PNG1 }, [va("V-b1", { foto: PNG1 })]), // fotos propias: no se pisan
    pr("P-c", { foto: "", fotoQuitada: true }, [va("V-c1", { foto: "", fotoQuitada: true })]), // la persona las quitó: no vuelven
    pr("P-d", { fotoUrl: "https://a.com/d.png" }, [va("V-d1")]), // enlace https propio: no se pisa
  ];
}
prueba("fusionarSemilla: completa la foto SOLO si no hay foto propia (ni quitada a propósito)", function () {
  var LP = contexto({ semilla: semillaConFotos }),
    D = LP.datos;
  return D.iniciar().then(function () {
    D.importarTodo(
      {
        datos: {
          config: D.config(),
          clientes: [],
          productos: datosGuardados(),
          ventas: [],
          pagos: [],
          movimientos: [],
        },
      },
      "reemplazar"
    );
    var ids = [];
    datosGuardados().forEach(function (p) {
      ids.push(p.id);
      p.variantes.forEach(function (v) {
        ids.push(v.id);
      });
    });
    D.guardarMeta("firmaSemilla", "vieja");
    D.guardarMeta("idsSemilla", ids);
    var r = D.fusionarSemilla();
    var P = function (id) {
        return D.producto(id);
      },
      V = function (id) {
        return D.variante(id).variante;
      };
    igual(P("P-a").foto, "datos-empresas/x/fotos/a.webp", "producto sin foto la recibe");
    igual(V("V-a1").foto, "datos-empresas/x/fotos/a1.webp", "presentación sin foto la recibe");
    cierto(!V("V-a2").foto, "una presentación sin foto en la semilla sigue sin foto (usará la del producto)");
    igual(P("P-b").foto, PNG1, "no pisa la foto propia del producto");
    igual(V("V-b1").foto, PNG1, "no pisa la foto propia de la presentación");
    igual(P("P-c").foto, "", "una foto quitada a propósito no vuelve (producto)");
    igual(V("V-c1").foto, "", "una foto quitada a propósito no vuelve (presentación)");
    cierto(!P("P-d").foto, "no pisa un enlace https propio");
    igual(V("V-d1").foto, "datos-empresas/x/fotos/d1.webp", "la presentación sin foto propia sí la recibe");
    igual(r.fotos, 3, "cuenta las fotos completadas");
    igual(D.fusionarSemilla().fotos, 0, "segunda vez no hace nada");
  });
});
prueba(
  "la firma de la semilla cambia si cambian las fotos (así se completan en equipos que ya tenían datos)",
  function () {
    var a = contexto({ semilla: semillaConFotos }),
      b = contexto({
        semilla: function (c) {
          semillaConFotos(c);
          c.LP.semilla.productos[0].foto = "datos-empresas/x/fotos/otra.webp";
        },
      });
    return Promise.all([a.datos.iniciar(), b.datos.iniciar()]).then(function () {
      var fa = a.datos.meta("firmaSemilla"),
        fb = b.datos.meta("firmaSemilla");
      cierto(fa && fb && fa !== fb, "firmas distintas: " + fa + " / " + fb);
    });
  }
);

/* ---------- paquete de fotos de la empresa ---------- */
// The pilot's photo package is confidential test data: privado/la-popular/datos-empresas/ (the app paths datos-empresas/la-popular/…
// that the seed and the manifest use map onto that folder).
var PRIVADO = path.join(RAIZ, "..", "privado", "la-popular");
function enPrivado(ruta) {
  return path.join(PRIVADO, "datos-empresas", ruta.replace(/^datos-empresas\/la-popular\//, ""));
}
prueba("paquete de fotos: manifiesto, archivos, pesos y semilla coinciden", function () {
  var base = path.join(PRIVADO, "datos-empresas");
  var mf = JSON.parse(fs.readFileSync(path.join(base, "fotos.json"), "utf8"));
  var LP = contexto(),
    F = LP.fotos,
    sem = LP.semilla;
  var ids = {};
  sem.productos.forEach(function (p) {
    ids[p.id] = p;
    p.variantes.forEach(function (v) {
      ids[v.id] = v;
    });
  });
  var total = 0,
    n = 0,
    usados = {};
  Object.keys(mf.variantes)
    .concat(Object.keys(mf.productos))
    .forEach(function (id) {
      cierto(ids[id], "id inexistente en el catálogo: " + id);
      var ruta = id.charAt(0) === "P" ? mf.productos[id] : mf.variantes[id];
      cierto(F.validar(ruta) === ruta, "ruta no válida: " + ruta);
      cierto(ids[id].foto === ruta, "la semilla no trae la foto de " + id);
      if (!usados[ruta]) {
        usados[ruta] = 1;
        var st = fs.statSync(enPrivado(ruta));
        n++;
        total += st.size;
        cierto(st.size > 0 && st.size <= 8 * 1024, ruta + " pesa " + st.size + " B (objetivo < 8 KB)");
        var cab = fs.readFileSync(enPrivado(ruta)).slice(0, 12);
        cierto(cab.slice(0, 4).toString() === "RIFF" && cab.slice(8, 12).toString() === "WEBP", ruta + " no es WebP");
      }
    });
  var enSemilla = 0;
  Object.keys(ids).forEach(function (id) {
    if (ids[id].foto) enSemilla++;
  });
  igual(
    enSemilla,
    Object.keys(mf.variantes).length + Object.keys(mf.productos).length,
    "la semilla no trae fotos de más"
  );
  var enDisco = fs.readdirSync(path.join(base, "fotos")).filter(function (f) {
    return /\.webp$/.test(f);
  });
  igual(enDisco.length, n, "archivos sin usar o faltantes en fotos/");
  cierto(total < 1024 * 1024, "el paquete pesa " + total + " B");
  console.log("  (" + n + " archivos, " + (total / 1024).toFixed(0) + " KB)");
});
prueba("emparejamiento: casos difíciles quedan en la presentación correcta y lo dudoso no entra", function () {
  var mf = JSON.parse(fs.readFileSync(path.join(PRIVADO, "datos-empresas", "fotos.json"), "utf8"));
  function origen(vid) {
    return (mf.origen || {})[mf.variantes[vid]] || "";
  }
  cierto(
    /«Dr\. P\. St\/Cream»/.test(origen("V-soda-dr-pepper-latas-12-oz-strawberries-y-cream")),
    "Dr. P. St/Cream → Dr Pepper Strawberries & Cream (lata 12 oz)"
  );
  cierto(
    /«MM Lemonade»/.test(origen("V-jugo-minute-maid-latas-12-oz-lemonade")),
    "MM Lemonade → Minute Maid Lemonade (lata 12 oz)"
  );
  cierto(/«Coke Zero»/.test(origen("V-soda-coca-cola-latas-12-oz-zero")), "Coke Zero → Coca-Cola Zero (lata 12 oz)");
  cierto(/«Mt Dew»/.test(origen("V-soda-mountain-dew-botellas-2-l-original")), "Mt Dew (2 L) → Mountain Dew 2 L");
  cierto(/«Coca-Cola 1L»/.test(origen("V-soda-coca-cola-botellas-1-l-original")), "tamaño tomado de la leyenda (1L)");
  var leyendas = Object.keys(mf.origen).map(function (k) {
    return mf.origen[k];
  });
  [
    "Wrigley",
    "Airheads",
    "Gatorade",
    "Powerade",
    "Celsius Energy",
    "Monster Flavors",
    "Country Club",
    "Welch’s Orange",
  ].forEach(function (x) {
    cierto(
      leyendas.every(function (t) {
        return t.indexOf("«" + x) < 0;
      }),
      "no debía emparejarse: " + x
    );
  });
  cierto(
    leyendas.every(function (t) {
      return !/p\.6 «Day/.test(t);
    }),
    "Day's de la pág. 6 no dice si es lata o botella: no se empareja"
  );
  var rep = fs.readFileSync(path.join(PRIVADO, "datos", "fotos_sin_emparejar.md"), "utf8");
  cierto(/Wrigley/.test(rep) && /Gatorade 20oz/.test(rep), "el reporte lista lo que quedó fuera");
});

var p = Promise.resolve();
cola.forEach(function (c) {
  p = p
    .then(function () {
      return c[1]();
    })
    .then(
      function () {
        ok++;
        console.log("✓ " + c[0]);
      },
      function (e) {
        mal++;
        console.log("✗ " + c[0] + "\n    → " + e.message);
      }
    );
});
p.then(function () {
  console.log("\n" + ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
});
