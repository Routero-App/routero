/* =====================================================================
   27-payments.js — Payments and Collections
   Routes: #/pagos   #/pagos/recibo/ID
   LP.pagosUI.registrar({ clienteId, ventaId, alTerminar }) opens "Record payment"
   from any screen. The payment is applied to the oldest tickets first
   (or first to the ticket it was opened from); the split can be changed.
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC;
  var METHODS = LP.i18n.vivo(function () {
    return ["Efectivo", "Cheque", "Zelle", "Tarjeta"];
  });
  var PER_PAGE = 40;
  var fh = { q: "", metodo: "", desde: "", hasta: "", anulados: false },
    pageH = 0,
    pageD = 0;

  function semaphore(days) {
    var d = U.plural(days, LP.t("cli.1v"), LP.t("ini.j"));
    if (days > 30) return dom("span", { class: "semaforo rojo" }, d, " " + LP.t("pag.1"));
    if (days >= 7) return dom("span", { class: "semaforo ambar" }, d, " " + LP.t("pag.2"));
    return dom("span", { class: "semaforo verde" }, d, " " + LP.t("pag.3"));
  }

  /* ------------------------------------------------------------------
     Registrar pago (ventana)
     ------------------------------------------------------------------ */
  function register(op) {
    op = op || {};
    if (!op.clienteId) {
      LP.comun.chooseCustomer({
        titulo: LP.t("pag.4"),
        permitirNuevo: false,
        alElegir: function (c) {
          op.clienteId = c.id;
          register(op);
        },
      });
      return;
    }
    var c = D.cliente(op.clienteId);
    if (LP.permisos && !LP.permisos.puede("cobro:registrar")) {
      ui.toast(LP.t("alm.z"), { tipo: "aviso" });
      return;
    }
    var tickets = D.payableTogether(c.id, op.ventaId); // only what this person can collect (the server rejects the rest)
    if (op.ventaId)
      tickets.sort(function (a, b) {
        return a.id === op.ventaId ? -1 : b.id === op.ventaId ? 1 : 0;
      });
    var totalBalance = tickets.reduce(function (s, v) {
      return s + D.saldoVenta(v);
    }, 0); // "Owes" is only what this payment can cover
    var st = { monto: null, metodo: "Efectivo", manual: false, apps: {} }; // apps: ventaId → centavos

    function distribute() {
      var rest = st.monto || 0;
      st.apps = {};
      tickets.forEach(function (v) {
        var m = Math.min(rest, D.saldoVenta(v));
        st.apps[v.id] = m;
        rest -= m;
      });
    }
    var m = ui.modal({
      titulo: LP.t("ven.11"),
      tam: "grande",
      contenido: [
        dom(
          "div",
          { class: "fila-entre" },
          dom(
            "div",
            null,
            dom("div", { class: "nombre-fila", style: "font-size:1.125rem" }, LP.t.val(c.nombre)),
            dom("div", { class: "sub" }, c.direccion || c.id)
          ),
          dom(
            "div",
            { class: "derecha" },
            dom("div", { class: "sub" }, LP.t("com.e")),
            dom(
              "div",
              { class: "negrita num " + (totalBalance > 0 ? "rojo" : "verde"), style: "font-size:1.5rem" },
              U.dinero(Math.max(0, totalBalance))
            )
          )
        ),
        c.formaPago === "Solo efectivo"
          ? dom("div", { class: "aviso-caja peligro mt-s" }, IC.alerta, dom("span", null, LP.t("pag.5")))
          : null,
        dom(
          "div",
          { class: "rejilla r2 mt" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "rp-monto" }, LP.t("pos.s")),
            dom(
              "div",
              { class: "entrada-dinero" },
              dom("input", {
                id: "rp-monto",
                inputmode: "decimal",
                placeholder: "0.00",
                style: "font-size:1.5rem;font-weight:800;min-height:60px",
                "data-autofocus": "",
              })
            ),
            dom(
              "div",
              { class: "grupo-botones mt-s" },
              dom(
                "button",
                { type: "button", class: "btn btn-chico", "data-monto": "saldo", disabled: !(totalBalance > 0) },
                LP.t("pag.8")
              ),
              dom("button", { type: "button", class: "btn btn-chico", "data-monto": "10000" }, "$100"),
              dom("button", { type: "button", class: "btn btn-chico", "data-monto": "50000" }, "$500")
            )
          ),
          dom(
            "div",
            { class: "campo" },
            dom("span", { class: "etiqueta" }, LP.t("pag.9")),
            dom(
              "div",
              { class: "metodos", id: "rp-metodos", style: "grid-template-columns:repeat(2,1fr)" },
              METHODS.map(function (x) {
                return dom(
                  "button",
                  { type: "button", "data-met": x, class: x === "Efectivo" ? "activo" : "" },
                  LP.t.val(x)
                );
              })
            )
          )
        ),
        dom(
          "div",
          { class: "rejilla r2 mt" },
          dom(
            "div",
            { class: "campo", id: "rp-ref-c" },
            dom("label", { for: "rp-ref" }, LP.t("pos.t")),
            dom("input", { id: "rp-ref", placeholder: LP.t("pag.a") })
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "rp-nota" }, LP.t("inv.15")),
            dom("input", { id: "rp-nota", placeholder: LP.t("pag.b") })
          )
        ),
        dom(
          "div",
          { class: "fila-entre mt" },
          dom("p", { class: "seccion-titulo", style: "margin:0" }, LP.t("pag.c")),
          dom("button", { type: "button", class: "btn btn-chico", id: "rp-auto" }, LP.t("pag.d"))
        ),
        dom("div", { id: "rp-tickets", class: "mt-s" }),
        dom("div", { id: "rp-resumen", class: "mt-s" }),
      ],
      botones: [
        { texto: LP.t("app.a") },
        { texto: LP.t("pag.e"), clase: "btn-primario", id: "rp-guardar", accion: save },
      ],
    });
    var el = m.el;
    function paintTickets() {
      dom.fill(
        el.querySelector("#rp-tickets"),
        tickets.length
          ? dom(
              "div",
              { class: "tabla-env" },
              dom(
                "table",
                { class: "tabla tabla-variantes" },
                dom(
                  "thead",
                  null,
                  dom(
                    "tr",
                    null,
                    dom("th", null, LP.t("imp.w")),
                    dom("th", null, LP.t("pos.q")),
                    dom("th", { class: "num" }, LP.t("ini.f")),
                    dom("th", null, LP.t("cli.2l"))
                  )
                ),
                dom(
                  "tbody",
                  null,
                  tickets.map(function (v) {
                    return dom(
                      "tr",
                      null,
                      dom(
                        "td",
                        { class: "negrita" },
                        "#",
                        v.ticket,
                        v.id === op.ventaId ? [" ", ui.insignia(LP.t("com.s"), "info")] : null
                      ),
                      dom(
                        "td",
                        null,
                        U.shortDate(v.fecha),
                        dom("div", { class: "sub" }, U.daysSince(v.fecha), " " + LP.t("ini.j"))
                      ),
                      dom("td", { class: "num" }, U.dinero(D.saldoVenta(v))),
                      dom(
                        "td",
                        { class: "c-dinero" },
                        dom(
                          "div",
                          { class: "entrada-dinero" },
                          dom("input", {
                            "data-app": v.id,
                            inputmode: "decimal",
                            value: st.apps[v.id] ? U.centsToText(st.apps[v.id]) : "",
                            placeholder: "0.00",
                            "aria-label": LP.t("pag.apl", { n: v.ticket }),
                          })
                        )
                      )
                    );
                  })
                )
              )
            )
          : dom("p", { class: "sub" }, LP.t("pag.sinTickets"))
      );
    }
    function applied() {
      return Object.keys(st.apps).reduce(function (s, k) {
        return s + (st.apps[k] || 0);
      }, 0);
    }
    /** Why this payment can't be saved yet ("" = it can). Shown under the amount only when the person tries to save. */
    function pending() {
      var amount = st.monto || 0,
        used = applied();
      if (!amount) return LP.t("pag.n");
      if (used > amount) return LP.t("pag.h");
      // a payment is kept only as amounts applied to tickets: a leftover would vanish on the next sync (tester, Dec 18)
      if (amount > used) return LP.t("pag.sobra", { sobra: U.dinero(amount - used), max: U.dinero(used) });
      return "";
    }
    function summary() {
      LP.comun.limpiarErrores(el);
      var used = applied();
      var amount = st.monto || 0,
        extra = amount - used;
      var h = [
        dom("div", { class: "t-fila" }, dom("span", null, LP.t("pag.g")), dom("b", { class: "num" }, U.dinero(used))),
      ];
      if (used > amount) h.push(dom("div", { class: "aviso-caja peligro" }, LP.t("pag.h")));
      var box = el.querySelector("#rp-resumen");
      dom.fill(box, h);
      if (extra > 0) {
        var av = document.createElement("div");
        av.classList.add("aviso-caja", "peligro");
        av.id = "rp-sobra";
        var tx = document.createElement("span");
        tx.textContent = pending();
        av.append(tx);
        box.append(av);
      }
    }
    el.querySelector("#rp-monto").addEventListener("input", function (ev) {
      var c2 = U.aCentavos(ev.target.value);
      st.monto = c2 && c2 > 0 ? c2 : 0;
      if (!st.manual) {
        distribute();
        paintTickets();
      }
      summary();
    });
    el.querySelector("#rp-tickets").addEventListener("input", function (ev) {
      var id = ev.target.getAttribute("data-app");
      if (!id) return;
      var c2 = U.aCentavos(ev.target.value),
        v = D.venta(id);
      st.apps[id] = Math.max(0, Math.min(c2 || 0, D.saldoVenta(v)));
      st.manual = true;
      summary();
    });
    el.querySelector("#rp-auto").onclick = function () {
      st.manual = false;
      distribute();
      paintTickets();
      summary();
    };
    ui.al(el, "click", "[data-monto]", function (b) {
      var x = b.getAttribute("data-monto");
      st.monto = x === "saldo" ? Math.max(0, totalBalance) : +x;
      el.querySelector("#rp-monto").value = U.centsToText(st.monto);
      st.manual = false;
      distribute();
      paintTickets();
      summary();
    });
    ui.al(el, "click", "[data-met]", function (b) {
      st.metodo = b.getAttribute("data-met");
      el.querySelectorAll("[data-met]").forEach(function (x) {
        x.classList.toggle("activo", x === b);
      });
      el.querySelector("#rp-ref-c").classList.toggle("oculto", st.metodo === "Efectivo");
    });
    el.querySelector("#rp-ref-c").classList.add("oculto");
    if (op.ventaId) {
      // from a ticket: its balance is proposed
      var vt = D.venta(op.ventaId);
      st.monto = Math.max(0, D.saldoVenta(vt));
      el.querySelector("#rp-monto").value = st.monto ? U.centsToText(st.monto) : "";
    }
    distribute();
    paintTickets();
    summary();

    function save() {
      var missing = pending();
      if (missing) {
        LP.comun.marcarError(el.querySelector("#rp-monto"), missing);
        return false;
      }
      var apps = tickets
        .filter(function (v) {
          return st.apps[v.id] > 0;
        })
        .map(function (v) {
          return { ventaId: v.id, ticket: v.ticket, monto: st.apps[v.id] };
        });
      var p;
      try {
        p = D.registrarPago({
          clienteId: c.id,
          monto: st.monto,
          metodo: st.metodo,
          referencia: el.querySelector("#rp-ref").value.trim(),
          nota: el.querySelector("#rp-nota").value.trim(),
          aplicaciones: apps,
        });
      } catch (e) {
        ui.toast(e.message, { tipo: "aviso", ms: 5000 });
        return false;
      }
      LP.nativo.vibrar("listo");
      ui.toast(LP.t("pag.o") + " " + p.recibo + " · " + U.dinero(p.monto), { done: true });
      setTimeout(function () {
        if (op.alTerminar) op.alTerminar(p);
        else ui.refrescar();
        LP.impresion.vistaPrevia({ tipo: "pago", id: p.id }, { titulo: LP.t("imp.5") + " " + p.recibo });
      }, 20);
    }
    return m;
  }
  LP.pagosUI = { registrar: register };

  /* ------------------------------------------------------------------ */
  LP.pantallas.pagos = {
    render: function (el, args) {
      if (args[0] === "recibo" && args[1]) return paymentReceipt(el, args[1]);
      main(el);
    },
  };

  function main(el) {
    var debtors = [],
      portfolio = 0,
      owes = D.receivables();
    D.clientes().forEach(function (c) {
      var x = owes(c.id);
      if (x.saldo > 0) {
        portfolio += x.saldo;
        debtors.push({ c: c, s: x.saldo, d: x.dias, n: x.ventas.length, cobrable: x.cobrable });
      }
    });
    debtors.sort(function (a, b) {
      return b.d - a.d || b.s - a.s;
    });
    ui.encabezado(
      LP.t("app.3"),
      debtors.length + " " + LP.voc("cliente", { plural: true }) + " " + LP.t("pag.p"),
      LP.permisos.puede("cobro:registrar")
        ? dom("button", { type: "button", class: "btn btn-primario", "data-a": "registrar" }, IC.pagos, LP.t("ven.11"))
        : null,
      function (b, a) {
        if (a === "registrar") register({});
      }
    );
    var expired = debtors
      .filter(function (x) {
        return x.d > 30;
      })
      .reduce(function (s, x) {
        return s + x.s;
      }, 0);
    var h = [
      dom(
        "div",
        { class: "rejilla r2" },
        dom(
          "div",
          { class: "tarjeta indicador" },
          dom("span", { class: "etq" }, LP.t("pag.q")),
          dom("span", { class: "valor rojo" }, U.dinero(portfolio)),
          dom("span", { class: "det" }, debtors.length, " " + LP.t("pl.clientes"))
        ),
        dom(
          "div",
          { class: "tarjeta indicador" },
          dom("span", { class: "etq" }, LP.t("pag.r")),
          dom("span", { class: "valor" + (expired ? " rojo" : "") }, U.dinero(expired))
        )
      ),
    ];
    h.push(
      dom(
        "div",
        { class: "tarjeta mt" },
        dom(
          "div",
          { class: "tarjeta-cab" },
          dom("h3", null, LP.t("pag.t")),
          dom("span", { class: "sub" }, LP.t("pag.u"))
        ),
        debtors.length ? dom("div", { id: "pd-lista" }) : null
      )
    );
    h.push(
      dom(
        "div",
        { class: "tarjeta mt" },
        dom("div", { class: "tarjeta-cab" }, dom("h3", null, LP.t("pag.10"))),
        LP.syncEntidad && LP.syncEntidad.historyNotice ? LP.syncEntidad.historyNotice(fh.desde) : null,
        dom(
          "div",
          { class: "buscador" },
          IC.buscar,
          dom("input", { type: "search", id: "ph-q", placeholder: LP.t("pag.11"), value: fh.q })
        ),
        dom(
          "div",
          { class: "chips mt-s", id: "ph-f" },
          dom(
            "select",
            { class: "chip", "data-f": "metodo", "aria-label": LP.t("pag.9") },
            ui.opciones(
              METHODS.map(function (e) {
                return { v: e, t: LP.t.val(e) };
              }),
              fh.metodo,
              LP.t("pag.12")
            )
          ),
          dom(
            "label",
            { class: "chip" },
            LP.t("com.4") + " ",
            dom("input", {
              type: "date",
              "data-f": "desde",
              value: fh.desde,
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
              value: fh.hasta,
              style: "border:0;background:transparent;min-height:40px",
            })
          ),
          dom(
            "label",
            { class: "chip" },
            dom("input", {
              type: "checkbox",
              "data-f": "anulados",
              checked: fh.anulados,
              style: "width:20px;height:20px",
            }),
            " " + LP.t("pag.13")
          )
        ),
        dom("div", { id: "ph-lista", class: "mt" })
      )
    );
    dom.fill(el, h);
    if (!debtors.length)
      el.querySelector(".tarjeta-cab").parentNode.append(
        LP.comun.vacio({ icono: "monedas", titulo: LP.t("vacio.deuda.t"), texto: LP.t("vacio.deuda.x") })
      );
    function paintDebtors() {
      // a collection can leave fewer pages than the one being looked at
      pageD = Math.max(0, Math.min(pageD, Math.ceil(debtors.length / PER_PAGE) - 1));
      dom.fill(el.querySelector("#pd-lista"), [
        dom(
          "div",
          { class: "lista-filas" },
          debtors.slice(pageD * PER_PAGE, (pageD + 1) * PER_PAGE).map(function (x) {
            return dom(
              "div",
              { class: "fila-lista" },
              dom(
                "div",
                { class: "crece" },
                ui.link("#/clientes/" + (x.c.id || ""), { class: "nombre-fila" }, LP.t.val(x.c.nombre)),
                dom(
                  "div",
                  { class: "sub" },
                  x.c.direccion,
                  " · " + U.plural(x.n, LP.t("fx.ticket"), LP.t("fx.tickets"))
                ),
                semaphore(x.d)
              ),
              dom("span", { class: "rojo negrita num", style: "font-size:1.125rem" }, U.dinero(x.s)),
              LP.permisos.puede("cobro:registrar") && x.cobrable
                ? dom("button", { type: "button", class: "btn btn-ok", "data-cobrar": x.c.id }, LP.t("imp.z"))
                : null
            );
          })
        ),
        LP.comun.paginador(pageD, debtors.length, PER_PAGE),
      ]);
    }
    function paintHist() {
      var r = D.pagos()
        .filter(function (p) {
          var d = U.dateKey(p.fecha);
          if (!fh.anulados && p.anulado) return false;
          if (fh.metodo && p.metodo !== fh.metodo) return false;
          if (fh.desde && d < fh.desde) return false;
          if (fh.hasta && d > fh.hasta) return false;
          return U.coincide([p.recibo, p.cliente.nombre, p.referencia, p.nota, p.metodo].join(" "), fh.q);
        })
        .sort(function (a, b) {
          return a.fecha < b.fecha ? 1 : -1;
        });
      var chunk = r.slice(pageH * PER_PAGE, (pageH + 1) * PER_PAGE);
      dom.fill(
        el.querySelector("#ph-lista"),
        r.length
          ? [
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
                      dom("th", null, LP.t("pag.14")),
                      dom("th", null, LP.t("pers.1")),
                      dom("th", { class: "ocultar-movil" }, LP.t("pos.q")),
                      dom("th", null, LP.t("pag.9")),
                      dom("th", { class: "num" }, LP.t("pag.15"))
                    )
                  ),
                  dom(
                    "tbody",
                    null,
                    chunk.map(function (p) {
                      return dom(
                        "tr",
                        { class: "clic", "data-pago": p.id },
                        dom(
                          "td",
                          { class: "negrita" },
                          p.recibo,
                          ui.provisional(p.reciboProvisional),
                          LP.comun.insigniaPrueba(p)
                        ),
                        dom(
                          "td",
                          null,
                          dom("div", { class: "nombre-fila" }, LP.t.val(p.cliente.nombre)),
                          dom(
                            "div",
                            { class: "sub" },
                            p.aplicaciones
                              .map(function (a) {
                                return "#" + a.ticket;
                              })
                              .join(", ")
                          )
                        ),
                        dom("td", { class: "ocultar-movil" }, U.dateTime(p.fecha)),
                        dom(
                          "td",
                          null,
                          LP.t.val(p.metodo),
                          p.referencia ? dom("div", { class: "sub" }, p.referencia) : null
                        ),
                        dom(
                          "td",
                          { class: "num" },
                          p.anulado
                            ? [
                                ui.insignia(LP.t("cli.2f"), "neutro"),
                                " ",
                                dom("s", { class: "terc" }, U.dinero(p.monto)),
                              ]
                            : dom("span", { class: "verde negrita" }, U.dinero(p.monto))
                        )
                      );
                    })
                  )
                )
              ),
              LP.comun.paginador(pageH, r.length, PER_PAGE),
            ]
          : null
      );
      if (!r.length)
        el.querySelector("#ph-lista").replaceChildren(
          LP.comun.emptyListing(
            !!(fh.q || fh.metodo || fh.desde || fh.hasta || fh.anulados),
            { icono: "monedas", titulo: LP.t("vacio.pag.t"), texto: LP.t("vacio.pag.x") },
            function () {
              fh.q = fh.metodo = fh.desde = fh.hasta = "";
              fh.anulados = false;
              pageH = 0;
              ui.refrescar();
            }
          )
        );
    }
    el.querySelector("#ph-q").addEventListener(
      "input",
      U.debounce(function (ev) {
        fh.q = ev.target.value;
        pageH = 0;
        paintHist();
      }, 150)
    );
    el.querySelector("#ph-f").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f");
      if (!f) return;
      fh[f] = ev.target.type === "checkbox" ? ev.target.checked : ev.target.value;
      pageH = 0;
      paintHist();
    });
    ui.al(el, "click", "[data-cobrar]", function (b) {
      register({ clienteId: b.getAttribute("data-cobrar") });
    });
    ui.al(el, "click", "tr[data-pago]", function (tr) {
      ui.ir("pagos/recibo/" + tr.getAttribute("data-pago"));
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      var to = +b.getAttribute("data-pagina");
      if (b.closest("#pd-lista")) {
        pageD = to;
        paintDebtors();
      } else {
        pageH = to;
        paintHist();
      }
    });
    if (debtors.length) paintDebtors();
    paintHist();
  }

  function paymentReceipt(el, id) {
    var p = D.pago(id);
    if (!p) {
      ui.encabezado(LP.t("pag.14"), "");
      dom.fill(
        el,
        dom(
          "div",
          { class: "tarjeta" },
          ui.vacio(LP.t("pag.18"), "", dom("a", { class: "btn", href: "#/pagos" }, LP.t("login.12")))
        )
      );
      return;
    }
    ui.encabezado(
      LP.t("pag.14") + " " + p.recibo,
      U.dateTime(p.fecha) + " · " + LP.t.val(p.metodo) + (p.anulado ? " " + LP.t("pag.19") : ""),
      dom("a", { class: "btn btn-secundario", href: "#/pagos" }, IC.atras, LP.t("cli.2e"))
    );
    dom.fill(el, [
      p.reciboProvisional
        ? dom("div", { class: "aviso-caja aviso mb" }, IC.alerta, dom("span", null, LP.t("pag.1a")))
        : null,
      p.anulado
        ? dom(
            "div",
            { class: "aviso-caja peligro mb" },
            IC.alerta,
            dom(
              "span",
              null,
              LP.t("pag.1b") +
                " " +
                U.dateTime(p.anuladoEn) +
                (p.motivoAnulacion ? " · " + (p.motivoAnulacion || "") : "") +
                LP.t("pag.1c")
            )
          )
        : null,
      dom(
        "div",
        { class: "grupo-botones mb" },
        dom("button", { type: "button", class: "btn btn-primario", "data-a": "ver" }, IC.imprimir, LP.t("pag.1d")),
        D.canVoidPayment(p)
          ? dom("button", { type: "button", class: "btn btn-peligro-borde", "data-a": "anular" }, LP.t("pag.1e"))
          : null
      ),
      dom(
        "div",
        { class: "rejilla r2" },
        dom(
          "div",
          { class: "tarjeta" },
          dom(
            "div",
            { class: "indicador", style: "min-height:0" },
            dom("span", { class: "etq" }, LP.t("pag.15")),
            dom("span", { class: "valor verde" }, U.dinero(p.monto))
          ),
          dom(
            "dl",
            { class: "ficha-datos mt" },
            dom("dt", null, LP.t("pers.1")),
            dom("dd", null, ui.link("#/clientes/" + (p.clienteId || ""), {}, LP.t.val(p.cliente.nombre))),
            dom("dt", null, LP.t("pag.9")),
            dom("dd", null, LP.t.val(p.metodo)),
            p.referencia ? [dom("dt", null, LP.t("pos.t")), dom("dd", null, p.referencia)] : null,
            p.nota ? [dom("dt", null, LP.t("inv.15")), dom("dd", null, p.nota)] : null,
            dom("dt", null, LP.t("pers.a")),
            dom("dd", null, p.vendedor || "—"),
            p.cambio
              ? [dom("dt", null, LP.t("pag.1f")), dom("dd", null, U.dinero(p.recibido) + " / " + U.dinero(p.cambio))]
              : null
          )
        ),
        dom(
          "div",
          { class: "tarjeta" },
          dom("h3", null, LP.t("pag.1g")),
          dom(
            "div",
            { class: "lista-filas mt-s" },
            p.aplicaciones.map(function (a) {
              return dom(
                ui.opens("#/ventas/" + a.ventaId) ? "a" : "div",
                {
                  class: "fila-lista",
                  href: ui.opens("#/ventas/" + a.ventaId) ? "#/ventas/" + (a.ventaId || "") : null,
                },
                dom(
                  "span",
                  { class: "crece negrita" },
                  LP.t("alm.n"),
                  a.ticket,
                  ui.provisional((D.venta(a.ventaId) || {}).ticketProvisional)
                ),
                dom("span", { class: "num negrita" }, U.dinero(a.monto))
              );
            })
          )
        )
      ),
    ]);
    ui.al(el, "click", "[data-a]", function (b) {
      if (b.getAttribute("data-a") === "ver") LP.impresion.vistaPrevia({ tipo: "pago", id: p.id });
      else
        ui.confirmar(
          LP.t("pag.1j") + " " + LP.t("fx.pagoDe", { recibo: p.recibo, monto: U.dinero(p.monto) }) + LP.t("pag.1k"),
          { titulo: LP.t("pag.1e"), textoSi: LP.t("ven.25"), peligro: true }
        ).then(function (yes) {
          if (!yes) return;
          try {
            D.anularPago(p.id);
          } catch (e) {
            ui.toast(e.message, { tipo: "aviso", titulo: LP.t("pag.1e") });
            return;
          }
          ui.toast(LP.t("pag.1l"));
          ui.refrescar();
        });
    });
  }
})();
