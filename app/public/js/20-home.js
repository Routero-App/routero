/* =====================================================================
   20-home.js — Operations and Executive Command Center (Home)
   - Period selector (Today · This week · This month) with comparison
   - Interactive SVG vector chart (Sales vs. Collections) without libraries
   - Receivables aging and collection methods
   - Dispatch monitor and fleet occupancy (Today / Next departure)
   - Today's sales agenda (customers with a fixed day to contact vs. served)
   - One-tap quick collections, latest sales and inventory alerts
   Built with native DOM and SVG nodes (no HTML strings in code).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos;

  var SVG_NS = "http://www.w3.org/2000/svg";
  var state = {
    periodo: "hoy",
    flotaDia: "hoy",
    agendaTab: "pendientes",
    diaActivo: null,
  };

  /* ------------------------------------------------------------------
     Pure DOM and SVG utilities (zero HTML strings)
     ------------------------------------------------------------------ */
  function dom(tag, props, children) {
    var el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === undefined || v === null || v === false) return;
        if (k === "clase") el.className = Array.isArray(v) ? v.filter(Boolean).join(" ") : v;
        else if (k === "texto") el.textContent = String(v);
        else if (k === "attrs") {
          Object.keys(v).forEach(function (a) {
            if (v[a] !== undefined && v[a] !== null) el.setAttribute(a, String(v[a]));
          });
        } else if (k === "estilos") {
          Object.keys(v).forEach(function (s) {
            el.style[s] = v[s];
          });
        } else if (k === "on") {
          Object.keys(v).forEach(function (ev) {
            el.addEventListener(ev, v[ev]);
          });
        } else if (k === "dataset") {
          Object.keys(v).forEach(function (d) {
            el.setAttribute("data-" + d, String(v[d]));
          });
        } else {
          el[k] = v;
        }
      });
    }
    if (children !== undefined && children !== null) {
      var list = Array.isArray(children) ? children : [children];
      list.forEach(function (h) {
        if (h === null || h === undefined || h === false) return;
        el.appendChild(typeof h === "string" || typeof h === "number" ? document.createTextNode(String(h)) : h);
      });
    }
    return el;
  }

  function svgEl(tag, attrs, children) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var val = attrs[k];
        if (val !== undefined && val !== null) {
          el.setAttribute(k, Array.isArray(val) ? val.filter(Boolean).join(" ") : String(val));
        }
      });
    }
    if (children) {
      (Array.isArray(children) ? children : [children]).forEach(function (h) {
        if (h) el.appendChild(typeof h === "string" ? document.createTextNode(h) : h);
      });
    }
    return el;
  }

  function icon(type, size) {
    var s = svgEl("svg", {
      class: "ic",
      width: size || 18,
      height: size || 18,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    });
    var shapes = {
      mas: [["path", { d: "M12 5v14M5 12h14" }]],
      pagos: [
        ["rect", { x: "2", y: "5", width: "20", height: "14", rx: "2" }],
        ["path", { d: "M2 10h20M6 15h4" }],
      ],
      camion: [
        ["path", { d: "M1 6h13v10H1zM14 10h4l3 3v3h-7" }],
        ["circle", { cx: "5", cy: "18", r: "2" }],
        ["circle", { cx: "17", cy: "18", r: "2" }],
      ],
      telefono: [
        ["path", { d: "M5 3h4l2 5-2.5 1.5a11 11 0 006 6L16 13l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z" }],
      ],
      mensaje: [["path", { d: "M4 4h16v12H8l-4 4z" }]],
      alerta: [
        ["path", { d: "M12 3l10 18H2z" }],
        ["path", { d: "M12 10v4M12 17.5v.5" }],
      ],
      flecha: [["path", { d: "M9 6l6 6-6 6" }]],
      check: [["path", { d: "M4 12l5 5L20 6" }]],
      grafica: [["path", { d: "M4 20V10M10 20V4M16 20v-7M22 20H2" }]],
      inventario: [
        ["path", { d: "M3 7l9-4 9 4-9 4z" }],
        ["path", { d: "M3 7v10l9 4 9-4V7" }],
        ["path", { d: "M12 11v10" }],
      ],
    };
    (shapes[type] || []).forEach(function (f) {
      s.appendChild(svgEl(f[0], f[1]));
    });
    return s;
  }

  function badgeEl(text, type) {
    return dom("span", { clase: "insignia " + (type || "neutro"), texto: text });
  }

  function emptyEl(title, text, actionEl) {
    return dom("div", { clase: "vacio dash-vacio" }, [
      dom("h4", { texto: title }),
      dom("p", { clase: "sub", texto: text }),
      actionEl || null,
    ]);
  }

  function panelTitle(text, helpKey) {
    return dom("div", { clase: "dash-tit-fila" }, [
      dom("h3", { texto: text }),
      helpKey && LP.guia && LP.guia.panelButton ? LP.guia.panelButton(helpKey, text) : null,
    ]);
  }

  /* ------------------------------------------------------------------
     Pure logic and derived selectors (exported in LP.inicio)
     ------------------------------------------------------------------ */
  function daysBetween(a, b) {
    return Math.round((U.fromKey(b) - U.fromKey(a)) / 86400000);
  }

  function periodRange(period, today) {
    today = today || U.hoy();
    var since = today,
      until = today,
      prevFrom,
      prevTo,
      seriesFrom,
      seriesTo = today;
    if (period === "semana") {
      since = U.addDays(today, -(U.diaSemana(today) - 1));
      var longWeek = Math.max(1, daysBetween(since, today) + 1);
      prevTo = U.addDays(since, -1);
      prevFrom = U.addDays(prevTo, -(longWeek - 1));
      seriesFrom = U.addDays(today, -6);
    } else if (period === "mes") {
      since = today.slice(0, 8) + "01";
      var longMonth = Math.max(1, daysBetween(since, today) + 1);
      var prevMonthEnd = U.addDays(since, -1);
      var prevMonthStart = prevMonthEnd.slice(0, 8) + "01";
      prevFrom = prevMonthStart;
      prevTo = U.addDays(prevMonthStart, longMonth - 1);
      if (prevTo > prevMonthEnd) prevTo = prevMonthEnd;
      seriesFrom = daysBetween(since, today) > 13 ? U.addDays(today, -13) : since;
    } else {
      since = today;
      until = today;
      prevFrom = U.addDays(today, -1);
      prevTo = prevFrom;
      seriesFrom = U.addDays(today, -6);
    }
    return {
      periodo: period === "semana" || period === "mes" ? period : "hoy",
      desde: since,
      hasta: until,
      prevDesde: prevFrom,
      prevHasta: prevTo,
      serieDesde: seriesFrom,
      serieHasta: seriesTo,
    };
  }

  function changePct(current, previous) {
    if (!previous || previous <= 0) return null;
    var pct = Math.round(((current - previous) * 100) / previous);
    return {
      valor: pct,
      texto: (pct > 0 ? "+" : "") + pct + "%",
      positiva: pct >= 0,
    };
  }

  function fleetSummary(date, opts) {
    opts = opts || {};
    var cfg = opts.config || D.config();
    var sales = (opts.ventas || LP.permisos.ventas()).filter(function (v) {
      return v.tipo === "venta" && v.estado !== "anulada" && v.entrega && v.entrega.fecha === date;
    });
    var camsCfg = !LP.pers || LP.pers.modulo("camiones") ? cfg.camiones || [] : [];
    var fieldMap = {};
    var trucks = camsCfg.map(function (c) {
      var item = {
        id: c.id,
        nombre: c.nombre,
        capacidad: c.capacidad || 0,
        cajas: 0,
        paradas: 0,
        entregadas: 0,
        enCamino: 0,
        pendientes: 0,
        noEntregadas: 0,
        cobrar: 0,
      };
      fieldMap[c.id] = item;
      return item;
    });
    var withoutTruck = { paradas: 0, cajas: 0, cobrar: 0 };
    var totalStops = sales.length,
      delivered = 0,
      onTheWay = 0,
      pendingOnes = 0,
      undelivered = 0,
      boxTotals = 0,
      collectTotal = 0;

    sales.forEach(function (v) {
      var boxes = D.cajasVenta(v);
      var balance = Math.max(0, D.saldoVenta(v));
      var est = v.entrega.estado || "pendiente";
      boxTotals += boxes;
      collectTotal += balance;
      if (est === "entregado") delivered++;
      else if (est === "en_camino") onTheWay++;
      else if (est === "no_entregado") undelivered++;
      else pendingOnes++;

      var cid = v.entrega.camionId || "";
      var dest = cid && fieldMap[cid] ? fieldMap[cid] : null;
      if (dest) {
        dest.paradas++;
        dest.cajas += boxes;
        dest.cobrar += balance;
        if (est === "entregado") dest.entregadas++;
        else if (est === "en_camino") dest.enCamino++;
        else if (est === "no_entregado") dest.noEntregadas++;
        else dest.pendientes++;
      } else {
        withoutTruck.paradas++;
        withoutTruck.cajas += boxes;
        withoutTruck.cobrar += balance;
      }
    });

    trucks.forEach(function (c) {
      c.porcentaje = c.capacidad > 0 ? Math.min(100, Math.round((c.cajas * 100) / c.capacidad)) : 0;
      c.pasado = c.capacidad > 0 && c.cajas > c.capacidad;
      c.casi = !c.pasado && c.capacidad > 0 && c.cajas >= c.capacidad * 0.9;
    });

    return {
      fecha: date,
      totalParadas: totalStops,
      entregadas: delivered,
      enCamino: onTheWay,
      pendientes: pendingOnes + onTheWay,
      noEntregadas: undelivered,
      cajasTotales: boxTotals,
      cobrarTotal: collectTotal,
      camiones: trucks,
      sinCamion: withoutTruck,
    };
  }

  function todayCustomerAgenda(today, opts) {
    opts = opts || {};
    today = today || U.hoy();
    var dayNum = U.diaSemana(today);
    var customers = opts.clientes || D.clientes();
    var visibleSales = opts.ventas || LP.permisos.ventas();
    var cfg = opts.config || D.config();
    var P = LP.permisos;
    var restricted = !!(P && P.actual && P.actual() && P.alcance && P.alcance() !== "todas");
    var currentSeller = (P && P.actual && P.actual() && P.actual().nombre) || cfg.vendedorActual || "";
    var collectionsOn = !LP.pers || LP.pers.modulo("cobros");

    var salesByCustomer = {};
    visibleSales.forEach(function (v) {
      if (v.tipo !== "venta" || v.estado === "anulada") return;
      if (U.dateKey(v.fecha) !== today) return;
      if (!salesByCustomer[v.clienteId]) salesByCustomer[v.clienteId] = { pedidos: 0, total: 0 };
      salesByCustomer[v.clienteId].pedidos++;
      salesByCustomer[v.clienteId].total += v.total || 0;
    });

    var pendingOnes = [],
      served = [],
      owes = collectionsOn ? D.receivables() : null;

    customers.forEach(function (c) {
      if (!c || c.id === "CL-0000") return;
      if (c.estadoCliente === "Inactivo" || c.estadoCliente === "En Pausa") return;
      var fixed = Array.isArray(c.diasFijos) ? c.diasFijos.map(Number) : [];
      if (fixed.indexOf(dayNum) < 0) return;
      if (restricted && currentSeller && c.vendedor && c.vendedor !== currentSeller) return;

      var todayInfo = salesByCustomer[c.id] || null;
      var balance = owes ? Math.max(0, owes(c.id).saldo) : 0;
      var item = {
        cliente: c,
        saldo: balance,
        pedidosHoy: todayInfo ? todayInfo.pedidos : 0,
        totalHoy: todayInfo ? todayInfo.total : 0,
        hora: (c.horaLlamar || "").trim(),
        contacto: c.formaContacto || "Llamada",
        telefono: c.telefono || c.telefono2 || "",
      };
      if (todayInfo) served.push(item);
      else pendingOnes.push(item);
    });

    pendingOnes.sort(function (a, b) {
      if (a.hora && !b.hora) return -1;
      if (!a.hora && b.hora) return 1;
      if (a.hora !== b.hora) return a.hora.localeCompare(b.hora);
      return b.saldo - a.saldo || a.cliente.nombre.localeCompare(b.cliente.nombre);
    });
    served.sort(function (a, b) {
      return b.totalHoy - a.totalHoy || a.cliente.nombre.localeCompare(b.cliente.nombre);
    });

    return {
      hoy: today,
      diaSemana: dayNum,
      total: pendingOnes.length + served.length,
      pendientes: pendingOnes,
      atendidos: served,
    };
  }

  function salesCollectionsSeries(seriesFrom, seriesTo, today, seeCollections) {
    var P = LP.permisos;
    var restricted = !!(P && P.actual && P.actual() && P.alcance && P.alcance() !== "todas");
    var sales = P.ventas();
    var payments = D.pagos();
    var map = {};
    var visible = {};

    for (var d = seriesFrom; d <= seriesTo; d = U.addDays(d, 1)) {
      map[d] = { fecha: d, ventas: 0, tickets: 0, cajas: 0, cobros: 0, cobrosN: 0 };
    }

    sales.forEach(function (v) {
      visible[v.id] = true;
      if (v.tipo !== "venta" || v.estado === "anulada") return;
      var k = U.dateKey(v.fecha);
      if (!map[k]) return;
      map[k].ventas += v.total || 0;
      map[k].tickets++;
      map[k].cajas += D.cajasVenta(v);
    });

    if (seeCollections) {
      payments.forEach(function (pg) {
        if (pg.anulado) return;
        var k = U.dateKey(pg.fecha);
        if (!map[k]) return;
        var amount = pg.monto || 0;
        if (restricted) {
          amount = 0;
          (pg.aplicaciones || []).forEach(function (a) {
            if (visible[a.ventaId]) amount += a.monto || 0;
          });
        }
        if (amount <= 0) return;
        map[k].cobros += amount;
        map[k].cobrosN++;
      });
    }

    return Object.keys(map)
      .sort()
      .map(function (k) {
        return map[k];
      });
  }

  function computeDashboard(period, today) {
    today = today || U.hoy();
    var rg = periodRange(period, today);
    var currentRep = LP.reportes.calcular({ desde: rg.desde, hasta: rg.hasta, hoy: today });
    var previousRep = LP.reportes.calcular({
      desde: rg.prevDesde,
      hasta: rg.prevHasta,
      hoy: today,
      verCartera: false,
      verCostos: false,
    });
    var series = salesCollectionsSeries(rg.serieDesde, rg.serieHasta, today, currentRep.verCobros);
    var tomorrow = U.proximoDiaHabil(today);
    var fleetToday = fleetSummary(today);
    var fleetNext = fleetSummary(tomorrow);
    var agenda = todayCustomerAgenda(today);
    var lowOnes = !LP.pers || LP.pers.modulo("inventario") ? D.faltantes() : [];

    var debtors = [];
    var vencidas30 = 0;
    if (currentRep.cartera) {
      var owes = D.receivables();
      debtors = currentRep.cartera.clientes
        .map(function (c) {
          var cli = D.cliente(c.clave);
          if (c.dias > 30) vencidas30++;
          return {
            id: c.clave,
            nombre: c.nombre,
            direccion: cli ? cli.direccion : "",
            zona: cli && LP.pers.modulo("zonas") ? cli.zona : "",
            saldo: c.total,
            dias: c.dias,
            tickets: c.tickets,
            cobrable: !!(LP.permisos.puede("cobro:registrar") && owes(c.clave).cobrable),
          };
        })
        .sort(function (a, b) {
          return b.dias - a.dias || b.saldo - a.saldo;
        });
    }

    var lastOnes = LP.permisos
      .ventas()
      .slice()
      .sort(function (a, b) {
        return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0;
      })
      .slice(0, 6);

    var salesTotal = currentRep.resumen.total;
    var collectionsTotal = currentRep.cobros ? currentRep.cobros.total : 0;
    var collectionRate = salesTotal > 0 && currentRep.cobros ? Math.round((collectionsTotal * 100) / salesTotal) : null;

    return {
      hoy: today,
      manana: tomorrow,
      rango: rg,
      actual: currentRep,
      previo: previousRep,
      deltaVentas: changePct(salesTotal, previousRep.resumen.total),
      deltaCobros:
        currentRep.cobros && previousRep.cobros ? changePct(collectionsTotal, previousRep.cobros.total) : null,
      tasaCobro: collectionRate,
      serie: series,
      flotaHoy: fleetToday,
      flotaProx: fleetNext,
      agenda: agenda,
      deudores: debtors,
      vencidas30: vencidas30,
      bajos: lowOnes,
      ultimas: lastOnes,
    };
  }

  /* ------------------------------------------------------------------
     Dashboard visual components (pure DOM + SVG)
     ------------------------------------------------------------------ */
  function buildHeaderActions(canCollect) {
    var acc = document.getElementById("acciones-encabezado");
    if (!acc) return;
    acc.textContent = "";

    var btnNew = dom("a", { clase: "btn btn-primario btn-grande", href: "#/pos/nueva" }, [
      icon("mas", 18),
      LP.t("ini.1"),
    ]);
    acc.appendChild(btnNew);

    if (canCollect && LP.pagosUI && LP.pagosUI.registrar) {
      acc.appendChild(
        dom(
          "button",
          {
            type: "button",
            clase: "btn btn-secundario",
            id: "dash-btn-cobrar",
            on: {
              click: function () {
                LP.pagosUI.registrar({
                  alTerminar: function () {
                    ui.refrescar();
                  },
                });
              },
            },
          },
          [icon("pagos", 18), LP.t("dash.cobrarRapido")]
        )
      );
    }

    if (LP.permisos.puede("ver:reportes")) {
      acc.appendChild(
        dom("a", { clase: "btn btn-secundario", href: "#/reportes", id: "ini-reportes", texto: LP.t("rep.titulo") })
      );
    }
  }

  function kpiCard(op) {
    var link = op.href && LP.ui.opens(op.href) ? op.href : null,
      tag = link ? "a" : "div";
    var props = {
      clase: "tarjeta dash-kpi" + (op.tono ? " dash-kpi-" + op.tono : ""),
    };
    if (link) props.href = link;
    if (op.id) props.id = op.id;

    var footer = dom("div", { clase: "dash-kpi-pie" });
    if (op.detalle) footer.appendChild(dom("span", { clase: "dash-kpi-det", texto: op.detalle }));
    if (op.delta) {
      footer.appendChild(
        dom("span", {
          clase: "dash-delta " + (op.delta.positiva ? "dash-delta-sube" : "dash-delta-baja"),
          texto: op.delta.texto,
        })
      );
    }

    return dom(tag, props, [
      dom("div", { clase: "dash-kpi-cab" }, [
        dom("span", { clase: "etq", texto: op.etiqueta }),
        op.icono ? dom("span", { clase: "dash-kpi-ico" }, icon(op.icono, 18)) : null,
      ]),
      dom("div", { clase: "dash-kpi-valor num" + (op.valorClase ? " " + op.valorClase : ""), texto: op.valor }),
      footer,
    ]);
  }

  function chartBlock(data) {
    var series = data.serie;
    var seeCollections = data.actual.verCobros;
    var maxVal = 0;
    series.forEach(function (d) {
      if (d.ventas > maxVal) maxVal = d.ventas;
      if (seeCollections && d.cobros > maxVal) maxVal = d.cobros;
    });

    var card = dom("section", {
      clase: "tarjeta dash-panel",
      attrs: { "aria-label": LP.t("dash.grafTit") },
    });

    var legend = dom("div", { clase: "dash-leyenda" }, [
      dom("span", { clase: "dash-ley-item" }, [
        dom("span", { clase: ["dash-punto", "ventas"], attrs: { "aria-hidden": "true" } }),
        LP.t("dash.grafLeyVentas"),
      ]),
      seeCollections
        ? dom("span", { clase: "dash-ley-item" }, [
            dom("span", { clase: ["dash-punto", "cobros"], attrs: { "aria-hidden": "true" } }),
            LP.t("dash.grafLeyCobros"),
          ])
        : null,
    ]);

    card.appendChild(
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          panelTitle(LP.t("dash.grafTit"), "dashGrafica"),
          dom("p", { clase: "sub", texto: LP.t("dash.grafSub", { n: series.length }) }),
        ]),
        legend,
      ])
    );

    if (!maxVal) {
      card.appendChild(emptyEl(LP.t("dash.grafVacio"), LP.t("dash.grafVacioSub")));
      return card;
    }

    // Initial selection: last day with activity or the last one in the series
    var activeIdx = series.length - 1;
    if (state.diaActivo) {
      var found = series.findIndex(function (d) {
        return d.fecha === state.diaActivo;
      });
      if (found >= 0) activeIdx = found;
    } else {
      for (var k = series.length - 1; k >= 0; k--) {
        if (series[k].ventas > 0 || series[k].cobros > 0) {
          activeIdx = k;
          break;
        }
      }
    }

    var read = dom("div", {
      clase: "dash-graf-lectura num",
      id: "dash-graf-lectura",
      attrs: { role: "status", "aria-live": "polite" },
    });
    card.appendChild(read);

    var width = 640,
      height = 196,
      padSup = 12,
      padInf = 28,
      padLeft = 6,
      padRight = 6;
    var usableHeight = height - padSup - padInf;
    var usableWidth = width - padLeft - padRight;
    var step = usableWidth / Math.max(1, series.length);
    var groupWidth = Math.min(44, step * 0.72);
    var barWidth = seeCollections ? Math.max(5, groupWidth * 0.45) : Math.max(8, groupWidth * 0.68);
    var barGap = seeCollections ? Math.max(2, groupWidth * 0.1) : 0;

    var chart = svgEl("svg", {
      class: "dash-svg",
      viewBox: "0 0 " + width + " " + height,
      role: "img",
      "aria-label": LP.t("dash.grafAria", { n: series.length }),
    });

    // Horizontal guide lines
    [0, 0.33, 0.66, 1].forEach(function (f) {
      var y = (padSup + usableHeight * (1 - f)).toFixed(1);
      chart.appendChild(
        svgEl("line", {
          x1: padLeft,
          y1: y,
          x2: width - padRight,
          y2: y,
          class: "dash-grid-line" + (f === 0 ? " base" : ""),
        })
      );
    });

    var groups = [];
    function select(idx) {
      activeIdx = idx;
      var d = series[idx];
      state.diaActivo = d.fecha;
      read.textContent = LP.t("dash.grafDet", {
        fecha: U.dayName(U.diaSemana(d.fecha)).slice(0, 3) + " " + U.shortDate(d.fecha),
        ventas: U.dinero(d.ventas),
        tickets: U.plural(d.tickets, LP.t("fx.ticket"), LP.t("fx.tickets")),
        cobros: seeCollections ? U.dinero(d.cobros) : "—",
      });
      groups.forEach(function (g, i) {
        g.setAttribute("class", "dash-bar-group" + (i === idx ? " activo" : ""));
      });
    }

    series.forEach(function (d, i) {
      var xCenter = padLeft + i * step + step / 2;
      var hSales = d.ventas > 0 ? Math.max(4, Math.round((d.ventas * usableHeight) / maxVal)) : 0;
      var hCollections =
        seeCollections && d.cobros > 0 ? Math.max(4, Math.round((d.cobros * usableHeight) / maxVal)) : 0;

      var g = svgEl("g", {
        class: "dash-bar-group" + (i === activeIdx ? " activo" : ""),
        tabindex: "0",
        role: "button",
        "aria-label":
          U.shortDate(d.fecha) +
          ": " +
          LP.t("dash.grafLeyVentas") +
          " " +
          U.dinero(d.ventas) +
          (seeCollections ? ", " + LP.t("dash.grafLeyCobros") + " " + U.dinero(d.cobros) : ""),
      });

      g.appendChild(
        svgEl("rect", {
          x: (padLeft + i * step).toFixed(1),
          y: padSup,
          width: step.toFixed(1),
          height: usableHeight + padInf,
          class: "dash-bar-hit",
        })
      );

      var xSales = seeCollections ? xCenter - barWidth - barGap / 2 : xCenter - barWidth / 2;
      if (hSales > 0) {
        g.appendChild(
          svgEl("rect", {
            x: xSales.toFixed(1),
            y: (padSup + usableHeight - hSales).toFixed(1),
            width: barWidth.toFixed(1),
            height: hSales,
            rx: "3",
            class: ["dash-bar", "ventas"],
          })
        );
      }

      if (seeCollections && hCollections > 0) {
        g.appendChild(
          svgEl("rect", {
            x: (xCenter + barGap / 2).toFixed(1),
            y: (padSup + usableHeight - hCollections).toFixed(1),
            width: barWidth.toFixed(1),
            height: hCollections,
            rx: "3",
            class: ["dash-bar", "cobros"],
          })
        );
      }

      // Readable X label (with <= 10 days we show all; with more, alternating + last)
      var showLabel = series.length <= 10 || i % 2 === 0 || i === series.length - 1;
      if (showLabel) {
        var dayLbl =
          series.length <= 7 ? U.dayName(U.diaSemana(d.fecha)).slice(0, 3) + " " + d.fecha.slice(8) : d.fecha.slice(5);
        g.appendChild(
          svgEl(
            "text",
            {
              x: xCenter.toFixed(1),
              y: height - 7,
              "text-anchor": "middle",
              class: "dash-axis-lbl",
            },
            dayLbl
          )
        );
      }

      g.addEventListener("click", function () {
        select(i);
      });
      g.addEventListener("mouseenter", function () {
        select(i);
      });
      g.addEventListener("focus", function () {
        select(i);
      });
      g.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          select(i);
        }
      });

      groups.push(g);
      chart.appendChild(g);
    });

    card.appendChild(dom("div", { clase: "dash-svg-env" }, chart));
    select(activeIdx);
    return card;
  }

  function portfolioAndMethodsBlock(data) {
    var car = data.actual.cartera;
    var collected = data.actual.cobros;

    // If receivables isn't visible, we show the period's Top Products
    if (!car) {
      var top = data.actual.productos.top.slice(0, 5);
      var sec = dom("section", { clase: "tarjeta dash-panel" }, [
        dom("div", { clase: "tarjeta-cab dash-cab" }, [
          dom("div", {}, [
            dom("h3", { texto: LP.t("rep.porProd") }),
            dom("p", {
              clase: "sub",
              texto: U.shortDate(data.rango.desde) + " – " + U.shortDate(data.rango.hasta),
            }),
          ]),
          LP.permisos.puede("ver:reportes")
            ? dom("a", { clase: "btn btn-chico btn-secundario", href: "#/reportes", texto: LP.t("dash.verTodos") })
            : null,
        ]),
      ]);
      if (!top.length) {
        sec.appendChild(emptyEl(LP.t("rep.sinDatos"), LP.t("rep.sinDatosSub")));
        return sec;
      }
      var maxImp = top[0].importe || 1;
      var list = dom("div", { clase: "dash-bar-lista" });
      top.forEach(function (pr) {
        var pct = Math.max(4, Math.round((pr.importe * 100) / maxImp));
        list.appendChild(
          dom("div", { clase: "dash-bar-item" }, [
            dom("div", { clase: "fila-entre" }, [
              dom("span", { clase: "nombre-fila", texto: pr.nombre }),
              dom("span", { clase: "num negrita", texto: U.dinero(pr.importe) }),
            ]),
            dom("div", {
              clase: "sub",
              texto: U.plural(pr.cajas, LP.voc("unidad"), LP.voc("unidad", { plural: true })),
            }),
            dom("div", { clase: "barra-progreso mt-s" }, dom("div", { estilos: { width: pct + "%" } })),
          ])
        );
      });
      sec.appendChild(list);
      return sec;
    }

    var card = dom("section", { clase: "tarjeta dash-panel" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          panelTitle(LP.t("dash.carteraTit"), "dashCartera"),
          dom("p", { clase: "sub", texto: LP.t("dash.carteraSub") }),
        ]),
        LP.ui.opens("#/pagos")
          ? dom("a", { clase: "btn btn-chico btn-secundario", href: "#/pagos", texto: LP.t("dash.verCartera") })
          : null,
      ]),
    ]);

    var metaSegments = [
      { idx: 0, clave: "dash.tramo0", clase: "t0" },
      { idx: 1, clave: "dash.tramo1", clase: "t1" },
      { idx: 2, clave: "dash.tramo2", clase: "t2" },
      { idx: 3, clave: "dash.tramo3", clase: "t3" },
    ];

    if (car.total > 0) {
      var bar = dom("div", {
        clase: "dash-aging-bar",
        attrs: { role: "img", "aria-label": LP.t("dash.carteraTit") + ": " + U.dinero(car.total) },
      });
      metaSegments.forEach(function (tm) {
        var val = car.tramos[tm.idx] || 0;
        if (!val) return;
        var pct = (val * 100) / car.total;
        bar.appendChild(
          dom("span", {
            clase: "dash-aging-seg " + tm.clase,
            estilos: { width: Math.max(3, pct).toFixed(1) + "%" },
            attrs: { title: LP.t(tm.clave) + ": " + U.dinero(val) },
          })
        );
      });
      card.appendChild(bar);
    }

    var rej = dom("div", { clase: "dash-aging-grid" });
    metaSegments.forEach(function (tm) {
      var val = car.tramos[tm.idx] || 0;
      rej.appendChild(
        dom("a", { clase: "dash-aging-celda", href: "#/pagos" }, [
          dom("span", { clase: "dash-aging-etq" }, [
            dom("span", { clase: "dash-punto " + tm.clase, attrs: { "aria-hidden": "true" } }),
            LP.t(tm.clave),
          ]),
          dom("span", {
            clase: "num negrita" + (tm.idx === 3 && val > 0 ? " rojo" : ""),
            texto: U.dinero(val),
          }),
        ])
      );
    });
    card.appendChild(rej);

    if (collected) {
      var methodsBlock = dom("div", { clase: "dash-metodos" }, [
        dom("div", { clase: "dash-subtit", texto: LP.t("dash.metodosTit") }),
      ]);
      if (collected.metodos && collected.metodos.length) {
        var rowM = dom("div", { clase: "dash-metodos-lista" });
        collected.metodos.forEach(function (m) {
          rowM.appendChild(
            dom("div", { clase: "dash-metodo-row" }, [
              dom("span", { texto: LP.t.val(m.metodo) + " · " + m.n }),
              dom("span", { clase: "num negrita", texto: U.dinero(m.total) }),
            ])
          );
        });
        methodsBlock.appendChild(rowM);
      } else {
        methodsBlock.appendChild(dom("p", { clase: "sub", texto: LP.t("dash.sinCobros") }));
      }
      card.appendChild(methodsBlock);
    }

    return card;
  }

  function fleetBlock(data, repaint) {
    var fleet = state.flotaDia === "prox" ? data.flotaProx : data.flotaHoy;
    var unit = LP.voc("unidad", { plural: true });

    var seg = dom("div", { clase: "segmentado dash-seg-chico", attrs: { role: "group" } }, [
      dom("button", {
        type: "button",
        clase: state.flotaDia === "hoy" ? "activo" : "",
        texto: LP.t("dash.flotaHoy") + " (" + data.flotaHoy.totalParadas + ")",
        attrs: { "aria-pressed": state.flotaDia === "hoy" ? "true" : "false" },
        on: {
          click: function () {
            state.flotaDia = "hoy";
            repaint();
          },
        },
      }),
      dom("button", {
        type: "button",
        clase: state.flotaDia === "prox" ? "activo" : "",
        texto: LP.t("dash.flotaProx") + " (" + data.flotaProx.totalParadas + ")",
        attrs: { "aria-pressed": state.flotaDia === "prox" ? "true" : "false" },
        on: {
          click: function () {
            state.flotaDia = "prox";
            repaint();
          },
        },
      }),
    ]);

    var sec = dom("section", { clase: "tarjeta dash-panel", id: "dash-flota" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          panelTitle(LP.t("dash.flotaTit"), "dashFlota"),
          dom("p", {
            clase: "sub",
            texto:
              U.dayName(U.diaSemana(fleet.fecha)) +
              " " +
              U.shortDate(fleet.fecha) +
              " · " +
              LP.t("dash.paradasListas", { done: fleet.entregadas, total: fleet.totalParadas }),
          }),
        ]),
        dom("a", {
          clase: "btn btn-chico btn-secundario",
          href: "#/entregas?fecha=" + fleet.fecha,
          texto: LP.t("dash.verRutas"),
        }),
      ]),
      dom("div", { clase: "dash-subbarra" }, [
        seg,
        fleet.cajasTotales > 0
          ? dom("span", { clase: "sub num", texto: LP.t("dash.cajasRuta", { n: fleet.cajasTotales, u: unit }) })
          : null,
      ]),
    ]);

    if (fleet.sinCamion.paradas > 0) {
      sec.appendChild(
        dom("div", { clase: ["aviso-caja", "aviso", "dash-alerta-inline"] }, [
          icon("alerta", 18),
          dom("span", { texto: LP.t("dash.sinCamion", { n: fleet.sinCamion.paradas }) }),
          dom("a", {
            clase: "btn btn-chico btn-secundario",
            href: "#/entregas?fecha=" + fleet.fecha,
            texto: LP.t("dash.asignarRuta"),
          }),
        ])
      );
    }

    if (!fleet.totalParadas && !fleet.camiones.length) {
      sec.appendChild(emptyEl(LP.t("dash.flotaVacio"), LP.t("dash.flotaVacioSub")));
      return sec;
    }

    if (!fleet.camiones.length) {
      sec.appendChild(
        dom("div", { clase: "dash-flota-resumen" }, [
          dom("span", {
            clase: "sub",
            texto:
              U.plural(fleet.totalParadas, LP.t("pl.parada"), LP.t("pl.paradas")) +
              " · " +
              LP.t("dash.porCobrarRuta") +
              " " +
              U.dinero(fleet.cobrarTotal),
          }),
        ])
      );
      return sec;
    }

    var list = dom("div", { clase: "dash-flota-lista" });
    fleet.camiones.forEach(function (c) {
      var barClass = "barra-progreso" + (c.pasado ? " pasado" : c.casi ? " casi" : "");
      var metaParts = [
        LP.t("dash.paradasListas", { done: c.entregadas, total: c.paradas }),
        c.cobrar > 0 ? LP.t("dash.porCobrarRuta") + " " + U.dinero(c.cobrar) : null,
      ].filter(Boolean);

      list.appendChild(
        dom("a", { clase: "dash-camion", href: "#/entregas?fecha=" + fleet.fecha }, [
          dom("div", { clase: "fila-entre" }, [
            dom("span", { clase: ["nombre-fila", "dash-camion-nom"] }, [icon("camion", 16), c.nombre]),
            dom("span", {
              clase: "num sub" + (c.pasado ? " rojo negrita" : ""),
              texto: c.cajas + " / " + c.capacidad + " " + unit,
            }),
          ]),
          dom("div", { clase: barClass }, dom("div", { estilos: { width: c.porcentaje + "%" } })),
          dom("div", { clase: ["fila-entre", "sub"] }, [
            dom("span", { texto: metaParts.join(" · ") }),
            c.noEntregadas > 0 ? badgeEl(LP.t("dash.incidencias", { n: c.noEntregadas }), "peligro") : null,
          ]),
        ])
      );
    });
    sec.appendChild(list);
    return sec;
  }

  function contactUrl(item) {
    var dig = U.digitsOnly(item.telefono || "");
    if (!dig) return null;
    if (item.contacto === "WhatsApp") {
      return {
        href: "https://wa.me/" + (dig.length === 10 ? "1" + dig : dig),
        externo: true,
        texto: LP.t("dash.whatsapp"),
        ic: "mensaje",
      };
    }
    return { href: "tel:" + dig, externo: false, texto: LP.t("dash.llamar"), ic: "telefono" };
  }

  function salesAgendaBlock(data, repaint) {
    var ag = data.agenda;
    var canCollect = LP.permisos.puede("cobro:registrar") && (!LP.pers || LP.pers.modulo("cobros"));
    var canSell = LP.permisos.puede("ver:pos");

    var tabs = dom("div", { clase: "segmentado dash-seg-chico", attrs: { role: "group" } }, [
      dom("button", {
        type: "button",
        clase: state.agendaTab === "pendientes" ? "activo" : "",
        texto: LP.t("dash.agendaPend") + " (" + ag.pendientes.length + ")",
        attrs: { "aria-pressed": state.agendaTab === "pendientes" ? "true" : "false" },
        on: {
          click: function () {
            state.agendaTab = "pendientes";
            repaint();
          },
        },
      }),
      dom("button", {
        type: "button",
        clase: state.agendaTab === "atendidos" ? "activo" : "",
        texto: LP.t("dash.agendaHechos") + " (" + ag.atendidos.length + ")",
        attrs: { "aria-pressed": state.agendaTab === "atendidos" ? "true" : "false" },
        on: {
          click: function () {
            state.agendaTab = "atendidos";
            repaint();
          },
        },
      }),
    ]);

    var sec = dom("section", { clase: "tarjeta dash-panel", id: "dash-agenda" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          panelTitle(LP.t("dash.agendaTit"), "dashAgenda"),
          dom("p", {
            clase: "sub",
            texto: LP.t("dash.agendaSub", { pend: ag.pendientes.length, hechos: ag.atendidos.length }),
          }),
        ]),
        dom("a", { clase: "btn btn-chico btn-secundario", href: "#/clientes", texto: LP.t("dash.verClientes") }),
      ]),
      dom("div", { clase: "dash-subbarra" }, tabs),
    ]);

    if (!ag.total) {
      sec.appendChild(
        emptyEl(
          LP.t("dash.agendaVacio"),
          LP.t("dash.agendaVacioSub"),
          dom("a", { clase: "btn btn-secundario", href: "#/clientes", texto: LP.t("dash.verClientes") })
        )
      );
      return sec;
    }

    var dataRows = state.agendaTab === "atendidos" ? ag.atendidos : ag.pendientes;
    if (!dataRows.length) {
      sec.appendChild(
        emptyEl(
          state.agendaTab === "pendientes" ? LP.t("dash.agendaTodoOk") : LP.t("dash.agendaHechos"),
          state.agendaTab === "pendientes"
            ? LP.t("dash.agendaTodoOkSub")
            : LP.t("dash.agendaSub", { pend: ag.pendientes.length, hechos: 0 })
        )
      );
      return sec;
    }

    var list = dom("div", { clase: ["lista-filas", "dash-agenda-lista"] });
    dataRows.slice(0, 7).forEach(function (it) {
      var c = it.cliente;
      var meta = [
        (LP.pers.modulo("zonas") && c.zona) || null,
        LP.t.val(it.contacto),
        it.hora || LP.t("dash.sinHorario"),
        it.saldo > 0 ? LP.t("ini.f") + " " + U.dinero(it.saldo) : null,
      ].filter(Boolean);

      var actions = dom("div", { clase: "dash-row-actions" });
      if (state.agendaTab === "pendientes") {
        var ct = contactUrl(it);
        if (ct) {
          var ctProps = {
            clase: "btn btn-chico btn-secundario dash-act-ic",
            href: ct.href,
            attrs: { "aria-label": ct.texto + " " + LP.t.val(c.nombre), title: ct.texto },
          };
          if (ct.externo) {
            ctProps.target = "_blank";
            ctProps.rel = "noopener";
          }
          actions.appendChild(dom("a", ctProps, icon(ct.ic, 16)));
        }
        if (canCollect && it.saldo > 0 && LP.pagosUI && LP.pagosUI.registrar) {
          actions.appendChild(
            dom("button", {
              type: "button",
              clase: "btn btn-chico btn-ok",
              texto: LP.t("dash.cobrar"),
              on: {
                click: function () {
                  LP.pagosUI.registrar({
                    clienteId: c.id,
                    alTerminar: function () {
                      ui.refrescar();
                    },
                  });
                },
              },
            })
          );
        }
        if (canSell) {
          actions.appendChild(
            dom("a", {
              clase: "btn btn-chico btn-primario",
              href: "#/pos/nueva?cliente=" + encodeURIComponent(c.id),
              texto: LP.t("dash.vender"),
            })
          );
        }
      } else {
        actions.appendChild(
          dom("div", { clase: "derecha" }, [
            dom("div", { clase: "negrita num verde", texto: U.dinero(it.totalHoy) }),
            dom("div", {
              clase: "sub",
              texto: U.plural(it.pedidosHoy, LP.voc("pedido"), LP.voc("pedido", { plural: true })),
            }),
          ])
        );
      }

      list.appendChild(
        dom("div", { clase: "fila-lista dash-agenda-fila" }, [
          dom("div", { clase: "crece" }, [
            dom("a", {
              clase: "nombre-fila",
              href: "#/clientes/" + encodeURIComponent(c.id),
              texto: LP.t.val(c.nombre),
            }),
            dom("div", { clase: "sub", texto: meta.join(" · ") }),
          ]),
          actions,
        ])
      );
    });
    sec.appendChild(list);
    return sec;
  }

  function debtorsBlock(data) {
    var listD = data.deudores.slice(0, 6);
    var sec = dom("section", { clase: "tarjeta dash-panel", id: "dash-deudores" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          panelTitle(LP.t("dash.deudoresTit"), "dashDeudores"),
          dom("p", {
            clase: "sub",
            texto: data.vencidas30 ? LP.t("dash.vencidas", { n: data.vencidas30 }) : LP.t("dash.alCorriente"),
          }),
        ]),
        LP.ui.opens("#/pagos")
          ? dom("a", { clase: "btn btn-chico btn-secundario", href: "#/pagos", texto: LP.t("perm.l") })
          : null,
      ]),
    ]);

    if (!listD.length) {
      sec.appendChild(emptyEl(LP.t("dash.sinDeudores"), LP.t("dash.sinDeudoresSub")));
      return sec;
    }

    var cont = dom("div", { clase: "lista-filas" });
    listD.forEach(function (x) {
      var meta = [x.zona || x.direccion || null, U.plural(x.tickets, LP.t("fx.ticket"), LP.t("fx.tickets"))].filter(
        Boolean
      );

      var right = dom("div", { clase: "dash-row-actions" }, [
        dom("div", { clase: "derecha" }, [
          dom("div", { clase: "rojo negrita num", texto: U.dinero(x.saldo) }),
          dom("div", {
            clase: "semaforo " + (x.dias > 30 ? "rojo" : x.dias >= 7 ? "ambar" : "verde"),
            texto: x.dias + " " + LP.t("ini.j"),
          }),
        ]),
        x.cobrable && LP.pagosUI && LP.pagosUI.registrar
          ? dom("button", {
              type: "button",
              clase: "btn btn-chico btn-ok",
              texto: LP.t("dash.cobrar"),
              on: {
                click: function () {
                  LP.pagosUI.registrar({
                    clienteId: x.id,
                    alTerminar: function () {
                      ui.refrescar();
                    },
                  });
                },
              },
            })
          : null,
      ]);

      cont.appendChild(
        dom("div", { clase: "fila-lista dash-agenda-fila" }, [
          dom("div", { clase: "crece" }, [
            dom("a", { clase: "nombre-fila", href: "#/clientes/" + encodeURIComponent(x.id), texto: x.nombre }),
            dom("div", { clase: "sub", texto: meta.join(" · ") }),
          ]),
          right,
        ])
      );
    });
    sec.appendChild(cont);
    return sec;
  }

  function lastSalesBlock(data) {
    var sec = dom("section", { clase: "tarjeta dash-panel", id: "dash-ultimas" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          dom("h3", { texto: LP.t("dash.ultVentasTit") }),
          dom("p", {
            clase: "sub",
            texto:
              U.plural(data.actual.resumen.tickets, LP.t("fx.ticket"), LP.t("fx.tickets")) +
              " · " +
              U.dinero(data.actual.resumen.total),
          }),
        ]),
        dom("a", { clase: "btn btn-chico btn-secundario", href: "#/ventas", texto: LP.t("ini.d") }),
      ]),
    ]);

    if (!data.ultimas.length) {
      sec.appendChild(
        emptyEl(
          LP.t("ini.g"),
          LP.t("ini.h"),
          dom("a", { clase: "btn btn-primario", href: "#/pos/nueva", texto: LP.t("ini.1") })
        )
      );
      return sec;
    }

    var cont = dom("div", { clase: "lista-filas" });
    data.ultimas.forEach(function (v) {
      var balance = D.saldoVenta(v);
      var number = v.tipo === "cotizacion" ? v.cotizacion || LP.t("imp.3") : "#" + v.ticket;
      var stateNode =
        v.estado === "anulada"
          ? badgeEl(LP.t.val("Anulada"), "neutro")
          : v.tipo === "cotizacion"
            ? badgeEl(LP.t("imp.3"), "info")
            : balance > 0
              ? dom("div", { clase: "rojo sub num", texto: LP.t("ini.f") + " " + U.dinero(balance) })
              : badgeEl(LP.t.val("Pagado"), "ok");

      cont.appendChild(
        dom("a", { clase: "fila-lista", href: "#/ventas/" + encodeURIComponent(v.id) }, [
          dom("div", { clase: "crece" }, [
            dom("div", { clase: "nombre-fila" }, [
              dom("span", { clase: "num", texto: number }),
              " · " + LP.t.val(v.cliente.nombre),
              v.ticketProvisional ? " " : null,
              v.ticketProvisional ? badgeEl(LP.t("app.s"), "aviso") : null,
            ]),
            dom("div", { clase: "sub", texto: U.dateTime(v.fecha) }),
          ]),
          dom("div", { clase: "derecha" }, [dom("div", { clase: "negrita num", texto: U.dinero(v.total) }), stateNode]),
        ])
      );
    });
    sec.appendChild(cont);
    return sec;
  }

  function lowStockBlock(data) {
    var lowOnes = data.bajos;
    if (!lowOnes.length) return null;
    var sec = dom("section", { clase: "tarjeta dash-panel mt", id: "dash-stock" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          dom("h3", { texto: LP.t("dash.stockTit") }),
          dom("p", {
            clase: "sub",
            texto: lowOnes.length + " " + LP.voc("producto", { plural: true }) + " " + LP.t("ini.b"),
          }),
        ]),
        dom("a", {
          clase: "btn btn-chico btn-secundario",
          href: "#/inventario/faltantes",
          texto: LP.t("dash.reponer"),
        }),
      ]),
    ]);

    var cont = dom("div", { clase: ["lista-filas", "dash-stock-lista"] });
    lowOnes.slice(0, 6).forEach(function (x) {
      var ex = x.variante.existencias || 0;
      var stateBadge = ex <= 0 ? badgeEl(LP.t("com.7"), "peligro") : badgeEl(ex + " / " + x.variante.minimo, "aviso");
      cont.appendChild(
        dom("a", { clase: "fila-lista", href: "#/inventario/faltantes" }, [
          dom("div", { clase: "crece" }, [
            dom("div", { clase: "nombre-fila", texto: x.producto.nombre }),
            dom("div", { clase: "sub", texto: LP.comun.etiquetaVariante(x.variante) }),
          ]),
          dom("div", { clase: "derecha" }, [
            stateBadge,
            dom("div", { clase: "sub num", texto: LP.t("ini.p") + " " + x.variante.minimo }),
          ]),
        ])
      );
    });
    sec.appendChild(cont);
    return sec;
  }

  /* ------------------------------------------------------------------
     Main render of #/inicio
     ------------------------------------------------------------------ */
  function renderScreen(el) {
    var cfg = D.config(),
      today = U.hoy();
    var P = LP.permisos;
    var collectionsOn = !LP.pers || LP.pers.modulo("cobros");
    var deliveriesOn = !LP.pers || LP.pers.modulo("entregas");
    var invOn = !LP.pers || LP.pers.modulo("inventario");
    var canCollect = !!(collectionsOn && P.puede("cobro:registrar"));

    ui.encabezado(
      LP.t("app.1"),
      U.dayName(U.diaSemana(today)) +
        " " +
        U.shortDate(today) +
        " · " +
        LP.voc("vendedor", { mayus: true }) +
        ": " +
        (cfg.vendedorActual || "—"),
      ""
    );
    buildHeaderActions(canCollect);

    function paint() {
      el.textContent = "";
      // A profile that only sees its own sales of today (Sales rep template) has no week or month on the device: offering them
      // showed "This month $0", and yesterday's comparison is always empty. Today only, with no comparison.
      var todayOnly = LP.permisos.alcance() === "propias_dia";
      if (todayOnly) state.periodo = "hoy";
      var data = computeDashboard(state.periodo, today);
      if (todayOnly) {
        data.deltaVentas = null;
        data.deltaCobros = null;
      }
      var unitPlural = LP.voc("unidad", { plural: true });
      var unitUpper = LP.voc("unidad", { plural: true, mayus: true });

      // Getting started checklist (computed on every render)
      var homeGuide = LP.guia.tarjeta();
      if (homeGuide) el.appendChild(homeGuide);

      // Sample data block / empty company welcome (if it applies)
      var testBlock = LP.comun && LP.comun.bloquePrueba ? LP.comun.bloquePrueba() : null;
      if (testBlock) {
        var testBox = dom("div", { clase: "dash-prueba" }, testBlock);
        el.appendChild(testBox);
        LP.comun.enlazarPrueba(testBox);
      }

      // Level 1: Period and scope bar
      var scopeTxt = data.actual.restringido
        ? LP.t(data.actual.alcance === "propias_dia" ? "dash.alcanceDia" : "dash.alcancePropias")
        : LP.t("dash.alcanceTodas");

      var periodSec = dom(
        "div",
        { clase: "segmentado dash-periodo", attrs: { role: "group", "aria-label": LP.t("dash.periodo") } },
        [
          ["hoy", "dash.hoy"],
          ["semana", "dash.semana"],
          ["mes", "dash.mes"],
        ].map(function (p) {
          var on = state.periodo === p[0];
          return dom("button", {
            type: "button",
            clase: on ? "activo" : "",
            texto: LP.t(p[1]),
            dataset: { periodo: p[0] },
            attrs: { "aria-pressed": on ? "true" : "false" },
            on: {
              click: function () {
                if (state.periodo === p[0]) return;
                state.periodo = p[0];
                state.diaActivo = null;
                paint();
              },
            },
          });
        })
      );

      el.appendChild(
        dom("div", { clase: "dash-pulso" }, [
          todayOnly ? null : periodSec,
          dom("div", {
            clase: "dash-alcance sub",
            texto:
              U.shortDate(data.rango.desde) +
              (data.rango.desde !== data.rango.hasta ? " – " + U.shortDate(data.rango.hasta) : "") +
              " · " +
              scopeTxt,
          }),
        ])
      );

      // 4 symmetric KPIs adapted to permissions and modules
      var kpis = dom("div", { clase: "rejilla r4 dash-kpis", id: "dash-kpis" });
      kpis.appendChild(
        kpiCard({
          id: "kpi-ventas",
          etiqueta: LP.t("dash.kpiVentas"),
          valor: U.dinero(data.actual.resumen.total),
          detalle:
            U.plural(data.actual.resumen.tickets, LP.t("fx.ticket"), LP.t("fx.tickets")) +
            " · " +
            data.actual.resumen.cajas +
            " " +
            unitPlural,
          delta: data.deltaVentas || { texto: LP.t("dash.sinPrev"), positiva: true },
          href: "#/ventas?desde=" + data.rango.desde + "&hasta=" + data.rango.hasta,
          icono: "grafica",
          tono: "acento",
        })
      );

      if (data.actual.verCobros && data.actual.cobros) {
        kpis.appendChild(
          kpiCard({
            id: "kpi-cobros",
            etiqueta: LP.t("dash.kpiCobros"),
            valor: U.dinero(data.actual.cobros.total),
            valorClase: data.actual.cobros.total > 0 ? "verde" : "",
            detalle: data.tasaCobro !== null ? LP.t("dash.tasaCobro", { pct: data.tasaCobro }) : LP.t("dash.sinCobros"),
            delta: data.deltaCobros,
            href: "#/pagos",
            icono: "pagos",
            tono: "ok",
          })
        );
      } else {
        kpis.appendChild(
          kpiCard({
            id: "kpi-cajas",
            etiqueta: LP.t("dash.kpiCajas", { u: unitUpper }),
            valor: String(data.actual.resumen.cajas),
            detalle:
              LP.pers && LP.pers.modulo("pedidoMinimo")
                ? LP.voc("pedido", { mayus: true }) +
                  " " +
                  LP.t("ini.9") +
                  " " +
                  cfg.pedidoMinimoCajas +
                  " " +
                  unitPlural
                : U.plural(data.actual.resumen.tickets, LP.t("fx.ticket"), LP.t("fx.tickets")),
            icono: "inventario",
          })
        );
      }

      if (data.actual.verCartera && data.actual.cartera) {
        kpis.appendChild(
          kpiCard({
            id: "kpi-cartera",
            etiqueta: LP.t("dash.kpiCartera"),
            valor: U.dinero(data.actual.cartera.total),
            valorClase: data.actual.cartera.total > 0 ? "rojo" : "",
            detalle: data.vencidas30 ? LP.t("dash.vencidas", { n: data.vencidas30 }) : LP.t("dash.alCorriente"),
            href: "#/pagos",
            icono: "alerta",
            tono: data.vencidas30 ? "peligro" : "",
          })
        );
      } else if (invOn) {
        kpis.appendChild(
          kpiCard({
            id: "kpi-stock",
            etiqueta: LP.t("pers.18"),
            valor: String(data.bajos.length),
            valorClase: data.bajos.length ? "ambar" : "",
            detalle: data.bajos.length
              ? LP.voc("producto", { plural: true, mayus: true }) + " " + LP.t("ini.b")
              : LP.t("dash.stockOk"),
            href: "#/inventario/faltantes",
            icono: "inventario",
          })
        );
      }

      if (deliveriesOn && P.puede("ver:entregas")) {
        kpis.appendChild(
          kpiCard({
            id: "kpi-despacho",
            etiqueta: LP.t("dash.kpiDespacho"),
            valor: data.flotaHoy.totalParadas ? data.flotaHoy.entregadas + " / " + data.flotaHoy.totalParadas : "0",
            detalle: data.flotaHoy.totalParadas
              ? LP.t("dash.cajasRuta", { n: data.flotaHoy.cajasTotales, u: unitPlural })
              : LP.t("dash.sinEntregasHoy"),
            href: "#/entregas?fecha=" + today,
            icono: "camion",
            tono: "info",
          })
        );
      } else if (invOn && P.puede("ver:inventario")) {
        kpis.appendChild(
          kpiCard({
            id: "kpi-stock-alt",
            etiqueta: LP.t("pers.18"),
            valor: String(data.bajos.length),
            valorClase: data.bajos.length ? "ambar" : "",
            detalle: data.bajos.length
              ? LP.voc("producto", { plural: true, mayus: true }) + " " + LP.t("ini.b")
              : LP.t("dash.stockOk"),
            href: "#/inventario/faltantes",
            icono: "inventario",
          })
        );
      }

      el.appendChild(kpis);

      // Level 2: Visual Analytics (60% Sales vs. Collections chart + 40% Receivables / Top Products)
      el.appendChild(
        dom("div", { clase: "dash-grid-analitica mt" }, [chartBlock(data), portfolioAndMethodsBlock(data)])
      );

      // Level 3: Live Operations (Fleet and Dispatch + Today's Sales Agenda)
      var childOps = [];
      if (deliveriesOn && P.puede("ver:entregas")) childOps.push(fleetBlock(data, paint));
      if (P.puede("ver:clientes")) childOps.push(salesAgendaBlock(data, paint));
      if (childOps.length) {
        el.appendChild(
          dom("div", { clase: "rejilla " + (childOps.length === 2 ? "r2" : "r1") + " mt dash-grid-ops" }, childOps)
        );
      }

      // Level 4: Priority Accounts + Latest Sales + Stock Alerts
      var childLists = [];
      if (data.actual.verCartera && data.actual.cartera) childLists.push(debtorsBlock(data));
      childLists.push(lastSalesBlock(data));
      el.appendChild(
        dom("div", { clase: "rejilla " + (childLists.length === 2 ? "r2" : "r1") + " mt dash-grid-listas" }, childLists)
      );

      if (invOn && P.puede("ver:inventario")) {
        var st = lowStockBlock(data);
        if (st) el.appendChild(st);
      }
    }

    paint();
  }

  LP.inicio = {
    rangoPeriodo: periodRange,
    changePct: changePct,
    resumenFlota: fleetSummary,
    agendaClientesHoy: todayCustomerAgenda,
    computeDashboard: computeDashboard,
  };

  LP.pantallas.inicio = {
    render: renderScreen,
  };
})();
