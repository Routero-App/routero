/* =====================================================================
   30-reports.js — Reportes del dueño (LP.reportes y la pantalla #/reportes)
   Se calculan EN ESTE DISPOSITIVO con los datos que la persona ya tiene (sincronizados o locales); no hay
   consulta nueva al servidor. Una sola pasada por las ventas y otra por los cobros.
   Vistas: ventas (por día, por vendedor, por producto y por cliente) · cartera por antigüedad (0–7, 8–30, 31–60, >60 días) ·
   ventas bajo precio de lista · cobros por forma de pago. Cada tabla se exporta a CSV con LP.util.escribirCSV.
   Permisos (js/06-permissions.js):
     - entrar: "ver:reportes" = ver:ventas + módulo "reportes" encendido (Personalizar → Módulos).
     - ventas: el alcance del perfil (propias_dia · propias · todas) con LP.permisos.veVenta, como el resto de la app.
     - costos y márgenes: "costos:ver".
     - cartera: "ver:pagos" (pantalla Pagos y Cobros, donde se ven los saldos) y módulo "cobros".
     - cobros: "ver:pagos" o "cobro:registrar", y módulo "cobros"; con alcance restringido solo cuenta lo aplicado a ventas visibles.
   El material de prueba (demo:true) entra mientras esté cargado: vive en las mismas colecciones y se borra con ellas.
   Días: hora local del dispositivo (LP.util.fechaClave), igual que la lista de Ventas.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.reportes = (function () {
  "use strict";
  var U = LP.util;
  var TOP = 10; // productos que se muestran uno por uno; el resto va en una fila
  var CHART_DAYS = 62; // con más días la gráfica y la tabla por día solo muestran los días con ventas

  /* ------------------------------------------------------------------ Periodo */
  function firstOfMonth(key) {
    return key.slice(0, 8) + "01";
  }
  function validKey(c) {
    return /^\d{4}-\d{2}-\d{2}$/.test(c || "") && U.fechaClave(U.deClave(c)) === c;
  }
  /** tipo: hoy | semana | mes | mesPasado | rango → { desde, hasta } ("YYYY-MM-DD", inclusive) o null si el rango no es válido. La semana empieza el lunes. */
  function range(type, today, since, until) {
    today = today || U.hoy();
    if (type === "semana") return { desde: U.sumarDias(today, -(U.diaSemana(today) - 1)), hasta: today };
    if (type === "mes") return { desde: firstOfMonth(today), hasta: today };
    if (type === "mesPasado") {
      var end = U.sumarDias(firstOfMonth(today), -1);
      return { desde: firstOfMonth(end), hasta: end };
    }
    if (type === "rango") {
      if (!validKey(since) || !validKey(until)) return null;
      return since <= until ? { desde: since, hasta: until } : { desde: until, hasta: since };
    }
    return { desde: today, hasta: today };
  }
  /** Días entre dos claves "YYYY-MM-DD" (b - a), a mediodía local para no tropezar con el horario de verano. */
  function daysBetween(a, b) {
    return Math.round((U.deClave(b) - U.deClave(a)) / 86400000);
  }
  /** Tramo de antigüedad: 0 = 0–7 días, 1 = 8–30, 2 = 31–60, 3 = más de 60. */
  function segment(days) {
    return days <= 7 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : 3;
  }

  /* ------------------------------------------------------------------ Cálculo */
  function add(map, key, name) {
    var x = map[key];
    if (!x) x = map[key] = { clave: key, nombre: name, total: 0, tickets: 0, cajas: 0 };
    return x;
  }
  function byTotal(a, b) {
    return b.total - a.total || (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0);
  }

  /**
   * Calcula todas las vistas de una vez.
   * o = { desde, hasta, hoy?, ahora?, ventas?, pagos?, verCostos?, verCartera?, verCobros? }  (lo que falte sale de LP.datos / LP.permisos)
   */
  function compute(o) {
    o = o || {};
    var D = LP.datos,
      P = LP.permisos;
    var sales = o.ventas || D.ventas(),
      payments = o.pagos || D.pagos();
    var today = o.hoy || U.hoy(),
      now = o.ahora || new Date().toISOString();
    var since = o.desde || today,
      until = o.hasta || today;
    var p = permissions();
    var seeCosts = o.verCostos !== undefined ? o.verCostos : p.costos;
    var seePortfolio = o.verCartera !== undefined ? o.verCartera : p.cartera;
    var seeCollections = o.verCobros !== undefined ? o.verCobros : p.cobros;
    var restricted = !!(P.actual() && P.alcance() !== "todas");

    var costCache = {},
      listCache = {};
    function costOf(vid) {
      if (!(vid in costCache)) {
        var x = D.variante(vid);
        costCache[vid] = x && typeof x.variante.costo === "number" ? x.variante.costo : null;
      }
      return costCache[vid];
    }
    function catalogList(vid) {
      if (!(vid in listCache)) {
        var x = D.variante(vid);
        listCache[vid] = x && !x.variante.sinPrecio && typeof x.variante.precio === "number" ? x.variante.precio : null;
      }
      return listCache[vid];
    }
    var daysCache = {};

    var res = { total: 0, tickets: 0, cajas: 0, importeLineas: 0, costo: 0, importeConCosto: 0, sinCosto: 0 };
    var days = {},
      seller = {},
      prod = {},
      cli = {},
      low = [],
      belowTotal = 0,
      lowEstimated = 0;
    var portfolio = seePortfolio ? { tramos: [0, 0, 0, 0], total: 0, tickets: 0, clientes: {} } : null;
    var visible = {};

    for (var i = 0; i < sales.length; i++) {
      var v = sales[i];
      if (restricted && !P.veVenta(v, now)) continue;
      visible[v.id] = true;
      if (v.tipo !== "venta" || v.estado === "anulada") continue;
      var day = U.fechaClave(v.fecha);
      var cn = (v.cliente && LP.t.val(v.cliente.nombre)) || v.clienteId || "—";
      if (portfolio) {
        var balance = D.saldoVenta(v);
        if (balance > 0) {
          var dd = daysCache[day];
          if (dd === undefined) dd = daysCache[day] = Math.max(0, daysBetween(day, today));
          var t = segment(dd),
            cc = portfolio.clientes[v.clienteId];
          if (!cc)
            cc = portfolio.clientes[v.clienteId] = {
              clave: v.clienteId,
              nombre: cn,
              tramos: [0, 0, 0, 0],
              total: 0,
              tickets: 0,
              dias: 0,
            };
          cc.tramos[t] += balance;
          cc.total += balance;
          cc.tickets++;
          if (dd > cc.dias) cc.dias = dd;
          portfolio.tramos[t] += balance;
          portfolio.total += balance;
          portfolio.tickets++;
        }
      }
      if (day < since || day > until) continue;
      var boxes = 0,
        lines = v.lineas || [];
      for (var j = 0; j < lines.length; j++) {
        var l = lines[j],
          n = Math.round(l.cajas || 0),
          price = Math.round(l.precio || 0),
          amount = n * price;
        boxes += n;
        var kp = l.varianteId || l.descripcion || "?";
        var pr = prod[kp];
        if (!pr)
          pr = prod[kp] = { clave: kp, nombre: l.descripcion || kp, cajas: 0, importe: 0, costo: 0, sinCosto: false };
        pr.cajas += n;
        pr.importe += amount;
        res.importeLineas += amount;
        if (seeCosts) {
          var c = costOf(l.varianteId);
          if (c === null) {
            pr.sinCosto = true;
            res.sinCosto++;
          } else {
            pr.costo += c * n;
            res.costo += c * n;
            res.importeConCosto += amount;
          }
        }
        var list = typeof l.precioLista === "number" ? l.precioLista : null,
          estimated = false;
        if (list === null) {
          list = catalogList(l.varianteId);
          estimated = list !== null;
        }
        if (list !== null && price < list && n > 0) {
          var diff = (list - price) * n;
          low.push({
            fecha: v.fecha,
            dia: day,
            ticket: v.ticket,
            ventaId: v.id,
            vendedor: v.vendedor || "",
            cliente: cn,
            producto: l.descripcion || kp,
            cajas: n,
            lista: list,
            precio: price,
            diferencia: diff,
            estimada: estimated,
            origen:
              l.origenPrecio === "sin_lista"
                ? "sin_lista"
                : l.origenPrecio === "especial" || (l.especial && l.origenPrecio !== "manual")
                  ? "especial"
                  : "manual",
          });
          belowTotal += diff;
          if (estimated) lowEstimated++;
        }
      }
      var total = v.total || 0;
      res.total += total;
      res.tickets++;
      res.cajas += boxes;
      var x = add(days, day, day);
      x.total += total;
      x.tickets++;
      x.cajas += boxes;
      x = add(seller, v.vendedor || "", v.vendedor || "—");
      x.total += total;
      x.tickets++;
      x.cajas += boxes;
      x = add(cli, v.clienteId || cn, cn);
      x.total += total;
      x.tickets++;
      x.cajas += boxes;
    }

    // Cobros por forma de pago (una pasada por los pagos)
    var collections = null;
    if (seeCollections) {
      var met = {};
      collections = { metodos: [], total: 0, n: 0 };
      for (var k = 0; k < payments.length; k++) {
        var pg = payments[k];
        if (pg.anulado) continue;
        var dp = U.fechaClave(pg.fecha);
        if (dp < since || dp > until) continue;
        var monto = pg.monto || 0;
        if (restricted) {
          monto = 0;
          (pg.aplicaciones || []).forEach(function (a) {
            if (visible[a.ventaId]) monto += a.monto || 0;
          });
        }
        if (monto <= 0) continue;
        var m = met[pg.metodo || "Efectivo"];
        if (!m) m = met[pg.metodo || "Efectivo"] = { metodo: pg.metodo || "Efectivo", n: 0, total: 0 };
        m.n++;
        m.total += monto;
        collections.total += monto;
        collections.n++;
      }
      collections.metodos = Object.keys(met)
        .map(function (q) {
          return met[q];
        })
        .sort(function (a, b) {
          return b.total - a.total;
        });
    }

    // Días: con rangos cortos, también los días sin ventas (la gráfica se lee mejor)
    var daysList;
    if (daysBetween(since, until) < CHART_DAYS) {
      daysList = [];
      for (var d = since; d <= until; d = U.sumarDias(d, 1))
        daysList.push(days[d] || { clave: d, nombre: d, total: 0, tickets: 0, cajas: 0 });
    } else
      daysList = Object.keys(days)
        .sort()
        .map(function (q) {
          return days[q];
        });

    var products = Object.keys(prod)
      .map(function (q) {
        return prod[q];
      })
      .sort(function (a, b) {
        return b.importe - a.importe || b.cajas - a.cajas;
      });
    var rest = null;
    if (products.length > TOP) {
      rest = { n: products.length - TOP, cajas: 0, importe: 0, costo: 0, sinCosto: false };
      products.slice(TOP).forEach(function (q) {
        rest.cajas += q.cajas;
        rest.importe += q.importe;
        rest.costo += q.costo;
        rest.sinCosto = rest.sinCosto || q.sinCosto;
      });
    }
    if (portfolio)
      portfolio.clientes = Object.keys(portfolio.clientes)
        .map(function (q) {
          return portfolio.clientes[q];
        })
        .sort(byTotal);
    low.sort(function (a, b) {
      return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0;
    });

    return {
      desde: since,
      hasta: until,
      hoy: today,
      restringido: restricted,
      alcance: restricted ? P.alcance() : "todas",
      verCostos: !!seeCosts,
      verCartera: !!seePortfolio,
      verCobros: !!seeCollections,
      resumen: {
        total: res.total,
        tickets: res.tickets,
        cajas: res.cajas,
        promedio: res.tickets ? Math.round(res.total / res.tickets) : 0,
        importeLineas: res.importeLineas,
        costo: seeCosts ? res.costo : null,
        margen: seeCosts ? res.importeConCosto - res.costo : null,
        sinCosto: seeCosts ? res.sinCosto : null,
      },
      dias: daysList,
      vendedores: Object.keys(seller)
        .map(function (q) {
          return seller[q];
        })
        .sort(byTotal),
      productos: { top: products.slice(0, TOP), resto: rest, todos: products },
      clientes: Object.keys(cli)
        .map(function (q) {
          return cli[q];
        })
        .sort(byTotal),
      cartera: portfolio,
      bajo: { filas: low, total: belowTotal, estimadas: lowEstimated },
      cobros: collections,
    };
  }

  /** Lo que esta persona puede ver en los reportes. */
  function permissions() {
    var P = LP.permisos,
      collectionsOn = !LP.pers || LP.pers.modulo("cobros");
    return {
      entrar: P.puede("ver:reportes"),
      costos: P.puede("costos:ver"),
      cartera: collectionsOn && P.puede("ver:pagos"),
      cobros: collectionsOn && (P.puede("ver:pagos") || P.puede("cobro:registrar")),
    };
  }

  /* ------------------------------------------------------------------ Filas para CSV (y para las tablas) */
  function boxesTitle() {
    return LP.voc("unidad", { plural: true, mayus: true });
  }
  function m(c) {
    return U.centavosATexto(c);
  }
  function marginPct(amount, cost) {
    return amount ? Math.round(((amount - cost) * 1000) / amount) / 10 : 0;
  }
  var CSV = {
    dias: function (r) {
      return [[LP.t("rep.dia"), LP.t("rep.tickets"), boxesTitle(), LP.t("rep.total")]].concat(
        r.dias.map(function (x) {
          return [x.clave, x.tickets, x.cajas, m(x.total)];
        })
      );
    },
    vendedores: function (r) {
      return [[LP.voc("vendedor", { mayus: true }), LP.t("rep.tickets"), boxesTitle(), LP.t("rep.total")]].concat(
        r.vendedores.map(function (x) {
          return [x.nombre, x.tickets, x.cajas, m(x.total)];
        })
      );
    },
    productos: function (r) {
      var header = [LP.t("rep.producto"), boxesTitle(), LP.t("rep.importe")];
      if (r.verCostos) header.push(LP.t("rep.costo"), LP.t("rep.margen"), LP.t("rep.margenPct"));
      return [header].concat(
        r.productos.todos.map(function (x) {
          var f = [x.nombre, x.cajas, m(x.importe)];
          if (r.verCostos)
            f.push(
              x.sinCosto ? "" : m(x.costo),
              x.sinCosto ? "" : m(x.importe - x.costo),
              x.sinCosto ? "" : marginPct(x.importe, x.costo)
            );
          return f;
        })
      );
    },
    clientes: function (r) {
      return [[LP.voc("cliente", { mayus: true }), LP.t("rep.tickets"), boxesTitle(), LP.t("rep.total")]].concat(
        r.clientes.map(function (x) {
          return [x.nombre, x.tickets, x.cajas, m(x.total)];
        })
      );
    },
    cartera: function (r) {
      if (!r.cartera) return [];
      return [
        [
          LP.voc("cliente", { mayus: true }),
          LP.t("rep.t0"),
          LP.t("rep.t1"),
          LP.t("rep.t2"),
          LP.t("rep.t3"),
          LP.t("rep.saldo"),
          LP.t("rep.tickets"),
          LP.t("rep.diasMax"),
        ],
      ]
        .concat(
          r.cartera.clientes.map(function (x) {
            return [
              x.nombre,
              m(x.tramos[0]),
              m(x.tramos[1]),
              m(x.tramos[2]),
              m(x.tramos[3]),
              m(x.total),
              x.tickets,
              x.dias,
            ];
          })
        )
        .concat([
          [
            LP.t("rep.total"),
            m(r.cartera.tramos[0]),
            m(r.cartera.tramos[1]),
            m(r.cartera.tramos[2]),
            m(r.cartera.tramos[3]),
            m(r.cartera.total),
            r.cartera.tickets,
            "",
          ],
        ]);
    },
    bajo: function (r) {
      return [
        [
          LP.t("rep.fecha"),
          LP.t("rep.ticket"),
          LP.voc("vendedor", { mayus: true }),
          LP.voc("cliente", { mayus: true }),
          LP.t("rep.producto"),
          boxesTitle(),
          LP.t("rep.lista"),
          LP.t("rep.usado"),
          LP.t("rep.dif"),
          LP.t("rep.origen"),
          LP.t("rep.estimadaCol"),
        ],
      ].concat(
        r.bajo.filas.map(function (x) {
          return [
            x.dia,
            x.ticket || "",
            x.vendedor,
            x.cliente,
            x.producto,
            x.cajas,
            m(x.lista),
            m(x.precio),
            m(x.diferencia),
            LP.t(x.origen === "sin_lista" ? "psl.rep" : x.origen === "especial" ? "rep.especial" : "rep.manual"),
            x.estimada ? LP.t("rep.si") : "",
          ];
        })
      );
    },
    cobros: function (r) {
      if (!r.cobros) return [];
      return [[LP.t("rep.metodo"), LP.t("rep.cobrosN"), LP.t("rep.total")]].concat(
        r.cobros.metodos.map(function (x) {
          return [LP.t.val(x.metodo), x.n, m(x.total)];
        })
      );
    },
  };
  function csvRows(type, r) {
    return CSV[type] ? CSV[type](r) : [];
  }
  function csvName(type, r) {
    var brand = LP.marca && LP.datos ? U.slug(LP.marca.nombreCorto(LP.datos.config())) : "routero";
    return (
      (brand || "routero") + "-" + U.slug(LP.t("rep.archivo")) + "-" + type + "-" + r.desde + "_" + r.hasta + ".csv"
    );
  }

  return {
    rango: range,
    tramo: segment,
    diasEntre: daysBetween,
    calcular: compute,
    permisos: permissions,
    filasCSV: csvRows,
    nombreCSV: csvName,
    TOP: TOP,
  };
})();

/* =====================================================================
   Pantalla #/reportes
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    R = LP.reportes,
    esc = LP.util.esc;
  var emptyView = null; // empty-state card the current view asks for (set by the vista* builders, drawn by pintar)
  var state = { periodo: "hoy", desde: "", hasta: "", vista: "ventas" };
  var last = null; // último cálculo (para exportar lo que se ve)

  function money(c) {
    return esc(U.dinero(c));
  }
  function num(n) {
    return esc(Number(n || 0).toLocaleString(LP.i18n.locale()));
  }
  function boxesT() {
    return esc(LP.voc("unidad", { plural: true, mayus: true }));
  }
  function region(id, label, tabla) {
    return (
      '<div class="tabla-env rep-tabla" tabindex="0" role="region" aria-labelledby="' +
      id +
      '">' +
      tabla.replace("<caption>", '<caption id="' + id + '">') +
      "</div>"
    );
  }
  function csvButton(type) {
    return (
      '<button type="button" class="btn" data-csv="' +
      type +
      '">' +
      ui.IC.descargar +
      LP.t("rep.exportar") +
      "</button>"
    );
  }
  function block(type, title, body, extra) {
    return (
      '<section class="tarjeta mt rep-bloque" data-bloque="' +
      type +
      '"><div class="fila-entre mb"><h2 class="rep-h2">' +
      esc(title) +
      "</h2>" +
      csvButton(type) +
      "</div>" +
      (extra || "") +
      body +
      "</section>"
    );
  }
  function th(t, num) {
    return '<th scope="col"' + (num ? ' class="num"' : "") + ">" + t + "</th>";
  }
  function table(id, caption, headers, rows, footer) {
    return region(
      id,
      caption,
      '<table class="tabla"><caption>' +
        esc(caption) +
        "</caption><thead><tr>" +
        headers.join("") +
        "</tr></thead><tbody>" +
        rows.join("") +
        "</tbody>" +
        (footer ? "<tfoot>" + footer + "</tfoot>" : "") +
        "</table>"
    );
  }
  function totalsRow(name, x) {
    return (
      '<tr><th scope="row">' +
      esc(name) +
      '</th><td class="num">' +
      num(x.tickets) +
      '</td><td class="num">' +
      num(x.cajas) +
      '</td><td class="num">' +
      money(x.total) +
      "</td></tr>"
    );
  }
  function card(label, value, det) {
    return (
      '<div class="tarjeta indicador rep-indicador"><span class="etq">' +
      esc(label) +
      '</span><span class="valor">' +
      value +
      "</span>" +
      (det ? '<span class="det">' + esc(det) + "</span>" : "") +
      "</div>"
    );
  }

  /* Gráfica de barras propia (SVG, sin librerías): una barra por día. */
  function chart(days) {
    if (days.length < 2) return "";
    var max = 0;
    days.forEach(function (d) {
      if (d.total > max) max = d.total;
    });
    if (!max) return "";
    var width = 640,
      height = 140,
      step = width / days.length,
      bar = Math.max(2, step * 0.7);
    var rects = days
      .map(function (d, i) {
        var h = d.total ? Math.max(2, Math.round((d.total * (height - 4)) / max)) : 0;
        return (
          '<rect x="' +
          (i * step + (step - bar) / 2).toFixed(1) +
          '" y="' +
          (height - h) +
          '" width="' +
          bar.toFixed(1) +
          '" height="' +
          h +
          '"><title>' +
          esc(U.fechaCorta(d.clave) + ": " + U.dinero(d.total)) +
          "</title></rect>"
        );
      })
      .join("");
    return (
      '<svg class="rep-grafica" viewBox="0 0 ' +
      width +
      " " +
      height +
      '" preserveAspectRatio="none" role="img" aria-label="' +
      esc(LP.t("rep.grafica", { n: days.length, max: U.dinero(max) })) +
      '">' +
      rects +
      "</svg>"
    );
  }

  function salesView(r) {
    var s = r.resumen,
      h =
        '<div class="rejilla r4 mt rep-cifras">' +
        card(LP.t("rep.total"), money(s.total)) +
        card(LP.t("rep.tickets"), num(s.tickets)) +
        card(LP.voc("unidad", { plural: true, mayus: true }), num(s.cajas)) +
        card(LP.t("rep.promedio"), money(s.promedio));
    if (r.verCostos)
      h +=
        '<div class="tarjeta indicador rep-indicador"><span class="etq">' +
        esc(LP.t("rep.margen")) +
        '</span><span class="valor" data-margen>' +
        money(s.margen) +
        '</span><span class="det">' +
        esc(LP.t("rep.costo") + ": " + U.dinero(s.costo)) +
        "</span></div>";
    h += "</div>";
    if (!s.tickets) {
      emptyView = { icono: "grafica", titulo: LP.t("rep.sinDatos"), texto: LP.t("rep.sinDatosSub") };
      return h;
    }
    // por día
    h += block(
      "dias",
      LP.t("rep.porDia"),
      chart(r.dias) +
        table(
          "rep-c-dias",
          LP.t("rep.porDia"),
          [th(LP.t("rep.dia")), th(LP.t("rep.tickets"), 1), th(boxesT(), 1), th(LP.t("rep.total"), 1)],
          r.dias.map(function (d) {
            return totalsRow(U.fechaLarga(d.clave), d);
          }),
          totalsRow(LP.t("rep.total"), s)
        )
    );
    // por vendedor
    var tv = LP.t("rep.porX", { x: LP.voc("vendedor") });
    h += block(
      "vendedores",
      tv,
      table(
        "rep-c-vend",
        tv,
        [
          th(esc(LP.voc("vendedor", { mayus: true }))),
          th(LP.t("rep.tickets"), 1),
          th(boxesT(), 1),
          th(LP.t("rep.total"), 1),
        ],
        r.vendedores.map(function (x) {
          return totalsRow(x.nombre, x);
        })
      )
    );
    // por producto
    var headerP = [th(LP.t("rep.producto")), th(boxesT(), 1), th(LP.t("rep.importe"), 1)];
    if (r.verCostos) headerP.push(th(LP.t("rep.costo"), 1), th(LP.t("rep.margen"), 1), th(LP.t("rep.margenPct"), 1));
    function rowP(name, x) {
      var f =
        '<tr><th scope="row">' +
        esc(name) +
        '</th><td class="num">' +
        num(x.cajas) +
        '</td><td class="num">' +
        money(x.importe) +
        "</td>";
      if (r.verCostos)
        f +=
          x.sinCosto && !x.costo
            ? '<td class="num">—</td><td class="num">—</td><td class="num">—</td>'
            : '<td class="num">' +
              money(x.costo) +
              (x.sinCosto ? " *" : "") +
              '</td><td class="num">' +
              money(x.importe - x.costo) +
              '</td><td class="num">' +
              esc(
                (x.importe ? Math.round(((x.importe - x.costo) * 1000) / x.importe) / 10 : 0).toLocaleString(
                  LP.i18n.locale()
                )
              ) +
              " %</td>";
      return f + "</tr>";
    }
    var rowsP = r.productos.top.map(function (x) {
      return rowP(x.nombre, x);
    });
    if (r.productos.resto) rowsP.push(rowP(LP.t("rep.resto", { n: r.productos.resto.n }), r.productos.resto));
    var noteP =
      '<p class="sub mb">' +
      esc(LP.t("rep.notaProd", { n: R.TOP })) +
      (r.verCostos ? " " + esc(LP.t("rep.notaCosto")) : "") +
      "</p>";
    h += block("productos", LP.t("rep.porProd"), table("rep-c-prod", LP.t("rep.porProd"), headerP, rowsP), noteP);
    // por cliente
    var tc = LP.t("rep.porX", { x: LP.voc("cliente") });
    h += block(
      "clientes",
      tc,
      table(
        "rep-c-cli",
        tc,
        [
          th(esc(LP.voc("cliente", { mayus: true }))),
          th(LP.t("rep.tickets"), 1),
          th(boxesT(), 1),
          th(LP.t("rep.total"), 1),
        ],
        r.clientes.map(function (x) {
          return totalsRow(x.nombre, x);
        })
      )
    );
    return h;
  }

  function portfolioView(r) {
    var c = r.cartera,
      T = ["rep.t0", "rep.t1", "rep.t2", "rep.t3"];
    var h =
      '<div class="rejilla r4 mt rep-cifras">' +
      T.map(function (k, i) {
        return card(LP.t(k), money(c.tramos[i]));
      }).join("") +
      "</div>";
    if (!c.clientes.length) {
      emptyView = { icono: "grafica", titulo: LP.t("rep.sinCartera"), texto: LP.t("rep.carteraSub") };
      return h;
    }
    var header = [th(esc(LP.voc("cliente", { mayus: true })))].concat(
      T.map(function (k) {
        return th(LP.t(k), 1);
      }),
      [th(LP.t("rep.saldo"), 1), th(LP.t("rep.diasMax"), 1)]
    );
    var rows = c.clientes.map(function (x) {
      return (
        '<tr><th scope="row">' +
        esc(x.nombre) +
        "</th>" +
        x.tramos
          .map(function (v) {
            return '<td class="num">' + (v ? money(v) : "—") + "</td>";
          })
          .join("") +
        '<td class="num"><b>' +
        money(x.total) +
        '</b></td><td class="num">' +
        num(x.dias) +
        "</td></tr>"
      );
    });
    var footer =
      '<tr><th scope="row">' +
      esc(LP.t("rep.total")) +
      "</th>" +
      c.tramos
        .map(function (v) {
          return '<td class="num">' + money(v) + "</td>";
        })
        .join("") +
      '<td class="num"><b>' +
      money(c.total) +
      "</b></td><td></td></tr>";
    return (
      h +
      block(
        "cartera",
        LP.t("rep.cartera"),
        table("rep-c-cartera", LP.t("rep.cartera"), header, rows, footer),
        '<p class="sub mb">' + esc(LP.t("rep.carteraSub")) + "</p>"
      )
    );
  }

  function lowView(r) {
    var b = r.bajo;
    var h =
      '<div class="rejilla r4 mt rep-cifras">' +
      card(LP.t("rep.lineas"), num(b.filas.length)) +
      card(LP.t("rep.dif"), money(b.total)) +
      "</div>";
    if (!b.filas.length) {
      emptyView = { icono: "grafica", titulo: LP.t("rep.sinBajo"), texto: LP.t("rep.bajoSub") };
      return h;
    }
    var header = [
      th(LP.t("rep.ticket")),
      th(LP.t("rep.fecha")),
      th(esc(LP.voc("vendedor", { mayus: true }))),
      th(esc(LP.voc("cliente", { mayus: true }))),
      th(LP.t("rep.producto")),
      th(boxesT(), 1),
      th(LP.t("rep.lista"), 1),
      th(LP.t("rep.usado"), 1),
      th(LP.t("rep.dif"), 1),
      th(LP.t("rep.origen")),
    ];
    var rows = b.filas.map(function (x) {
      return (
        '<tr><th scope="row"><a href="#/ventas/' +
        encodeURIComponent(x.ventaId) +
        '">#' +
        esc(x.ticket || "—") +
        "</a></th><td>" +
        esc(U.fechaCorta(x.dia)) +
        "</td><td>" +
        esc(x.vendedor || "—") +
        "</td><td>" +
        esc(x.cliente) +
        "</td><td>" +
        esc(x.producto) +
        '</td><td class="num">' +
        num(x.cajas) +
        '</td><td class="num">' +
        money(x.lista) +
        (x.estimada ? " *" : "") +
        '</td><td class="num">' +
        money(x.precio) +
        '</td><td class="num"><b>' +
        money(x.diferencia) +
        "</b></td><td>" +
        esc(LP.t(x.origen === "sin_lista" ? "psl.rep" : x.origen === "especial" ? "rep.especial" : "rep.manual")) +
        "</td></tr>"
      );
    });
    return (
      h +
      block(
        "bajo",
        LP.t("rep.bajo"),
        table("rep-c-bajo", LP.t("rep.bajo"), header, rows),
        '<p class="sub mb">' + esc(LP.t("rep.bajoSub")) + (b.estimadas ? " " + esc(LP.t("rep.estimada")) : "") + "</p>"
      )
    );
  }

  function collectionsView(r) {
    var c = r.cobros;
    var h =
      '<div class="rejilla r4 mt rep-cifras">' +
      card(LP.t("rep.cobrosN"), num(c.n)) +
      card(LP.t("rep.total"), money(c.total)) +
      "</div>";
    if (!c.metodos.length) {
      emptyView = { icono: "grafica", titulo: LP.t("rep.sinCobros"), texto: LP.t("rep.cobrosSub") };
      return h;
    }
    var rows = c.metodos.map(function (x) {
      return (
        '<tr><th scope="row">' +
        esc(LP.t.val(x.metodo)) +
        '</th><td class="num">' +
        num(x.n) +
        '</td><td class="num">' +
        money(x.total) +
        "</td></tr>"
      );
    });
    var footer =
      '<tr><th scope="row">' +
      esc(LP.t("rep.total")) +
      '</th><td class="num">' +
      num(c.n) +
      '</td><td class="num">' +
      money(c.total) +
      "</td></tr>";
    return (
      h +
      block(
        "cobros",
        LP.t("rep.cobros"),
        table(
          "rep-c-cobros",
          LP.t("rep.cobros"),
          [th(LP.t("rep.metodo")), th(LP.t("rep.cobrosN"), 1), th(LP.t("rep.total"), 1)],
          rows,
          footer
        ),
        '<p class="sub mb">' + esc(LP.t("rep.cobrosSub")) + "</p>"
      )
    );
  }

  function render(el) {
    var p = R.permisos();
    ui.encabezado(LP.t("rep.titulo"), LP.t("rep.sub"), '<a class="btn" href="#/inicio">' + LP.t("app.1") + "</a>");
    var views = [
      ["ventas", LP.t("rep.v.ventas")],
      ["bajo", LP.t("rep.v.bajo")],
    ];
    if (p.cartera) views.splice(1, 0, ["cartera", LP.t("rep.v.cartera")]);
    if (p.cobros) views.push(["cobros", LP.t("rep.v.cobros")]);
    if (
      !views.some(function (v) {
        return v[0] === state.vista;
      })
    )
      state.vista = "ventas";
    var PER = [
      ["hoy", "rep.hoy"],
      ["semana", "rep.semana"],
      ["mes", "rep.mes"],
      ["mesPasado", "rep.mesPasado"],
      ["rango", "rep.rango"],
    ];
    el.innerHTML =
      '<div class="tarjeta rep-filtros"><div class="fila rep-fila">' +
      '<div class="campo"><label for="rep-periodo">' +
      LP.t("rep.periodo") +
      '</label><select id="rep-periodo">' +
      PER.map(function (x) {
        return (
          '<option value="' + x[0] + '"' + (x[0] === state.periodo ? " selected" : "") + ">" + LP.t(x[1]) + "</option>"
        );
      }).join("") +
      "</select></div>" +
      '<div class="campo rep-rango' +
      (state.periodo === "rango" ? "" : " oculto") +
      '"><label for="rep-desde">' +
      LP.t("rep.desde") +
      '</label><input type="date" id="rep-desde" value="' +
      esc(state.desde) +
      '"></div>' +
      '<div class="campo rep-rango' +
      (state.periodo === "rango" ? "" : " oculto") +
      '"><label for="rep-hasta">' +
      LP.t("rep.hasta") +
      '</label><input type="date" id="rep-hasta" value="' +
      esc(state.hasta) +
      '"></div>' +
      "</div>" +
      '<div class="segmentado rep-vistas mt-s" role="group" aria-label="' +
      esc(LP.t("rep.vista")) +
      '">' +
      views
        .map(function (v) {
          return (
            '<button type="button" data-vista="' +
            v[0] +
            '" aria-pressed="' +
            (v[0] === state.vista) +
            '"' +
            (v[0] === state.vista ? ' class="activo"' : "") +
            ">" +
            esc(v[1]) +
            "</button>"
          );
        })
        .join("") +
      '</div><p class="sub mt-s" id="rep-info" role="status" aria-live="polite"></p></div><div id="rep-historial" class="mt"></div><div id="rep-cuerpo"></div>';

    var info = el.querySelector("#rep-info"),
      body = el.querySelector("#rep-cuerpo"),
      hist = el.querySelector("#rep-historial");
    function paint() {
      var rg = R.rango(state.periodo, U.hoy(), state.desde, state.hasta);
      if (!rg) {
        last = null;
        body.innerHTML = "";
        info.textContent = LP.t("rep.rangoMal");
        return;
      }
      // a period that starts before the history this device has: say so (with the button to load it) instead of showing less silently
      hist.innerHTML = LP.syncEntidad && LP.syncEntidad.avisoHistorial ? LP.syncEntidad.avisoHistorial(rg.desde) : "";
      var t0 = Date.now();
      var r = (last = R.calcular({ desde: rg.desde, hasta: rg.hasta }));
      var parts = [LP.t("rep.rangoTxt", { desde: U.fechaCorta(r.desde), hasta: U.fechaCorta(r.hasta) })];
      if (r.restringido) parts.push(LP.t(r.alcance === "propias_dia" ? "rep.alcanceDia" : "rep.alcancePropias"));
      if (LP.datos.hayDemo()) parts.push(LP.t("rep.demo"));
      parts.push(LP.t("rep.local"));
      info.textContent = parts.join(" · ");
      var v = state.vista;
      emptyView = null;
      body.innerHTML =
        v === "cartera" && r.cartera
          ? portfolioView(r)
          : v === "bajo"
            ? lowView(r)
            : v === "cobros" && r.cobros
              ? collectionsView(r)
              : salesView(r);
      if (emptyView) {
        var emptyCard = document.createElement("div");
        emptyCard.className = "tarjeta mt";
        emptyCard.append(LP.comun.vacio(emptyView));
        body.append(emptyCard);
      }
      body.setAttribute("data-ms", String(Date.now() - t0));
    }
    el.querySelector("#rep-periodo").onchange = function (ev) {
      state.periodo = ev.target.value;
      if (state.periodo === "rango" && !state.desde) {
        var month = R.rango("mes");
        state.desde = month.desde;
        state.hasta = month.hasta;
        el.querySelector("#rep-desde").value = state.desde;
        el.querySelector("#rep-hasta").value = state.hasta;
      }
      el.querySelectorAll(".rep-rango").forEach(function (c) {
        c.classList.toggle("oculto", state.periodo !== "rango");
      });
      paint();
    };
    ["desde", "hasta"].forEach(function (k) {
      el.querySelector("#rep-" + k).addEventListener("change", function (ev) {
        state[k] = ev.target.value;
        paint();
      });
    });
    ui.al(el, "click", "[data-vista]", function (b) {
      state.vista = b.getAttribute("data-vista");
      el.querySelectorAll("[data-vista]").forEach(function (x) {
        var on = x === b;
        x.setAttribute("aria-pressed", String(on));
        x.classList.toggle("activo", on);
      });
      paint();
    });
    ui.al(el, "click", "[data-csv]", function (b) {
      if (!last) return;
      var type = b.getAttribute("data-csv"),
        name = R.nombreCSV(type, last);
      if (U.descargar(name, U.escribirCSV(R.filasCSV(type, last)), "text/csv;charset=utf-8"))
        ui.toast(LP.t("rep.exportado", { archivo: name }));
      else ui.toast(LP.t("cfg.43"), { tipo: "peligro", titulo: LP.t("rep.exportar") });
    });
    paint();
  }

  LP.pantallas.reportes = { menu: "ventas", render: render };
})();
