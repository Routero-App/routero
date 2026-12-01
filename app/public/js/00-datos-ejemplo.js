/* =====================================================================
   00-datos-ejemplo.js — Material de prueba GENÉRICO y ALEATORIO (LP.ejemplo)
   Lo carga el botón "Cargar material de prueba" (Inicio y Configuración → Demostración) y el botón
   "Omitir" del asistente de empresa nueva. Cada vez sale distinto: negocios inventados (Cookies & Co,
   Almojábanas Now…), productos de un surtido genérico y precios INVENTADOS al azar.
   No es de ningún cliente: aquí nunca van nombres, productos ni precios reales de una empresa.
   Todo lo que se crea con esto lleva demo:true, vive solo en el dispositivo (nunca se envía al servidor)
   y se quita con "Borrar material de prueba". Precios y costos en centavos POR CAJA.
   ===================================================================== */
var LP = (window.LP = window.LP || {});
/* Los textos vienen del diccionario (claves ej.*): el material de prueba se crea en el idioma que esté activo al cargarlo.
   Los ids y SKU son técnicos y no se traducen. */
function ejT(k, p) {
  return LP.t("ej." + k, p);
}

LP.ejemplo = (function () {
  "use strict";
  /* Surtido genérico. tipos = plantillas de negocio (js/00-plantillas-datos.js) a las que encaja el producto.
     v = presentaciones: [sabor, tamaño, unidades por caja, oz, precio mínimo, precio máximo] (centavos, inventados). */
  var SURTIDO = [
    {
      k: "agua",
      cat: "bebidas",
      tipos: ["bebidas", "abarrotes", "generica"],
      v: [
        ["natural", "bot500", 24, 16.9, 500, 900],
        ["natural", "bot1l", 12, 33.8, 600, 1000],
      ],
    },
    {
      k: "cola",
      cat: "bebidas",
      tipos: ["bebidas", "abarrotes", "generica"],
      v: [
        ["original", "lata355", 24, 12, 1100, 1700],
        ["sinazucar", "lata355", 24, 12, 1100, 1700],
      ],
    },
    {
      k: "jugo",
      cat: "bebidas",
      tipos: ["bebidas", "abarrotes"],
      v: [
        ["naranja", "bot1l", 12, 33.8, 1500, 2200],
        ["naranja", "caj250", 27, 8.5, 1300, 1900],
      ],
    },
    {
      k: "te",
      cat: "bebidas",
      tipos: ["bebidas", "generica"],
      v: [
        ["limon", "bot500", 24, 16.9, 1200, 1800],
        ["durazno", "bot500", 24, 16.9, 1200, 1800],
      ],
    },
    {
      k: "limonada",
      cat: "bebidas",
      tipos: ["bebidas", "panaderia"],
      v: [["original", "bot500", 12, 16.9, 900, 1500]],
    },
    {
      k: "papas",
      cat: "botanas",
      tipos: ["abarrotes", "bebidas", "generica"],
      v: [
        ["sal", "bolsa45", 30, 1.6, 1300, 1900],
        ["limon", "bolsa45", 30, 1.6, 1300, 1900],
      ],
    },
    {
      k: "galletas",
      cat: "botanas",
      tipos: ["abarrotes", "panaderia", "generica"],
      v: [
        ["vainilla", "paq6", 24, 0, 1000, 1500],
        ["chocolate", "paq6", 24, 0, 1000, 1600],
      ],
    },
    { k: "mani", cat: "botanas", tipos: ["abarrotes", "bebidas"], v: [["sal", "bolsa45", 24, 1.6, 900, 1400]] },
    {
      k: "palomitas",
      cat: "botanas",
      tipos: ["abarrotes", "generica"],
      v: [["mantequilla", "bolsa45", 24, 1.6, 900, 1400]],
    },
    {
      k: "pan",
      cat: "panaderia",
      tipos: ["panaderia", "abarrotes"],
      v: [
        ["blanco", "unidad", 12, 0, 1800, 2800],
        ["integral", "unidad", 12, 0, 2000, 3000],
      ],
    },
    {
      k: "almojabanas",
      cat: "panaderia",
      tipos: ["panaderia", "generica"],
      v: [["queso", "bandeja6", 10, 0, 1500, 2600]],
    },
    { k: "pandebono", cat: "panaderia", tipos: ["panaderia"], v: [["queso", "bandeja6", 10, 0, 1500, 2600]] },
    {
      k: "croissant",
      cat: "panaderia",
      tipos: ["panaderia", "generica"],
      v: [
        ["mantequilla", "paq6", 8, 0, 1800, 3000],
        ["chocolate", "paq6", 8, 0, 2000, 3200],
      ],
    },
    { k: "brownies", cat: "panaderia", tipos: ["panaderia"], v: [["chocolate", "bandeja6", 10, 0, 2000, 3200]] },
    { k: "arroz", cat: "abarrotes", tipos: ["abarrotes", "generica"], v: [["", "kg1", 20, 0, 2200, 3400]] },
    { k: "cafe", cat: "abarrotes", tipos: ["abarrotes", "panaderia"], v: [["original", "g500", 12, 0, 4500, 7000]] },
    { k: "atun", cat: "abarrotes", tipos: ["abarrotes"], v: [["", "lata170", 48, 6, 3500, 5200]] },
    {
      k: "servilletas",
      cat: "papel",
      tipos: ["desechables", "abarrotes", "panaderia", "generica"],
      v: [["", "paq100", 40, 0, 900, 1500]],
    },
    {
      k: "vasos",
      cat: "desechables",
      tipos: ["desechables", "bebidas", "panaderia"],
      v: [["", "oz12", 20, 0, 1800, 2900]],
    },
    { k: "platos", cat: "desechables", tipos: ["desechables", "generica"], v: [["", "cm23", 20, 0, 1600, 2600]] },
    { k: "bolsas", cat: "desechables", tipos: ["desechables"], v: [["", "gal13", 10, 0, 2000, 3200]] },
    {
      k: "contenedores",
      cat: "desechables",
      tipos: ["desechables", "panaderia"],
      v: [["", "paq50", 6, 0, 2500, 4000]],
    },
  ];

  /* Generador pseudoaleatorio con semilla (mulberry32): la misma semilla da el mismo material (útil para pruebas). */
  function azar(semilla) {
    var a = semilla >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function barajar(lista, r) {
    var a = lista.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)),
        x = a[i];
      a[i] = a[j];
      a[j] = x;
    }
    return a;
  }
  function entre(r, lo, hi) {
    return lo + Math.floor(r() * (hi - lo + 1));
  }
  /** Precio inventado: redondeado a .25 y terminado en 9 (12.49, 12.74, 12.99…). */
  function precio(r, lo, hi) {
    return Math.max(99, Math.round(entre(r, lo, hi) / 25) * 25 - 1);
  }
  function lista(clave) {
    return String(ejT(clave))
      .split("|")
      .map(function (x) {
        return x.trim();
      })
      .filter(Boolean);
  }

  /**
   * Genera un juego de material de prueba. opciones: { tipo: plantilla de negocio, semilla: número }.
   * Devuelve { productos, clientes, semilla }: 6–8 productos y 5–7 clientes distintos cada vez.
   */
  function generar(opciones) {
    opciones = opciones || {};
    var semilla = typeof opciones.semilla === "number" ? opciones.semilla : Math.floor(Math.random() * 4294967296);
    var r = azar(semilla),
      tipo = opciones.tipo || "";
    var afines = SURTIDO.filter(function (p) {
      return !tipo || p.tipos.indexOf(tipo) >= 0;
    });
    var otros = SURTIDO.filter(function (p) {
      return afines.indexOf(p) < 0;
    });
    var cuantos = entre(r, 6, 8);
    var elegidos = barajar(afines, r).concat(barajar(otros, r)).slice(0, cuantos);
    var productos = elegidos.map(function (p) {
      var pref = p.k.slice(0, 3).toUpperCase();
      return {
        id: "P-demo-" + p.k,
        nombre: ejT(p.k),
        categoria: ejT(p.cat),
        aplicaSodaTax: false,
        variantes: p.v.map(function (x, i) {
          var pr = precio(r, x[4], x[5]);
          return {
            id: "V-demo-" + p.k + "-" + (i + 1),
            sabor: x[0] ? ejT(x[0]) : "",
            tamano: ejT(x[1]),
            unidades: x[2],
            oz: x[3],
            sku: pref + "-" + entre(r, 100, 999),
            precio: pr,
            costo: Math.round(pr * (0.62 + r() * 0.16)),
          };
        }),
      };
    });
    var calles = lista("calles"),
      ciudad = ejT("ciudad");
    var clientes = barajar(lista("negocios"), r)
      .slice(0, entre(r, 5, 7))
      .map(function (nombre, i) {
        return {
          id: "CL-demo-" + (i + 1),
          nombre: nombre,
          direccion: ejT("dir", { n: entre(r, 10, 990), calle: calles[entre(r, 0, calles.length - 1)] }),
          ciudad: ciudad,
          estado: "",
          telefono: "555-01" + ("0" + entre(r, 0, 99)).slice(-2),
        }; // 555-0100…0199: números reservados para ficción
      });
    return { productos: productos, clientes: clientes, semilla: semilla };
  }

  return { generar: generar, SURTIDO: SURTIDO };
})();
