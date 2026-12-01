/* =====================================================================
   12-impresion-sistema.js — System printing (LP.impresionSistema)
   Second print method next to Star PassPRNT:
   - Web / PWA: the receipt is injected into this page with a print stylesheet (js/recibo.js paginaSistema) and
     window.print() opens the browser / AirPrint / Android print dialog. No iframe, no inline <script>, no inline
     event handlers (the site CSP is script-src 'self').
   - Native app (Capacitor): the same markup is printed with the @capgo/capacitor-printer plugin
     (Printer.printWebView → UIPrintInteractionController on iOS / PrintManager on Android). If that call fails the
     plugin's printHtml() gets a standalone copy of the receipt. Without the plugin it falls back to window.print().
   Per-device preference (localStorage "routero:impresion", never synced, shared by every company on this device):
     { metodo: "passprnt" | "sistema", papel: "58" | "80" | "carta" }
   With nothing saved, the method follows the old company setting (config.impresion.metodo: "navegador" means system
   printing), so the default is the current behaviour. See app-nativa/TIENDAS.md ("System printing").
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.impresionSistema = (function () {
  "use strict";
  var CLAVE = "routero:impresion";
  var METODOS = ["passprnt", "sistema"];
  var ID_CONT = "lp-impresion-sistema",
    ID_ESTILO = "lp-impresion-sistema-estilo",
    ID_RECIBO = "lp-impresion-sistema-recibo";

  function almacen() {
    try {
      return typeof localStorage !== "undefined" ? localStorage : null;
    } catch (e) {
      return null;
    }
  }
  function leerGuardado() {
    var a = almacen(),
      v = null;
    try {
      v = a ? JSON.parse(a.getItem(CLAVE) || "null") : null;
    } catch (e) {
      v = null;
    }
    return v && typeof v === "object" ? v : {};
  }

  /** Effective preference of this device. cfg = company config (only used for the legacy default). */
  function preferencias(cfg) {
    var g = leerGuardado();
    var legado = cfg && cfg.impresion && cfg.impresion.metodo === "navegador" ? "sistema" : "passprnt";
    return {
      metodo: METODOS.indexOf(g.metodo) >= 0 ? g.metodo : legado,
      papel: LP.recibo.papelSistemaValido(g.papel),
      guardado: METODOS.indexOf(g.metodo) >= 0,
    };
  }
  function metodo(cfg) {
    return preferencias(cfg).metodo;
  }
  function papel(cfg) {
    return preferencias(cfg).papel;
  }

  /** Saves the preference on this device only. Returns what was stored. */
  function guardar(p) {
    p = p || {};
    var g = leerGuardado();
    if (METODOS.indexOf(p.metodo) >= 0) g.metodo = p.metodo;
    if (p.papel !== undefined) g.papel = LP.recibo.papelSistemaValido(p.papel);
    var a = almacen();
    try {
      if (a) a.setItem(CLAVE, JSON.stringify(g));
    } catch (e) {
      /* no storage: valid for this session only */
    }
    return g;
  }

  /** The native printer plugin, when the page runs inside the Capacitor app and the plugin is installed. */
  function pluginNativo() {
    var cap = window.Capacitor;
    if (!(LP.nativo && LP.nativo.activo) || !cap) return null;
    try {
      if (typeof cap.isPluginAvailable === "function" && !cap.isPluginAvailable("Printer")) return null;
      var P =
        (cap.Plugins && cap.Plugins.Printer) ||
        (typeof cap.registerPlugin === "function" ? cap.registerPlugin("Printer") : null);
      return P && typeof P.printWebView === "function" ? P : null;
    } catch (e) {
      return null;
    }
  }

  function quitar() {
    [ID_CONT, ID_ESTILO].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    });
  }

  /** Waits (max. 3 s) for the images of the receipt (logo, signature) so they are not missing from the print. */
  function esperarImagenes(cont) {
    var pend = Array.prototype.slice.call(cont.querySelectorAll("img")).filter(function (im) {
      return !im.complete;
    });
    if (!pend.length) return Promise.resolve();
    return new Promise(function (listo) {
      var falta = pend.length,
        hecho = false;
      function uno() {
        if (--falta <= 0 && !hecho) {
          hecho = true;
          listo();
        }
      }
      pend.forEach(function (im) {
        im.addEventListener("load", uno);
        im.addEventListener("error", uno);
      });
      setTimeout(function () {
        if (!hecho) {
          hecho = true;
          listo();
        }
      }, 3000);
    });
  }

  /**
   * Prints receipt lines with the system print dialog.
   * cfg = company config; papelSis = "58" | "80" | "carta" (default: this device's preference); op = { titulo }
   * → Promise<{ ok, metodo:"sistema", via:"web"|"nativo", copias, papel, error }>
   */
  function imprimir(lineas, cfg, papelSis, op) {
    op = op || {};
    var p = LP.recibo.papelSistemaValido(papelSis || papel(cfg));
    var c = LP.recibo.configSistema(cfg, p);
    var copias = (c.impresion && c.impresion.copias) || 1;
    var res = { ok: false, metodo: "sistema", via: "web", copias: copias, papel: p, error: null };
    var pag;
    try {
      quitar();
      pag = LP.recibo.paginaSistema(lineas, c, p, { idCont: ID_CONT, id: ID_RECIBO, copias: copias });
      res.copias = pag.copias;
      var estilo = document.createElement("style");
      estilo.id = ID_ESTILO;
      estilo.textContent = pag.estilo;
      document.head.appendChild(estilo);
      var cont = document.createElement("div");
      cont.id = ID_CONT;
      cont.setAttribute("aria-hidden", "true");
      cont.innerHTML = pag.html; // every text is escaped by js/recibo.js
      document.body.appendChild(cont);
      LP.recibo.ajustarAncho(document, { puntos: pag.spec.puntos, cols: pag.spec.cols, id: ID_RECIBO });
    } catch (e) {
      quitar();
      res.error = LP.t("rec.1y") + " " + (e && e.message ? e.message : e);
      return Promise.resolve(res);
    }
    var nombre = op.titulo || LP.t("pag.14");
    return esperarImagenes(document.getElementById(ID_CONT)).then(function () {
      var P = pluginNativo();
      if (P) {
        res.via = "nativo";
        return P.printWebView({ name: nombre })
          .then(
            function () {
              res.ok = true;
            },
            function (e1) {
              // Fallback: the plugin renders its own copy of the receipt (no script: CSP-safe and nothing to run).
              var doc = LP.recibo.html(lineas, {
                puntos: pag.spec.puntos,
                cols: pag.spec.cols,
                paraImprimir: true,
                papelMm: pag.spec.mm,
                sinScript: true,
                titulo: nombre,
              });
              return P.printHtml({ html: doc, name: nombre }).then(
                function () {
                  res.ok = true;
                },
                function (e2) {
                  res.error = LP.t("imps.errorNativo") + " " + ((e2 && e2.message) || (e1 && e1.message) || "");
                }
              );
            }
          )
          .then(function () {
            quitar();
            return res;
          });
      }
      var limpiar = function () {
        window.removeEventListener("afterprint", limpiar);
        quitar();
      };
      window.addEventListener("afterprint", limpiar);
      try {
        window.print();
        res.ok = true;
      } catch (e3) {
        limpiar();
        res.error = LP.t("imp.r");
      }
      return res;
    });
  }

  return {
    CLAVE: CLAVE,
    METODOS: METODOS,
    ID_CONT: ID_CONT,
    preferencias: preferencias,
    metodo: metodo,
    papel: papel,
    guardar: guardar,
    pluginNativo: pluginNativo,
    imprimir: imprimir,
    quitar: quitar,
  };
})();
