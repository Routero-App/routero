/* =====================================================================
   22-sales.js — Sales: ticket list and detail
   Routes: #/ventas (?desde=&hasta=&cliente=)   #/ventas/ID (?recibo=1 opens the preview)
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC,
    esc = LP.util.esc;
  var PER_PAGE = 50;
  var filters = { q: "", desde: "", hasta: "", zona: "", vendedor: "", pago: "", tipo: "", precio: "" };
  var page = 0;

  LP.pantallas.ventas = {
    render: function (el, args, q) {
      if (args[0]) return detail(el, args[0], q);
      if (q.desde !== undefined || q.cliente !== undefined) {
        filters = {
          q: q.cliente || "",
          desde: q.desde || "",
          hasta: q.hasta || "",
          zona: "",
          vendedor: "",
          pago: "",
          tipo: "",
          precio: "",
        };
        page = 0;
        // the filter came in the link (Home's "Period sales", a customer): it is applied once and dropped from the address, so
        // "Clear filters" clears it and a refresh does not bring it back
        history.replaceState(null, "", "#/ventas");
      }
      list(el);
    },
  };
  function hasFilter() {
    return Object.keys(filters).some(function (k) {
      return !!filters[k];
    });
  }

  /* ------------------------------------------------------------------
     Lista
     ------------------------------------------------------------------ */
  function filter() {
    return LP.permisos
      .ventas()
      .filter(function (v) {
        var day = U.dateKey(v.fecha);
        if (filters.desde && day < filters.desde) return false;
        if (filters.hasta && day > filters.hasta) return false;
        if (filters.zona && v.cliente.zona !== filters.zona) return false;
        if (filters.vendedor && v.vendedor !== filters.vendedor) return false;
        if (filters.tipo && v.tipo !== filters.tipo) return false;
        if (filters.precio === "bajo" && !v.bajoLista) return false;
        if (filters.precio === "alerta" && !v.precioSinLista) return false;
        if (filters.pago) {
          if (filters.pago === "Anulada") {
            if (v.estado !== "anulada") return false;
          } else if (D.paymentState(v) !== filters.pago) return false;
        }
        if (
          filters.q &&
          !U.coincide(
            [v.ticket, v.invoice, v.cotizacion, v.cliente.nombre, v.cliente.direccion, v.clienteId, v.notas].join(" "),
            filters.q
          )
        )
          return false;
        return true;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : (b.ticket || 0) - (a.ticket || 0);
      });
  }

  function list(el) {
    var cfg = D.config();
    var all = LP.permisos.ventas().filter(function (v) {
      return v.tipo === "venta" && v.estado !== "anulada";
    });
    ui.encabezado(
      LP.t("perm.h"),
      U.plural(all.length, LP.t("fx.ticket"), LP.t("fx.tickets")) +
        (LP.pers.modulo("cotizaciones")
          ? " · " +
            U.plural(
              LP.permisos.ventas().filter(function (v) {
                return v.tipo === "cotizacion";
              }).length,
              LP.t("ven.1"),
              LP.t("fx.cotizaciones")
            )
          : ""),
      '<a class="btn btn-primario" href="#/pos/nueva">' + IC.mas + LP.t("ini.1") + "</a>"
    );
    el.innerHTML =
      (LP.syncEntidad && LP.syncEntidad.historyNotice ? LP.syncEntidad.historyNotice(filters.desde) : "") +
      '<div class="buscador">' +
      IC.buscar +
      '<input type="search" id="v-q" placeholder="' +
      esc(LP.t("ven.bus", { x: LP.voc("cliente") })) +
      '" value="' +
      esc(filters.q) +
      '"></div>' +
      '<div class="chips mt-s" id="v-filtros">' +
      '<label class="chip">' +
      LP.t("com.4") +
      ' <input type="date" data-f="desde" value="' +
      esc(filters.desde) +
      '" style="border:0;background:transparent;min-height:40px"></label>' +
      '<label class="chip">' +
      LP.t("ven.2") +
      ' <input type="date" data-f="hasta" value="' +
      esc(filters.hasta) +
      '" style="border:0;background:transparent;min-height:40px"></label>' +
      (LP.pers.modulo("zonas")
        ? '<select class="chip" data-f="zona" aria-label="' +
          esc(LP.t("imp.y")) +
          '">' +
          ui.opciones(cfg.zonas, filters.zona, LP.t("ven.3")) +
          "</select>"
        : "") +
      '<select class="chip" data-f="vendedor" aria-label="' +
      esc(LP.voc("vendedor", { mayus: true })) +
      '">' +
      ui.opciones(cfg.vendedores, filters.vendedor, LP.voc("vendedor", { mayus: true }) + LP.t("ven.4")) +
      "</select>" +
      '<select class="chip" data-f="pago" aria-label="' +
      esc(LP.t("ven.5")) +
      '">' +
      ui.opciones(
        ["Pendiente", "Parcial", "Pagado", "Anulada"].map(function (e) {
          return { v: e, t: LP.t.val(e) };
        }),
        filters.pago,
        LP.t("ven.6")
      ) +
      "</select>" +
      (LP.pers.modulo("cotizaciones")
        ? '<select class="chip" data-f="tipo" aria-label="' +
          esc(LP.t("ven.7")) +
          '">' +
          ui.opciones(
            [
              { v: "venta", t: LP.t("perm.h") },
              { v: "cotizacion", t: LP.t("pers.q") },
            ],
            filters.tipo,
            LP.t("ven.8")
          ) +
          "</select>"
        : "") +
      (LP.permisos.puede("ventas:todas")
        ? '<select class="chip" data-f="precio" aria-label="' +
          esc(LP.t("ven.9")) +
          '">' +
          ui.opciones(
            [
              { v: "bajo", t: LP.t("ven.a") },
              { v: "alerta", t: LP.t("psl.insignia") },
            ],
            filters.precio,
            LP.t("ven.b")
          ) +
          "</select>"
        : "") +
      '<button type="button" class="chip" id="v-limpiar">' +
      LP.t("ven.c") +
      "</button></div>" +
      '<details class="tarjeta mt' +
      (LP.pers.modulo("reportes") ? "" : " oculto") +
      '" id="v-reporte"><summary>' +
      LP.t("ven.d") +
      '</summary><div id="v-totales"></div>' +
      '<h3 class="mt">' +
      esc(LP.voc("cliente", { plural: true, mayus: true })) +
      " " +
      LP.t("ven.e") +
      '</h3><p class="sub">' +
      esc(LP.voc("cliente", { plural: true, mayus: true })) +
      " " +
      LP.t("ven.f") +
      " " +
      esc(LP.voc("pedido", { plural: true })) +
      " " +
      LP.t("ven.g") +
      '</p><div id="v-inactivos"></div></details>' +
      '<div class="tarjeta mt" id="v-tabla"></div>';
    function paint() {
      el.querySelector("#v-limpiar").classList.toggle("activo", hasFilter()); // stands out while a filter is on
      var r = filter();
      if (el.querySelector("#v-reporte").open) paintReport(el, r);
      var chunk = r.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
      var sum = r
        .filter(function (v) {
          return v.tipo === "venta" && v.estado !== "anulada";
        })
        .reduce(function (s, v) {
          return s + v.total;
        }, 0);
      el.querySelector("#v-tabla").innerHTML = r.length
        ? '<div class="fila-entre mb"><span class="sub">' +
          U.plural(r.length, LP.t("pl.resultado"), LP.t("pl.resultados")) +
          '</span><span class="sub">' +
          LP.t("ven.h") +
          ' <b class="num">' +
          U.dinero(sum) +
          "</b></span></div>" +
          '<div class="tabla-env"><table class="tabla"><thead><tr><th class="ocultar-movil">' +
          LP.t("imp.w") +
          "</th><th>" +
          LP.t("pers.1") +
          (LP.pers.modulo("zonas") ? '</th><th class="ocultar-movil">' + LP.t("imp.y") : "") +
          '</th><th class="ocultar-movil">' +
          LP.t("pos.q") +
          '</th><th class="num">' +
          LP.t("imp.15") +
          '</th><th class="num">' +
          LP.t("ini.f") +
          "</th></tr></thead><tbody>" +
          chunk
            .map(function (v) {
              var balance = D.saldoVenta(v);
              var state =
                v.estado === "anulada"
                  ? ui.insignia(LP.t.val("Anulada"), "neutro")
                  : v.tipo === "cotizacion"
                    ? ui.insignia(v.convertidaA ? LP.t("ven.i") : LP.t("imp.3"), "info")
                    : balance > 0
                      ? '<span class="rojo negrita">' + U.dinero(balance) + "</span>"
                      : '<span class="insignia ok">' + LP.t.val("Pagado") + "</span>";
              var num =
                (v.tipo === "cotizacion" ? esc(v.cotizacion) : "#" + v.ticket + ui.provisional(v.ticketProvisional)) +
                LP.comun.insigniaPrueba(v) +
                (v.bajoLista
                  ? ' <span class="insignia aviso" title="' + esc(LP.t("ven.j")) + '">' + LP.t("panel.8") + "</span>"
                  : "") +
                (v.precioSinLista
                  ? ' <span class="insignia aviso" data-alerta-precio title="' +
                    esc(LP.t("psl.titulo")) +
                    '">' +
                    LP.t("psl.insignia") +
                    "</span>"
                  : "");
              return (
                '<tr class="clic" data-id="' +
                esc(v.id) +
                '"><td class="negrita tabular ocultar-movil">' +
                num +
                "</td>" +
                '<td><div class="negrita solo-movil">' +
                num +
                '</div><div class="nombre-fila">' +
                esc(LP.t.val(v.cliente.nombre)) +
                '</div><div class="sub">' +
                esc(v.cliente.direccion) +
                '</div><div class="sub solo-movil">' +
                esc(U.dateTime(v.fecha)) +
                "</div></td>" +
                (LP.pers.modulo("zonas") ? '<td class="ocultar-movil">' + esc(v.cliente.zona) + "</td>" : "") +
                '<td class="ocultar-movil">' +
                esc(U.shortDate(v.fecha)) +
                '<div class="sub">' +
                esc(U.hora(v.fecha)) +
                "</div></td>" +
                '<td class="num negrita"' +
                (v.estado === "anulada" ? ' style="text-decoration:line-through"' : "") +
                ">" +
                U.dinero(v.total) +
                '</td><td class="num">' +
                state +
                "</td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div>" +
          LP.comun.paginador(page, r.length, PER_PAGE)
        : "";
      if (!r.length) el.querySelector("#v-tabla").replaceChildren(emptySales());
    }
    /** "Nothing yet" on first use; "no results" with Clear filters when a filter or search is on. */
    function emptySales() {
      if (hasFilter())
        return LP.comun.vacio({
          icono: "buscar",
          titulo: LP.t("vacio.sinResultados.t"),
          texto: LP.t("vacio.sinResultados.x"),
          secundaria: {
            texto: LP.t("vacio.limpiar"),
            al: function () {
              el.querySelector("#v-limpiar").onclick();
            },
          },
        });
      return LP.comun.vacio({
        icono: "recibo",
        titulo: LP.t("vacio.ven.t"),
        texto: LP.t("vacio.ven.x"),
        accion: { texto: LP.t("ini.1"), href: "#/pos/nueva" },
      });
    }
    el.querySelector("#v-q").addEventListener(
      "input",
      U.debounce(function (ev) {
        filters.q = ev.target.value;
        page = 0;
        paint();
      }, 150)
    );
    el.querySelector("#v-filtros").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f");
      if (!f) return;
      filters[f] = ev.target.value;
      page = 0;
      paint();
    });
    el.querySelector("#v-limpiar").onclick = function () {
      filters = { q: "", desde: "", hasta: "", zona: "", vendedor: "", pago: "", tipo: "", precio: "" };
      page = 0;
      ui.refrescar();
    };
    el.querySelector("#v-reporte").addEventListener("toggle", function (ev) {
      if (ev.target.open) {
        paintReport(el, filter());
        paintCustomersWithoutOrder(el);
      }
    });
    ui.al(el, "click", "tr[data-id]", function (tr) {
      ui.ir("ventas/" + tr.getAttribute("data-id"));
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      page = +b.getAttribute("data-pagina");
      paint();
      window.scrollTo(0, 0);
    });
    paint();
  }

  function paintReport(el, result) {
    var sales = result.filter(function (v) {
      return v.tipo === "venta" && v.estado !== "anulada" && !v.demo;
    });
    var days = new Map(),
      sellers = new Map(),
      zones = new Map(),
      products = new Map();
    function add(group, key, name, total, boxes) {
      var row = group.get(key) || { nombre: name, total: 0, cajas: 0 };
      row.total += total;
      row.cajas += boxes;
      group.set(key, row);
    }
    sales.forEach(function (v) {
      var day = U.dateKey(v.fecha),
        seller = v.vendedor || LP.t("ven.n"),
        zone = v.cliente.zona || LP.t("ven.o");
      add(days, day, day, v.total, 0);
      add(sellers, seller, seller, v.total, 0);
      add(zones, zone, zone, v.total, 0);
      v.lineas.forEach(function (l) {
        var p = l.productoId && D.producto(l.productoId);
        add(products, l.productoId || l.descripcion, p ? p.nombre : l.descripcion, l.precio * l.cajas, l.cajas);
      });
    });
    function table(title, group, sort, isProduct) {
      var rows = Array.from(group.values()).sort(sort);
      return (
        '<section class="mt"><h3>' +
        title +
        '</h3><div class="tabla-env"><table class="tabla"><thead><tr><th>' +
        LP.t("ven.p") +
        "</th>" +
        (isProduct
          ? '<th class="num">' + LP.t("pers.5") + '</th><th class="num">' + LP.t("ven.q") + "</th>"
          : '<th class="num">' + LP.t("imp.15") + "</th>") +
        "</tr></thead><tbody>" +
        rows
          .map(function (f) {
            return (
              "<tr><td>" +
              esc(f.nombre) +
              "</td>" +
              (isProduct ? '<td class="num">' + f.cajas + "</td>" : "") +
              '<td class="num">' +
              U.dinero(f.total) +
              "</td></tr>"
            );
          })
          .join("") +
        "</tbody></table></div></section>"
      );
    }
    function byTotal(a, b) {
      return b.total - a.total || a.nombre.localeCompare(b.nombre);
    }
    el.querySelector("#v-totales").innerHTML = sales.length
      ? table(LP.t("ven.r"), days, function (a, b) {
          return b.nombre.localeCompare(a.nombre);
        }) +
        table(LP.t("ven.s"), sellers, byTotal) +
        (LP.pers.modulo("zonas") ? table(LP.t("pers.1i"), zones, byTotal) : "") +
        table(
          LP.t("ven.t"),
          products,
          function (a, b) {
            return b.cajas - a.cajas || byTotal(a, b);
          },
          true
        )
      : '<p class="sub mt">' + LP.t("ven.u") + "</p>";
  }

  function paintCustomersWithoutOrder(el) {
    var lastOrder = new Map();
    LP.permisos.ventas().forEach(function (v) {
      if (v.tipo !== "venta" || v.estado === "anulada" || v.demo || !v.clienteId || v.clienteId === "CL-0000") return;
      var day = U.dateKey(v.fecha);
      if (day > (lastOrder.get(v.clienteId) || "")) lastOrder.set(v.clienteId, day);
    });
    var limit = U.addDays(U.hoy(), -30);
    var customers = D.clientes()
      .filter(function (c) {
        var day = lastOrder.get(c.id);
        return day && day <= limit;
      })
      .sort(function (a, b) {
        return lastOrder.get(a.id).localeCompare(lastOrder.get(b.id));
      });
    var inactiveCount = el.querySelector("#v-inactivos");
    if (customers.length) {
      var items = document.createElement("div");
      items.className = "lista-filas";
      customers.forEach(function (c) {
        var a = document.createElement("a");
        a.className = "fila-lista";
        a.href = "#/clientes/" + encodeURIComponent(c.id);
        var name = document.createElement("span");
        name.classList.add("nombre-fila", "crece");
        name.textContent = LP.t.val(c.nombre);
        var date = document.createElement("span");
        date.classList.add("sub", "num");
        date.textContent = U.shortDate(lastOrder.get(c.id));
        a.appendChild(name);
        a.appendChild(date);
        items.appendChild(a);
      });
      inactiveCount.replaceChildren(items);
    } else {
      var empty = document.createElement("p");
      empty.className = "sub";
      empty.textContent = LP.t("ven.v");
      inactiveCount.replaceChildren(empty);
    }
  }

  /* ------------------------------------------------------------------
     Detalle
     ------------------------------------------------------------------ */
  function detail(el, id, q) {
    var v = D.venta(id);
    if (!v) {
      ui.encabezado(LP.t("sy.w"), "");
      el.innerHTML =
        '<div class="tarjeta">' +
        ui.vacio(LP.t("ven.w"), LP.t("ven.x"), '<a class="btn" href="#/ventas">' + LP.t("ven.y") + "</a>") +
        "</div>";
      return;
    }
    var isQuote = v.tipo === "cotizacion";
    var balance = D.saldoVenta(v),
      paid = D.salePaid(v.id);
    var title = isQuote ? LP.t("imp.3") + " " + (v.cotizacion || "") : LP.t("alm.n") + v.ticket;
    ui.encabezado(
      title,
      (isQuote ? "" : (v.invoice || "") + " · ") +
        U.dateTime(v.fecha) +
        " · " +
        (v.vendedor || "") +
        (v.demo ? " " + LP.t("ini.e") : ""),
      '<a class="btn btn-secundario" href="#/ventas">' + IC.atras + LP.t("perm.h") + "</a>"
    );
    var acc = [];
    acc.push(
      '<button type="button" class="btn btn-primario" data-a="recibo">' +
        IC.imprimir +
        (isQuote ? LP.t("ven.z") : LP.t("ven.10")) +
        "</button>"
    );
    if (!isQuote && v.estado !== "anulada" && balance > 0 && LP.permisos.puedeCobrar(v))
      acc.push('<button type="button" class="btn btn-ok" data-a="pago">' + IC.pagos + LP.t("ven.11") + "</button>");
    if (v.estado !== "anulada")
      acc.push(
        '<button type="button" class="btn" data-a="firma">' +
          IC.firma +
          (v.firma ? LP.t("ven.12") : LP.t("ven.13")) +
          "</button>"
      );
    if (!isQuote && D.canBeEdited(v))
      acc.push('<a class="btn" href="#/pos/editar/' + esc(v.id) + '">' + IC.lapiz + LP.t("perf.6") + "</a>");
    if (isQuote && v.estado !== "anulada")
      acc.push('<a class="btn btn-azul" href="#/pos/convertir/' + esc(v.id) + '">' + LP.t("ven.14") + "</a>");
    acc.push('<a class="btn" href="#/pos/duplicar/' + esc(v.id) + '">' + LP.t("ven.15") + "</a>");
    if (v.estado !== "anulada" && LP.permisos.canVoid())
      acc.push(
        '<button type="button" class="btn btn-peligro-borde" data-a="anular">' +
          IC.basura +
          LP.t("ven.16") +
          "</button>"
      );

    var c = D.cliente(v.clienteId);
    var payments = D.salePayments(v.id);
    var h = "";
    if (v.bajoLista)
      h +=
        '<div class="aviso-caja aviso mb" data-bajo-lista>' +
        IC.alerta +
        "<span>" +
        LP.t("ven.17") +
        " " +
        (v.precioEspecialAplicado ? LP.t("ven.18") + " " : "") +
        (v.cambioManualPrecio ? LP.t("ven.19") + " " : "") +
        (!v.precioEspecialAplicado && !v.cambioManualPrecio ? LP.t("ven.1a") : "") +
        "</span></div>";
    if (v.precioSinLista)
      h +=
        '<div class="aviso-caja aviso mb" data-alerta-precio>' +
        IC.alerta +
        "<span>" +
        LP.t("psl.detalle") +
        "</span></div>";
    if (v.estado === "anulada")
      h +=
        '<div class="aviso-caja peligro mb">' +
        IC.alerta +
        "<span>" +
        LP.t("ven.1b") +
        " " +
        esc(U.dateTime(v.anuladaEn)) +
        (v.motivoAnulacion ? " " + LP.t("ven.1c") + " " + esc(v.motivoAnulacion) : "") +
        LP.t("ven.1d") +
        "</span></div>";
    if (isQuote && v.convertidaA) {
      var cv = D.venta(v.convertidaA);
      h +=
        '<div class="aviso-caja info mb">' +
        LP.t("ven.1e") +
        " " +
        (cv ? '<a href="#/ventas/' + esc(cv.id) + '">' + LP.t("ven.1f") + cv.ticket + "</a>" : "venta") +
        ".</div>";
    }
    if (v.ticketProvisional && !isQuote)
      h += '<div class="aviso-caja aviso mb">' + IC.alerta + "<span>" + LP.t("ven.1g") + "</span></div>";
    h += '<div class="grupo-botones mb">' + acc.join("") + "</div>";
    h +=
      '<div class="rejilla r3">' +
      '<div class="tarjeta indicador"><span class="etq">' +
      LP.t("imp.15") +
      '</span><span class="valor">' +
      U.dinero(v.total) +
      '</span><span class="det">' +
      D.cajasVenta(v) +
      " " +
      LP.t("pl.cajas") +
      "</span></div>" +
      (isQuote
        ? '<div class="tarjeta indicador"><span class="etq">' +
          LP.t("ven.7") +
          '</span><span class="valor" style="font-size:1.5rem">' +
          LP.t("imp.3") +
          '</span><span class="det">' +
          LP.t("ven.1h") +
          "</span></div>"
        : '<div class="tarjeta indicador"><span class="etq">' +
          LP.t.val("Pagado") +
          '</span><span class="valor verde">' +
          U.dinero(paid) +
          '</span><span class="det">' +
          (paid === 0 ? LP.t("ven.1i") : U.plural(payments.length, LP.t("fx.pago"), LP.t("fx.pagos"))) +
          "</span></div>" +
          '<div class="tarjeta indicador"><span class="etq">' +
          LP.t("ini.f") +
          '</span><span class="valor' +
          (balance > 0 ? " rojo" : " verde") +
          '">' +
          (balance > 0 ? U.dinero(balance) : v.estado === "anulada" ? "—" : LP.t.val("Pagado")) +
          '</span><span class="det">' +
          esc(LP.t.val(D.paymentState(v))) +
          "</span></div>") +
      (isQuote
        ? '<div class="tarjeta indicador"><span class="etq">' +
          LP.t("ven.1j") +
          '</span><span class="valor" style="font-size:1.5rem">' +
          esc(v.cotizacion) +
          "</span></div>"
        : "") +
      "</div>";

    h +=
      '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>' +
      LP.t("pers.1") +
      "</h3>" +
      (c ? '<a class="btn btn-chico" href="#/clientes/' + esc(c.id) + '">' + LP.t("ven.1k") + "</a>" : "") +
      "</div>" +
      '<div class="nombre-fila">' +
      esc(LP.t.val(v.cliente.nombre)) +
      '</div><div class="sub">' +
      esc([v.cliente.direccion, v.cliente.ciudad, v.cliente.cp].filter(Boolean).join(", ")) +
      "</div>" +
      '<div class="sub">' +
      esc(
        [LP.pers.modulo("zonas") && v.cliente.zona && LP.t("imp.y") + " " + v.cliente.zona, v.cliente.telefono]
          .filter(Boolean)
          .join(" · ")
      ) +
      "</div>" +
      (v.notas ? '<p class="mt-s"><b>' + LP.t("ven.1l") + "</b> " + esc(v.notas) + "</p>" : "") +
      "</div>";
    if (!isQuote && v.entrega && LP.pers.modulo("entregas")) {
      h +=
        '<div class="tarjeta"><div class="tarjeta-cab"><h3>' +
        LP.t("pos.p") +
        '</h3><a class="btn btn-chico" href="#/entregas?fecha=' +
        esc(v.entrega.fecha) +
        '">' +
        LP.t("ven.1m") +
        "</a></div>" +
        '<div class="fila">' +
        ui.insigniaEntrega(v.entrega.estado) +
        "<b>" +
        esc(U.longDate(v.entrega.fecha)) +
        "</b></div>" +
        '<div class="sub mt-s">' +
        esc(ui.truckName(v.entrega.camionId)) +
        " " +
        LP.t("ven.1n") +
        " " +
        (v.entrega.orden || "—") +
        "</div>" +
        (v.entrega.entregadoEn
          ? '<div class="sub">' +
            LP.t("app.p") +
            " " +
            esc(U.dateTime(v.entrega.entregadoEn)) +
            (v.entrega.recibidoPor ? " " + LP.t("ven.1o") + " " + esc(v.entrega.recibidoPor) : "") +
            "</div>"
          : "") +
        (v.entrega.nota ? '<div class="sub">' + LP.t("ven.1p") + " " + esc(v.entrega.nota) + "</div>" : "") +
        "</div>";
    } else
      h +=
        '<div class="tarjeta"><h3>' +
        LP.t("ven.13") +
        "</h3>" +
        (v.firma
          ? '<img class="firma-img mt-s" alt="' + esc(LP.t("ven.13")) + '" src="' + esc(v.firma) + '">'
          : '<p class="sub mt-s">' + LP.t("ven.1q") + "</p>") +
        "</div>";
    h += "</div>";

    h +=
      '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>' +
      LP.t("pers.d") +
      '</h3></div><div class="tabla-env"><table class="tabla"><thead><tr><th>' +
      LP.t("pers.c") +
      '</th><th class="num">' +
      LP.t("pers.5") +
      '</th><th class="num">' +
      LP.t("ven.9") +
      '</th><th class="num">' +
      LP.t("com.17") +
      "</th></tr></thead><tbody>" +
      v.lineas
        .map(function (l) {
          return (
            "<tr><td>" +
            esc(l.descripcion) +
            (l.especial ? ' <span class="insignia info">' + LP.t("pos.1j") + "</span>" : "") +
            (l.origenPrecio === "sin_lista"
              ? ' <span class="insignia aviso" data-alerta-precio>' + LP.t("psl.insignia") + "</span>"
              : "") +
            '</td><td class="num">' +
            l.cajas +
            '</td><td class="num">' +
            U.dinero(l.precio) +
            '</td><td class="num negrita azul">' +
            U.dinero(l.cajas * l.precio) +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>" +
      '<div class="totales mt" style="max-width:360px;margin-left:auto">' +
      '<div class="t-fila"><span>' +
      LP.t("com.17") +
      '</span><span class="monto">' +
      U.dinero(v.subtotal) +
      "</span></div>" +
      (v.otrosCargos
        ? '<div class="t-fila"><span>' +
          LP.t("pos.k") +
          '</span><span class="monto">' +
          U.dinero(v.otrosCargos) +
          "</span></div>"
        : "") +
      (v.descuento
        ? '<div class="t-fila"><span>' +
          LP.t("pos.l") +
          '</span><span class="monto">-' +
          U.dinero(v.descuento) +
          "</span></div>"
        : "") +
      '<div class="t-fila"><span>' +
      LP.t("ven.2b") +
      '</span><span class="monto">' +
      U.dinero(v.iva) +
      "</span></div>" +
      '<div class="t-fila"><span>' +
      LP.t("lista.d") +
      '</span><span class="monto">' +
      U.dinero(v.sodaTax) +
      "</span></div>" +
      '<div class="t-total"><span class="etq">' +
      LP.t("pos.34") +
      '</span><span class="monto" style="font-size:1.75rem">' +
      U.dinero(v.total) +
      "</span></div></div></div>";

    if (!isQuote) {
      h +=
        '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>' +
        LP.t(v.estado === "anulada" ? "ven.pagosAnulados" : "ven.1r") +
        "</h3></div>" +
        (payments.length
          ? '<div class="lista-filas">' +
            payments
              .map(function (x) {
                var p = x.pago;
                return (
                  '<a class="fila-lista" href="#/pagos/recibo/' +
                  esc(p.id) +
                  '"><div class="crece"><div class="nombre-fila">' +
                  esc(p.recibo) +
                  " · " +
                  esc(LP.t.val(p.metodo)) +
                  '</div><div class="sub">' +
                  esc(U.dateTime(p.fecha)) +
                  (p.referencia ? " " + LP.t("ven.1s") + " " + esc(p.referencia) : "") +
                  "</div></div>" +
                  '<span class="negrita num ' +
                  (v.estado === "anulada" ? "terc" : "verde") +
                  '">' +
                  U.dinero(x.monto) +
                  "</span></a>"
                );
              })
              .join("") +
            "</div>"
          : '<p class="sub">' + LP.t("ven.1t") + "</p>") +
        "</div>" +
        '<div class="tarjeta"><h3>' +
        LP.t("ven.13") +
        "</h3>" +
        (v.firma
          ? '<img class="firma-img mt-s" alt="' +
            esc(LP.t("ven.13")) +
            '" src="' +
            esc(v.firma) +
            '"><div class="sub">' +
            esc(v.firmaNombre || "") +
            "</div>"
          : '<p class="sub mt-s">' + LP.t("ven.1u") + "</p>") +
        "</div></div>";
    }
    el.innerHTML = h;

    function seeReceipt(afterSelling) {
      var extra = [];
      if (v.estado !== "anulada")
        extra.push({
          texto: LP.t("ven.13"),
          accion: function () {
            requestSignature(true);
          },
        });
      if (afterSelling)
        extra.push({
          texto: LP.t("ini.1"),
          clase: "btn-azul",
          accion: function () {
            ui.ir("pos/nueva");
          },
        });
      LP.impresion.vistaPrevia({ tipo: "venta", id: v.id }, { botones: extra });
    }
    function requestSignature(backToReceipt) {
      LP.comun.firma({
        nombre: v.firmaNombre || LP.t.val(v.cliente.nombre),
        alConfirmar: function (png, name) {
          v.firma = png;
          v.firmaNombre = name;
          D.saveSale(v);
          ui.toast(LP.t("ven.1v"));
          ui.refrescar();
          if (backToReceipt)
            setTimeout(function () {
              seeReceipt(false);
            }, 50);
        },
      });
    }
    ui.al(el, "click", "[data-a]", function (b) {
      var a = b.getAttribute("data-a");
      if (a === "recibo") seeReceipt(false);
      else if (a === "firma") requestSignature(false);
      else if (a === "pago") LP.pagosUI.registrar({ clienteId: v.clienteId, ventaId: v.id });
      else if (a === "anular") voidIt(v);
    });
    if (q.recibo === "1") {
      history.replaceState(null, "", "#/ventas/" + v.id);
      setTimeout(function () {
        seeReceipt(true);
      }, 30);
    }
  }

  function voidIt(v) {
    var reason = "";
    var withPayments = D.salePaid(v.id) > 0;
    var requiresReason = !!(v.enRoutero && LP.syncEntidad && LP.syncEntidad.activo()); // Routero stores the reason in the audit log
    ui.confirmar(
      (v.tipo === "venta"
        ? LP.t("ven.1w") +
          v.ticket +
          " " +
          LP.t("ven.1x") +
          " " +
          U.plural(D.cajasVenta(v), LP.t("pl.caja"), LP.t("pl.cajas")) +
          " " +
          LP.t("ven.1y")
        : LP.t("ven.1z") + " " + v.cotizacion + ".") +
        (withPayments ? " " + LP.t("ven.20") + U.dinero(D.salePaid(v.id)) + LP.t("ven.21") : "") +
        " " +
        LP.t("ven.24"),
      {
        titulo: LP.t("ven.16"),
        textoSi: LP.t("ven.25"),
        peligro: true,
        validar: function (el) {
          reason = el.querySelector("#anular-motivo").value;
          if (requiresReason && reason.trim().length < 5) {
            el.querySelector("#anular-motivo").focus();
            LP.ui.toast(LP.t("ven.26"), { tipo: "aviso" });
            return false;
          }
          return true;
        },
        extraHtml:
          '<div class="campo mt"><label for="anular-motivo">' +
          LP.t("ven.27") +
          (requiresReason ? LP.t("ven.28") : "opcional") +
          ')</label><input id="anular-motivo" type="text" placeholder="' +
          esc(LP.t("ven.29")) +
          '"></div>',
      }
    ).then(function (yes) {
      if (!yes) return;
      D.anularVenta(v.id, reason);
      ui.toast(LP.t("ven.2a"));
      ui.refrescar();
    });
  }
})();
