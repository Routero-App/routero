/* =====================================================================
   13-lista.js — Lista plana de presentaciones (LP.lista)
   Una presentación (variante) = un renglón: "Pepsi · 20 oz · Original".
   La usan el Punto de Venta y el Catálogo. Incluye buscador tolerante a
   acentos, orden, filtros, interruptor "Agrupar por producto" y páginas
   (nunca más de 50 renglones en pantalla). Orden y filtros se recuerdan
   de la persona (preferencia "listas" en LP.prefs: Supabase con sesión; la pestaña sin sesión).
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.lista = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    IC = LP.ui.IC,
    esc = U.esc,
    D = null;
  var POR_PAGINA = 50;
  var ORDENES = LP.i18n.vivo(function () {
    return [
      ["categoria", LP.t("lista.1")],
      ["az", LP.t("lista.2")],
      ["za", LP.t("lista.3")],
      ["precioAsc", LP.t("lista.4")],
      ["precioDesc", LP.t("lista.5")],
      ["vendidos", LP.t("lista.6")],
      ["existencias", LP.t("lista.7")],
      ["recientes", LP.t("lista.8")],
    ];
  });
  var ESPECIALES = LP.i18n.vivo(function () {
    return [
      ["sinprecio", LP.t("lista.9")],
      ["bajo", LP.t("lista.c")],
      ["soda", LP.t("lista.d")],
      ["inactivos", LP.t("lista.e")],
    ];
  });
  var coladores = {};
  var colador = {
    compare: function (a, b) {
      // ordena según el idioma actual
      if (typeof Intl === "undefined" || !Intl.Collator) return a < b ? -1 : a > b ? 1 : 0;
      var loc = LP.i18n.locale();
      return (
        coladores[loc] || (coladores[loc] = new Intl.Collator(loc, { numeric: true, sensitivity: "base" }))
      ).compare(a, b);
    },
  };
  var cache = null,
    cacheVend = null,
    estados = {};

  function datos() {
    return D || (D = LP.datos);
  }
  function invalidar() {
    cache = null;
    cacheVend = null;
  }
  var enlazado = false;
  function enlazarCambios() {
    if (enlazado || !LP.datos) return;
    enlazado = true;
    LP.datos.alCambiar(invalidar);
  }

  /* ---------- preferencias de la persona ---------- */
  var BASE = { orden: "categoria", cat: "", tam: "", stock: false, agrupar: false, esp: "" };
  function todasLasPrefs() {
    var v = LP.prefs ? LP.prefs.leer("listas") : null;
    return v && typeof v === "object" ? v : {};
  }
  function leerPrefs(ctx) {
    var p = todasLasPrefs()[ctx] || {},
      k,
      base = BASE;
    if (ctx === "pos" && LP.pers) {
      base = {};
      for (k in BASE) base[k] = BASE[k];
      base.orden = LP.pers.vistaPos().orden;
    } // orden por defecto de la empresa (Personalizar → Vistas)
    var r = {};
    for (k in base) r[k] = p && p[k] !== undefined ? p[k] : base[k];
    if (
      !ORDENES.some(function (o) {
        return o[0] === r.orden;
      })
    )
      r.orden = "categoria";
    if (LP.pers && !LP.pers.modulo("inventario")) {
      r.stock = false;
      if (r.orden === "existencias") r.orden = "categoria";
      if (r.esp === "bajo") r.esp = "";
    } // módulo apagado: no se filtra por algo que no se ve
    if (LP.pers && !LP.pers.modulo("impuestos") && r.esp === "soda") r.esp = "";
    return r;
  }
  function guardarPrefs(ctx, p) {
    var todas = Object.assign({}, todasLasPrefs());
    todas[ctx] = p;
    if (LP.prefs) LP.prefs.guardar("listas", todas).catch(function () {});
  }

  /* ---------- filas planas (con caché) ---------- */
  function filasBase() {
    if (cache) return cache;
    var d = datos(),
      rows = [],
      i = 0;
    d.productos().forEach(function (p, ip) {
      p.variantes.forEach(function (v) {
        var nom = p.nombre + " " + (v.tamano || "") + " " + (v.sabor || "");
        rows.push({
          p: p,
          v: v,
          ip: ip,
          i: i++,
          nom: U.normalizar(nom),
          txt: U.normalizar(p.nombre + " " + v.tamano + " " + v.sabor + " " + v.sku + " " + p.categoria),
          rank: 0,
        });
      });
    });
    var ord = rows.slice().sort(function (a, b) {
      return colador.compare(a.nom, b.nom) || a.i - b.i;
    });
    ord.forEach(function (r, k) {
      r.rank = k;
    });
    cache = rows;
    return rows;
  }
  function vendidos30() {
    if (cacheVend) return cacheVend;
    var lim = Date.now() - 30 * 86400000,
      m = {};
    datos()
      .ventas()
      .forEach(function (x) {
        if (x.tipo !== "venta" || x.estado === "anulada") return;
        if (new Date(x.fecha).getTime() < lim) return;
        x.lineas.forEach(function (l) {
          m[l.varianteId] = (m[l.varianteId] || 0) + (l.cajas || 0);
        });
      });
    cacheVend = m;
    return m;
  }

  function cumpleEsp(r, esp) {
    var p = r.p,
      v = r.v,
      st;
    switch (esp) {
      case "sinprecio":
        return v.activo !== false && v.sinPrecio;
      case "bajo":
        st = datos().estadoStock(v);
        return v.activo !== false && (st === "bajo" || st === "agotado" || st === "negativo");
      case "soda":
        return !!p.aplicaSodaTax;
      case "inactivos":
        return p.activo === false || v.activo === false;
    }
    return true;
  }

  /** Filas ya filtradas y ordenadas. pr = preferencias, q = texto buscado, op.verInactivos */
  function filas(pr, q, op) {
    op = op || {};
    var qn = U.normalizar(q),
      palabras = qn ? qn.split(/\s+/) : [],
      base = filasBase(),
      r = [],
      d = datos();
    for (var i = 0; i < base.length; i++) {
      var x = base[i],
        p = x.p,
        v = x.v;
      if (pr.esp) {
        if (!cumpleEsp(x, pr.esp)) continue;
      } else if (p.activo === false || v.activo === false) {
        if (!(op.verInactivos && qn)) continue;
      }
      if (pr.cat && p.categoria !== pr.cat) continue;
      if (pr.tam && v.tamano !== pr.tam) continue;
      if (pr.stock && !((v.existencias || 0) > 0)) continue;
      if (palabras.length) {
        var ok = true;
        for (var k = 0; k < palabras.length; k++)
          if (x.txt.indexOf(palabras[k]) < 0) {
            ok = false;
            break;
          }
        if (!ok) continue;
      }
      r.push(x);
    }
    var vend = pr.orden === "vendidos" ? vendidos30() : null;
    function precio(x) {
      return x.v.sinPrecio ? null : x.v.precio;
    }
    var cmp = {
      categoria: function (a, b) {
        return colador.compare(a.p.categoria, b.p.categoria) || a.rank - b.rank;
      },
      az: function (a, b) {
        return a.rank - b.rank;
      },
      za: function (a, b) {
        return b.rank - a.rank;
      },
      precioAsc: function (a, b) {
        var pa = precio(a),
          pb = precio(b);
        if (pa === null || pb === null) return pa === pb ? a.rank - b.rank : pa === null ? 1 : -1;
        return pa - pb || a.rank - b.rank;
      },
      precioDesc: function (a, b) {
        var pa = precio(a),
          pb = precio(b);
        if (pa === null || pb === null) return pa === pb ? a.rank - b.rank : pa === null ? 1 : -1;
        return pb - pa || a.rank - b.rank;
      },
      vendidos: function (a, b) {
        return (vend[b.v.id] || 0) - (vend[a.v.id] || 0) || a.rank - b.rank;
      },
      existencias: function (a, b) {
        return (a.v.existencias || 0) - (b.v.existencias || 0) || a.rank - b.rank;
      },
      recientes: function (a, b) {
        var ea = a.p.editado || "",
          eb = b.p.editado || "";
        return ea === eb ? b.ip - a.ip || a.i - b.i : ea < eb ? 1 : -1;
      },
    }[pr.orden];
    r.sort(cmp);
    if (vend)
      r.forEach(function (x) {
        x.vend = vend[x.v.id] || 0;
      });
    return r;
  }

  function tamanos() {
    var s = {},
      l = [];
    filasBase().forEach(function (x) {
      var t = x.v.tamano;
      if (t && x.v.activo !== false && x.p.activo !== false && !s[t]) {
        s[t] = 1;
        l.push(t);
      }
    });
    return l.sort(function (a, b) {
      return colador.compare(a, b);
    });
  }

  /* ---------- textos ---------- */
  function nombreRenglon(p, v) {
    return [p.nombre, v.tamano, v.sabor].filter(Boolean).join(" · ");
  }
  /** Miniatura de 48 px (foto de la presentación → del producto → marcador neutro). Ver js/07-fotos.js */
  function fotoHtml(p, v, tam) {
    return LP.fotos.miniaturaHtml(p, v, tam || 48);
  }
  function existenciasHtml(v) {
    var st = datos().estadoStock(v);
    return st === "apagado" || st === "sincargar" ? "" : LP.comun.textoExistencias(v);
  }

  /** Qué se muestra en cada renglón (Personalizar → Vistas): foto, existencias, precio y SKU. Sin op.mostrar, todo como siempre (SKU no). */
  function que(op) {
    var m = (op && op.mostrar) || {};
    return {
      foto: m.foto !== false && LP.pers.modulo("fotos"),
      existencias: m.existencias !== false && LP.pers.modulo("inventario"),
      precio: m.precio !== false,
      sku: m.sku === true,
    };
  }

  /** Tarjeta de la vista "Cuadrícula con fotos": foto grande, nombre y precio. */
  function tarjetaHtml(x, op) {
    var p = x.p,
      v = x.v,
      c = LP.comun,
      m = que(op),
      pp = op && op.clienteId ? datos().precioPara(op.clienteId, v.id) : null;
    return (
      '<button type="button" class="fila-lista renglon-var tarjeta-var" data-v="' +
      esc(v.id) +
      '">' +
      (m.foto ? fotoHtml(p, v, 96) : "") +
      '<span class="nombre-fila">' +
      esc(nombreRenglon(p, v)) +
      "</span>" +
      (m.sku && v.sku ? '<span class="sub">SKU ' + esc(v.sku) + "</span>" : "") +
      (m.precio
        ? '<span class="negrita">' + c.precioHtml(v, pp && pp.especial ? pp.precio : undefined) + "</span>"
        : "") +
      (m.existencias ? '<span class="sub">' + existenciasHtml(v) + "</span>" : "") +
      "</button>"
    );
  }

  function renglonHtml(x, op) {
    var p = x.p,
      v = x.v,
      c = LP.comun,
      m = que(op);
    var pp = op && op.clienteId ? datos().precioPara(op.clienteId, v.id) : null;
    var insig =
      (p.demo ? ui.insignia(LP.t("com.1l"), "neutro") + " " : "") +
      (p.activo === false || v.activo === false ? ui.insignia(LP.t("lista.e"), "neutro") + " " : "") +
      (p.aplicaSodaTax && op && op.mostrarSoda ? ui.insignia(LP.t("lista.d"), "naranja") + " " : "");
    var sub =
      insig +
      esc(p.categoria) +
      (m.sku && v.sku ? " " + LP.t("lista.f") + " " + esc(v.sku) : "") +
      (v.unidades ? " · " + v.unidades + " u/" + esc(LP.voc("unidad")) : "") +
      (x.vend
        ? " · " + U.plural(x.vend, LP.voc("unidad"), LP.voc("unidad", { plural: true })) + " " + LP.t("lista.g")
        : "");
    var cuerpo =
      (m.foto ? fotoHtml(p, v) : "") +
      '<div class="crece"><div class="nombre-fila">' +
      esc(nombreRenglon(p, v)) +
      '</div><div class="sub">' +
      sub +
      "</div></div>" +
      '<div class="derecha">' +
      (m.precio
        ? '<div class="negrita">' + c.precioHtml(v, pp && pp.especial ? pp.precio : undefined) + "</div>"
        : "") +
      (m.existencias ? '<div class="sub">' + existenciasHtml(v) + "</div>" : "") +
      "</div>";
    if (op && op.href)
      return (
        '<a class="fila-lista renglon-var" data-v="' + esc(v.id) + '" href="' + esc(op.href(x)) + '">' + cuerpo + "</a>"
      );
    return '<button type="button" class="fila-lista renglon-var" data-v="' + esc(v.id) + '">' + cuerpo + "</button>";
  }

  /* ---------- componente ---------- */
  /**
   * montar(el, op)  op = { ctx, clienteId, especiales, verInactivos, q, idQ, placeholder, ayudaVacio, vacioNuevo ({icono, titulo, texto, accion} for the first-use empty state),
   *   mostrarSinBuscar (en vista agrupada), alElegir({producto, variante}), alElegirProducto(p), href(x),
   *   htmlProducto(p, vars), hrefProducto, mostrarSoda }
   * Devuelve { pintar, preferencias }.
   */
  function montar(el, op) {
    enlazarCambios();
    var ctx = op.ctx,
      pr = leerPrefs(ctx),
      est = (estados[ctx] = estados[ctx] || { q: "", pagina: 0 });
    if (op.q !== undefined) est.q = op.q;
    if (op.esp !== undefined) {
      pr.esp = op.esp;
      guardarPrefs(ctx, pr);
    }
    var idQ = op.idQ || "li-q";
    var cats = datos().config().categorias || [];
    el.innerHTML =
      '<div class="lista-barra">' +
      '<div class="fila fila-busqueda" style="flex-wrap:nowrap"><div class="buscador" style="flex:1">' +
      IC.buscar +
      '<input type="search" id="' +
      idQ +
      '" placeholder="' +
      esc(op.placeholder || LP.t("lista.h")) +
      '" value="' +
      esc(est.q) +
      '" autocomplete="off" aria-label="' +
      esc(LP.t("pos.1k")) +
      '"></div>' +
      "</div>" +
      '<div class="chips mt-s" id="li-cats" role="group" aria-label="' +
      esc(LP.t("lista.i")) +
      '"></div>' +
      '<div class="chips mt-s" id="li-filtros">' +
      '<select class="chip" id="li-orden" aria-label="' +
      esc(LP.t("lista.j")) +
      '">' +
      ORDENES.filter(function (o) {
        return o[0] !== "existencias" || LP.pers.modulo("inventario");
      })
        .map(function (o) {
          return (
            '<option value="' +
            o[0] +
            '"' +
            (pr.orden === o[0] ? " selected" : "") +
            ">" +
            LP.t("lista.k") +
            " " +
            o[1] +
            "</option>"
          );
        })
        .join("") +
      "</select>" +
      '<select class="chip" id="li-tam" aria-label="' +
      esc(LP.t("lista.l")) +
      '"><option value="">' +
      LP.t("lista.m") +
      "</option>" +
      tamanos()
        .map(function (t) {
          return '<option value="' + esc(t) + '"' + (pr.tam === t ? " selected" : "") + ">" + esc(t) + "</option>";
        })
        .join("") +
      "</select>" +
      (LP.pers.modulo("inventario")
        ? '<button type="button" class="chip" id="li-stock" aria-pressed="false">' + LP.t("lista.n") + "</button>"
        : "") +
      '<button type="button" class="chip" id="li-agrupar" aria-pressed="false">' +
      LP.t("lista.o") +
      "</button>" +
      (op.especiales
        ? ESPECIALES.filter(function (f) {
            return (
              (f[0] !== "bajo" || LP.pers.modulo("inventario")) && (f[0] !== "soda" || LP.pers.modulo("impuestos"))
            );
          })
            .map(function (f) {
              return '<button type="button" class="chip" data-esp="' + f[0] + '">' + esc(f[1]) + "</button>";
            })
            .join("")
        : "") +
      (op.extrasHtml || "") +
      "</div></div>" +
      '<div id="li-res"></div>';
    var res = el.querySelector("#li-res"),
      qEl = el.querySelector("#" + idQ);
    LP.fotos.enlazar(el); // tocar una miniatura abre el visor sin tocar el renglón

    function pintarCats() {
      var h =
        '<button type="button" class="chip' +
        (!pr.cat ? " activo" : "") +
        '" data-cat="">' +
        LP.t("com.m") +
        "</button>" +
        cats
          .map(function (c, i) {
            return (
              '<button type="button" class="chip' +
              (pr.cat === c ? " activo" : "") +
              '" data-cat="' +
              i +
              '">' +
              esc(c) +
              "</button>"
            );
          })
          .join("");
      el.querySelector("#li-cats").innerHTML = h;
      var bs = el.querySelector("#li-stock");
      if (bs) {
        bs.classList.toggle("activo", pr.stock);
        bs.setAttribute("aria-pressed", pr.stock ? "true" : "false");
      }
      el.querySelector("#li-agrupar").classList.toggle("activo", pr.agrupar);
      el.querySelector("#li-agrupar").setAttribute("aria-pressed", pr.agrupar ? "true" : "false");
      el.querySelectorAll("[data-esp]").forEach(function (b) {
        b.classList.toggle("activo", b.getAttribute("data-esp") === pr.esp);
      });
    }

    /** Empty list: "nothing yet" (first use) when no filter is on, "no results" with a Clear filters button otherwise. */
    function tarjetaVacia() {
      var tarjeta = document.createElement("div"),
        filtrado = !!(est.q || pr.cat || pr.tam || pr.stock || pr.esp);
      tarjeta.className = "tarjeta mt-s";
      if (!filtrado && op.vacioNuevo) tarjeta.append(LP.comun.vacio(op.vacioNuevo));
      else
        tarjeta.append(
          LP.comun.vacio({
            icono: "buscar",
            titulo: LP.t("vacio.sinResultados.t"),
            texto: LP.t("vacio.sinResultados.x"),
            secundaria: {
              texto: LP.t("vacio.limpiar"),
              al: function () {
                est.q = "";
                qEl.value = "";
                pr.cat = "";
                pr.tam = "";
                pr.stock = false;
                pr.esp = "";
                el.querySelector("#li-tam").value = "";
                guardarPrefs(ctx, pr);
                est.pagina = 0;
                pintarCats();
                pintar();
              },
            },
          })
        );
      return tarjeta;
    }

    function pintar() {
      var t0 = Date.now();
      var r = filas(pr, est.q, op);
      var sinBuscar = !est.q && !pr.cat && !pr.esp;
      if (pr.agrupar && op.mostrarSinBuscar === false && sinBuscar) {
        res.innerHTML = "";
        return;
      }
      var items, total, unidad;
      if (pr.agrupar) {
        var vistos = {},
          grupos = [];
        r.forEach(function (x) {
          if (!vistos[x.p.id]) {
            vistos[x.p.id] = { p: x.p, vars: [] };
            grupos.push(vistos[x.p.id]);
          }
          vistos[x.p.id].vars.push(x.v);
        });
        items = grupos;
        total = grupos.length;
        unidad = [LP.voc("producto"), LP.voc("producto", { plural: true })];
      } else {
        items = r;
        total = r.length;
        unidad = [LP.t("lista.p"), LP.t("pl.presentaciones")];
      }
      var paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
      if (est.pagina >= paginas) est.pagina = paginas - 1;
      var trozo = items.slice(est.pagina * POR_PAGINA, (est.pagina + 1) * POR_PAGINA),
        h;
      if (!trozo.length) {
        res.replaceChildren(tarjetaVacia());
        res.setAttribute("data-ms", String(Date.now() - t0));
        return;
      }
      if (pr.agrupar) {
        h = '<p class="sub mt-s">' + U.plural(total, unidad[0], unidad[1]) + "</p>" + op.htmlProducto(trozo);
      } else if (op.vista === "cuadricula") {
        h =
          '<p class="sub mt-s" id="li-cuenta">' +
          U.plural(total, unidad[0], unidad[1]) +
          '</p><div class="lista-cuadricula">' +
          trozo
            .map(function (x) {
              return tarjetaHtml(x, op);
            })
            .join("") +
          "</div>";
      } else if (op.vista === "categorias") {
        // por categorías: un encabezado cada vez que cambia la categoría (el orden por categoría las junta; con otro orden se repiten)
        var cat = null,
          partes = [];
        trozo.forEach(function (x) {
          if (x.p.categoria !== cat) {
            cat = x.p.categoria;
            partes.push('<div class="lista-cat-titulo">' + esc(cat || LP.t("lista.s")) + "</div>");
          }
          partes.push(renglonHtml(x, op));
        });
        h =
          '<p class="sub mt-s" id="li-cuenta">' +
          U.plural(total, unidad[0], unidad[1]) +
          '</p><div class="lista-filas lista-plana lista-por-categorias">' +
          partes.join("") +
          "</div>";
      } else {
        h =
          '<p class="sub mt-s" id="li-cuenta">' +
          U.plural(total, unidad[0], unidad[1]) +
          '</p><div class="lista-filas lista-plana">' +
          trozo
            .map(function (x) {
              return renglonHtml(x, op);
            })
            .join("") +
          "</div>";
      }
      res.innerHTML = h + LP.comun.paginador(est.pagina, total, POR_PAGINA);
      res.setAttribute("data-ms", String(Date.now() - t0));
    }

    el.addEventListener(
      "input",
      U.debounce(function (ev) {
        if (ev.target !== qEl) return;
        est.q = qEl.value;
        est.pagina = 0;
        pintar();
      }, 120)
    );
    el.addEventListener("change", function (ev) {
      var id = ev.target.id;
      if (id === "li-orden") pr.orden = ev.target.value;
      else if (id === "li-tam") pr.tam = ev.target.value;
      else return;
      guardarPrefs(ctx, pr);
      est.pagina = 0;
      pintar();
    });
    function cambiar(f) {
      f();
      guardarPrefs(ctx, pr);
      est.pagina = 0;
      pintarCats();
      pintar();
    }
    ui.al(el, "click", "[data-cat]", function (b) {
      var i = b.getAttribute("data-cat");
      cambiar(function () {
        pr.cat = i === "" ? "" : cats[+i];
      });
    });
    ui.al(el, "click", "#li-stock", function () {
      cambiar(function () {
        pr.stock = !pr.stock;
      });
    });
    ui.al(el, "click", "#li-agrupar", function () {
      cambiar(function () {
        pr.agrupar = !pr.agrupar;
      });
    });
    ui.al(el, "click", "[data-esp]", function (b) {
      var f = b.getAttribute("data-esp");
      cambiar(function () {
        pr.esp = pr.esp === f ? "" : f;
      });
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      est.pagina = +b.getAttribute("data-pagina");
      pintar();
      var t = el.querySelector("#li-res");
      if (t.scrollIntoView) t.scrollIntoView({ block: "nearest" });
    });
    ui.al(el, "click", "button.renglon-var", function (b) {
      var x = datos().variante(b.getAttribute("data-v"));
      if (x && op.alElegir) op.alElegir(x);
    });
    ui.al(el, "click", "button[data-p]", function (b) {
      var p = datos().producto(b.getAttribute("data-p"));
      if (p && op.alElegirProducto) op.alElegirProducto(p);
    });
    pintarCats();
    pintar();
    return {
      pintar: pintar,
      preferencias: function () {
        return pr;
      },
    };
  }

  function reiniciar(ctx) {
    delete estados[ctx];
  }

  return {
    reiniciar: reiniciar,
    montar: montar,
    filas: filas,
    vendidos30: vendidos30,
    leerPrefs: leerPrefs,
    nombreRenglon: nombreRenglon,
    ORDENES: ORDENES,
    invalidar: invalidar,
    POR_PAGINA: POR_PAGINA,
  };
})();
