/* =====================================================================
   12-system-printing.js — System printing (LP.systemPrinting)
   Second print method next to Star PassPRNT:
   - Web / PWA: the receipt is injected into this page with a print stylesheet (js/receipt.js paginaSistema) and
     window.print() opens the browser / AirPrint / Android print dialog. No iframe, no inline <script>, no inline
     event handlers (the site CSP is script-src 'self').
   - Native app (Capacitor): the same markup is printed with the @capgo/capacitor-printer plugin
     (Printer.printWebView → UIPrintInteractionController on iOS / PrintManager on Android). If that call fails the
     plugin's printHtml() gets a standalone copy of the receipt. Without the plugin it falls back to window.print().
   Per-person preference "impresion" (LP.prefs: saved in Supabase for the signed-in person, so it follows them to any device;
   in this tab's sessionStorage without a session): { metodo: "passprnt" | "sistema" | "directa", papel: "58" | "80" | "carta",
   rollo: "3" | "4", lenguaje: "auto" | "starprnt" | "escpos", directa: { direccion, nombre } }. papel is the system printer's paper; rollo, the inches of the
   Star printer's roll; lenguaje, the command language ("auto": PassPRNT decides); directa, the Bluetooth printer chosen for
   js/12-direct-printing.js. "directa" only counts on a device that can do it: elsewhere the same person prints with PassPRNT.
   With nothing saved, the method follows the old company setting (config.impresion.metodo: "navegador" means system
   printing), so the default is the current behaviour. See native-app/STORES.md ("System printing").
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.systemPrinting = (function () {
  "use strict";
  var KEY = "impresion";
  var METHODS = ["passprnt", "sistema", "directa"];
  var ROLLS = ["3", "4"];
  var LANGUAGES = ["auto", "starprnt", "escpos"];
  var ID_CONT = "lp-impresion-sistema",
    STYLE_ID = "lp-impresion-sistema-estilo",
    RECEIPT_ID = "lp-impresion-sistema-recibo";

  function readSaved() {
    var v = LP.prefs ? LP.prefs.leer(KEY) : null;
    return v && typeof v === "object" ? v : {};
  }

  /** Effective preference of this person. cfg = company config (only used for the legacy default). */
  function preferences(cfg) {
    var g = readSaved();
    var legacy = cfg && cfg.impresion && cfg.impresion.metodo === "navegador" ? "sistema" : "passprnt";
    var chosen = METHODS.indexOf(g.metodo) >= 0 ? g.metodo : legacy;
    return {
      metodo: chosen === "directa" && !LP.directPrinting.disponible() ? "passprnt" : chosen,
      papel: LP.recibo.papelSistemaValido(g.papel),
      rollo: ROLLS.indexOf(g.rollo) >= 0 ? g.rollo : cfg && cfg.impresion && cfg.impresion.papel === "4" ? "4" : "3",
      lenguaje: LANGUAGES.indexOf(g.lenguaje) >= 0 ? g.lenguaje : "auto",
      guardado: METHODS.indexOf(g.metodo) >= 0,
    };
  }
  function method(cfg) {
    return preferences(cfg).metodo;
  }
  function paper(cfg) {
    return preferences(cfg).papel;
  }
  function roll(cfg) {
    return preferences(cfg).rollo;
  }
  function language(cfg) {
    return preferences(cfg).lenguaje;
  }

  /** The Bluetooth printer chosen for direct printing: { direccion, nombre }, empty when none. */
  function directPrinter() {
    var d = readSaved().directa || {};
    return { direccion: String(d.direccion || ""), nombre: String(d.nombre || "") };
  }
  /** Direct printing was chosen on another device and this one can't do it. */
  function directElsewhere() {
    return readSaved().metodo === "directa" && !LP.directPrinting.disponible();
  }

  /** Saves the person's preference (LP.prefs). Returns what was stored. */
  function save(p) {
    p = p || {};
    var g = Object.assign({}, readSaved());
    if (METHODS.indexOf(p.metodo) >= 0) g.metodo = p.metodo;
    if (p.papel !== undefined) g.papel = LP.recibo.papelSistemaValido(p.papel);
    if (ROLLS.indexOf(p.rollo) >= 0) g.rollo = p.rollo;
    if (LANGUAGES.indexOf(p.lenguaje) >= 0) g.lenguaje = p.lenguaje;
    if (p.directa) g.directa = { direccion: p.directa.direccion, nombre: p.directa.nombre };
    if (LP.prefs) LP.prefs.guardar(KEY, g).catch(function () {});
    return g;
  }

  /** The native printer plugin, when the page runs inside the Capacitor app and the plugin is installed. */
  function nativePlugin() {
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

  function remove() {
    [ID_CONT, STYLE_ID].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    });
  }

  /** Waits (max. 3 s) for the images of the receipt (logo, signature) so they are not missing from the print. */
  function waitImages(cont) {
    var pending = Array.prototype.slice.call(cont.querySelectorAll("img")).filter(function (im) {
      return !im.complete;
    });
    if (!pending.length) return Promise.resolve();
    return new Promise(function (ready) {
      var missing = pending.length,
        done = false;
      function one() {
        if (--missing <= 0 && !done) {
          done = true;
          ready();
        }
      }
      pending.forEach(function (im) {
        im.addEventListener("load", one);
        im.addEventListener("error", one);
      });
      setTimeout(function () {
        if (!done) {
          done = true;
          ready();
        }
      }, 3000);
    });
  }

  /**
   * Prints receipt lines with the system print dialog.
   * cfg = company config; sysPaper = "58" | "80" | "carta" (default: this device's preference); op = { titulo }
   * → Promise<{ ok, metodo:"sistema", via:"web"|"nativo", copias, papel, error }>
   */
  function print(lines, cfg, sysPaper, op) {
    op = op || {};
    var p = LP.recibo.papelSistemaValido(sysPaper || paper(cfg));
    var c = LP.recibo.configSistema(cfg, p);
    var copies = (c.impresion && c.impresion.copias) || 1;
    var res = { ok: false, metodo: "sistema", via: "web", copias: copies, papel: p, error: null };
    var page;
    try {
      remove();
      page = LP.recibo.paginaSistema(lines, c, p, { idCont: ID_CONT, id: RECEIPT_ID, copias: copies });
      res.copias = page.copias;
      var style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = page.estilo;
      document.head.appendChild(style);
      var cont = document.createElement("div");
      cont.id = ID_CONT;
      cont.setAttribute("aria-hidden", "true");
      cont.innerHTML = page.html; // every text is escaped by js/receipt.js
      document.body.appendChild(cont);
      LP.recibo.ajustarAncho(document, { puntos: page.spec.puntos, cols: page.spec.cols, id: RECEIPT_ID });
    } catch (e) {
      remove();
      res.error = LP.t("rec.1y") + " " + (e && e.message ? e.message : e);
      return Promise.resolve(res);
    }
    var name = op.titulo || LP.t("pag.14");
    return waitImages(document.getElementById(ID_CONT)).then(function () {
      var P = nativePlugin();
      if (P) {
        res.via = "nativo";
        return P.printWebView({ name: name })
          .then(
            function () {
              res.ok = true;
            },
            function (e1) {
              // Fallback: the plugin renders its own copy of the receipt (no script: CSP-safe and nothing to run).
              var doc = LP.recibo.html(lines, {
                puntos: page.spec.puntos,
                cols: page.spec.cols,
                paraImprimir: true,
                papelMm: page.spec.mm,
                sinScript: true,
                titulo: name,
              });
              return P.printHtml({ html: doc, name: name }).then(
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
            remove();
            return res;
          });
      }
      var clear = function () {
        window.removeEventListener("afterprint", clear);
        remove();
      };
      window.addEventListener("afterprint", clear);
      try {
        window.print();
        res.ok = true;
      } catch (e3) {
        clear();
        res.error = LP.t("imp.r");
      }
      return res;
    });
  }

  return {
    CLAVE: KEY,
    METHODS: METHODS,
    ID_CONT: ID_CONT,
    preferencias: preferences,
    metodo: method,
    papel: paper,
    rollo: roll,
    lenguaje: language,
    impresoraDirecta: directPrinter,
    directaEnOtro: directElsewhere,
    guardar: save,
    nativePlugin: nativePlugin,
    imprimir: print,
    quitar: remove,
  };
})();
