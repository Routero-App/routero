/* =====================================================================
   00-sample-data.js — GENERIC and RANDOM sample material (LP.ejemplo)
   Loaded by the "Load sample material" button (Home and Settings → Demo) and by the
   "Skip" button of the new-company wizard. It comes out different every time: invented businesses (Cookies & Co,
   Almojábanas Now…), products from a generic assortment and RANDOM INVENTED prices.
   It belongs to no customer: real names, products or prices of a company never go here.
   Everything created with this carries demo:true, lives only on the device (never sent to the server)
   and is removed with "Delete sample material". Prices and costs in cents PER CASE.
   ===================================================================== */
var LP = (window.LP = window.LP || {});
/* Texts come from the dictionary (ej.* keys): the sample material is created in the language active when it's loaded.
   Ids and SKUs are technical and not translated. */
function ejT(k, p) {
  return LP.t("ej." + k, p);
}

LP.ejemplo = (function () {
  "use strict";
  /* Generic assortment. tipos = business templates (js/00-template-data.js) the product fits.
     v = presentations: [flavor, size, units per case, oz, minimum price, maximum price] (cents, invented). */
  var ASSORTMENT = [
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

  /* Seeded pseudo-random generator (mulberry32): the same seed gives the same material (useful for tests). */
  function random(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(lista, r) {
    var a = lista.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)),
        x = a[i];
      a[i] = a[j];
      a[j] = x;
    }
    return a;
  }
  function between(r, lo, hi) {
    return lo + Math.floor(r() * (hi - lo + 1));
  }
  /** Invented price: rounded to .25 and ending in 9 (12.49, 12.74, 12.99…). */
  function price(r, lo, hi) {
    return Math.max(99, Math.round(between(r, lo, hi) / 25) * 25 - 1);
  }
  function list(key) {
    return String(ejT(key))
      .split("|")
      .map(function (x) {
        return x.trim();
      })
      .filter(Boolean);
  }

  /**
   * Generates a set of sample material. options: { tipo: business template, semilla: number }.
   * Returns { productos, clientes, semilla }: 6–8 products and 5–7 customers, different every time.
   */
  function generate(options) {
    options = options || {};
    var seed = typeof options.semilla === "number" ? options.semilla : Math.floor(Math.random() * 4294967296);
    var r = random(seed),
      type = options.tipo || "";
    var related = ASSORTMENT.filter(function (p) {
      return !type || p.tipos.indexOf(type) >= 0;
    });
    var others = ASSORTMENT.filter(function (p) {
      return related.indexOf(p) < 0;
    });
    var howMany = between(r, 6, 8);
    var chosen = shuffle(related, r).concat(shuffle(others, r)).slice(0, howMany);
    var products = chosen.map(function (p) {
      var pref = p.k.slice(0, 3).toUpperCase();
      return {
        id: "P-demo-" + p.k,
        nombre: ejT(p.k),
        categoria: ejT(p.cat),
        aplicaSodaTax: false,
        variantes: p.v.map(function (x, i) {
          var pr = price(r, x[4], x[5]);
          return {
            id: "V-demo-" + p.k + "-" + (i + 1),
            sabor: x[0] ? ejT(x[0]) : "",
            tamano: ejT(x[1]),
            unidades: x[2],
            oz: x[3],
            sku: pref + "-" + between(r, 100, 999),
            precio: pr,
            costo: Math.round(pr * (0.62 + r() * 0.16)),
          };
        }),
      };
    });
    var streets = list("calles"),
      city = ejT("ciudad");
    var customers = shuffle(list("negocios"), r)
      .slice(0, between(r, 5, 7))
      .map(function (name, i) {
        return {
          id: "CL-demo-" + (i + 1),
          nombre: name,
          direccion: ejT("dir", { n: between(r, 10, 990), calle: streets[between(r, 0, streets.length - 1)] }),
          ciudad: city,
          estado: "",
          telefono: "555-01" + ("0" + between(r, 0, 99)).slice(-2),
        }; // 555-0100…0199: numbers reserved for fiction
      });
    return { productos: products, clientes: customers, semilla: seed };
  }

  return { generar: generate, ASSORTMENT: ASSORTMENT };
})();
