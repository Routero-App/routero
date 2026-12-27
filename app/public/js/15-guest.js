/* =====================================================================
   15-guest.js — Trying Routero without an account (LP.invitado)
   The website's main button opens the app with ?probar=1: the Point of Sale with invented products, ready to make a receipt.

   - Everything lives in this tab's memory: no request to the server, nothing written on the device, gone when the tab closes.
     So a guest costs nothing, can't be abused as a free database, and leaves no data to delete.
   - "Save my work" opens sign-up on top; the trial stays where it was. The work only travels from THIS tab, after the person has signed
     in here: an email address typed by a guest is never enough to join anything to an account.
   - Sample products and the receipts made with them stay behind: they are not real, and a company's books start clean.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.invitado = (function () {
  "use strict";
  var D = LP.datos;
  var on = false,
    sample = "", // the sample company's name in the language the trial started in
    carried = null; // the work on its way to the account, between signing in and the company being open
  var BAR = "barra-prueba";

  function wanted() {
    return /[?&]probar=1(?:&|$)/.test(location.search) && !LP.nativo.activo;
  }
  /** The trial's address must not start another trial on the next reload once the person has an account. */
  function forgetAddress() {
    var q = new URLSearchParams(location.search);
    q.delete("probar");
    var rest = q.toString();
    history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
  }
  /** Fills the tab's memory with a company of invented products. Same store and screens as always, without a session. */
  function start() {
    on = true;
    sample = LP.t("prueba.empresa");
    return D.iniciar({ empresaId: "prueba", nombre: sample }).then(function () {
      D.cargarDemo();
      if (!location.hash || location.hash === "#") history.replaceState(null, "", location.search + "#/pos");
      window.addEventListener("beforeunload", warnBeforeLeaving);
    });
  }
  /** What this person made, without the sample material. */
  function own() {
    return {
      nombre: D.config().marca.nombre === sample ? "" : D.config().marca.nombre,
      clientes: D.clientes().filter(function (c) {
        return !c.demo && c.id !== "CL-0000";
      }),
      productos: D.productos().filter(function (p) {
        return !p.demo;
      }),
      ventas: D.ventas().filter(function (v) {
        return !v.demo && v.tipo === "venta" && v.estado !== "anulada";
      }),
      pagos: D.pagos().filter(function (p) {
        return !p.demo && !p.anulado;
      }),
    };
  }
  function warnBeforeLeaving(ev) {
    var w = on ? own() : carried;
    if (w && (w.nombre || w.clientes.length || w.productos.length || w.ventas.length)) ev.preventDefault();
  }

  /* ---------- the bar over the screen ---------- */
  function paintBar() {
    var old = document.getElementById(BAR);
    if (old) old.remove();
    if (!on) return;
    var bar = dom(
      "div",
      { id: BAR, class: "barra-prueba", role: "region", "aria-label": LP.t("prueba.titulo") },
      dom("p", null, dom("strong", null, LP.t("prueba.titulo")), " ", LP.t("prueba.nota")),
      dom(
        "div",
        { class: "barra-prueba-acciones" },
        dom(
          "button",
          { type: "button", class: "btn btn-chico", id: "prueba-nombre" },
          own().nombre ? LP.t("prueba.nombreCambiar") : LP.t("prueba.nombrePoner")
        ),
        dom(
          "button",
          { type: "button", class: "btn btn-chico btn-primario", id: "prueba-guardar" },
          LP.t("prueba.guardar")
        )
      )
    );
    bar.querySelector("#prueba-nombre").onclick = askName;
    bar.querySelector("#prueba-guardar").onclick = LP.login.guardarPrueba;
    document.getElementById("contenido").before(bar);
  }
  function askName() {
    LP.ui.modal({
      titulo: LP.t("prueba.nombreTitulo"),
      contenido: dom(
        "div",
        { class: "campo" },
        dom("label", { for: "prueba-nombre-campo" }, LP.t("asis.d")),
        dom("input", {
          id: "prueba-nombre-campo",
          type: "text",
          maxlength: 120,
          value: own().nombre,
          autocomplete: "organization",
        })
      ),
      botones: [
        {
          texto: LP.t("prueba.nombreListo"),
          clase: "btn-primario",
          accion: function (m) {
            var input = m.querySelector("#prueba-nombre-campo"),
              name = input.value.trim();
            if (!name) {
              LP.comun.marcarError(input, LP.t("asis.q"));
              return false;
            }
            var c = D.config();
            c.empresa.nombre = c.marca.nombre = c.marca.nombreCorto = name;
            D.guardarConfig(c);
            LP.marca.aplicar();
            LP.ui.refrescar();
            paintBar();
          },
        },
      ],
    });
  }

  /* ---------- from the trial to the account ---------- */
  /** Signing in worked and a company is about to open in this tab: the store is emptied for it, so the guest's work is set apart first. */
  function pack() {
    if (wanted()) forgetAddress(); // also when the address was opened with a session already here
    if (!on) return;
    var w = own(),
      cfg = D.config();
    w.impuestos = cfg.impuestos;
    w.controlarInventario = cfg.controlarInventario;
    w.existencias = {};
    w.productos.forEach(function (p) {
      p.variantes.forEach(function (v) {
        if (D.inventoryLoaded(v.id)) w.existencias[v.id] = v.existencias;
      });
    });
    carried = JSON.parse(JSON.stringify(w));
    on = false;
    paintBar();
  }
  /** After pack(): records the guest's work in the company that just opened, through the same functions the screens use, so the server checks it all.
      Every record gets a new identifier. An open company that already has data asks first: it may not be the one they were trying it for. */
  function unpack() {
    var w = carried;
    carried = null;
    window.removeEventListener("beforeunload", warnBeforeLeaving);
    if (!(w.clientes.length || w.productos.length)) return Promise.resolve();
    if (!LP.permisos.puede("config:importar")) {
      LP.ui.toast(LP.t("prueba.sinPermiso"), { tipo: "aviso" });
      return Promise.resolve();
    }
    var fresh = D.clientes().length <= 1 && !D.productos().length && !D.ventas().length;
    return Promise.resolve(
      fresh ||
        LP.ui.confirmar(LP.t("prueba.llevarPregunta", { empresa: D.config().marca.nombre, n: count(w) }), {
          titulo: LP.t("prueba.llevarTitulo"),
          textoSi: LP.t("prueba.llevarSi"),
          textoNo: LP.t("prueba.llevarNo"),
        })
    ).then(function (yes) {
      if (!yes) return;
      if (fresh) {
        // the receipts were made with these settings: without them the totals, and what each payment covers, would change
        var cfg = D.config();
        cfg.impuestos = w.impuestos;
        cfg.controlarInventario = w.controlarInventario;
        D.guardarConfig(cfg);
      }
      var sameTotals = record(w);
      LP.ui.toast(LP.t("prueba.llevado", { n: count(w) }));
      if (!sameTotals) LP.ui.toast(LP.t("prueba.otroTotal"), { tipo: "aviso" });
    });
  }
  function count(w) {
    return [
      [w.clientes.length, "prueba.nClientes"],
      [w.productos.length, "prueba.nProductos"],
      [w.ventas.length, "prueba.nVentas"],
    ]
      .filter(function (x) {
        return x[0];
      })
      .map(function (x) {
        return LP.t(x[1], { n: x[0] });
      })
      .join(", ");
  }
  /** @returns {boolean} whether every receipt kept its total: a company with data keeps its own taxes */
  function record(w) {
    var sameTotals = true;
    var id = { "CL-0000": "CL-0000" }; // guest identifier → the one in the company
    w.productos.forEach(function (p) {
      var before = p.variantes.map(function (v) {
        return v.id;
      });
      var oldId = p.id;
      delete p.id;
      p.variantes.forEach(function (v) {
        delete v.id;
        v.existencias = 0;
      });
      D.guardarProducto(p);
      id[oldId] = p.id;
      p.variantes.forEach(function (v, i) {
        id[before[i]] = v.id;
      });
    });
    w.clientes.forEach(function (c) {
      var oldId = c.id,
        prices = {};
      Object.keys(c.preciosEspeciales || {}).forEach(function (v) {
        if (id[v]) prices[id[v]] = c.preciosEspeciales[v]; // the rest are prices of sample products
      });
      delete c.id;
      c.preciosEspeciales = prices;
      D.guardarCliente(c);
      id[oldId] = c.id;
    });
    w.ventas.forEach(function (v) {
      v.lineas.forEach(function (l) {
        l.productoId = id[l.productoId];
        l.varianteId = id[l.varianteId];
      });
      var sale = D.registrarVenta({
        clienteId: id[v.clienteId],
        lineas: v.lineas,
        otrosCargos: v.otrosCargos,
        descuentoModo: v.descuentoModo,
        descuentoValor: v.descuentoValor,
        notas: v.notas,
        entrega: { fecha: v.entrega.fecha },
      }).venta;
      id[v.id] = sale.id;
      if (sale.total !== v.total) sameTotals = false;
    });
    Object.keys(w.existencias).forEach(function (v) {
      D.ajustarExistencia(id[v], w.existencias[v], LP.t("prueba.titulo"));
    });
    w.pagos.forEach(function (p) {
      var over = 0; // a receipt that came out lower takes only what it owes
      var applied = p.aplicaciones
        .map(function (a) {
          var sale = D.venta(id[a.ventaId]),
            amount = Math.min(a.monto, D.saldoVenta(sale));
          over += a.monto - amount;
          return { ventaId: sale.id, ticket: sale.ticket, monto: amount };
        })
        .filter(function (a) {
          return a.monto > 0;
        });
      if (p.monto - over <= 0) return;
      D.registrarPago({
        clienteId: id[p.clienteId],
        monto: p.monto - over,
        metodo: p.metodo,
        referencia: p.referencia,
        aplicaciones: applied,
      });
    });
    return sameTotals;
  }

  return {
    quiere: wanted,
    empezar: start,
    activo: function () {
      return on;
    },
    /** The name written for the receipt: "create your company" starts with it instead of asking again. */
    empresa: function () {
      return on ? own().nombre : carried ? carried.nombre : "";
    },
    alMostrar: paintBar,
    traeAlgo: function () {
      return !!carried;
    },
    empacar: pack,
    llevar: unpack,
  };
})();
