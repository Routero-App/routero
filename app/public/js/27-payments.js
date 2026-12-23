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
    pageH = 0;

  function semaphore(days) {
    var d = U.plural(days, LP.t("cli.1v"), LP.t("ini.j"));
    if (days > 30) return '<span class="semaforo rojo">' + d + " " + LP.t("pag.1") + "</span>";
    if (days >= 7) return '<span class="semaforo ambar">' + d + " " + LP.t("pag.2") + "</span>";
    return '<span class="semaforo verde">' + d + " " + LP.t("pag.3") + "</span>";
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
    var tickets = D.ventasCobrables(c.id); // only the tickets this person can collect (the server rejects the rest)
    if (op.ventaId)
      tickets.sort(function (a, b) {
        return a.id === op.ventaId ? -1 : b.id === op.ventaId ? 1 : 0;
      });
    var totalBalance =
      tickets.length === D.salesWithBalance(c.id).length
        ? D.saldoCliente(c.id)
        : tickets.reduce(function (s, v) {
            return s + D.saldoVenta(v);
          }, 0); // when they can't collect all of it, "Owes" is only what they can collect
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
      html:
        '<div class="fila-entre"><div><div class="nombre-fila" style="font-size:1.125rem">' +
        esc(LP.t.val(c.nombre)) +
        '</div><div class="sub">' +
        esc(c.direccion || c.id) +
        "</div></div>" +
        '<div class="derecha"><div class="sub">' +
        LP.t("com.e") +
        '</div><div class="negrita num ' +
        (totalBalance > 0 ? "rojo" : "verde") +
        '" style="font-size:1.5rem">' +
        U.dinero(Math.max(0, totalBalance)) +
        "</div></div></div>" +
        (c.formaPago === "Solo efectivo"
          ? '<div class="aviso-caja peligro mt-s">' + IC.alerta + "<span>" + LP.t("pag.5") + "</span></div>"
          : "") +
        (D.customerCredit(c.id) > 0 && tickets.length
          ? '<div class="aviso-caja info mt-s"><span>' +
            LP.t("cli.1x") +
            " " +
            U.dinero(D.customerCredit(c.id)) +
            " " +
            LP.t("pag.6") +
            '</span><button type="button" class="btn btn-chico" id="rp-afavor">' +
            LP.t("pag.7") +
            "</button></div>"
          : "") +
        '<div class="rejilla r2 mt"><div class="campo"><label for="rp-monto">' +
        LP.t("pos.s") +
        '</label><div class="entrada-dinero"><input id="rp-monto" inputmode="decimal" placeholder="0.00" style="font-size:1.5rem;font-weight:800;min-height:60px" data-autofocus></div>' +
        '<div class="grupo-botones mt-s"><button type="button" class="btn btn-chico" data-monto="saldo"' +
        (totalBalance > 0 ? "" : " disabled") +
        ">" +
        LP.t("pag.8") +
        '</button><button type="button" class="btn btn-chico" data-monto="10000">$100</button><button type="button" class="btn btn-chico" data-monto="50000">$500</button></div></div>' +
        '<div class="campo"><span class="etiqueta">' +
        LP.t("pag.9") +
        '</span><div class="metodos" id="rp-metodos" style="grid-template-columns:repeat(2,1fr)">' +
        METHODS.map(function (x) {
          return (
            '<button type="button" data-met="' +
            x +
            '" class="' +
            (x === "Efectivo" ? "activo" : "") +
            '">' +
            esc(LP.t.val(x)) +
            "</button>"
          );
        }).join("") +
        "</div></div></div>" +
        '<div class="rejilla r2 mt"><div class="campo" id="rp-ref-c"><label for="rp-ref">' +
        LP.t("pos.t") +
        '</label><input id="rp-ref" placeholder="' +
        esc(LP.t("pag.a")) +
        '"></div>' +
        '<div class="campo"><label for="rp-nota">' +
        LP.t("inv.15") +
        '</label><input id="rp-nota" placeholder="' +
        esc(LP.t("pag.b")) +
        '"></div></div>' +
        '<div class="fila-entre mt"><p class="seccion-titulo" style="margin:0">' +
        LP.t("pag.c") +
        '</p><button type="button" class="btn btn-chico" id="rp-auto">' +
        LP.t("pag.d") +
        "</button></div>" +
        '<div id="rp-tickets" class="mt-s"></div><div id="rp-resumen" class="mt-s"></div>',
      botones: [
        { texto: LP.t("app.a") },
        { texto: LP.t("pag.e"), clase: "btn-primario", id: "rp-guardar", accion: save },
      ],
    });
    var el = m.el,
      inRoutero = !!(LP.syncEntidad && LP.syncEntidad.activo());
    function paintTickets() {
      el.querySelector("#rp-tickets").innerHTML = tickets.length
        ? '<div class="tabla-env"><table class="tabla tabla-variantes"><thead><tr><th>' +
          LP.t("imp.w") +
          "</th><th>" +
          LP.t("pos.q") +
          '</th><th class="num">' +
          LP.t("ini.f") +
          "</th><th>" +
          LP.t("cli.2l") +
          "</th></tr></thead><tbody>" +
          tickets
            .map(function (v) {
              return (
                '<tr><td class="negrita">#' +
                v.ticket +
                (v.id === op.ventaId ? " " + ui.insignia(LP.t("com.s"), "info") : "") +
                "</td><td>" +
                esc(U.shortDate(v.fecha)) +
                '<div class="sub">' +
                U.daysSince(v.fecha) +
                " " +
                LP.t("ini.j") +
                '</div></td><td class="num">' +
                U.dinero(D.saldoVenta(v)) +
                "</td>" +
                '<td class="c-dinero"><div class="entrada-dinero"><input data-app="' +
                esc(v.id) +
                '" inputmode="decimal" value="' +
                (st.apps[v.id] ? U.centsToText(st.apps[v.id]) : "") +
                '" placeholder="0.00" aria-label="' +
                esc(LP.t("pag.apl", { n: v.ticket })) +
                '"></div></td></tr>'
              );
            })
            .join("") +
          "</tbody></table></div>"
        : '<p class="sub">' + LP.t(inRoutero ? "pag.sinTickets" : "pag.f") + "</p>";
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
      // Routero keeps a payment only as amounts applied to tickets: a leftover would vanish on the next sync (tester, Dec 18)
      if (inRoutero && amount > used)
        return LP.t("pag.sinCredito", { sobra: U.dinero(amount - used), max: U.dinero(used) });
      return "";
    }
    function summary() {
      LP.comun.limpiarErrores(el);
      var used = applied();
      var amount = st.monto || 0,
        extra = amount - used;
      var h = '<div class="t-fila"><span>' + LP.t("pag.g") + '</span><b class="num">' + U.dinero(used) + "</b></div>";
      var withoutCredit = inRoutero && extra > 0;
      if (used > amount) h += '<div class="aviso-caja peligro">' + LP.t("pag.h") + "</div>";
      else if (extra > 0 && !withoutCredit)
        h +=
          '<div class="aviso-caja aviso">' +
          IC.alerta +
          '<span style="flex:1">' +
          LP.t("pag.i") +
          " " +
          U.dinero(extra) +
          " " +
          LP.t("pag.j") +
          "</span></div>" +
          '<label class="casilla mt-s"><input type="checkbox" id="rp-favor"> ' +
          LP.t("pag.k") +
          " " +
          U.dinero(extra) +
          " " +
          LP.t("pag.l") +
          "</label>";
      var box = el.querySelector("#rp-resumen");
      box.innerHTML = h;
      if (withoutCredit) {
        var av = document.createElement("div");
        av.classList.add("aviso-caja", "peligro");
        av.id = "rp-sin-credito";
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
    var bf = el.querySelector("#rp-afavor");
    if (bf)
      bf.onclick = function () {
        var t = D.aplicarAFavor(c.id);
        ui.toast(LP.t("cli.2m") + " " + U.dinero(t) + " " + LP.t("pag.m"));
        m.cerrar();
        if (D.saldoCliente(c.id) > 0) register(op);
        else if (op.alTerminar) op.alTerminar();
        else ui.refrescar();
      };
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
      var credit = el.querySelector("#rp-favor");
      var p;
      try {
        p = D.registrarPago({
          clienteId: c.id,
          monto: st.monto,
          metodo: st.metodo,
          referencia: el.querySelector("#rp-ref").value.trim(),
          nota: el.querySelector("#rp-nota").value.trim(),
          aplicaciones: apps,
          aFavor: credit ? credit.checked : false,
        });
      } catch (e) {
        ui.toast(e.message, { tipo: "aviso", ms: 5000 });
        return false;
      }
      ui.toast(LP.t("pag.o") + " " + p.recibo + " · " + U.dinero(p.monto));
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
      credit = 0,
      withCredit = [];
    D.clientes().forEach(function (c) {
      var s = D.saldoCliente(c.id),
        f = D.customerCredit(c.id);
      if (s > 0) {
        portfolio += s;
        debtors.push({ c: c, s: s, d: D.customerAge(c.id), n: D.salesWithBalance(c.id).length });
      }
      if (f > 0) {
        credit += f;
        withCredit.push({ c: c, f: f, abiertos: D.salesWithBalance(c.id).length });
      }
    });
    debtors.sort(function (a, b) {
      return b.d - a.d || b.s - a.s;
    });
    ui.encabezado(
      LP.t("app.3"),
      debtors.length + " " + LP.voc("cliente", { plural: true }) + " " + LP.t("pag.p"),
      LP.permisos.puede("cobro:registrar")
        ? '<button type="button" class="btn btn-primario" data-a="registrar">' + IC.pagos + LP.t("ven.11") + "</button>"
        : "",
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
    var h =
      '<div class="rejilla r3"><div class="tarjeta indicador"><span class="etq">' +
      LP.t("pag.q") +
      '</span><span class="valor rojo">' +
      U.dinero(portfolio) +
      '</span><span class="det">' +
      debtors.length +
      " " +
      LP.t("pl.clientes") +
      "</span></div>" +
      '<div class="tarjeta indicador"><span class="etq">' +
      LP.t("pag.r") +
      '</span><span class="valor' +
      (expired ? " rojo" : "") +
      '">' +
      U.dinero(expired) +
      "</span></div>" +
      '<div class="tarjeta indicador"><span class="etq">' +
      LP.t("pag.s") +
      '</span><span class="valor verde">' +
      U.dinero(credit) +
      "</span></div></div>";
    h +=
      '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>' +
      LP.t("pag.t") +
      '</h3><span class="sub">' +
      LP.t("pag.u") +
      "</span></div>" +
      (debtors.length
        ? '<div class="lista-filas">' +
          debtors
            .map(function (x) {
              return (
                '<div class="fila-lista"><div class="crece"><a class="nombre-fila" href="#/clientes/' +
                esc(x.c.id) +
                '">' +
                esc(LP.t.val(x.c.nombre)) +
                '</a><div class="sub">' +
                esc(x.c.direccion) +
                " · " +
                U.plural(x.n, LP.t("fx.ticket"), LP.t("fx.tickets")) +
                "</div>" +
                semaphore(x.d) +
                "</div>" +
                '<span class="rojo negrita num" style="font-size:1.125rem">' +
                U.dinero(x.s) +
                "</span>" +
                (LP.permisos.puede("cobro:registrar") && D.ventasCobrables(x.c.id).length
                  ? '<button type="button" class="btn btn-ok" data-cobrar="' +
                    esc(x.c.id) +
                    '">' +
                    LP.t("imp.z") +
                    "</button>"
                  : "") +
                "</div>"
              );
            })
            .join("") +
          "</div>"
        : "") +
      "</div>";
    if (withCredit.length) {
      h +=
        '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>' +
        LP.t("pag.x") +
        '</h3><span class="sub">' +
        LP.t("pag.y") +
        '</span></div><div class="lista-filas">' +
        withCredit
          .map(function (x) {
            return (
              '<div class="fila-lista"><div class="crece"><a class="nombre-fila" href="#/clientes/' +
              esc(x.c.id) +
              '">' +
              esc(LP.t.val(x.c.nombre)) +
              '</a><div class="sub">' +
              (x.abiertos
                ? U.plural(x.abiertos, LP.t("pl.ticket_abierto"), LP.t("pl.tickets_abiertos"))
                : LP.t("pag.z")) +
              '</div></div><span class="verde negrita num" style="font-size:1.125rem">' +
              LP.t("pos.x") +
              " " +
              U.dinero(x.f) +
              "</span>" +
              (x.abiertos
                ? '<button type="button" class="btn btn-azul" data-afavor="' +
                  esc(x.c.id) +
                  '">' +
                  LP.t("cli.2l") +
                  "</button>"
                : "") +
              "</div>"
            );
          })
          .join("") +
        "</div></div>";
    }
    h +=
      '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>' +
      LP.t("pag.10") +
      "</h3></div>" +
      (LP.syncEntidad && LP.syncEntidad.historyNotice ? LP.syncEntidad.historyNotice(fh.desde) : "") +
      '<div class="buscador">' +
      IC.buscar +
      '<input type="search" id="ph-q" placeholder="' +
      esc(LP.t("pag.11")) +
      '" value="' +
      esc(fh.q) +
      '"></div>' +
      '<div class="chips mt-s" id="ph-f"><select class="chip" data-f="metodo" aria-label="' +
      esc(LP.t("pag.9")) +
      '">' +
      ui.opciones(
        METHODS.map(function (e) {
          return { v: e, t: LP.t.val(e) };
        }),
        fh.metodo,
        LP.t("pag.12")
      ) +
      "</select>" +
      '<label class="chip">' +
      LP.t("com.4") +
      ' <input type="date" data-f="desde" value="' +
      esc(fh.desde) +
      '" style="border:0;background:transparent;min-height:40px"></label>' +
      '<label class="chip">' +
      LP.t("ven.2") +
      ' <input type="date" data-f="hasta" value="' +
      esc(fh.hasta) +
      '" style="border:0;background:transparent;min-height:40px"></label>' +
      '<label class="chip"><input type="checkbox" data-f="anulados"' +
      (fh.anulados ? " checked" : "") +
      ' style="width:20px;height:20px"> ' +
      LP.t("pag.13") +
      '</label></div><div id="ph-lista" class="mt"></div></div>';
    el.innerHTML = h;
    if (!debtors.length)
      el.querySelector(".tarjeta-cab").parentNode.append(
        LP.comun.vacio({ icono: "monedas", titulo: LP.t("vacio.deuda.t"), texto: LP.t("vacio.deuda.x") })
      );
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
      el.querySelector("#ph-lista").innerHTML = r.length
        ? '<div class="tabla-env"><table class="tabla"><thead><tr><th>' +
          LP.t("pag.14") +
          "</th><th>" +
          LP.t("pers.1") +
          '</th><th class="ocultar-movil">' +
          LP.t("pos.q") +
          "</th><th>" +
          LP.t("pag.9") +
          '</th><th class="num">' +
          LP.t("pag.15") +
          "</th></tr></thead><tbody>" +
          chunk
            .map(function (p) {
              return (
                '<tr class="clic" data-pago="' +
                esc(p.id) +
                '"><td class="negrita">' +
                esc(p.recibo) +
                ui.provisional(p.reciboProvisional) +
                LP.comun.insigniaPrueba(p) +
                '</td><td><div class="nombre-fila">' +
                esc(LP.t.val(p.cliente.nombre)) +
                '</div><div class="sub">' +
                esc(
                  p.aplicaciones
                    .map(function (a) {
                      return "#" + a.ticket;
                    })
                    .join(", ")
                ) +
                '</div></td><td class="ocultar-movil">' +
                esc(U.dateTime(p.fecha)) +
                "</td><td>" +
                esc(LP.t.val(p.metodo)) +
                (p.referencia ? '<div class="sub">' + esc(p.referencia) + "</div>" : "") +
                "</td>" +
                '<td class="num">' +
                (p.anulado
                  ? ui.insignia(LP.t("cli.2f"), "neutro") + ' <s class="terc">' + U.dinero(p.monto) + "</s>"
                  : '<span class="verde negrita">' + U.dinero(p.monto) + "</span>") +
                "</td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div>" +
          LP.comun.paginador(pageH, r.length, PER_PAGE)
        : "";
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
    ui.al(el, "click", "[data-afavor]", function (b) {
      var id = b.getAttribute("data-afavor");
      var t = D.aplicarAFavor(id);
      ui.toast(LP.t("cli.2m") + " " + U.dinero(t) + " " + LP.t("cli.2i") + " " + D.cliente(id).nombre);
      ui.refrescar();
    });
    ui.al(el, "click", "tr[data-pago]", function (tr) {
      ui.ir("pagos/recibo/" + tr.getAttribute("data-pago"));
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      pageH = +b.getAttribute("data-pagina");
      paintHist();
    });
    paintHist();
  }

  function paymentReceipt(el, id) {
    var p = D.pago(id);
    if (!p) {
      ui.encabezado(LP.t("pag.14"), "");
      el.innerHTML =
        '<div class="tarjeta">' +
        ui.vacio(LP.t("pag.18"), "", '<a class="btn" href="#/pagos">' + LP.t("login.12") + "</a>") +
        "</div>";
      return;
    }
    ui.encabezado(
      LP.t("pag.14") + " " + p.recibo,
      U.dateTime(p.fecha) + " · " + LP.t.val(p.metodo) + (p.anulado ? " " + LP.t("pag.19") : ""),
      '<a class="btn btn-secundario" href="#/pagos">' + IC.atras + LP.t("cli.2e") + "</a>"
    );
    el.innerHTML =
      (p.reciboProvisional
        ? '<div class="aviso-caja aviso mb">' + IC.alerta + "<span>" + LP.t("pag.1a") + "</span></div>"
        : "") +
      (p.anulado
        ? '<div class="aviso-caja peligro mb">' +
          IC.alerta +
          "<span>" +
          LP.t("pag.1b") +
          " " +
          esc(U.dateTime(p.anuladoEn)) +
          (p.motivoAnulacion ? " · " + esc(p.motivoAnulacion) : "") +
          LP.t("pag.1c") +
          "</span></div>"
        : "") +
      '<div class="grupo-botones mb"><button type="button" class="btn btn-primario" data-a="ver">' +
      IC.imprimir +
      LP.t("pag.1d") +
      "</button>" +
      (D.canVoidPayment(p)
        ? '<button type="button" class="btn btn-peligro-borde" data-a="anular">' + LP.t("pag.1e") + "</button>"
        : "") +
      "</div>" +
      '<div class="rejilla r2"><div class="tarjeta"><div class="indicador" style="min-height:0"><span class="etq">' +
      LP.t("pag.15") +
      '</span><span class="valor verde">' +
      U.dinero(p.monto) +
      "</span></div>" +
      '<dl class="ficha-datos mt"><dt>' +
      LP.t("pers.1") +
      '</dt><dd><a href="#/clientes/' +
      esc(p.clienteId) +
      '">' +
      esc(LP.t.val(p.cliente.nombre)) +
      "</a></dd><dt>" +
      LP.t("pag.9") +
      "</dt><dd>" +
      esc(LP.t.val(p.metodo)) +
      "</dd>" +
      (p.referencia ? "<dt>" + LP.t("pos.t") + "</dt><dd>" + esc(p.referencia) + "</dd>" : "") +
      (p.nota ? "<dt>" + LP.t("inv.15") + "</dt><dd>" + esc(p.nota) + "</dd>" : "") +
      "<dt>" +
      LP.t("pers.a") +
      "</dt><dd>" +
      esc(p.vendedor || "—") +
      "</dd>" +
      (p.cambio
        ? "<dt>" + LP.t("pag.1f") + "</dt><dd>" + U.dinero(p.recibido) + " / " + U.dinero(p.cambio) + "</dd>"
        : "") +
      "</dl></div>" +
      '<div class="tarjeta"><h3>' +
      LP.t("pag.1g") +
      '</h3><div class="lista-filas mt-s">' +
      (p.aplicaciones.length
        ? p.aplicaciones
            .map(function (a) {
              return (
                '<a class="fila-lista" href="#/ventas/' +
                esc(a.ventaId) +
                '"><span class="crece negrita">' +
                LP.t("alm.n") +
                a.ticket +
                ui.provisional((D.venta(a.ventaId) || {}).ticketProvisional) +
                '</span><span class="num negrita">' +
                U.dinero(a.monto) +
                "</span></a>"
              );
            })
            .join("")
        : '<p class="sub">' + LP.t("pag.1h") + "</p>") +
      "</div>" +
      (p.monto >
      p.aplicaciones.reduce(function (s, a) {
        return s + a.monto;
      }, 0)
        ? '<p class="verde negrita mt-s">' +
          LP.t("pag.1i") +
          " " +
          U.dinero(
            p.monto -
              p.aplicaciones.reduce(function (s, a) {
                return s + a.monto;
              }, 0)
          ) +
          "</p>"
        : "") +
      "</div></div>";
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
