/* =====================================================================
   20-inicio.js — Centro de Comando Operativo y Ejecutivo (Inicio)
   - Selector de periodo (Hoy · Esta semana · Este mes) con comparativa
   - Gráfica vectorial SVG interactiva (Ventas vs. Cobros) sin librerías
   - Antigüedad de cartera y métodos de cobro
   - Monitor de despacho y ocupación de flota (Hoy / Próxima salida)
   - Agenda comercial de hoy (clientes con día fijo por contactar vs. atendidos)
   - Cobros rápidos en 1 toque, últimas ventas y alertas de inventario
   Construido con nodos DOM y SVG nativos (sin cadenas HTML en código).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos;

  var SVG_NS = "http://www.w3.org/2000/svg";
  var estado = {
    periodo: "hoy",
    flotaDia: "hoy",
    agendaTab: "pendientes",
    diaActivo: null,
  };

  /* ------------------------------------------------------------------
     Utilidades DOM y SVG puras (cero cadenas HTML)
     ------------------------------------------------------------------ */
  function dom(tag, props, hijos) {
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
    if (hijos !== undefined && hijos !== null) {
      var lista = Array.isArray(hijos) ? hijos : [hijos];
      lista.forEach(function (h) {
        if (h === null || h === undefined || h === false) return;
        el.appendChild(typeof h === "string" || typeof h === "number" ? document.createTextNode(String(h)) : h);
      });
    }
    return el;
  }

  function svgEl(tag, attrs, hijos) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var val = attrs[k];
        if (val !== undefined && val !== null) {
          el.setAttribute(k, Array.isArray(val) ? val.filter(Boolean).join(" ") : String(val));
        }
      });
    }
    if (hijos) {
      (Array.isArray(hijos) ? hijos : [hijos]).forEach(function (h) {
        if (h) el.appendChild(typeof h === "string" ? document.createTextNode(h) : h);
      });
    }
    return el;
  }

  function icono(tipo, tam) {
    var s = svgEl("svg", {
      class: "ic",
      width: tam || 18,
      height: tam || 18,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    });
    var formas = {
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
    (formas[tipo] || []).forEach(function (f) {
      s.appendChild(svgEl(f[0], f[1]));
    });
    return s;
  }

  function insigniaEl(texto, tipo) {
    return dom("span", { clase: "insignia " + (tipo || "neutro"), texto: texto });
  }

  function vacioEl(titulo, texto, accionEl) {
    return dom("div", { clase: "vacio dash-vacio" }, [
      dom("h4", { texto: titulo }),
      dom("p", { clase: "sub", texto: texto }),
      accionEl || null,
    ]);
  }

  /* ------------------------------------------------------------------
     Lógica pura y selectores derivados (exportados en LP.inicio)
     ------------------------------------------------------------------ */
  function diasEntre(a, b) {
    return Math.round((U.deClave(b) - U.deClave(a)) / 86400000);
  }

  function rangoPeriodo(periodo, hoy) {
    hoy = hoy || U.hoy();
    var desde = hoy,
      hasta = hoy,
      prevDesde,
      prevHasta,
      serieDesde,
      serieHasta = hoy;
    if (periodo === "semana") {
      desde = U.sumarDias(hoy, -(U.diaSemana(hoy) - 1));
      var largoSem = Math.max(1, diasEntre(desde, hoy) + 1);
      prevHasta = U.sumarDias(desde, -1);
      prevDesde = U.sumarDias(prevHasta, -(largoSem - 1));
      serieDesde = U.sumarDias(hoy, -6);
    } else if (periodo === "mes") {
      desde = hoy.slice(0, 8) + "01";
      var largoMes = Math.max(1, diasEntre(desde, hoy) + 1);
      var finMesAnt = U.sumarDias(desde, -1);
      var iniMesAnt = finMesAnt.slice(0, 8) + "01";
      prevDesde = iniMesAnt;
      prevHasta = U.sumarDias(iniMesAnt, largoMes - 1);
      if (prevHasta > finMesAnt) prevHasta = finMesAnt;
      serieDesde = diasEntre(desde, hoy) > 13 ? U.sumarDias(hoy, -13) : desde;
    } else {
      desde = hoy;
      hasta = hoy;
      prevDesde = U.sumarDias(hoy, -1);
      prevHasta = prevDesde;
      serieDesde = U.sumarDias(hoy, -6);
    }
    return {
      periodo: periodo === "semana" || periodo === "mes" ? periodo : "hoy",
      desde: desde,
      hasta: hasta,
      prevDesde: prevDesde,
      prevHasta: prevHasta,
      serieDesde: serieDesde,
      serieHasta: serieHasta,
    };
  }

  function variacionPct(actual, previo) {
    if (!previo || previo <= 0) return null;
    var pct = Math.round(((actual - previo) * 100) / previo);
    return {
      valor: pct,
      texto: (pct > 0 ? "+" : "") + pct + "%",
      positiva: pct >= 0,
    };
  }

  function resumenFlota(fecha, opts) {
    opts = opts || {};
    var cfg = opts.config || D.config();
    var ventas = (opts.ventas || LP.permisos.ventas()).filter(function (v) {
      return v.tipo === "venta" && v.estado !== "anulada" && v.entrega && v.entrega.fecha === fecha;
    });
    var camsCfg = !LP.pers || LP.pers.modulo("camiones") ? cfg.camiones || [] : [];
    var mapaCam = {};
    var camiones = camsCfg.map(function (c) {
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
      mapaCam[c.id] = item;
      return item;
    });
    var sinCamion = { paradas: 0, cajas: 0, cobrar: 0 };
    var totalParadas = ventas.length,
      entregadas = 0,
      enCamino = 0,
      pendientes = 0,
      noEntregadas = 0,
      cajasTotales = 0,
      cobrarTotal = 0;

    ventas.forEach(function (v) {
      var cajas = D.cajasVenta(v);
      var saldo = Math.max(0, D.saldoVenta(v));
      var est = v.entrega.estado || "pendiente";
      cajasTotales += cajas;
      cobrarTotal += saldo;
      if (est === "entregado") entregadas++;
      else if (est === "en_camino") enCamino++;
      else if (est === "no_entregado") noEntregadas++;
      else pendientes++;

      var cid = v.entrega.camionId || "";
      var dest = cid && mapaCam[cid] ? mapaCam[cid] : null;
      if (dest) {
        dest.paradas++;
        dest.cajas += cajas;
        dest.cobrar += saldo;
        if (est === "entregado") dest.entregadas++;
        else if (est === "en_camino") dest.enCamino++;
        else if (est === "no_entregado") dest.noEntregadas++;
        else dest.pendientes++;
      } else {
        sinCamion.paradas++;
        sinCamion.cajas += cajas;
        sinCamion.cobrar += saldo;
      }
    });

    camiones.forEach(function (c) {
      c.porcentaje = c.capacidad > 0 ? Math.min(100, Math.round((c.cajas * 100) / c.capacidad)) : 0;
      c.pasado = c.capacidad > 0 && c.cajas > c.capacidad;
      c.casi = !c.pasado && c.capacidad > 0 && c.cajas >= c.capacidad * 0.9;
    });

    return {
      fecha: fecha,
      totalParadas: totalParadas,
      entregadas: entregadas,
      enCamino: enCamino,
      pendientes: pendientes + enCamino,
      noEntregadas: noEntregadas,
      cajasTotales: cajasTotales,
      cobrarTotal: cobrarTotal,
      camiones: camiones,
      sinCamion: sinCamion,
    };
  }

  function agendaClientesHoy(hoy, opts) {
    opts = opts || {};
    hoy = hoy || U.hoy();
    var diaNum = U.diaSemana(hoy);
    var clientes = opts.clientes || D.clientes();
    var ventasVisibles = opts.ventas || LP.permisos.ventas();
    var cfg = opts.config || D.config();
    var P = LP.permisos;
    var restringido = !!(P && P.actual && P.actual() && P.alcance && P.alcance() !== "todas");
    var vendedorActual = (P && P.actual && P.actual() && P.actual().nombre) || cfg.vendedorActual || "";
    var cobrosOn = !LP.pers || LP.pers.modulo("cobros");

    var ventasPorCliente = {};
    ventasVisibles.forEach(function (v) {
      if (v.tipo !== "venta" || v.estado === "anulada") return;
      if (U.fechaClave(v.fecha) !== hoy) return;
      if (!ventasPorCliente[v.clienteId]) ventasPorCliente[v.clienteId] = { pedidos: 0, total: 0 };
      ventasPorCliente[v.clienteId].pedidos++;
      ventasPorCliente[v.clienteId].total += v.total || 0;
    });

    var pendientes = [],
      atendidos = [];

    clientes.forEach(function (c) {
      if (!c || c.id === "CL-0000") return;
      if (c.estadoCliente === "Inactivo" || c.estadoCliente === "En Pausa") return;
      var fijos = Array.isArray(c.diasFijos) ? c.diasFijos.map(Number) : [];
      if (fijos.indexOf(diaNum) < 0) return;
      if (restringido && vendedorActual && c.vendedor && c.vendedor !== vendedorActual) return;

      var hoyInfo = ventasPorCliente[c.id] || null;
      var saldo = cobrosOn ? Math.max(0, D.saldoCliente(c.id)) : 0;
      var item = {
        cliente: c,
        saldo: saldo,
        pedidosHoy: hoyInfo ? hoyInfo.pedidos : 0,
        totalHoy: hoyInfo ? hoyInfo.total : 0,
        hora: (c.horaLlamar || "").trim(),
        contacto: c.formaContacto || "Llamada",
        telefono: c.telefono || c.telefono2 || "",
      };
      if (hoyInfo) atendidos.push(item);
      else pendientes.push(item);
    });

    pendientes.sort(function (a, b) {
      if (a.hora && !b.hora) return -1;
      if (!a.hora && b.hora) return 1;
      if (a.hora !== b.hora) return a.hora.localeCompare(b.hora);
      return b.saldo - a.saldo || a.cliente.nombre.localeCompare(b.cliente.nombre);
    });
    atendidos.sort(function (a, b) {
      return b.totalHoy - a.totalHoy || a.cliente.nombre.localeCompare(b.cliente.nombre);
    });

    return {
      hoy: hoy,
      diaSemana: diaNum,
      total: pendientes.length + atendidos.length,
      pendientes: pendientes,
      atendidos: atendidos,
    };
  }

  function serieVentasCobros(serieDesde, serieHasta, hoy, verCobros) {
    var P = LP.permisos;
    var restringido = !!(P && P.actual && P.actual() && P.alcance && P.alcance() !== "todas");
    var ventas = P.ventas();
    var pagos = D.pagos();
    var mapa = {};
    var visibles = {};

    for (var d = serieDesde; d <= serieHasta; d = U.sumarDias(d, 1)) {
      mapa[d] = { fecha: d, ventas: 0, tickets: 0, cajas: 0, cobros: 0, cobrosN: 0 };
    }

    ventas.forEach(function (v) {
      visibles[v.id] = true;
      if (v.tipo !== "venta" || v.estado === "anulada") return;
      var k = U.fechaClave(v.fecha);
      if (!mapa[k]) return;
      mapa[k].ventas += v.total || 0;
      mapa[k].tickets++;
      mapa[k].cajas += D.cajasVenta(v);
    });

    if (verCobros) {
      pagos.forEach(function (pg) {
        if (pg.anulado) return;
        var k = U.fechaClave(pg.fecha);
        if (!mapa[k]) return;
        var monto = pg.monto || 0;
        if (restringido) {
          monto = 0;
          (pg.aplicaciones || []).forEach(function (a) {
            if (visibles[a.ventaId]) monto += a.monto || 0;
          });
        }
        if (monto <= 0) return;
        mapa[k].cobros += monto;
        mapa[k].cobrosN++;
      });
    }

    return Object.keys(mapa)
      .sort()
      .map(function (k) {
        return mapa[k];
      });
  }

  function calcularDashboard(periodo, hoy) {
    hoy = hoy || U.hoy();
    var rg = rangoPeriodo(periodo, hoy);
    var repActual = LP.reportes.calcular({ desde: rg.desde, hasta: rg.hasta, hoy: hoy });
    var repPrevio = LP.reportes.calcular({
      desde: rg.prevDesde,
      hasta: rg.prevHasta,
      hoy: hoy,
      verCartera: false,
      verCostos: false,
    });
    var serie = serieVentasCobros(rg.serieDesde, rg.serieHasta, hoy, repActual.verCobros);
    var manana = U.proximoDiaHabil(hoy);
    var flotaHoy = resumenFlota(hoy);
    var flotaProx = resumenFlota(manana);
    var agenda = agendaClientesHoy(hoy);
    var bajos = !LP.pers || LP.pers.modulo("inventario") ? D.faltantes() : [];

    var deudores = [];
    var vencidas30 = 0;
    if (repActual.cartera) {
      deudores = repActual.cartera.clientes
        .map(function (c) {
          var cli = D.cliente(c.clave);
          if (c.dias > 30) vencidas30++;
          return {
            id: c.clave,
            nombre: c.nombre,
            direccion: cli ? cli.direccion : "",
            zona: cli ? cli.zona : "",
            saldo: c.total,
            dias: c.dias,
            tickets: c.tickets,
            cobrable: !!(LP.permisos.puede("cobro:registrar") && D.ventasCobrables(c.clave).length),
          };
        })
        .sort(function (a, b) {
          return b.dias - a.dias || b.saldo - a.saldo;
        });
    }

    var ultimas = LP.permisos
      .ventas()
      .slice()
      .sort(function (a, b) {
        return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0;
      })
      .slice(0, 6);

    var ventasTotal = repActual.resumen.total;
    var cobrosTotal = repActual.cobros ? repActual.cobros.total : 0;
    var tasaCobro = ventasTotal > 0 && repActual.cobros ? Math.round((cobrosTotal * 100) / ventasTotal) : null;

    return {
      hoy: hoy,
      manana: manana,
      rango: rg,
      actual: repActual,
      previo: repPrevio,
      deltaVentas: variacionPct(ventasTotal, repPrevio.resumen.total),
      deltaCobros: repActual.cobros && repPrevio.cobros ? variacionPct(cobrosTotal, repPrevio.cobros.total) : null,
      tasaCobro: tasaCobro,
      serie: serie,
      flotaHoy: flotaHoy,
      flotaProx: flotaProx,
      agenda: agenda,
      deudores: deudores,
      vencidas30: vencidas30,
      bajos: bajos,
      ultimas: ultimas,
    };
  }

  /* ------------------------------------------------------------------
     Componentes visuales del Dashboard (DOM + SVG puros)
     ------------------------------------------------------------------ */
  function construirAccionesEncabezado(puedeCobrar) {
    var acc = document.getElementById("acciones-encabezado");
    if (!acc) return;
    acc.textContent = "";

    var btnNueva = dom("a", { clase: "btn btn-primario btn-grande", href: "#/pos/nueva" }, [
      icono("mas", 18),
      LP.t("ini.1"),
    ]);
    acc.appendChild(btnNueva);

    if (puedeCobrar && LP.pagosUI && LP.pagosUI.registrar) {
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
          [icono("pagos", 18), LP.t("dash.cobrarRapido")]
        )
      );
    }

    if (LP.permisos.puede("ver:panel")) {
      acc.appendChild(dom("a", { clase: "btn btn-secundario", href: "#/panel", texto: LP.t("ini.2") }));
    }
    if (LP.permisos.puede("ver:reportes")) {
      acc.appendChild(
        dom("a", { clase: "btn btn-secundario", href: "#/reportes", id: "ini-reportes", texto: LP.t("rep.titulo") })
      );
    }
    if (LP.sync && LP.sync.activo && D.estadoSync()) {
      acc.appendChild(
        dom("a", {
          clase: "btn btn-secundario",
          href: "#/pedidos-hoja",
          texto: LP.voc("pedido", { plural: true, mayus: true }) + " " + LP.t("ini.3"),
        })
      );
    }
  }

  function tarjetaKpi(op) {
    var tag = op.href ? "a" : "div";
    var props = {
      clase: "tarjeta dash-kpi" + (op.tono ? " dash-kpi-" + op.tono : ""),
    };
    if (op.href) props.href = op.href;
    if (op.id) props.id = op.id;

    var pie = dom("div", { clase: "dash-kpi-pie" });
    if (op.detalle) pie.appendChild(dom("span", { clase: "dash-kpi-det", texto: op.detalle }));
    if (op.delta) {
      pie.appendChild(
        dom("span", {
          clase: "dash-delta " + (op.delta.positiva ? "pos" : "neg"),
          texto: op.delta.texto,
        })
      );
    }

    return dom(tag, props, [
      dom("div", { clase: "dash-kpi-cab" }, [
        dom("span", { clase: "etq", texto: op.etiqueta }),
        op.icono ? dom("span", { clase: "dash-kpi-ico" }, icono(op.icono, 18)) : null,
      ]),
      dom("div", { clase: "dash-kpi-valor num" + (op.valorClase ? " " + op.valorClase : ""), texto: op.valor }),
      pie,
    ]);
  }

  function bloqueGrafica(data) {
    var serie = data.serie;
    var verCobros = data.actual.verCobros;
    var maxVal = 0;
    serie.forEach(function (d) {
      if (d.ventas > maxVal) maxVal = d.ventas;
      if (verCobros && d.cobros > maxVal) maxVal = d.cobros;
    });

    var tarjeta = dom("section", {
      clase: "tarjeta dash-panel",
      attrs: { "aria-label": LP.t("dash.grafTit") },
    });

    var leyenda = dom("div", { clase: "dash-leyenda" }, [
      dom("span", { clase: "dash-ley-item" }, [
        dom("span", { clase: ["dash-punto", "ventas"], attrs: { "aria-hidden": "true" } }),
        LP.t("dash.grafLeyVentas"),
      ]),
      verCobros
        ? dom("span", { clase: "dash-ley-item" }, [
            dom("span", { clase: ["dash-punto", "cobros"], attrs: { "aria-hidden": "true" } }),
            LP.t("dash.grafLeyCobros"),
          ])
        : null,
    ]);

    tarjeta.appendChild(
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          dom("h3", { texto: LP.t("dash.grafTit") }),
          dom("p", { clase: "sub", texto: LP.t("dash.grafSub", { n: serie.length }) }),
        ]),
        leyenda,
      ])
    );

    if (!maxVal) {
      tarjeta.appendChild(vacioEl(LP.t("dash.grafVacio"), LP.t("dash.grafVacioSub")));
      return tarjeta;
    }

    // Selección inicial: último día con movimiento o el último de la serie
    var idxActivo = serie.length - 1;
    if (estado.diaActivo) {
      var encontrado = serie.findIndex(function (d) {
        return d.fecha === estado.diaActivo;
      });
      if (encontrado >= 0) idxActivo = encontrado;
    } else {
      for (var k = serie.length - 1; k >= 0; k--) {
        if (serie[k].ventas > 0 || serie[k].cobros > 0) {
          idxActivo = k;
          break;
        }
      }
    }

    var lectura = dom("div", {
      clase: "dash-graf-lectura num",
      id: "dash-graf-lectura",
      attrs: { role: "status", "aria-live": "polite" },
    });
    tarjeta.appendChild(lectura);

    var ancho = 640,
      alto = 196,
      padSup = 12,
      padInf = 28,
      padIzq = 6,
      padDer = 6;
    var altoUtil = alto - padSup - padInf;
    var anchoUtil = ancho - padIzq - padDer;
    var paso = anchoUtil / Math.max(1, serie.length);
    var anchoGrupo = Math.min(44, paso * 0.72);
    var anchoBarra = verCobros ? Math.max(5, anchoGrupo * 0.45) : Math.max(8, anchoGrupo * 0.68);
    var gapBarra = verCobros ? Math.max(2, anchoGrupo * 0.1) : 0;

    var chart = svgEl("svg", {
      class: "dash-svg",
      viewBox: "0 0 " + ancho + " " + alto,
      role: "img",
      "aria-label": LP.t("dash.grafAria", { n: serie.length }),
    });

    // Líneas guía horizontales
    [0, 0.33, 0.66, 1].forEach(function (f) {
      var y = (padSup + altoUtil * (1 - f)).toFixed(1);
      chart.appendChild(
        svgEl("line", {
          x1: padIzq,
          y1: y,
          x2: ancho - padDer,
          y2: y,
          class: "dash-grid-line" + (f === 0 ? " base" : ""),
        })
      );
    });

    var grupos = [];
    function seleccionar(idx) {
      idxActivo = idx;
      var d = serie[idx];
      estado.diaActivo = d.fecha;
      lectura.textContent = LP.t("dash.grafDet", {
        fecha: U.nombreDia(U.diaSemana(d.fecha)).slice(0, 3) + " " + U.fechaCorta(d.fecha),
        ventas: U.dinero(d.ventas),
        tickets: U.plural(d.tickets, LP.t("fx.ticket"), LP.t("fx.tickets")),
        cobros: verCobros ? U.dinero(d.cobros) : "—",
      });
      grupos.forEach(function (g, i) {
        g.setAttribute("class", "dash-bar-group" + (i === idx ? " activo" : ""));
      });
    }

    serie.forEach(function (d, i) {
      var xCentro = padIzq + i * paso + paso / 2;
      var hVentas = d.ventas > 0 ? Math.max(4, Math.round((d.ventas * altoUtil) / maxVal)) : 0;
      var hCobros = verCobros && d.cobros > 0 ? Math.max(4, Math.round((d.cobros * altoUtil) / maxVal)) : 0;

      var g = svgEl("g", {
        class: "dash-bar-group" + (i === idxActivo ? " activo" : ""),
        tabindex: "0",
        role: "button",
        "aria-label":
          U.fechaCorta(d.fecha) +
          ": " +
          LP.t("dash.grafLeyVentas") +
          " " +
          U.dinero(d.ventas) +
          (verCobros ? ", " + LP.t("dash.grafLeyCobros") + " " + U.dinero(d.cobros) : ""),
      });

      g.appendChild(
        svgEl("rect", {
          x: (padIzq + i * paso).toFixed(1),
          y: padSup,
          width: paso.toFixed(1),
          height: altoUtil + padInf,
          class: "dash-bar-hit",
        })
      );

      var xVentas = verCobros ? xCentro - anchoBarra - gapBarra / 2 : xCentro - anchoBarra / 2;
      if (hVentas > 0) {
        g.appendChild(
          svgEl("rect", {
            x: xVentas.toFixed(1),
            y: (padSup + altoUtil - hVentas).toFixed(1),
            width: anchoBarra.toFixed(1),
            height: hVentas,
            rx: "3",
            class: ["dash-bar", "ventas"],
          })
        );
      }

      if (verCobros && hCobros > 0) {
        g.appendChild(
          svgEl("rect", {
            x: (xCentro + gapBarra / 2).toFixed(1),
            y: (padSup + altoUtil - hCobros).toFixed(1),
            width: anchoBarra.toFixed(1),
            height: hCobros,
            rx: "3",
            class: ["dash-bar", "cobros"],
          })
        );
      }

      // Etiqueta X legible (si hay <= 10 días mostramos todos; si hay más, alternos + último)
      var mostrarEtq = serie.length <= 10 || i % 2 === 0 || i === serie.length - 1;
      if (mostrarEtq) {
        var diaLbl =
          serie.length <= 7 ? U.nombreDia(U.diaSemana(d.fecha)).slice(0, 3) + " " + d.fecha.slice(8) : d.fecha.slice(5);
        g.appendChild(
          svgEl(
            "text",
            {
              x: xCentro.toFixed(1),
              y: alto - 7,
              "text-anchor": "middle",
              class: "dash-axis-lbl",
            },
            diaLbl
          )
        );
      }

      g.addEventListener("click", function () {
        seleccionar(i);
      });
      g.addEventListener("mouseenter", function () {
        seleccionar(i);
      });
      g.addEventListener("focus", function () {
        seleccionar(i);
      });
      g.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          seleccionar(i);
        }
      });

      grupos.push(g);
      chart.appendChild(g);
    });

    tarjeta.appendChild(dom("div", { clase: "dash-svg-env" }, chart));
    seleccionar(idxActivo);
    return tarjeta;
  }

  function bloqueCarteraYMetodos(data) {
    var car = data.actual.cartera;
    var cob = data.actual.cobros;

    // Si cartera no está visible, mostramos Top Productos del periodo
    if (!car) {
      var top = data.actual.productos.top.slice(0, 5);
      var sec = dom("section", { clase: "tarjeta dash-panel" }, [
        dom("div", { clase: "tarjeta-cab dash-cab" }, [
          dom("div", {}, [
            dom("h3", { texto: LP.t("rep.porProd") }),
            dom("p", {
              clase: "sub",
              texto: U.fechaCorta(data.rango.desde) + " – " + U.fechaCorta(data.rango.hasta),
            }),
          ]),
          LP.permisos.puede("ver:reportes")
            ? dom("a", { clase: "btn btn-chico btn-secundario", href: "#/reportes", texto: LP.t("dash.verTodos") })
            : null,
        ]),
      ]);
      if (!top.length) {
        sec.appendChild(vacioEl(LP.t("rep.sinDatos"), LP.t("rep.sinDatosSub")));
        return sec;
      }
      var maxImp = top[0].importe || 1;
      var lista = dom("div", { clase: "dash-bar-lista" });
      top.forEach(function (pr) {
        var pct = Math.max(4, Math.round((pr.importe * 100) / maxImp));
        lista.appendChild(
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
      sec.appendChild(lista);
      return sec;
    }

    var tarjeta = dom("section", { clase: "tarjeta dash-panel" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          dom("h3", { texto: LP.t("dash.carteraTit") }),
          dom("p", { clase: "sub", texto: LP.t("dash.carteraSub") }),
        ]),
        dom("a", { clase: "btn btn-chico btn-secundario", href: "#/pagos", texto: LP.t("dash.verCartera") }),
      ]),
    ]);

    var tramosMeta = [
      { idx: 0, clave: "dash.tramo0", clase: "t0" },
      { idx: 1, clave: "dash.tramo1", clase: "t1" },
      { idx: 2, clave: "dash.tramo2", clase: "t2" },
      { idx: 3, clave: "dash.tramo3", clase: "t3" },
    ];

    if (car.total > 0) {
      var barra = dom("div", {
        clase: "dash-aging-bar",
        attrs: { role: "img", "aria-label": LP.t("dash.carteraTit") + ": " + U.dinero(car.total) },
      });
      tramosMeta.forEach(function (tm) {
        var val = car.tramos[tm.idx] || 0;
        if (!val) return;
        var pct = (val * 100) / car.total;
        barra.appendChild(
          dom("span", {
            clase: "dash-aging-seg " + tm.clase,
            estilos: { width: Math.max(3, pct).toFixed(1) + "%" },
            attrs: { title: LP.t(tm.clave) + ": " + U.dinero(val) },
          })
        );
      });
      tarjeta.appendChild(barra);
    }

    var rej = dom("div", { clase: "dash-aging-grid" });
    tramosMeta.forEach(function (tm) {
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
    tarjeta.appendChild(rej);

    if (cob) {
      var bloqueMet = dom("div", { clase: "dash-metodos" }, [
        dom("div", { clase: "dash-subtit", texto: LP.t("dash.metodosTit") }),
      ]);
      if (cob.metodos && cob.metodos.length) {
        var filaM = dom("div", { clase: "dash-metodos-lista" });
        cob.metodos.forEach(function (m) {
          filaM.appendChild(
            dom("div", { clase: "dash-metodo-row" }, [
              dom("span", { texto: LP.t.val(m.metodo) + " · " + m.n }),
              dom("span", { clase: "num negrita", texto: U.dinero(m.total) }),
            ])
          );
        });
        bloqueMet.appendChild(filaM);
      } else {
        bloqueMet.appendChild(dom("p", { clase: "sub", texto: LP.t("dash.sinCobros") }));
      }
      tarjeta.appendChild(bloqueMet);
    }

    return tarjeta;
  }

  function bloqueFlota(data, repintar) {
    var flota = estado.flotaDia === "prox" ? data.flotaProx : data.flotaHoy;
    var uni = LP.voc("unidad", { plural: true });

    var seg = dom("div", { clase: "segmentado dash-seg-chico", attrs: { role: "group" } }, [
      dom("button", {
        type: "button",
        clase: estado.flotaDia === "hoy" ? "activo" : "",
        texto: LP.t("dash.flotaHoy") + " (" + data.flotaHoy.totalParadas + ")",
        attrs: { "aria-pressed": estado.flotaDia === "hoy" ? "true" : "false" },
        on: {
          click: function () {
            estado.flotaDia = "hoy";
            repintar();
          },
        },
      }),
      dom("button", {
        type: "button",
        clase: estado.flotaDia === "prox" ? "activo" : "",
        texto: LP.t("dash.flotaProx") + " (" + data.flotaProx.totalParadas + ")",
        attrs: { "aria-pressed": estado.flotaDia === "prox" ? "true" : "false" },
        on: {
          click: function () {
            estado.flotaDia = "prox";
            repintar();
          },
        },
      }),
    ]);

    var sec = dom("section", { clase: "tarjeta dash-panel", id: "dash-flota" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          dom("h3", { texto: LP.t("dash.flotaTit") }),
          dom("p", {
            clase: "sub",
            texto:
              U.nombreDia(U.diaSemana(flota.fecha)) +
              " " +
              U.fechaCorta(flota.fecha) +
              " · " +
              LP.t("dash.paradasListas", { done: flota.entregadas, total: flota.totalParadas }),
          }),
        ]),
        dom("a", {
          clase: "btn btn-chico btn-secundario",
          href: "#/entregas?fecha=" + flota.fecha,
          texto: LP.t("dash.verRutas"),
        }),
      ]),
      dom("div", { clase: "dash-subbarra" }, [
        seg,
        flota.cajasTotales > 0
          ? dom("span", { clase: "sub num", texto: LP.t("dash.cajasRuta", { n: flota.cajasTotales, u: uni }) })
          : null,
      ]),
    ]);

    if (flota.sinCamion.paradas > 0) {
      sec.appendChild(
        dom("div", { clase: ["aviso-caja", "aviso", "dash-alerta-inline"] }, [
          icono("alerta", 18),
          dom("span", { texto: LP.t("dash.sinCamion", { n: flota.sinCamion.paradas }) }),
          dom("a", {
            clase: "btn btn-chico btn-secundario",
            href: "#/entregas?fecha=" + flota.fecha,
            texto: LP.t("dash.asignarRuta"),
          }),
        ])
      );
    }

    if (!flota.totalParadas && !flota.camiones.length) {
      sec.appendChild(vacioEl(LP.t("dash.flotaVacio"), LP.t("dash.flotaVacioSub")));
      return sec;
    }

    if (!flota.camiones.length) {
      sec.appendChild(
        dom("div", { clase: "dash-flota-resumen" }, [
          dom("span", {
            clase: "sub",
            texto:
              U.plural(flota.totalParadas, LP.t("pl.parada"), LP.t("pl.paradas")) +
              " · " +
              LP.t("dash.porCobrarRuta") +
              " " +
              U.dinero(flota.cobrarTotal),
          }),
        ])
      );
      return sec;
    }

    var lista = dom("div", { clase: "dash-flota-lista" });
    flota.camiones.forEach(function (c) {
      var barraClase = "barra-progreso" + (c.pasado ? " pasado" : c.casi ? " casi" : "");
      var metaPartes = [
        LP.t("dash.paradasListas", { done: c.entregadas, total: c.paradas }),
        c.cobrar > 0 ? LP.t("dash.porCobrarRuta") + " " + U.dinero(c.cobrar) : null,
      ].filter(Boolean);

      lista.appendChild(
        dom("a", { clase: "dash-camion", href: "#/entregas?fecha=" + flota.fecha }, [
          dom("div", { clase: "fila-entre" }, [
            dom("span", { clase: ["nombre-fila", "dash-camion-nom"] }, [icono("camion", 16), c.nombre]),
            dom("span", {
              clase: "num sub" + (c.pasado ? " rojo negrita" : ""),
              texto: c.cajas + " / " + c.capacidad + " " + uni,
            }),
          ]),
          dom("div", { clase: barraClase }, dom("div", { estilos: { width: c.porcentaje + "%" } })),
          dom("div", { clase: ["fila-entre", "sub"] }, [
            dom("span", { texto: metaPartes.join(" · ") }),
            c.noEntregadas > 0 ? insigniaEl(LP.t("dash.incidencias", { n: c.noEntregadas }), "peligro") : null,
          ]),
        ])
      );
    });
    sec.appendChild(lista);
    return sec;
  }

  function urlContacto(item) {
    var dig = U.soloDigitos(item.telefono || "");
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

  function bloqueAgendaComercial(data, repintar) {
    var ag = data.agenda;
    var puedeCobrar = LP.permisos.puede("cobro:registrar") && (!LP.pers || LP.pers.modulo("cobros"));
    var puedeVender = LP.permisos.puede("ver:pos");

    var tabs = dom("div", { clase: "segmentado dash-seg-chico", attrs: { role: "group" } }, [
      dom("button", {
        type: "button",
        clase: estado.agendaTab === "pendientes" ? "activo" : "",
        texto: LP.t("dash.agendaPend") + " (" + ag.pendientes.length + ")",
        attrs: { "aria-pressed": estado.agendaTab === "pendientes" ? "true" : "false" },
        on: {
          click: function () {
            estado.agendaTab = "pendientes";
            repintar();
          },
        },
      }),
      dom("button", {
        type: "button",
        clase: estado.agendaTab === "atendidos" ? "activo" : "",
        texto: LP.t("dash.agendaHechos") + " (" + ag.atendidos.length + ")",
        attrs: { "aria-pressed": estado.agendaTab === "atendidos" ? "true" : "false" },
        on: {
          click: function () {
            estado.agendaTab = "atendidos";
            repintar();
          },
        },
      }),
    ]);

    var sec = dom("section", { clase: "tarjeta dash-panel", id: "dash-agenda" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          dom("h3", { texto: LP.t("dash.agendaTit") }),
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
        vacioEl(
          LP.t("dash.agendaVacio"),
          LP.t("dash.agendaVacioSub"),
          dom("a", { clase: "btn btn-secundario", href: "#/clientes", texto: LP.t("dash.verClientes") })
        )
      );
      return sec;
    }

    var filasData = estado.agendaTab === "atendidos" ? ag.atendidos : ag.pendientes;
    if (!filasData.length) {
      sec.appendChild(
        vacioEl(
          estado.agendaTab === "pendientes" ? LP.t("dash.agendaTodoOk") : LP.t("dash.agendaHechos"),
          estado.agendaTab === "pendientes"
            ? LP.t("dash.agendaTodoOkSub")
            : LP.t("dash.agendaSub", { pend: ag.pendientes.length, hechos: 0 })
        )
      );
      return sec;
    }

    var lista = dom("div", { clase: ["lista-filas", "dash-agenda-lista"] });
    filasData.slice(0, 7).forEach(function (it) {
      var c = it.cliente;
      var meta = [
        c.zona || null,
        LP.t.val(it.contacto),
        it.hora || LP.t("dash.sinHorario"),
        it.saldo > 0 ? LP.t("ini.f") + " " + U.dinero(it.saldo) : null,
      ].filter(Boolean);

      var acciones = dom("div", { clase: "dash-row-actions" });
      if (estado.agendaTab === "pendientes") {
        var ct = urlContacto(it);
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
          acciones.appendChild(dom("a", ctProps, icono(ct.ic, 16)));
        }
        if (puedeCobrar && it.saldo > 0 && LP.pagosUI && LP.pagosUI.registrar) {
          acciones.appendChild(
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
        if (puedeVender) {
          acciones.appendChild(
            dom("a", {
              clase: "btn btn-chico btn-primario",
              href: "#/pos/nueva?cliente=" + encodeURIComponent(c.id),
              texto: LP.t("dash.vender"),
            })
          );
        }
      } else {
        acciones.appendChild(
          dom("div", { clase: "derecha" }, [
            dom("div", { clase: "negrita num verde", texto: U.dinero(it.totalHoy) }),
            dom("div", {
              clase: "sub",
              texto: U.plural(it.pedidosHoy, LP.voc("pedido"), LP.voc("pedido", { plural: true })),
            }),
          ])
        );
      }

      lista.appendChild(
        dom("div", { clase: "fila-lista dash-agenda-fila" }, [
          dom("div", { clase: "crece" }, [
            dom("a", {
              clase: "nombre-fila",
              href: "#/clientes/" + encodeURIComponent(c.id),
              texto: LP.t.val(c.nombre),
            }),
            dom("div", { clase: "sub", texto: meta.join(" · ") }),
          ]),
          acciones,
        ])
      );
    });
    sec.appendChild(lista);
    return sec;
  }

  function bloqueDeudores(data) {
    var listaD = data.deudores.slice(0, 6);
    var sec = dom("section", { clase: "tarjeta dash-panel", id: "dash-deudores" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          dom("h3", { texto: LP.t("dash.deudoresTit") }),
          dom("p", {
            clase: "sub",
            texto: data.vencidas30 ? LP.t("dash.vencidas", { n: data.vencidas30 }) : LP.t("dash.alCorriente"),
          }),
        ]),
        dom("a", { clase: "btn btn-chico btn-secundario", href: "#/pagos", texto: LP.t("perm.l") }),
      ]),
    ]);

    if (!listaD.length) {
      sec.appendChild(vacioEl(LP.t("dash.sinDeudores"), LP.t("dash.sinDeudoresSub")));
      return sec;
    }

    var cont = dom("div", { clase: "lista-filas" });
    listaD.forEach(function (x) {
      var meta = [x.zona || x.direccion || null, U.plural(x.tickets, LP.t("fx.ticket"), LP.t("fx.tickets"))].filter(
        Boolean
      );

      var der = dom("div", { clase: "dash-row-actions" }, [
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
          der,
        ])
      );
    });
    sec.appendChild(cont);
    return sec;
  }

  function bloqueUltimasVentas(data) {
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
        vacioEl(
          LP.t("ini.g"),
          LP.t("ini.h"),
          dom("a", { clase: "btn btn-primario", href: "#/pos/nueva", texto: LP.t("ini.1") })
        )
      );
      return sec;
    }

    var cont = dom("div", { clase: "lista-filas" });
    data.ultimas.forEach(function (v) {
      var saldo = D.saldoVenta(v);
      var folio = v.tipo === "cotizacion" ? v.cotizacion || LP.t("imp.3") : "#" + v.ticket;
      var estadoNodo =
        v.estado === "anulada"
          ? insigniaEl(LP.t.val("Anulada"), "neutro")
          : v.tipo === "cotizacion"
            ? insigniaEl(LP.t("imp.3"), "info")
            : saldo > 0
              ? dom("div", { clase: "rojo sub num", texto: LP.t("ini.f") + " " + U.dinero(saldo) })
              : insigniaEl(LP.t.val("Pagado"), "ok");

      cont.appendChild(
        dom("a", { clase: "fila-lista", href: "#/ventas/" + encodeURIComponent(v.id) }, [
          dom("div", { clase: "crece" }, [
            dom("div", { clase: "nombre-fila" }, [
              dom("span", { clase: "num", texto: folio }),
              " · " + LP.t.val(v.cliente.nombre),
              v.ticketProvisional ? " " : null,
              v.ticketProvisional ? insigniaEl(LP.t("app.s"), "aviso") : null,
            ]),
            dom("div", { clase: "sub", texto: U.fechaHora(v.fecha) }),
          ]),
          dom("div", { clase: "derecha" }, [
            dom("div", { clase: "negrita num", texto: U.dinero(v.total) }),
            estadoNodo,
          ]),
        ])
      );
    });
    sec.appendChild(cont);
    return sec;
  }

  function bloqueStockBajo(data) {
    var bajos = data.bajos;
    if (!bajos.length) return null;
    var sec = dom("section", { clase: "tarjeta dash-panel mt", id: "dash-stock" }, [
      dom("div", { clase: "tarjeta-cab dash-cab" }, [
        dom("div", {}, [
          dom("h3", { texto: LP.t("dash.stockTit") }),
          dom("p", {
            clase: "sub",
            texto: bajos.length + " " + LP.voc("producto", { plural: true }) + " " + LP.t("ini.b"),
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
    bajos.slice(0, 6).forEach(function (x) {
      var ex = x.variante.existencias || 0;
      var estBadge =
        ex <= 0 ? insigniaEl(LP.t("com.7"), "peligro") : insigniaEl(ex + " / " + x.variante.minimo, "aviso");
      cont.appendChild(
        dom("a", { clase: "fila-lista", href: "#/inventario/faltantes" }, [
          dom("div", { clase: "crece" }, [
            dom("div", { clase: "nombre-fila", texto: x.producto.nombre }),
            dom("div", { clase: "sub", texto: LP.comun.etiquetaVariante(x.variante) }),
          ]),
          dom("div", { clase: "derecha" }, [
            estBadge,
            dom("div", { clase: "sub num", texto: LP.t("ini.p") + " " + x.variante.minimo }),
          ]),
        ])
      );
    });
    sec.appendChild(cont);
    return sec;
  }

  /* ------------------------------------------------------------------
     Render principal de #/inicio
     ------------------------------------------------------------------ */
  function renderPantalla(el) {
    var cfg = D.config(),
      hoy = U.hoy();
    var P = LP.permisos;
    var cobrosOn = !LP.pers || LP.pers.modulo("cobros");
    var entregasOn = !LP.pers || LP.pers.modulo("entregas");
    var invOn = !LP.pers || LP.pers.modulo("inventario");
    var puedeCobrar = !!(cobrosOn && P.puede("cobro:registrar"));

    ui.encabezado(
      LP.t("app.1"),
      U.nombreDia(U.diaSemana(hoy)) +
        " " +
        U.fechaCorta(hoy) +
        " · " +
        LP.voc("vendedor", { mayus: true }) +
        ": " +
        (cfg.vendedorActual || "—"),
      ""
    );
    construirAccionesEncabezado(puedeCobrar);

    function pintar() {
      el.textContent = "";
      var data = calcularDashboard(estado.periodo, hoy);
      var uniPlural = LP.voc("unidad", { plural: true });
      var uniMayus = LP.voc("unidad", { plural: true, mayus: true });

      // Aviso de respaldo (solo dispositivos locales sin sincronización en la nube)
      var ultimo = D.meta("ultimoRespaldo");
      var hayDatos = P.ventas().length || D.pagos().length;
      var enServidor = !!((LP.sync && LP.sync.activo) || (LP.syncEntidad && LP.syncEntidad.activo()));
      if (hayDatos && !enServidor && (!ultimo || U.diasDesde(ultimo) >= 7)) {
        el.appendChild(
          dom("div", { clase: ["aviso-caja", "aviso", "mb"] }, [
            icono("alerta", 18),
            dom("span", {
              estilos: { flex: "1" },
              texto:
                (ultimo ? LP.t("ini.4") + " " + U.diasDesde(ultimo) + " " + LP.t("ini.5") : LP.t("ini.6")) +
                " " +
                LP.t("ini.7"),
            }),
            dom("a", { clase: "btn btn-chico btn-secundario", href: "#/config/respaldo", texto: LP.t("ini.8") }),
          ])
        );
      }

      // Bloque de datos de prueba / bienvenida de empresa vacía (si aplica)
      var htmlPrueba = LP.comun && LP.comun.bloquePrueba ? LP.comun.bloquePrueba() : "";
      if (htmlPrueba) {
        var cajaPrueba = dom("div", { clase: "dash-prueba" });
        cajaPrueba.innerHTML = htmlPrueba;
        el.appendChild(cajaPrueba);
        LP.comun.enlazarPrueba(cajaPrueba);
      }

      // Nivel 1: Barra de periodo y alcance
      var alcanceTxt = data.actual.restringido
        ? LP.t(data.actual.alcance === "propias_dia" ? "dash.alcanceDia" : "dash.alcancePropias")
        : LP.t("dash.alcanceTodas");

      var segPeriodo = dom(
        "div",
        { clase: "segmentado dash-periodo", attrs: { role: "group", "aria-label": LP.t("dash.periodo") } },
        [
          ["hoy", "dash.hoy"],
          ["semana", "dash.semana"],
          ["mes", "dash.mes"],
        ].map(function (p) {
          var on = estado.periodo === p[0];
          return dom("button", {
            type: "button",
            clase: on ? "activo" : "",
            texto: LP.t(p[1]),
            dataset: { periodo: p[0] },
            attrs: { "aria-pressed": on ? "true" : "false" },
            on: {
              click: function () {
                if (estado.periodo === p[0]) return;
                estado.periodo = p[0];
                estado.diaActivo = null;
                pintar();
              },
            },
          });
        })
      );

      el.appendChild(
        dom("div", { clase: "dash-pulso" }, [
          segPeriodo,
          dom("div", {
            clase: "dash-alcance sub",
            texto:
              U.fechaCorta(data.rango.desde) +
              (data.rango.desde !== data.rango.hasta ? " – " + U.fechaCorta(data.rango.hasta) : "") +
              " · " +
              alcanceTxt,
          }),
        ])
      );

      // 4 KPIs simétricos adaptados a permisos y módulos
      var kpis = dom("div", { clase: "rejilla r4 dash-kpis", id: "dash-kpis" });
      kpis.appendChild(
        tarjetaKpi({
          id: "kpi-ventas",
          etiqueta: LP.t("dash.kpiVentas"),
          valor: U.dinero(data.actual.resumen.total),
          detalle:
            U.plural(data.actual.resumen.tickets, LP.t("fx.ticket"), LP.t("fx.tickets")) +
            " · " +
            data.actual.resumen.cajas +
            " " +
            uniPlural,
          delta: data.deltaVentas || { texto: LP.t("dash.sinPrev"), positiva: true },
          href: "#/ventas?desde=" + data.rango.desde + "&hasta=" + data.rango.hasta,
          icono: "grafica",
          tono: "acento",
        })
      );

      if (data.actual.verCobros && data.actual.cobros) {
        kpis.appendChild(
          tarjetaKpi({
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
          tarjetaKpi({
            id: "kpi-cajas",
            etiqueta: LP.t("dash.kpiCajas", { u: uniMayus }),
            valor: String(data.actual.resumen.cajas),
            detalle:
              LP.pers && LP.pers.modulo("pedidoMinimo")
                ? LP.voc("pedido", { mayus: true }) +
                  " " +
                  LP.t("ini.9") +
                  " " +
                  cfg.pedidoMinimoCajas +
                  " " +
                  uniPlural
                : U.plural(data.actual.resumen.tickets, LP.t("fx.ticket"), LP.t("fx.tickets")),
            icono: "inventario",
          })
        );
      }

      if (data.actual.verCartera && data.actual.cartera) {
        kpis.appendChild(
          tarjetaKpi({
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
          tarjetaKpi({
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

      if (entregasOn && P.puede("ver:entregas")) {
        kpis.appendChild(
          tarjetaKpi({
            id: "kpi-despacho",
            etiqueta: LP.t("dash.kpiDespacho"),
            valor: data.flotaHoy.totalParadas ? data.flotaHoy.entregadas + " / " + data.flotaHoy.totalParadas : "0",
            detalle: data.flotaHoy.totalParadas
              ? LP.t("dash.cajasRuta", { n: data.flotaHoy.cajasTotales, u: uniPlural })
              : LP.t("dash.sinEntregasHoy"),
            href: "#/entregas?fecha=" + hoy,
            icono: "camion",
            tono: "info",
          })
        );
      } else if (invOn && P.puede("ver:inventario")) {
        kpis.appendChild(
          tarjetaKpi({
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

      // Nivel 2: Analítica Visual (60% Gráfica Ventas vs. Cobros + 40% Cartera / Top Productos)
      el.appendChild(
        dom("div", { clase: "dash-grid-analitica mt" }, [bloqueGrafica(data), bloqueCarteraYMetodos(data)])
      );

      // Nivel 3: Operación en Vivo (Flota y Despacho + Agenda Comercial de Hoy)
      var opsHijos = [];
      if (entregasOn && P.puede("ver:entregas")) opsHijos.push(bloqueFlota(data, pintar));
      if (P.puede("ver:clientes")) opsHijos.push(bloqueAgendaComercial(data, pintar));
      if (opsHijos.length) {
        el.appendChild(
          dom("div", { clase: "rejilla " + (opsHijos.length === 2 ? "r2" : "r1") + " mt dash-grid-ops" }, opsHijos)
        );
      }

      // Nivel 4: Cuentas Prioritarias + Últimas Ventas + Alertas de Stock
      var listasHijos = [];
      if (data.actual.verCartera && data.actual.cartera) listasHijos.push(bloqueDeudores(data));
      listasHijos.push(bloqueUltimasVentas(data));
      el.appendChild(
        dom(
          "div",
          { clase: "rejilla " + (listasHijos.length === 2 ? "r2" : "r1") + " mt dash-grid-listas" },
          listasHijos
        )
      );

      if (invOn && P.puede("ver:inventario")) {
        var st = bloqueStockBajo(data);
        if (st) el.appendChild(st);
      }
    }

    pintar();
  }

  LP.inicio = {
    rangoPeriodo: rangoPeriodo,
    variacionPct: variacionPct,
    resumenFlota: resumenFlota,
    agendaClientesHoy: agendaClientesHoy,
    calcularDashboard: calcularDashboard,
  };

  LP.pantallas.inicio = {
    render: renderPantalla,
  };
})();
