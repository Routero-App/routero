/* =====================================================================
   30-reportes.js — Reportes del dueño (LP.reportes y la pantalla #/reportes)
   Se calculan EN ESTE DISPOSITIVO con los datos que la persona ya tiene (sincronizados o locales); no hay
   consulta nueva al servidor. Una sola pasada por las ventas y otra por los cobros.
   Vistas: ventas (por día, por vendedor, por producto y por cliente) · cartera por antigüedad (0–7, 8–30, 31–60, >60 días) ·
   ventas bajo precio de lista · cobros por forma de pago. Cada tabla se exporta a CSV con LP.util.escribirCSV.
   Permisos (js/06-permisos.js):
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
  var DIAS_GRAFICA = 62; // con más días la gráfica y la tabla por día solo muestran los días con ventas

  /* ------------------------------------------------------------------ Periodo */
  function primeroDeMes(clave) {
    return clave.slice(0, 8) + "01";
  }
  function claveValida(c) {
    return /^\d{4}-\d{2}-\d{2}$/.test(c || "") && U.fechaClave(U.deClave(c)) === c;
  }
  /** tipo: hoy | semana | mes | mesPasado | rango → { desde, hasta } ("YYYY-MM-DD", inclusive) o null si el rango no es válido. La semana empieza el lunes. */
  function rango(tipo, hoy, desde, hasta) {
    hoy = hoy || U.hoy();
    if (tipo === "semana") return { desde: U.sumarDias(hoy, -(U.diaSemana(hoy) - 1)), hasta: hoy };
    if (tipo === "mes") return { desde: primeroDeMes(hoy), hasta: hoy };
    if (tipo === "mesPasado") {
      var fin = U.sumarDias(primeroDeMes(hoy), -1);
      return { desde: primeroDeMes(fin), hasta: fin };
    }
    if (tipo === "rango") {
      if (!claveValida(desde) || !claveValida(hasta)) return null;
      return desde <= hasta ? { desde: desde, hasta: hasta } : { desde: hasta, hasta: desde };
    }
    return { desde: hoy, hasta: hoy };
  }
  /** Días entre dos claves "YYYY-MM-DD" (b - a), a mediodía local para no tropezar con el horario de verano. */
  function diasEntre(a, b) {
    return Math.round((U.deClave(b) - U.deClave(a)) / 86400000);
  }
  /** Tramo de antigüedad: 0 = 0–7 días, 1 = 8–30, 2 = 31–60, 3 = más de 60. */
  function tramo(dias) {
    return dias <= 7 ? 0 : dias <= 30 ? 1 : dias <= 60 ? 2 : 3;
  }

  /* ------------------------------------------------------------------ Cálculo */
  function sumar(mapa, clave, nombre) {
    var x = mapa[clave];
    if (!x) x = mapa[clave] = { clave: clave, nombre: nombre, total: 0, tickets: 0, cajas: 0 };
    return x;
  }
  function porTotal(a, b) {
    return b.total - a.total || (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0);
  }

  /**
   * Calcula todas las vistas de una vez.
   * o = { desde, hasta, hoy?, ahora?, ventas?, pagos?, verCostos?, verCartera?, verCobros? }  (lo que falte sale de LP.datos / LP.permisos)
   */
  function calcular(o) {
    o = o || {};
    var D = LP.datos,
      P = LP.permisos;
    var ventas = o.ventas || D.ventas(),
      pagos = o.pagos || D.pagos();
    var hoy = o.hoy || U.hoy(),
      ahora = o.ahora || new Date().toISOString();
    var desde = o.desde || hoy,
      hasta = o.hasta || hoy;
    var p = permisos();
    var verCostos = o.verCostos !== undefined ? o.verCostos : p.costos;
    var verCartera = o.verCartera !== undefined ? o.verCartera : p.cartera;
    var verCobros = o.verCobros !== undefined ? o.verCobros : p.cobros;
    var restringido = !!(P.actual() && P.alcance() !== "todas");

    var costoCache = {},
      listaCache = {};
    function costoDe(vid) {
      if (!(vid in costoCache)) {
        var x = D.variante(vid);
        costoCache[vid] = x && typeof x.variante.costo === "number" ? x.variante.costo : null;
      }
      return costoCache[vid];
    }
    function listaCatalogo(vid) {
      if (!(vid in listaCache)) {
        var x = D.variante(vid);
        listaCache[vid] =
          x && !x.variante.sinPrecio && typeof x.variante.precio === "number" ? x.variante.precio : null;
      }
      return listaCache[vid];
    }
    var diasCache = {};

    var res = { total: 0, tickets: 0, cajas: 0, importeLineas: 0, costo: 0, importeConCosto: 0, sinCosto: 0 };
    var dias = {},
      vend = {},
      prod = {},
      cli = {},
      bajo = [],
      bajoTotal = 0,
      bajoEstimadas = 0;
    var cartera = verCartera ? { tramos: [0, 0, 0, 0], total: 0, tickets: 0, clientes: {} } : null;
    var visibles = {};

    for (var i = 0; i < ventas.length; i++) {
      var v = ventas[i];
      if (restringido && !P.veVenta(v, ahora)) continue;
      visibles[v.id] = true;
      if (v.tipo !== "venta" || v.estado === "anulada") continue;
      var dia = U.fechaClave(v.fecha);
      var cn = (v.cliente && LP.t.val(v.cliente.nombre)) || v.clienteId || "—";
      if (cartera) {
        var saldo = D.saldoVenta(v);
        if (saldo > 0) {
          var dd = diasCache[dia];
          if (dd === undefined) dd = diasCache[dia] = Math.max(0, diasEntre(dia, hoy));
          var t = tramo(dd),
            cc = cartera.clientes[v.clienteId];
          if (!cc)
            cc = cartera.clientes[v.clienteId] = {
              clave: v.clienteId,
              nombre: cn,
              tramos: [0, 0, 0, 0],
              total: 0,
              tickets: 0,
              dias: 0,
            };
          cc.tramos[t] += saldo;
          cc.total += saldo;
          cc.tickets++;
          if (dd > cc.dias) cc.dias = dd;
          cartera.tramos[t] += saldo;
          cartera.total += saldo;
          cartera.tickets++;
        }
      }
      if (dia < desde || dia > hasta) continue;
      var cajas = 0,
        lineas = v.lineas || [];
      for (var j = 0; j < lineas.length; j++) {
        var l = lineas[j],
          n = Math.round(l.cajas || 0),
          precio = Math.round(l.precio || 0),
          importe = n * precio;
        cajas += n;
        var kp = l.varianteId || l.descripcion || "?";
        var pr = prod[kp];
        if (!pr)
          pr = prod[kp] = { clave: kp, nombre: l.descripcion || kp, cajas: 0, importe: 0, costo: 0, sinCosto: false };
        pr.cajas += n;
        pr.importe += importe;
        res.importeLineas += importe;
        if (verCostos) {
          var c = costoDe(l.varianteId);
          if (c === null) {
            pr.sinCosto = true;
            res.sinCosto++;
          } else {
            pr.costo += c * n;
            res.costo += c * n;
            res.importeConCosto += importe;
          }
        }
        var lista = typeof l.precioLista === "number" ? l.precioLista : null,
          estimada = false;
        if (lista === null) {
          lista = listaCatalogo(l.varianteId);
          estimada = lista !== null;
        }
        if (lista !== null && precio < lista && n > 0) {
          var dif = (lista - precio) * n;
          bajo.push({
            fecha: v.fecha,
            dia: dia,
            ticket: v.ticket,
            ventaId: v.id,
            vendedor: v.vendedor || "",
            cliente: cn,
            producto: l.descripcion || kp,
            cajas: n,
            lista: lista,
            precio: precio,
            diferencia: dif,
            estimada: estimada,
            origen:
              l.origenPrecio === "sin_lista"
                ? "sin_lista"
                : l.origenPrecio === "especial" || (l.especial && l.origenPrecio !== "manual")
                  ? "especial"
                  : "manual",
          });
          bajoTotal += dif;
          if (estimada) bajoEstimadas++;
        }
      }
      var total = v.total || 0;
      res.total += total;
      res.tickets++;
      res.cajas += cajas;
      var x = sumar(dias, dia, dia);
      x.total += total;
      x.tickets++;
      x.cajas += cajas;
      x = sumar(vend, v.vendedor || "", v.vendedor || "—");
      x.total += total;
      x.tickets++;
      x.cajas += cajas;
      x = sumar(cli, v.clienteId || cn, cn);
      x.total += total;
      x.tickets++;
      x.cajas += cajas;
    }

    // Cobros por forma de pago (una pasada por los pagos)
    var cobros = null;
    if (verCobros) {
      var met = {};
      cobros = { metodos: [], total: 0, n: 0 };
      for (var k = 0; k < pagos.length; k++) {
        var pg = pagos[k];
        if (pg.anulado) continue;
        var dp = U.fechaClave(pg.fecha);
        if (dp < desde || dp > hasta) continue;
        var monto = pg.monto || 0;
        if (restringido) {
          monto = 0;
          (pg.aplicaciones || []).forEach(function (a) {
            if (visibles[a.ventaId]) monto += a.monto || 0;
          });
        }
        if (monto <= 0) continue;
        var m = met[pg.metodo || "Efectivo"];
        if (!m) m = met[pg.metodo || "Efectivo"] = { metodo: pg.metodo || "Efectivo", n: 0, total: 0 };
        m.n++;
        m.total += monto;
        cobros.total += monto;
        cobros.n++;
      }
      cobros.metodos = Object.keys(met)
        .map(function (q) {
          return met[q];
        })
        .sort(function (a, b) {
          return b.total - a.total;
        });
    }

    // Días: con rangos cortos, también los días sin ventas (la gráfica se lee mejor)
    var listaDias;
    if (diasEntre(desde, hasta) < DIAS_GRAFICA) {
      listaDias = [];
      for (var d = desde; d <= hasta; d = U.sumarDias(d, 1))
        listaDias.push(dias[d] || { clave: d, nombre: d, total: 0, tickets: 0, cajas: 0 });
    } else
      listaDias = Object.keys(dias)
        .sort()
        .map(function (q) {
          return dias[q];
        });

    var productos = Object.keys(prod)
      .map(function (q) {
        return prod[q];
      })
      .sort(function (a, b) {
        return b.importe - a.importe || b.cajas - a.cajas;
      });
    var resto = null;
    if (productos.length > TOP) {
      resto = { n: productos.length - TOP, cajas: 0, importe: 0, costo: 0, sinCosto: false };
      productos.slice(TOP).forEach(function (q) {
        resto.cajas += q.cajas;
        resto.importe += q.importe;
        resto.costo += q.costo;
        resto.sinCosto = resto.sinCosto || q.sinCosto;
      });
    }
    if (cartera)
      cartera.clientes = Object.keys(cartera.clientes)
        .map(function (q) {
          return cartera.clientes[q];
        })
        .sort(porTotal);
    bajo.sort(function (a, b) {
      return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0;
    });

    return {
      desde: desde,
      hasta: hasta,
      hoy: hoy,
      restringido: restringido,
      alcance: restringido ? P.alcance() : "todas",
      verCostos: !!verCostos,
      verCartera: !!verCartera,
      verCobros: !!verCobros,
      resumen: {
        total: res.total,
        tickets: res.tickets,
        cajas: res.cajas,
        promedio: res.tickets ? Math.round(res.total / res.tickets) : 0,
        importeLineas: res.importeLineas,
        costo: verCostos ? res.costo : null,
        margen: verCostos ? res.importeConCosto - res.costo : null,
        sinCosto: verCostos ? res.sinCosto : null,
      },
      dias: listaDias,
      vendedores: Object.keys(vend)
        .map(function (q) {
          return vend[q];
        })
        .sort(porTotal),
      productos: { top: productos.slice(0, TOP), resto: resto, todos: productos },
      clientes: Object.keys(cli)
        .map(function (q) {
          return cli[q];
        })
        .sort(porTotal),
      cartera: cartera,
      bajo: { filas: bajo, total: bajoTotal, estimadas: bajoEstimadas },
      cobros: cobros,
    };
  }

  /** Lo que esta persona puede ver en los reportes. */
  function permisos() {
    var P = LP.permisos,
      cobrosOn = !LP.pers || LP.pers.modulo("cobros");
    return {
      entrar: P.puede("ver:reportes"),
      costos: P.puede("costos:ver"),
      cartera: cobrosOn && P.puede("ver:pagos"),
      cobros: cobrosOn && (P.puede("ver:pagos") || P.puede("cobro:registrar")),
    };
  }

  /* ------------------------------------------------------------------ Filas para CSV (y para las tablas) */
  function cajasTitulo() {
    return LP.voc("unidad", { plural: true, mayus: true });
  }
  function m(c) {
    return U.centavosATexto(c);
  }
  function margenPct(importe, costo) {
    return importe ? Math.round(((importe - costo) * 1000) / importe) / 10 : 0;
  }
  var CSV = {
    dias: function (r) {
      return [[LP.t("rep.dia"), LP.t("rep.tickets"), cajasTitulo(), LP.t("rep.total")]].concat(
        r.dias.map(function (x) {
          return [x.clave, x.tickets, x.cajas, m(x.total)];
        })
      );
    },
    vendedores: function (r) {
      return [[LP.voc("vendedor", { mayus: true }), LP.t("rep.tickets"), cajasTitulo(), LP.t("rep.total")]].concat(
        r.vendedores.map(function (x) {
          return [x.nombre, x.tickets, x.cajas, m(x.total)];
        })
      );
    },
    productos: function (r) {
      var cab = [LP.t("rep.producto"), cajasTitulo(), LP.t("rep.importe")];
      if (r.verCostos) cab.push(LP.t("rep.costo"), LP.t("rep.margen"), LP.t("rep.margenPct"));
      return [cab].concat(
        r.productos.todos.map(function (x) {
          var f = [x.nombre, x.cajas, m(x.importe)];
          if (r.verCostos)
            f.push(
              x.sinCosto ? "" : m(x.costo),
              x.sinCosto ? "" : m(x.importe - x.costo),
              x.sinCosto ? "" : margenPct(x.importe, x.costo)
            );
          return f;
        })
      );
    },
    clientes: function (r) {
      return [[LP.voc("cliente", { mayus: true }), LP.t("rep.tickets"), cajasTitulo(), LP.t("rep.total")]].concat(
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
          cajasTitulo(),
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
  function filasCSV(tipo, r) {
    return CSV[tipo] ? CSV[tipo](r) : [];
  }
  function nombreCSV(tipo, r) {
    var marca = LP.marca && LP.datos ? U.slug(LP.marca.nombreCorto(LP.datos.config())) : "routero";
    return (
      (marca || "routero") + "-" + U.slug(LP.t("rep.archivo")) + "-" + tipo + "-" + r.desde + "_" + r.hasta + ".csv"
    );
  }

  return {
    rango: rango,
    tramo: tramo,
    diasEntre: diasEntre,
    calcular: calcular,
    permisos: permisos,
    filasCSV: filasCSV,
    nombreCSV: nombreCSV,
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
  var vacioVista = null; // empty-state card the current view asks for (set by the vista* builders, drawn by pintar)
  var estado = { periodo: "hoy", desde: "", hasta: "", vista: "ventas" };
  var ultimo = null; // último cálculo (para exportar lo que se ve)

  function dinero(c) {
    return esc(U.dinero(c));
  }
  function num(n) {
    return esc(Number(n || 0).toLocaleString(LP.i18n.locale()));
  }
  function cajasT() {
    return esc(LP.voc("unidad", { plural: true, mayus: true }));
  }
  function region(id, etiqueta, tabla) {
    return (
      '<div class="tabla-env rep-tabla" tabindex="0" role="region" aria-labelledby="' +
      id +
      '">' +
      tabla.replace("<caption>", '<caption id="' + id + '">') +
      "</div>"
    );
  }
  function botonCSV(tipo) {
    return (
      '<button type="button" class="btn" data-csv="' +
      tipo +
      '">' +
      ui.IC.descargar +
      LP.t("rep.exportar") +
      "</button>"
    );
  }
  function bloque(tipo, titulo, cuerpo, extra) {
    return (
      '<section class="tarjeta mt rep-bloque" data-bloque="' +
      tipo +
      '"><div class="fila-entre mb"><h2 class="rep-h2">' +
      esc(titulo) +
      "</h2>" +
      botonCSV(tipo) +
      "</div>" +
      (extra || "") +
      cuerpo +
      "</section>"
    );
  }
  function th(t, num) {
    return '<th scope="col"' + (num ? ' class="num"' : "") + ">" + t + "</th>";
  }
  function tabla(id, caption, cabeceras, filas, pie) {
    return region(
      id,
      caption,
      '<table class="tabla"><caption>' +
        esc(caption) +
        "</caption><thead><tr>" +
        cabeceras.join("") +
        "</tr></thead><tbody>" +
        filas.join("") +
        "</tbody>" +
        (pie ? "<tfoot>" + pie + "</tfoot>" : "") +
        "</table>"
    );
  }
  function filaTotales(nombre, x) {
    return (
      '<tr><th scope="row">' +
      esc(nombre) +
      '</th><td class="num">' +
      num(x.tickets) +
      '</td><td class="num">' +
      num(x.cajas) +
      '</td><td class="num">' +
      dinero(x.total) +
      "</td></tr>"
    );
  }
  function tarjeta(etq, valor, det) {
    return (
      '<div class="tarjeta indicador rep-indicador"><span class="etq">' +
      esc(etq) +
      '</span><span class="valor">' +
      valor +
      "</span>" +
      (det ? '<span class="det">' + esc(det) + "</span>" : "") +
      "</div>"
    );
  }

  /* Gráfica de barras propia (SVG, sin librerías): una barra por día. */
  function grafica(dias) {
    if (dias.length < 2) return "";
    var max = 0;
    dias.forEach(function (d) {
      if (d.total > max) max = d.total;
    });
    if (!max) return "";
    var ancho = 640,
      alto = 140,
      paso = ancho / dias.length,
      barra = Math.max(2, paso * 0.7);
    var rects = dias
      .map(function (d, i) {
        var h = d.total ? Math.max(2, Math.round((d.total * (alto - 4)) / max)) : 0;
        return (
          '<rect x="' +
          (i * paso + (paso - barra) / 2).toFixed(1) +
          '" y="' +
          (alto - h) +
          '" width="' +
          barra.toFixed(1) +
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
      ancho +
      " " +
      alto +
      '" preserveAspectRatio="none" role="img" aria-label="' +
      esc(LP.t("rep.grafica", { n: dias.length, max: U.dinero(max) })) +
      '">' +
      rects +
      "</svg>"
    );
  }

  function vistaVentas(r) {
    var s = r.resumen,
      h =
        '<div class="rejilla r4 mt rep-cifras">' +
        tarjeta(LP.t("rep.total"), dinero(s.total)) +
        tarjeta(LP.t("rep.tickets"), num(s.tickets)) +
        tarjeta(LP.voc("unidad", { plural: true, mayus: true }), num(s.cajas)) +
        tarjeta(LP.t("rep.promedio"), dinero(s.promedio));
    if (r.verCostos)
      h +=
        '<div class="tarjeta indicador rep-indicador"><span class="etq">' +
        esc(LP.t("rep.margen")) +
        '</span><span class="valor" data-margen>' +
        dinero(s.margen) +
        '</span><span class="det">' +
        esc(LP.t("rep.costo") + ": " + U.dinero(s.costo)) +
        "</span></div>";
    h += "</div>";
    if (!s.tickets) {
      vacioVista = { icono: "grafica", titulo: LP.t("rep.sinDatos"), texto: LP.t("rep.sinDatosSub") };
      return h;
    }
    // por día
    h += bloque(
      "dias",
      LP.t("rep.porDia"),
      grafica(r.dias) +
        tabla(
          "rep-c-dias",
          LP.t("rep.porDia"),
          [th(LP.t("rep.dia")), th(LP.t("rep.tickets"), 1), th(cajasT(), 1), th(LP.t("rep.total"), 1)],
          r.dias.map(function (d) {
            return filaTotales(U.fechaLarga(d.clave), d);
          }),
          filaTotales(LP.t("rep.total"), s)
        )
    );
    // por vendedor
    var tv = LP.t("rep.porX", { x: LP.voc("vendedor") });
    h += bloque(
      "vendedores",
      tv,
      tabla(
        "rep-c-vend",
        tv,
        [
          th(esc(LP.voc("vendedor", { mayus: true }))),
          th(LP.t("rep.tickets"), 1),
          th(cajasT(), 1),
          th(LP.t("rep.total"), 1),
        ],
        r.vendedores.map(function (x) {
          return filaTotales(x.nombre, x);
        })
      )
    );
    // por producto
    var cabP = [th(LP.t("rep.producto")), th(cajasT(), 1), th(LP.t("rep.importe"), 1)];
    if (r.verCostos) cabP.push(th(LP.t("rep.costo"), 1), th(LP.t("rep.margen"), 1), th(LP.t("rep.margenPct"), 1));
    function filaP(nombre, x) {
      var f =
        '<tr><th scope="row">' +
        esc(nombre) +
        '</th><td class="num">' +
        num(x.cajas) +
        '</td><td class="num">' +
        dinero(x.importe) +
        "</td>";
      if (r.verCostos)
        f +=
          x.sinCosto && !x.costo
            ? '<td class="num">—</td><td class="num">—</td><td class="num">—</td>'
            : '<td class="num">' +
              dinero(x.costo) +
              (x.sinCosto ? " *" : "") +
              '</td><td class="num">' +
              dinero(x.importe - x.costo) +
              '</td><td class="num">' +
              esc(
                (x.importe ? Math.round(((x.importe - x.costo) * 1000) / x.importe) / 10 : 0).toLocaleString(
                  LP.i18n.locale()
                )
              ) +
              " %</td>";
      return f + "</tr>";
    }
    var filasP = r.productos.top.map(function (x) {
      return filaP(x.nombre, x);
    });
    if (r.productos.resto) filasP.push(filaP(LP.t("rep.resto", { n: r.productos.resto.n }), r.productos.resto));
    var notaP =
      '<p class="sub mb">' +
      esc(LP.t("rep.notaProd", { n: R.TOP })) +
      (r.verCostos ? " " + esc(LP.t("rep.notaCosto")) : "") +
      "</p>";
    h += bloque("productos", LP.t("rep.porProd"), tabla("rep-c-prod", LP.t("rep.porProd"), cabP, filasP), notaP);
    // por cliente
    var tc = LP.t("rep.porX", { x: LP.voc("cliente") });
    h += bloque(
      "clientes",
      tc,
      tabla(
        "rep-c-cli",
        tc,
        [
          th(esc(LP.voc("cliente", { mayus: true }))),
          th(LP.t("rep.tickets"), 1),
          th(cajasT(), 1),
          th(LP.t("rep.total"), 1),
        ],
        r.clientes.map(function (x) {
          return filaTotales(x.nombre, x);
        })
      )
    );
    return h;
  }

  function vistaCartera(r) {
    var c = r.cartera,
      T = ["rep.t0", "rep.t1", "rep.t2", "rep.t3"];
    var h =
      '<div class="rejilla r4 mt rep-cifras">' +
      T.map(function (k, i) {
        return tarjeta(LP.t(k), dinero(c.tramos[i]));
      }).join("") +
      "</div>";
    if (!c.clientes.length) {
      vacioVista = { icono: "grafica", titulo: LP.t("rep.sinCartera"), texto: LP.t("rep.carteraSub") };
      return h;
    }
    var cab = [th(esc(LP.voc("cliente", { mayus: true })))].concat(
      T.map(function (k) {
        return th(LP.t(k), 1);
      }),
      [th(LP.t("rep.saldo"), 1), th(LP.t("rep.diasMax"), 1)]
    );
    var filas = c.clientes.map(function (x) {
      return (
        '<tr><th scope="row">' +
        esc(x.nombre) +
        "</th>" +
        x.tramos
          .map(function (v) {
            return '<td class="num">' + (v ? dinero(v) : "—") + "</td>";
          })
          .join("") +
        '<td class="num"><b>' +
        dinero(x.total) +
        '</b></td><td class="num">' +
        num(x.dias) +
        "</td></tr>"
      );
    });
    var pie =
      '<tr><th scope="row">' +
      esc(LP.t("rep.total")) +
      "</th>" +
      c.tramos
        .map(function (v) {
          return '<td class="num">' + dinero(v) + "</td>";
        })
        .join("") +
      '<td class="num"><b>' +
      dinero(c.total) +
      "</b></td><td></td></tr>";
    return (
      h +
      bloque(
        "cartera",
        LP.t("rep.cartera"),
        tabla("rep-c-cartera", LP.t("rep.cartera"), cab, filas, pie),
        '<p class="sub mb">' + esc(LP.t("rep.carteraSub")) + "</p>"
      )
    );
  }

  function vistaBajo(r) {
    var b = r.bajo;
    var h =
      '<div class="rejilla r4 mt rep-cifras">' +
      tarjeta(LP.t("rep.lineas"), num(b.filas.length)) +
      tarjeta(LP.t("rep.dif"), dinero(b.total)) +
      "</div>";
    if (!b.filas.length) {
      vacioVista = { icono: "grafica", titulo: LP.t("rep.sinBajo"), texto: LP.t("rep.bajoSub") };
      return h;
    }
    var cab = [
      th(LP.t("rep.ticket")),
      th(LP.t("rep.fecha")),
      th(esc(LP.voc("vendedor", { mayus: true }))),
      th(esc(LP.voc("cliente", { mayus: true }))),
      th(LP.t("rep.producto")),
      th(cajasT(), 1),
      th(LP.t("rep.lista"), 1),
      th(LP.t("rep.usado"), 1),
      th(LP.t("rep.dif"), 1),
      th(LP.t("rep.origen")),
    ];
    var filas = b.filas.map(function (x) {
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
        dinero(x.lista) +
        (x.estimada ? " *" : "") +
        '</td><td class="num">' +
        dinero(x.precio) +
        '</td><td class="num"><b>' +
        dinero(x.diferencia) +
        "</b></td><td>" +
        esc(LP.t(x.origen === "sin_lista" ? "psl.rep" : x.origen === "especial" ? "rep.especial" : "rep.manual")) +
        "</td></tr>"
      );
    });
    return (
      h +
      bloque(
        "bajo",
        LP.t("rep.bajo"),
        tabla("rep-c-bajo", LP.t("rep.bajo"), cab, filas),
        '<p class="sub mb">' + esc(LP.t("rep.bajoSub")) + (b.estimadas ? " " + esc(LP.t("rep.estimada")) : "") + "</p>"
      )
    );
  }

  function vistaCobros(r) {
    var c = r.cobros;
    var h =
      '<div class="rejilla r4 mt rep-cifras">' +
      tarjeta(LP.t("rep.cobrosN"), num(c.n)) +
      tarjeta(LP.t("rep.total"), dinero(c.total)) +
      "</div>";
    if (!c.metodos.length) {
      vacioVista = { icono: "grafica", titulo: LP.t("rep.sinCobros"), texto: LP.t("rep.cobrosSub") };
      return h;
    }
    var filas = c.metodos.map(function (x) {
      return (
        '<tr><th scope="row">' +
        esc(LP.t.val(x.metodo)) +
        '</th><td class="num">' +
        num(x.n) +
        '</td><td class="num">' +
        dinero(x.total) +
        "</td></tr>"
      );
    });
    var pie =
      '<tr><th scope="row">' +
      esc(LP.t("rep.total")) +
      '</th><td class="num">' +
      num(c.n) +
      '</td><td class="num">' +
      dinero(c.total) +
      "</td></tr>";
    return (
      h +
      bloque(
        "cobros",
        LP.t("rep.cobros"),
        tabla(
          "rep-c-cobros",
          LP.t("rep.cobros"),
          [th(LP.t("rep.metodo")), th(LP.t("rep.cobrosN"), 1), th(LP.t("rep.total"), 1)],
          filas,
          pie
        ),
        '<p class="sub mb">' + esc(LP.t("rep.cobrosSub")) + "</p>"
      )
    );
  }

  function render(el) {
    var p = R.permisos();
    ui.encabezado(LP.t("rep.titulo"), LP.t("rep.sub"), '<a class="btn" href="#/inicio">' + LP.t("app.1") + "</a>");
    var vistas = [
      ["ventas", LP.t("rep.v.ventas")],
      ["bajo", LP.t("rep.v.bajo")],
    ];
    if (p.cartera) vistas.splice(1, 0, ["cartera", LP.t("rep.v.cartera")]);
    if (p.cobros) vistas.push(["cobros", LP.t("rep.v.cobros")]);
    if (
      !vistas.some(function (v) {
        return v[0] === estado.vista;
      })
    )
      estado.vista = "ventas";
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
          '<option value="' + x[0] + '"' + (x[0] === estado.periodo ? " selected" : "") + ">" + LP.t(x[1]) + "</option>"
        );
      }).join("") +
      "</select></div>" +
      '<div class="campo rep-rango' +
      (estado.periodo === "rango" ? "" : " oculto") +
      '"><label for="rep-desde">' +
      LP.t("rep.desde") +
      '</label><input type="date" id="rep-desde" value="' +
      esc(estado.desde) +
      '"></div>' +
      '<div class="campo rep-rango' +
      (estado.periodo === "rango" ? "" : " oculto") +
      '"><label for="rep-hasta">' +
      LP.t("rep.hasta") +
      '</label><input type="date" id="rep-hasta" value="' +
      esc(estado.hasta) +
      '"></div>' +
      "</div>" +
      '<div class="segmentado rep-vistas mt-s" role="group" aria-label="' +
      esc(LP.t("rep.vista")) +
      '">' +
      vistas
        .map(function (v) {
          return (
            '<button type="button" data-vista="' +
            v[0] +
            '" aria-pressed="' +
            (v[0] === estado.vista) +
            '"' +
            (v[0] === estado.vista ? ' class="activo"' : "") +
            ">" +
            esc(v[1]) +
            "</button>"
          );
        })
        .join("") +
      '</div><p class="sub mt-s" id="rep-info" role="status" aria-live="polite"></p></div><div id="rep-historial" class="mt"></div><div id="rep-cuerpo"></div>';

    var info = el.querySelector("#rep-info"),
      cuerpo = el.querySelector("#rep-cuerpo"),
      hist = el.querySelector("#rep-historial");
    function pintar() {
      var rg = R.rango(estado.periodo, U.hoy(), estado.desde, estado.hasta);
      if (!rg) {
        ultimo = null;
        cuerpo.innerHTML = "";
        info.textContent = LP.t("rep.rangoMal");
        return;
      }
      // a period that starts before the history this device has: say so (with the button to load it) instead of showing less silently
      hist.innerHTML = LP.syncEntidad && LP.syncEntidad.avisoHistorial ? LP.syncEntidad.avisoHistorial(rg.desde) : "";
      var t0 = Date.now();
      var r = (ultimo = R.calcular({ desde: rg.desde, hasta: rg.hasta }));
      var partes = [LP.t("rep.rangoTxt", { desde: U.fechaCorta(r.desde), hasta: U.fechaCorta(r.hasta) })];
      if (r.restringido) partes.push(LP.t(r.alcance === "propias_dia" ? "rep.alcanceDia" : "rep.alcancePropias"));
      if (LP.datos.hayDemo()) partes.push(LP.t("rep.demo"));
      partes.push(LP.t("rep.local"));
      info.textContent = partes.join(" · ");
      var v = estado.vista;
      vacioVista = null;
      cuerpo.innerHTML =
        v === "cartera" && r.cartera
          ? vistaCartera(r)
          : v === "bajo"
            ? vistaBajo(r)
            : v === "cobros" && r.cobros
              ? vistaCobros(r)
              : vistaVentas(r);
      if (vacioVista) {
        var tarjetaVacia = document.createElement("div");
        tarjetaVacia.className = "tarjeta mt";
        tarjetaVacia.append(LP.comun.vacio(vacioVista));
        cuerpo.append(tarjetaVacia);
      }
      cuerpo.setAttribute("data-ms", String(Date.now() - t0));
    }
    el.querySelector("#rep-periodo").onchange = function (ev) {
      estado.periodo = ev.target.value;
      if (estado.periodo === "rango" && !estado.desde) {
        var mes = R.rango("mes");
        estado.desde = mes.desde;
        estado.hasta = mes.hasta;
        el.querySelector("#rep-desde").value = estado.desde;
        el.querySelector("#rep-hasta").value = estado.hasta;
      }
      el.querySelectorAll(".rep-rango").forEach(function (c) {
        c.classList.toggle("oculto", estado.periodo !== "rango");
      });
      pintar();
    };
    ["desde", "hasta"].forEach(function (k) {
      el.querySelector("#rep-" + k).addEventListener("change", function (ev) {
        estado[k] = ev.target.value;
        pintar();
      });
    });
    ui.al(el, "click", "[data-vista]", function (b) {
      estado.vista = b.getAttribute("data-vista");
      el.querySelectorAll("[data-vista]").forEach(function (x) {
        var on = x === b;
        x.setAttribute("aria-pressed", String(on));
        x.classList.toggle("activo", on);
      });
      pintar();
    });
    ui.al(el, "click", "[data-csv]", function (b) {
      if (!ultimo) return;
      var tipo = b.getAttribute("data-csv"),
        nombre = R.nombreCSV(tipo, ultimo);
      if (U.descargar(nombre, U.escribirCSV(R.filasCSV(tipo, ultimo)), "text/csv;charset=utf-8"))
        ui.toast(LP.t("rep.exportado", { archivo: nombre }));
      else ui.toast(LP.t("cfg.43"), { tipo: "peligro", titulo: LP.t("rep.exportar") });
    });
    pintar();
  }

  LP.pantallas.reportes = { menu: "ventas", render: render };
})();
