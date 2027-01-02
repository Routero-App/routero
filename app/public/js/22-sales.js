/* =====================================================================
   22-sales.js — Sales: ticket list and detail
   Routes: #/ventas (?desde=&hasta=&cliente=)   #/ventas/ID (?recibo=1 opens the preview)
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC;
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
      dom("a", { class: "btn btn-primario", href: "#/pos/nueva" }, IC.mas, LP.t("ini.1"))
    );
    dom.fill(el, [
      LP.syncEntidad && LP.syncEntidad.historyNotice ? LP.syncEntidad.historyNotice(filters.desde) : null,
      dom(
        "div",
        { class: "buscador" },
        IC.buscar,
        dom("input", {
          type: "search",
          id: "v-q",
          placeholder: LP.t("ven.bus", { x: LP.voc("cliente") }),
          value: filters.q,
        })
      ),
      dom(
        "div",
        { class: "chips mt-s", id: "v-filtros" },
        dom(
          "label",
          { class: "chip" },
          LP.t("com.4") + " ",
          dom("input", {
            type: "date",
            "data-f": "desde",
            value: filters.desde,
            style: "border:0;background:transparent;min-height:40px",
          })
        ),
        dom(
          "label",
          { class: "chip" },
          LP.t("ven.2") + " ",
          dom("input", {
            type: "date",
            "data-f": "hasta",
            value: filters.hasta,
            style: "border:0;background:transparent;min-height:40px",
          })
        ),
        LP.pers.modulo("zonas")
          ? dom(
              "select",
              { class: "chip", "data-f": "zona", "aria-label": LP.t("imp.y") },
              ui.opciones(cfg.zonas, filters.zona, LP.t("ven.3"))
            )
          : null,
        dom(
          "select",
          { class: "chip", "data-f": "vendedor", "aria-label": LP.voc("vendedor", { mayus: true }) },
          ui.opciones(cfg.vendedores, filters.vendedor, LP.voc("vendedor", { mayus: true }) + LP.t("ven.4"))
        ),
        dom(
          "select",
          { class: "chip", "data-f": "pago", "aria-label": LP.t("ven.5") },
          ui.opciones(
            ["Pendiente", "Parcial", "Pagado", "Anulada"].map(function (e) {
              return { v: e, t: LP.t.val(e) };
            }),
            filters.pago,
            LP.t("ven.6")
          )
        ),
        LP.pers.modulo("cotizaciones")
          ? dom(
              "select",
              { class: "chip", "data-f": "tipo", "aria-label": LP.t("ven.7") },
              ui.opciones(
                [
                  { v: "venta", t: LP.t("perm.h") },
                  { v: "cotizacion", t: LP.t("pers.q") },
                ],
                filters.tipo,
                LP.t("ven.8")
              )
            )
          : null,
        LP.permisos.puede("ventas:todas")
          ? dom(
              "select",
              { class: "chip", "data-f": "precio", "aria-label": LP.t("ven.9") },
              ui.opciones(
                [
                  { v: "bajo", t: LP.t("ven.a") },
                  { v: "alerta", t: LP.t("psl.insignia") },
                ],
                filters.precio,
                LP.t("ven.b")
              )
            )
          : null,
        dom("button", { type: "button", class: "chip", id: "v-limpiar" }, LP.t("ven.c"))
      ),
      dom(
        "details",
        { class: "tarjeta mt" + (LP.pers.modulo("reportes") ? "" : " oculto"), id: "v-reporte" },
        dom("summary", null, LP.t("ven.d")),
        dom("div", { id: "v-totales" }),
        dom("h3", { class: "mt" }, LP.voc("cliente", { plural: true, mayus: true }) + " " + LP.t("ven.e")),
        dom(
          "p",
          { class: "sub" },
          LP.voc("cliente", { plural: true, mayus: true }) +
            " " +
            LP.t("ven.f") +
            " " +
            LP.voc("pedido", { plural: true }) +
            " " +
            LP.t("ven.g")
        ),
        dom("div", { id: "v-inactivos" })
      ),
      dom("div", { class: "tarjeta mt", id: "v-tabla" }),
    ]);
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
      dom.fill(
        el.querySelector("#v-tabla"),
        r.length
          ? [
              dom(
                "div",
                { class: "fila-entre mb" },
                dom("span", { class: "sub" }, U.plural(r.length, LP.t("pl.resultado"), LP.t("pl.resultados"))),
                dom("span", { class: "sub" }, LP.t("ven.h") + " ", dom("b", { class: "num" }, U.dinero(sum)))
              ),
              dom(
                "div",
                { class: "tabla-env" },
                dom(
                  "table",
                  { class: "tabla" },
                  dom(
                    "thead",
                    null,
                    dom(
                      "tr",
                      null,
                      dom("th", { class: "ocultar-movil" }, LP.t("imp.w")),
                      dom("th", null, LP.t("pers.1")),
                      LP.pers.modulo("zonas") ? dom("th", { class: "ocultar-movil" }, LP.t("imp.y")) : null,
                      dom("th", { class: "ocultar-movil" }, LP.t("pos.q")),
                      dom("th", { class: "num" }, LP.t("imp.15")),
                      dom("th", { class: "num" }, LP.t("ini.f"))
                    )
                  ),
                  dom(
                    "tbody",
                    null,
                    chunk.map(function (v) {
                      var balance = D.saldoVenta(v);
                      var state =
                        v.estado === "anulada"
                          ? ui.insignia(LP.t.val("Anulada"), "neutro")
                          : v.tipo === "cotizacion"
                            ? ui.insignia(v.convertidaA ? LP.t("ven.i") : LP.t("imp.3"), "info")
                            : balance > 0
                              ? dom("span", { class: "rojo negrita" }, U.dinero(balance))
                              : dom("span", { class: "insignia ok" }, LP.t.val("Pagado"));
                      var number = function () {
                        return [
                          v.tipo === "cotizacion" ? v.cotizacion : ["#", v.ticket, ui.provisional(v.ticketProvisional)],
                          LP.comun.insigniaPrueba(v),
                          v.bajoLista
                            ? [" ", dom("span", { class: "insignia aviso", title: LP.t("ven.j") }, LP.t("panel.8"))]
                            : null,
                          v.precioSinLista
                            ? [
                                " ",
                                dom(
                                  "span",
                                  { class: "insignia aviso", "data-alerta-precio": "", title: LP.t("psl.titulo") },
                                  LP.t("psl.insignia")
                                ),
                              ]
                            : null,
                        ];
                      };
                      return dom(
                        "tr",
                        { class: "clic", "data-id": v.id },
                        dom("td", { class: "negrita tabular ocultar-movil" }, number()),
                        dom(
                          "td",
                          null,
                          dom("div", { class: "negrita solo-movil" }, number()),
                          dom("div", { class: "nombre-fila" }, LP.t.val(v.cliente.nombre)),
                          dom("div", { class: "sub" }, v.cliente.direccion),
                          dom("div", { class: "sub solo-movil" }, U.dateTime(v.fecha))
                        ),
                        LP.pers.modulo("zonas") ? dom("td", { class: "ocultar-movil" }, v.cliente.zona) : null,
                        dom(
                          "td",
                          { class: "ocultar-movil" },
                          U.shortDate(v.fecha),
                          dom("div", { class: "sub" }, U.hora(v.fecha))
                        ),
                        dom(
                          "td",
                          {
                            class: "num negrita",
                            style: v.estado === "anulada" ? "text-decoration:line-through" : null,
                          },
                          U.dinero(v.total)
                        ),
                        dom("td", { class: "num" }, state)
                      );
                    })
                  )
                )
              ),
              LP.comun.paginador(page, r.length, PER_PAGE),
            ]
          : null
      );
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
      return dom(
        "section",
        { class: "mt" },
        dom("h3", null, title),
        dom(
          "div",
          { class: "tabla-env" },
          dom(
            "table",
            { class: "tabla" },
            dom(
              "thead",
              null,
              dom(
                "tr",
                null,
                dom("th", null, LP.t("ven.p")),
                isProduct
                  ? [dom("th", { class: "num" }, LP.t("pers.5")), dom("th", { class: "num" }, LP.t("ven.q"))]
                  : dom("th", { class: "num" }, LP.t("imp.15"))
              )
            ),
            dom(
              "tbody",
              null,
              rows.map(function (f) {
                return dom(
                  "tr",
                  null,
                  dom("td", null, f.nombre),
                  isProduct ? dom("td", { class: "num" }, f.cajas) : null,
                  dom("td", { class: "num" }, U.dinero(f.total))
                );
              })
            )
          )
        )
      );
    }
    function byTotal(a, b) {
      return b.total - a.total || a.nombre.localeCompare(b.nombre);
    }
    dom.fill(
      el.querySelector("#v-totales"),
      sales.length
        ? [
            table(LP.t("ven.r"), days, function (a, b) {
              return b.nombre.localeCompare(a.nombre);
            }),
            table(LP.t("ven.s"), sellers, byTotal),
            LP.pers.modulo("zonas") ? table(LP.t("pers.1i"), zones, byTotal) : null,
            table(
              LP.t("ven.t"),
              products,
              function (a, b) {
                return b.cajas - a.cajas || byTotal(a, b);
              },
              true
            ),
          ]
        : dom("p", { class: "sub mt" }, LP.t("ven.u"))
    );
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
      dom.fill(
        el,
        dom(
          "div",
          { class: "tarjeta" },
          ui.vacio(LP.t("ven.w"), LP.t("ven.x"), dom("a", { class: "btn", href: "#/ventas" }, LP.t("ven.y")))
        )
      );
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
      dom("a", { class: "btn btn-secundario", href: "#/ventas" }, IC.atras, LP.t("perm.h"))
    );
    var acc = [];
    acc.push(
      dom(
        "button",
        { type: "button", class: "btn btn-primario", "data-a": "recibo" },
        IC.imprimir,
        isQuote ? LP.t("ven.z") : LP.t("ven.10")
      )
    );
    if (!isQuote && v.estado !== "anulada" && balance > 0 && LP.permisos.puedeCobrar(v))
      acc.push(dom("button", { type: "button", class: "btn btn-ok", "data-a": "pago" }, IC.pagos, LP.t("ven.11")));
    if (v.estado !== "anulada")
      acc.push(
        dom(
          "button",
          { type: "button", class: "btn", "data-a": "firma" },
          IC.firma,
          v.firma ? LP.t("ven.12") : LP.t("ven.13")
        )
      );
    if (!isQuote && D.canBeEdited(v))
      acc.push(dom("a", { class: "btn", href: "#/pos/editar/" + (v.id || "") }, IC.lapiz, LP.t("perf.6")));
    if (isQuote && v.estado !== "anulada")
      acc.push(dom("a", { class: "btn btn-azul", href: "#/pos/convertir/" + (v.id || "") }, LP.t("ven.14")));
    acc.push(dom("a", { class: "btn", href: "#/pos/duplicar/" + (v.id || "") }, LP.t("ven.15")));
    if (v.estado !== "anulada" && LP.permisos.canVoid())
      acc.push(
        dom("button", { type: "button", class: "btn btn-peligro-borde", "data-a": "anular" }, IC.basura, LP.t("ven.16"))
      );

    var c = D.cliente(v.clienteId);
    var payments = D.salePayments(v.id);
    var h = [];
    if (v.bajoLista)
      h.push(
        dom(
          "div",
          { class: "aviso-caja aviso mb", "data-bajo-lista": "" },
          IC.alerta,
          dom(
            "span",
            null,
            LP.t("ven.17") +
              " " +
              (v.precioEspecialAplicado ? LP.t("ven.18") + " " : "") +
              (v.cambioManualPrecio ? LP.t("ven.19") + " " : "") +
              (!v.precioEspecialAplicado && !v.cambioManualPrecio ? LP.t("ven.1a") : "")
          )
        )
      );
    if (v.precioSinLista)
      h.push(
        dom(
          "div",
          { class: "aviso-caja aviso mb", "data-alerta-precio": "" },
          IC.alerta,
          dom("span", null, LP.t("psl.detalle"))
        )
      );
    if (v.estado === "anulada")
      h.push(
        dom(
          "div",
          { class: "aviso-caja peligro mb" },
          IC.alerta,
          dom(
            "span",
            null,
            LP.t("ven.1b") +
              " " +
              U.dateTime(v.anuladaEn) +
              (v.motivoAnulacion ? " " + LP.t("ven.1c") + " " + (v.motivoAnulacion || "") : "") +
              LP.t("ven.1d")
          )
        )
      );
    if (isQuote && v.convertidaA) {
      var cv = D.venta(v.convertidaA);
      h.push(
        dom(
          "div",
          { class: "aviso-caja info mb" },
          LP.t("ven.1e") + " ",
          cv ? dom("a", { href: "#/ventas/" + (cv.id || "") }, LP.t("ven.1f"), cv.ticket) : "venta",
          "."
        )
      );
    }
    if (v.ticketProvisional && !isQuote)
      h.push(dom("div", { class: "aviso-caja aviso mb" }, IC.alerta, dom("span", null, LP.t("ven.1g"))));
    h.push(dom("div", { class: "grupo-botones mb" }, acc));
    h.push(
      dom(
        "div",
        { class: "rejilla r3" },
        dom(
          "div",
          { class: "tarjeta indicador" },
          dom("span", { class: "etq" }, LP.t("imp.15")),
          dom("span", { class: "valor" }, U.dinero(v.total)),
          dom("span", { class: "det" }, D.cajasVenta(v), " " + LP.t("pl.cajas"))
        ),
        isQuote
          ? dom(
              "div",
              { class: "tarjeta indicador" },
              dom("span", { class: "etq" }, LP.t("ven.7")),
              dom("span", { class: "valor", style: "font-size:1.5rem" }, LP.t("imp.3")),
              dom("span", { class: "det" }, LP.t("ven.1h"))
            )
          : [
              dom(
                "div",
                { class: "tarjeta indicador" },
                dom("span", { class: "etq" }, LP.t.val("Pagado")),
                dom("span", { class: "valor verde" }, U.dinero(paid)),
                dom(
                  "span",
                  { class: "det" },
                  paid === 0 ? LP.t("ven.1i") : U.plural(payments.length, LP.t("fx.pago"), LP.t("fx.pagos"))
                )
              ),
              dom(
                "div",
                { class: "tarjeta indicador" },
                dom("span", { class: "etq" }, LP.t("ini.f")),
                dom(
                  "span",
                  { class: "valor" + (balance > 0 ? " rojo" : " verde") },
                  balance > 0 ? U.dinero(balance) : v.estado === "anulada" ? "—" : LP.t.val("Pagado")
                ),
                dom("span", { class: "det" }, LP.t.val(D.paymentState(v)))
              ),
            ],
        isQuote
          ? dom(
              "div",
              { class: "tarjeta indicador" },
              dom("span", { class: "etq" }, LP.t("ven.1j")),
              dom("span", { class: "valor", style: "font-size:1.5rem" }, v.cotizacion)
            )
          : null
      )
    );

    var cards = [];
    cards.push(
      dom(
        "div",
        { class: "tarjeta" },
        dom(
          "div",
          { class: "tarjeta-cab" },
          dom("h3", null, LP.t("pers.1")),
          c ? dom("a", { class: "btn btn-chico", href: "#/clientes/" + (c.id || "") }, LP.t("ven.1k")) : null
        ),
        dom("div", { class: "nombre-fila" }, LP.t.val(v.cliente.nombre)),
        dom("div", { class: "sub" }, [v.cliente.direccion, v.cliente.ciudad, v.cliente.cp].filter(Boolean).join(", ")),
        dom(
          "div",
          { class: "sub" },
          [LP.pers.modulo("zonas") && v.cliente.zona && LP.t("imp.y") + " " + v.cliente.zona, v.cliente.telefono]
            .filter(Boolean)
            .join(" · ")
        ),
        v.notas ? dom("p", { class: "mt-s" }, dom("b", null, LP.t("ven.1l")), " ", v.notas) : null
      )
    );
    if (!isQuote && v.entrega && LP.pers.modulo("entregas")) {
      cards.push(
        dom(
          "div",
          { class: "tarjeta" },
          dom(
            "div",
            { class: "tarjeta-cab" },
            dom("h3", null, LP.t("pos.p")),
            ui.opens("#/entregas")
              ? dom(
                  "a",
                  { class: "btn btn-chico", href: "#/entregas?fecha=" + (v.entrega.fecha || "") },
                  LP.t("ven.1m")
                )
              : null
          ),
          dom(
            "div",
            { class: "fila" },
            ui.insigniaEntrega(v.entrega.estado),
            dom("b", null, U.longDate(v.entrega.fecha))
          ),
          dom(
            "div",
            { class: "sub mt-s" },
            ui.truckName(v.entrega.camionId),
            " " + LP.t("ven.1n") + " " + (v.entrega.orden || "—")
          ),
          v.entrega.entregadoEn
            ? dom(
                "div",
                { class: "sub" },
                LP.t("app.p") +
                  " " +
                  U.dateTime(v.entrega.entregadoEn) +
                  (v.entrega.recibidoPor ? " " + LP.t("ven.1o") + " " + (v.entrega.recibidoPor || "") : "")
              )
            : null,
          v.entrega.nota ? dom("div", { class: "sub" }, LP.t("ven.1p") + " ", v.entrega.nota) : null
        )
      );
    } else
      cards.push(
        dom(
          "div",
          { class: "tarjeta" },
          dom("h3", null, LP.t("ven.13")),
          v.firma
            ? dom("img", { class: "firma-img mt-s", alt: LP.t("ven.13"), src: v.firma })
            : dom("p", { class: "sub mt-s" }, LP.t("ven.1q"))
        )
      );
    h.push(dom("div", { class: "rejilla r2 mt" }, cards));

    h.push(
      dom(
        "div",
        { class: "tarjeta mt" },
        dom("div", { class: "tarjeta-cab" }, dom("h3", null, LP.t("pers.d"))),
        dom(
          "div",
          { class: "tabla-env" },
          dom(
            "table",
            { class: "tabla" },
            dom(
              "thead",
              null,
              dom(
                "tr",
                null,
                dom("th", null, LP.t("pers.c")),
                dom("th", { class: "num" }, LP.t("pers.5")),
                dom("th", { class: "num" }, LP.t("ven.9")),
                dom("th", { class: "num" }, LP.t("com.17"))
              )
            ),
            dom(
              "tbody",
              null,
              v.lineas.map(function (l) {
                return dom(
                  "tr",
                  null,
                  dom(
                    "td",
                    null,
                    l.descripcion,
                    l.especial ? [" ", dom("span", { class: "insignia info" }, LP.t("pos.1j"))] : null,
                    l.origenPrecio === "sin_lista"
                      ? [" ", dom("span", { class: "insignia aviso", "data-alerta-precio": "" }, LP.t("psl.insignia"))]
                      : null
                  ),
                  dom("td", { class: "num" }, l.cajas),
                  dom("td", { class: "num" }, U.dinero(l.precio)),
                  dom("td", { class: "num negrita azul" }, U.dinero(l.cajas * l.precio))
                );
              })
            )
          )
        ),
        dom(
          "div",
          { class: "totales mt", style: "max-width:360px;margin-left:auto" },
          dom(
            "div",
            { class: "t-fila" },
            dom("span", null, LP.t("com.17")),
            dom("span", { class: "monto" }, U.dinero(v.subtotal))
          ),
          v.otrosCargos
            ? dom(
                "div",
                { class: "t-fila" },
                dom("span", null, LP.t("pos.k")),
                dom("span", { class: "monto" }, U.dinero(v.otrosCargos))
              )
            : null,
          v.descuento
            ? dom(
                "div",
                { class: "t-fila" },
                dom("span", null, LP.t("pos.l")),
                dom("span", { class: "monto" }, "-" + U.dinero(v.descuento))
              )
            : null,
          dom(
            "div",
            { class: "t-fila" },
            dom("span", null, LP.t("ven.2b")),
            dom("span", { class: "monto" }, U.dinero(v.iva))
          ),
          dom(
            "div",
            { class: "t-fila" },
            dom("span", null, LP.t("lista.d")),
            dom("span", { class: "monto" }, U.dinero(v.sodaTax))
          ),
          dom(
            "div",
            { class: "t-total" },
            dom("span", { class: "etq" }, LP.t("pos.34")),
            dom("span", { class: "monto", style: "font-size:1.75rem" }, U.dinero(v.total))
          )
        )
      )
    );

    if (!isQuote) {
      h.push(
        dom(
          "div",
          { class: "rejilla r2 mt" },
          dom(
            "div",
            { class: "tarjeta" },
            dom(
              "div",
              { class: "tarjeta-cab" },
              dom("h3", null, LP.t(v.estado === "anulada" ? "ven.pagosAnulados" : "ven.1r"))
            ),
            payments.length
              ? dom(
                  "div",
                  { class: "lista-filas" },
                  payments.map(function (x) {
                    var p = x.pago;
                    return ui.link("#/pagos/recibo/" + (p.id || ""), { class: "fila-lista" }, [
                      dom(
                        "div",
                        { class: "crece" },
                        dom("div", { class: "nombre-fila" }, p.recibo, " · " + LP.t.val(p.metodo)),
                        dom(
                          "div",
                          { class: "sub" },
                          U.dateTime(p.fecha) + (p.referencia ? " " + LP.t("ven.1s") + " " + (p.referencia || "") : "")
                        )
                      ),
                      dom(
                        "span",
                        { class: "negrita num " + (v.estado === "anulada" ? "terc" : "verde") },
                        U.dinero(x.monto)
                      ),
                    ]);
                  })
                )
              : dom("p", { class: "sub" }, LP.t("ven.1t"))
          ),
          dom(
            "div",
            { class: "tarjeta" },
            dom("h3", null, LP.t("ven.13")),
            v.firma
              ? [
                  dom("img", { class: "firma-img mt-s", alt: LP.t("ven.13"), src: v.firma }),
                  dom("div", { class: "sub" }, v.firmaNombre || ""),
                ]
              : dom("p", { class: "sub mt-s" }, LP.t("ven.1u"))
          )
        )
      );
    }
    dom.fill(el, h);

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
        extraNode: dom(
          "div",
          { class: "campo mt" },
          dom("label", { for: "anular-motivo" }, LP.t("ven.27") + (requiresReason ? LP.t("ven.28") : "opcional") + ")"),
          dom("input", { id: "anular-motivo", type: "text", placeholder: LP.t("ven.29") })
        ),
      }
    ).then(function (yes) {
      if (!yes) return;
      D.anularVenta(v.id, reason);
      ui.toast(LP.t("ven.2a"));
      ui.refrescar();
    });
  }
})();
