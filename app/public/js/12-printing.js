/* =====================================================================
   12-printing.js — Bridge between the screens and LP.recibo (LP.impresion)
   - Builds the lines of each document (sale, payment, route sheet, load
     list, test page) with the data from LP.datos.
   - "Thermal paper" preview with a 3″ / 4″ selector and a Print button.
   - Return from Star PassPRNT: shows "Printed ✓" or the error with Retry.
   - Letter sheet (regular printer) for route, load and shortages.
   A "document" is described like this:
     { tipo:"venta", id } | { tipo:"pago", id } | { tipo:"ruta", fecha, camionId }
     | { tipo:"carga", fecha, camionId } | { tipo:"prueba" }
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.impresion = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos;

  /** Copy of the configuration with the chosen paper (doesn't change the saved one). */
  function cfgWithPaper(paper) {
    var c = U.clonar(D.config());
    if (paper) c.impresion.papel = String(paper);
    return c;
  }
  /** Print method of this device: "passprnt" | "sistema" | "directa" (js/12-system-printing.js). */
  function deviceMethod() {
    return LP.systemPrinting
      ? LP.systemPrinting.metodo(D.config())
      : D.config().impresion.metodo === "navegador"
        ? "navegador"
        : "passprnt";
  }
  /** Config for the document: PassPRNT keeps the 3″/4″ paper; system printing uses 58 mm / 80 mm / Letter. */
  function cfgDoc(paper, force) {
    var method = force || deviceMethod();
    if (method === "sistema") {
      var cs = LP.recibo.configSistema(
        D.config(),
        paper && LP.recibo.PAPELES_SISTEMA[paper] ? paper : LP.systemPrinting.papel(D.config())
      );
      cs.impresion.metodo = "sistema";
      return cs;
    }
    var c = cfgWithPaper(
      paper === "4" || paper === "3" ? paper : LP.systemPrinting ? LP.systemPrinting.rollo(D.config()) : null
    );
    c.impresion.metodo = method;
    if (LP.systemPrinting) c.impresion.lenguaje = LP.systemPrinting.lenguaje(D.config());
    return c;
  }
  function colsOf(cfg) {
    return LP.recibo.columnas(cfg);
  }
  function pointsOf(cfg) {
    var p = cfg.impresion.papel;
    return (cfg.impresion.puntos && cfg.impresion.puntos[p]) || (p === "4" ? 832 : 576);
  }

  /* ---------------- Data of each document ---------------- */

  function saleCtx(v, cfg) {
    var payments = D.salePayments(v.id).map(function (x) {
      var p = x.pago;
      var o = { fecha: p.fecha, metodo: p.metodo, referencia: p.referencia, monto: x.monto };
      if (p.recibido) o.recibido = p.recibido;
      return o;
    });
    return { config: cfg, pagos: payments, pagado: D.salePaid(v.id), saldo: D.saldoVenta(v), cols: colsOf(cfg) };
  }

  function routeData(date, truckId) {
    var cfg = D.config();
    var cam = (cfg.camiones || []).filter(function (c) {
      return c.id === truckId;
    })[0] || { nombre: LP.t("app.r"), capacidad: 0 };
    return {
      fecha: date,
      camion: { nombre: cam.nombre, capacidad: cam.capacidad },
      paradas: D.paradas(date, truckId).map(function (v, i) {
        var c = D.cliente(v.clienteId) || {};
        var notices = [c.avisoChofer, c.horaRecibir ? LP.t("imp.1") + " " + c.horaRecibir : "", v.entrega.nota]
          .filter(Boolean)
          .join(" · ");
        return {
          orden: i + 1,
          ticket: v.ticket,
          cliente: LP.t.val(v.cliente.nombre),
          direccion: v.cliente.direccion,
          zona: v.cliente.zona,
          telefono: v.cliente.telefono || c.telefono || "",
          cajas: D.cajasVenta(v),
          cobrar: Math.max(0, D.saldoVenta(v)),
          aviso: notices,
          productos: v.lineas.map(function (l) {
            return { descripcion: l.descripcion, cajas: l.cajas };
          }),
        };
      }),
    };
  }

  /** Sum of cases per product/variant of a truck on a day. */
  function loadData(date, truckId) {
    var cfg = D.config();
    var cam = (cfg.camiones || []).filter(function (c) {
      return c.id === truckId;
    })[0] || { nombre: LP.t("app.r"), capacidad: 0 };
    var byVar = {},
      order = [];
    D.paradas(date, truckId).forEach(function (v) {
      v.lineas.forEach(function (l) {
        if (!byVar[l.varianteId]) {
          byVar[l.varianteId] = { descripcion: l.descripcion, cajas: 0 };
          order.push(l.varianteId);
        }
        byVar[l.varianteId].cajas += l.cajas;
      });
    });
    var items = order
      .map(function (k) {
        return byVar[k];
      })
      .sort(function (a, b) {
        return a.descripcion.localeCompare(b.descripcion);
      });
    return {
      fecha: date,
      camion: { nombre: cam.nombre, capacidad: cam.capacidad },
      items: items,
      totalCajas: items.reduce(function (s, x) {
        return s + x.cajas;
      }, 0),
    };
  }

  /** Returns { lineas, cfg, titulo } of the document. */
  function prepare(doc, paper, method) {
    var cfg = cfgDoc(paper, method);
    var cols = colsOf(cfg);
    if (doc.tipo === "venta") {
      var v = D.venta(doc.id);
      if (!v) throw new Error(LP.t("imp.2"));
      return {
        cfg: cfg,
        lineas: LP.recibo.lineasVenta(v, saleCtx(v, cfg)),
        titulo:
          v.tipo === "cotizacion"
            ? LP.t("imp.3") + " " + (v.cotizacion || "")
            : LP.t("alm.n") + v.ticket + (v.ticketProvisional ? " (provisional)" : ""),
      };
    }
    if (doc.tipo === "pago") {
      var p = D.pago(doc.id);
      if (!p) throw new Error(LP.t("imp.4"));
      var balances = D.paymentBalances(p);
      var provisionalOnes = {};
      p.aplicaciones.forEach(function (a) {
        var vt = D.venta(a.ventaId);
        if (vt && vt.ticketProvisional) provisionalOnes[a.ventaId] = true;
      });
      return {
        cfg: cfg,
        lineas: LP.recibo.lineasPago(p, {
          config: cfg,
          saldoAnterior: balances.anterior,
          saldoActual: balances.posterior,
          saldoTickets: balances.tickets,
          cols: cols,
          ticketsProvisionales: provisionalOnes,
        }),
        titulo: LP.t("imp.5") + " " + p.recibo + (p.reciboProvisional ? " (provisional)" : ""),
      };
    }
    if (doc.tipo === "ruta") {
      return {
        cfg: cfg,
        lineas: LP.recibo.lineasRuta(routeData(doc.fecha, doc.camionId), { config: cfg, cols: cols }),
        titulo: LP.t("imp.6") + " " + ui.truckName(doc.camionId),
      };
    }
    if (doc.tipo === "carga") {
      return {
        cfg: cfg,
        lineas: LP.recibo.lineasCarga(loadData(doc.fecha, doc.camionId), { config: cfg, cols: cols }),
        titulo: LP.t("imp.7") + " " + ui.truckName(doc.camionId),
      };
    }
    return { cfg: cfg, lineas: LP.recibo.lineasPrueba({ config: cfg, cols: cols }), titulo: LP.t("imp.8") };
  }

  /* ---------------- Imprimir ---------------- */

  function brandDoc(doc) {
    return [doc.tipo, doc.id || "", doc.fecha || "", doc.camionId || ""].join("~");
  }
  function docDeMarca(m) {
    var p = String(m || "").split("~");
    return { tipo: p[0], id: p[1] || undefined, fecha: p[2] || undefined, camionId: p[3] || "" };
  }
  /** Return URL for PassPRNT: the app + what was printed + which screen to go back to. */
  function returnUrl(doc, paper) {
    var base = (LP.nativo && LP.nativo.backUrl("imprimir")) || location.href.split("#")[0].split("?")[0]; // in the native app: <appId>://imprimir
    return (
      base +
      "?lp_doc=" +
      encodeURIComponent(brandDoc(doc)) +
      "&lp_papel=" +
      encodeURIComponent(paper || "") +
      "&lp_volver=" +
      encodeURIComponent((location.hash || "#/inicio").replace(/^#/, ""))
    );
  }

  /** Prints a document with the configured method. */
  function print(doc, paper) {
    var x;
    try {
      x = prepare(doc, paper);
    } catch (e) {
      ui.toast(e.message, { tipo: "peligro", titulo: LP.t("imp.9"), grupo: "impresion" });
      return;
    }
    var method = x.cfg.impresion.metodo;
    if (method === "sistema") {
      systemPrint(x);
      return;
    }
    if (method === "directa") {
      directPrint(x);
      return;
    }
    // Inside an iframe with no access to the top window, Star PassPRNT can't open
    // (and the attempt leaves the frame blocked in some browsers): the browser is offered instead.
    if (method === "passprnt" && inIsolatedFrame()) {
      offerBrowser(doc, paper, LP.t("imp.a"));
      return;
    }
    var r;
    try {
      r = LP.recibo.imprimir(x.lineas, x.cfg, {
        back: returnUrl(doc, x.cfg.impresion.papel),
        alNoAbrio: function (info) {
          offerBrowser(doc, paper, info.mensaje);
        },
      });
    } catch (e) {
      r = { ok: false, error: e.message, sugerirNavegador: method === "passprnt" };
    }
    if (r && r.aviso) ui.toast(r.aviso, { tipo: "aviso", ms: 7000 });
    if (!r || !r.ok) {
      if (r && r.sugerirNavegador) offerBrowser(doc, paper, r.error);
      else ui.toast((r && r.error) || LP.t("imp.b"), { tipo: "peligro", titulo: LP.t("imp.9"), grupo: "impresion" });
      return;
    }
    if (method === "navegador")
      ui.toast(LP.t("imp.c") + (r.copias > 1 ? " " + LP.t("fx.copiasN", { n: r.copias }) : "") + ".", { tipo: "info" });
    else ui.toast(LP.t("imp.d"), { tipo: "info" });
  }

  /** System printer (AirPrint / Android / browser dialog) for an already prepared document. */
  function systemPrint(x) {
    LP.systemPrinting.imprimir(x.lineas, x.cfg, x.cfg.impresion.papelSistema, { titulo: x.titulo }).then(function (r) {
      if (!r.ok) {
        ui.toast(r.error || LP.t("imp.b"), { tipo: "peligro", titulo: LP.t("imp.9"), grupo: "impresion" });
        return;
      }
      if (r.via === "web")
        ui.toast(LP.t("imp.c") + (r.copias > 1 ? " " + LP.t("fx.copiasN", { n: r.copias }) : "") + ".", {
          tipo: "info",
        });
    });
  }

  /** Straight to the Bluetooth printer (js/12-direct-printing.js). */
  function directPrint(x) {
    ui.toast(LP.t("dir.enviando"), { tipo: "info", grupo: "impresion" });
    LP.directPrinting
      .imprimir(x.lineas, {
        puntos: pointsOf(x.cfg),
        cols: colsOf(x.cfg),
        copias: x.cfg.impresion.copias || 1,
        lenguaje: x.cfg.impresion.lenguaje,
        direccion: LP.systemPrinting.impresoraDirecta().direccion,
      })
      .then(function (r) {
        if (!r.ok) ui.toast(r.error, { tipo: "peligro", titulo: LP.t("imp.9"), grupo: "impresion" });
        else if (r.confirmado) ui.toast(LP.t("imp.o"), { grupo: "impresion" });
        else ui.toast(LP.t("dir.sinRespuesta"), { tipo: "aviso", ms: 9000, grupo: "impresion" });
      });
  }

  /** Is it running inside an iframe whose top window can't be touched? */
  function inIsolatedFrame() {
    try {
      if (window.top === window.self) return false;
      void window.top.location.href; // throws if it's from another origin
      return false;
    } catch (e) {
      return true;
    }
  }

  /** If PassPRNT didn't open: offers printing through the browser this time. */
  function offerBrowser(doc, paper, message) {
    ui.confirmar(message || LP.t("imp.e"), {
      titulo: LP.t("imp.f"),
      textoSi: LP.t("imp.g"),
      textoNo: LP.t("sync.12"),
    }).then(function (yes) {
      if (!yes) return;
      if (LP.nativo && LP.nativo.activo && LP.systemPrinting) {
        // the hidden-iframe print does nothing in the app's WebView
        systemPrint(prepare(doc, null, "sistema"));
        return;
      }
      var x = prepare(doc, paper);
      x.cfg.impresion.metodo = "navegador";
      var r = LP.recibo.imprimir(x.lineas, x.cfg, {});
      if (!r.ok) ui.toast(r.error || LP.t("imp.b"), { tipo: "peligro", titulo: LP.t("imp.9"), grupo: "impresion" });
    });
  }

  /* ---------------- Vista previa ---------------- */
  /**
   * Shows the document as thermal paper, with a 3″/4″ selector and Print.
   * op = { botones:[{texto, clase, accion}] (extra, to the left of Print), titulo, alCerrar }
   */
  function preview(doc, op) {
    op = op || {};
    var system = deviceMethod() === "sistema";
    var paper = system ? LP.systemPrinting.papel(D.config()) : cfgDoc().impresion.papel;
    var x0 = prepare(doc, paper);
    // PassPRNT: 3″ / 4″ thermal paper. System printer: 58 mm / 80 mm rolls or US Letter.
    var papers = system
      ? [
          ["58", LP.t("imps.papel.58")],
          ["80", LP.t("imps.papel.80")],
          ["carta", LP.t("imps.papel.carta")],
        ]
      : [
          ["3", LP.t("imp.j")],
          ["4", LP.t("imp.k")],
        ];
    var share = {
      texto: LP.t("imp.compartir"),
      id: "vp-compartir",
      accion: function () {
        var x = prepare(doc, paper);
        LP.recibo
          .aLienzo(x.lineas, { puntos: pointsOf(x.cfg), cols: colsOf(x.cfg) })
          .then(function (canvas) {
            return LP.nativo.compartirImagen(canvas, x.titulo, x.titulo);
          })
          .catch(function () {
            ui.toast(LP.t("imp.compartirError"), { tipo: "peligro" });
          });
        return false;
      },
    };
    var buttons = [{ texto: LP.t("sync.12") }].concat(op.botones || [], LP.nativo.activo ? [share] : []).concat(
      !LP.pers.modulo("impresion")
        ? []
        : [
            // Printing module off (Customize): the receipt is shown on screen, without a print button
            {
              texto: LP.t("imp.h"),
              clase: "btn-primario",
              id: "vp-imprimir",
              accion: function () {
                print(doc, paper);
                return false;
              },
            },
          ]
    );
    var m = ui.modal({
      titulo: op.titulo || x0.titulo,
      tam: "grande",
      alCerrar: op.alCerrar,
      contenido: [
        op.arribaNode || null,
        dom(
          "div",
          { class: "fila-entre mb" },
          dom(
            "div",
            { class: "segmentado", role: "group", "aria-label": LP.t("imp.i") },
            papers.map(function (pp) {
              return dom("button", { type: "button", "data-papel": pp[0] }, pp[1]);
            })
          ),
          dom("span", { class: "sub", id: "vp-info" })
        ),
        dom("div", { class: "vista-recibo" }, dom("div", { class: "vista-recibo-cont", id: "vp-papel" })),
      ],
      botones: buttons,
    });
    function paint() {
      var x = prepare(doc, paper);
      m.el.querySelectorAll("[data-papel]").forEach(function (b) {
        b.classList.toggle("activo", b.getAttribute("data-papel") === paper);
      });
      var cont = m.el.querySelector("#vp-papel");
      var pts = pointsOf(x.cfg),
        cols = colsOf(x.cfg);
      cont.style.width = Math.min(pts, 760) + "px";
      LP.recibo.vistaPrevia(cont, x.lineas, { puntos: pts, cols: cols });
      m.el.querySelector("#vp-info").textContent =
        cols +
        " " +
        LP.t("imp.l") +
        " " +
        pts +
        " " +
        LP.t("imp.m") +
        " " +
        (x.cfg.impresion.metodo === "passprnt"
          ? "Star PassPRNT"
          : x.cfg.impresion.metodo === "sistema"
            ? LP.t("imps.metodo")
            : x.cfg.impresion.metodo === "directa"
              ? LP.t("dir.metodo")
              : LP.t("imp.n"));
      cont.setAttribute("data-cols", cols);
    }
    ui.al(m.el, "click", "[data-papel]", function (b) {
      paper = b.getAttribute("data-papel");
      paint();
    });
    paint();
    return m;
  }

  /* ---------------- Regreso desde Star PassPRNT ---------------- */
  /** Reads the result the URL carries and cleans the address. → { res, doc, papel } or null if there is no result. */
  function takeReturn() {
    var res = null;
    try {
      res = LP.recibo.resultadoPassPRNT(location.href);
    } catch (e) {
      res = null;
    }
    var q = Object.create(null);
    (location.search || "")
      .replace(/^\?/, "")
      .split("&")
      .forEach(function (kv) {
        if (!kv) return;
        var eq = kv.indexOf("=");
        var rawK = eq >= 0 ? kv.slice(0, eq) : kv;
        var rawV = eq >= 0 ? kv.slice(eq + 1) : "";
        var k = U.decodeURISeguro(rawK);
        if (U.claveSegura(k)) q[k] = U.decodeURISeguro(rawV.replace(/\+/g, " "));
      });
    if (!res && !q.lp_doc) return null;
    var base = location.href.split("#")[0].split("?")[0];
    var backToRaw = q.lp_volver || (location.hash || "#/inicio").replace(/^#/, "").split("&passprnt_")[0];
    var back = U.rutaHashSegura(backToRaw);
    try {
      history.replaceState(null, "", base + "#" + back);
    } catch (e) {
      location.hash = back;
    }
    return res && { res: res, doc: q.lp_doc ? docDeMarca(q.lp_doc) : null, papel: q.lp_papel };
  }

  /** Called at startup, already signed in: shows the result of the print. */
  function reviewReturn() {
    var r = takeReturn();
    if (!r) return;
    var res = r.res,
      doc = r.doc;
    if (res.ok) {
      setTimeout(function () {
        ui.toast(LP.t("imp.o"));
      }, 300);
      return;
    }
    setTimeout(function () {
      var box = document.createElement("div");
      box.classList.add("aviso-caja", "peligro");
      box.appendChild(
        ui.iconSvg(
          [
            ["path", { d: "M12 3l10 18H2z" }],
            ["path", { d: "M12 10v4M12 17.5v.5" }],
          ],
          20
        )
      );
      var sp = document.createElement("span");
      sp.textContent = res.mensaje;
      box.appendChild(sp);
      ui.modal({
        titulo: LP.t("imp.9"),
        contenido: box,
        botones: [{ texto: LP.t("sync.12") }].concat(
          doc
            ? [
                {
                  texto: LP.t("imp.p"),
                  clase: "btn-primario",
                  accion: function () {
                    print(doc, r.papel);
                  },
                },
              ]
            : []
        ),
      });
    }, 300);
  }

  /* ---------------- Hoja carta (impresora normal) ---------------- */
  /** Prints a simple document on a letter sheet through a hidden iframe. */
  function letterSheet(title, bodyNode) {
    var cfg = D.config();
    try {
      var old = document.getElementById("lp-carta-iframe");
      if (old) old.parentNode.removeChild(old);
      var fr = document.createElement("iframe");
      fr.id = "lp-carta-iframe";
      fr.setAttribute("aria-hidden", "true");
      fr.style.cssText =
        "position:fixed;right:0;bottom:0;width:800px;height:10px;border:0;opacity:0;pointer-events:none;z-index:-1;";
      document.body.appendChild(fr);
      var d = fr.contentWindow.document;
      d.documentElement.lang = LP.i18n.idioma();
      d.title = title;
      d.head.append(
        dom("meta", { name: "format-detection", content: "telephone=no" }),
        // an empty iframe is in quirks mode, where a table does not take the font of the page: hence table{font:inherit}
        dom(
          "style",
          null,
          "@page{size:letter;margin:12mm}body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:12px;color:#000}" +
            "h1{font-size:20px;margin:0 0 4px}p{margin:0 0 8px}table{width:100%;border-collapse:collapse;margin-top:8px;font:inherit;color:inherit}" +
            "th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}td.n,th.n{text-align:right;white-space:nowrap}" +
            ".pie{margin-top:16px;font-size:11px;color:#444}"
        )
      );
      dom.fill(d.body, [
        dom("h1", null, title),
        dom(
          "p",
          null,
          cfg.empresa.nombre,
          " · ",
          cfg.empresa.telefono,
          " " + LP.t("imp.q") + " " + U.dateTime(new Date().toISOString())
        ),
        bodyNode,
      ]);
      setTimeout(function () {
        try {
          fr.contentWindow.focus();
          fr.contentWindow.print();
        } catch (e) {
          ui.toast(LP.t("imp.r"), { tipo: "aviso", titulo: LP.t("pers.s"), grupo: "impresion" });
        }
      }, 100);
      ui.toast(LP.t("imp.s"), { tipo: "info" });
    } catch (e) {
      ui.toast(LP.t("imp.t") + " " + e.message, { tipo: "peligro", titulo: LP.t("pers.s"), grupo: "impresion" });
    }
  }

  /** Route sheet on a letter sheet. */
  function letterPath(date, truckId) {
    var d = routeData(date, truckId);
    var body = [
      dom(
        "p",
        null,
        dom("b", null, d.camion.nombre),
        " · ",
        U.longDate(date),
        " · ",
        d.paradas.length,
        " " + LP.t("imp.u") + " ",
        d.paradas.reduce(function (s, p) {
          return s + p.cajas;
        }, 0),
        " " + LP.t("imp.v") + " " + (d.camion.capacidad || 0) + ")"
      ),
      dom(
        "table",
        null,
        dom(
          "tbody",
          null,
          dom(
            "tr",
            null,
            dom("th", null, "#"),
            dom("th", null, LP.t("imp.w")),
            dom("th", null, LP.t("imp.x")),
            dom("th", null, LP.t("imp.y")),
            dom("th", { class: "n" }, LP.t("pers.5")),
            dom("th", { class: "n" }, LP.t("imp.z")),
            dom("th", null, LP.t("imp.10")),
            dom("th", null, LP.t("imp.11"))
          ),
          d.paradas.map(function (p) {
            return dom(
              "tr",
              null,
              dom("td", null, p.orden),
              dom("td", null, p.ticket),
              dom(
                "td",
                null,
                dom("b", null, p.cliente),
                dom("br"),
                [p.direccion, p.telefono]
                  .concat(
                    p.productos.map(function (x) {
                      return x.cajas + " x " + x.descripcion;
                    })
                  )
                  .filter(Boolean)
                  .map(function (text, i) {
                    return [i ? dom("br") : null, text];
                  })
              ),
              dom("td", null, p.zona),
              dom("td", { class: "n" }, p.cajas),
              dom("td", { class: "n" }, U.dinero(p.cobrar)),
              dom("td", null, p.aviso),
              dom("td", { style: "width:120px" }, "\u00a0")
            );
          })
        )
      ),
    ];
    letterSheet(LP.t("imp.12"), body);
  }
  function loadLetter(date, truckId) {
    var d = loadData(date, truckId);
    var body = [
      dom(
        "p",
        null,
        dom("b", null, d.camion.nombre),
        " · ",
        U.longDate(date),
        " " + LP.t("imp.13") + " ",
        d.totalCajas,
        " " + LP.voc("unidad", { plural: true })
      ),
      dom(
        "table",
        null,
        dom(
          "tbody",
          null,
          dom(
            "tr",
            null,
            dom("th", null, LP.t("pers.c")),
            dom("th", { class: "n" }, LP.t("pers.5")),
            dom("th", null, LP.t("imp.14"))
          ),
          d.items.map(function (it) {
            return dom(
              "tr",
              null,
              dom("td", null, it.descripcion),
              dom("td", { class: "n" }, it.cajas),
              dom("td", { style: "width:80px" }, "\u00a0")
            );
          }),
          dom("tr", null, dom("th", null, LP.t("imp.15")), dom("th", { class: "n" }, d.totalCajas), dom("th"))
        )
      ),
    ];
    letterSheet(LP.t("imp.16"), body);
  }

  return {
    preparar: prepare,
    imprimir: print,
    vistaPrevia: preview,
    takeReturn: takeReturn,
    reviewReturn: reviewReturn,
    letterSheet: letterSheet,
    letterPath: letterPath,
    loadLetter: loadLetter,
    routeData: routeData,
    loadData: loadData,
    saleCtx: saleCtx,
  };
})();
