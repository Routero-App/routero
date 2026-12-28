/* =====================================================================
   12-direct-printing.js — Receipts straight to the Bluetooth printer, without another app (LP.directPrinting)
   Only in the Android app: the ReceiptPrinter plugin (native-app/assets/android/ReceiptPrinterPlugin.java) sends the bytes that are
   built here to a printer paired in the phone's Bluetooth settings. An iPhone or iPad needs its own plugin and the maker's Apple
   registration (native-app/STORES.md), and a browser can't do it.
   The receipt goes as a picture (LP.recibo.aLienzo), so the paper is the same as the preview, accents and logo included.
   Two command languages, because the Woosim WSP-i350 and the Star SM-T300i are the same printer with different settings:
   - ESC/POS ("auto" too): ESC * 33, in both makers' manuals. GS v 0, the usual one elsewhere, is in neither.
     https://woosimsystems.com/wp-content/uploads/2021/06/Command-manual_Ver2.7-1.pdf
     https://www.starasia.com/Download/Manual/mobile_pm_en.pdf
   - StarPRNT: ESC GS S. https://starmicronics.com/support/Mannualfolder/StarPRNT_cm_en.pdf
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.directPrinting = (function () {
  "use strict";
  var ESC = 0x1b,
    GS = 0x1d,
    LF = 0x0a,
    BAND = 24, // rows of dots in each ESC * 33 band
    TEAR = 100,
    STAR_ROWS = 255,
    DARK = 160, // a grey darker than this is ink: thin letters keep their edges
    PAPER_OUT = 1,
    COVER_OPEN = 2; // bits of the ESC v answer
  var busy = false;

  function plugin() {
    var cap = window.Capacitor;
    return (LP.nativo && LP.nativo.activo && cap && cap.Plugins && cap.Plugins.ReceiptPrinter) || null;
  }
  function available() {
    return !!plugin() && LP.nativo.plataforma === "android";
  }

  /** Canvas pixels (RGBA) → rows of bits, 1 = ink, leftmost dot in the highest bit. */
  function toBits(image) {
    var wide = Math.ceil(image.width / 8),
      bits = new Uint8Array(wide * image.height),
      px = image.data;
    for (var y = 0; y < image.height; y++)
      for (var x = 0; x < image.width; x++) {
        var i = (y * image.width + x) * 4;
        if (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114 < DARK) bits[y * wide + (x >> 3)] |= 0x80 >> (x & 7);
      }
    return { ancho: image.width, alto: image.height, bytes: wide, bits: bits };
  }

  function escpos(b) {
    var out = [ESC, 0x40, ESC, 0x33, BAND];
    for (var top = 0; top < b.alto; top += BAND) {
      var band = [],
        ink = false;
      for (var x = 0; x < b.ancho; x++)
        for (var part = 0; part < 3; part++) {
          var column = 0;
          for (var bit = 0; bit < 8; bit++) {
            var y = top + part * 8 + bit;
            if (y < b.alto && b.bits[y * b.bytes + (x >> 3)] & (0x80 >> (x & 7))) column |= 0x80 >> bit;
          }
          if (column) ink = true;
          band.push(column);
        }
      if (ink) {
        out.push(ESC, 0x2a, 33, b.ancho & 255, b.ancho >> 8);
        for (var k = 0; k < band.length; k++) out.push(band[k]);
      }
      out.push(LF);
    }
    out.push(ESC, 0x4a, TEAR); // past the tear bar
    return out;
  }

  function starprnt(b) {
    var out = [ESC, 0x40];
    for (var top = 0; top < b.alto; top += STAR_ROWS) {
      var rows = Math.min(STAR_ROWS, b.alto - top);
      out.push(ESC, GS, 0x53, 1, b.bytes & 255, b.bytes >> 8, rows, 0, 0);
      for (var i = top * b.bytes; i < (top + rows) * b.bytes; i++) out.push(b.bits[i]);
    }
    out.push(ESC, 0x64, 3); // to the tear bar, and the cut where there is a cutter
    return out;
  }

  /** The whole job for the plugin. bits = toBits(); language = "auto" | "escpos" | "starprnt". */
  function job(bits, language, copies) {
    var star = language === "starprnt";
    var one = star ? starprnt(bits) : escpos(bits),
      all = [];
    for (var c = 0; c < copies; c++) for (var i = 0; i < one.length; i++) all.push(one[i]);
    // the paper at 40 mm/s (8 dots per mm), slower than the printer, plus what the phone still had to send
    var printMs = 5000 + Math.ceil(((bits.alto * copies) / 320) * 1000);
    return {
      // DLE EOT EOT answers at once; ESC v waits its turn behind the receipt, so its answer means that the receipt was read
      ask: star ? [] : [0x10, 0x04, 0x04],
      askWaitMs: star ? 0 : 1500,
      stopMask: star ? 0 : PAPER_OUT | COVER_OPEN,
      data: all,
      confirm: star ? [] : [ESC, 0x76],
      confirmWaitMs: printMs,
    };
  }

  function base64(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  /** The plugin's answer → { ok, confirmado, error }. */
  function readAnswer(r) {
    var state = r.sent ? r.after : r.before;
    if (state >= 0 && state & COVER_OPEN) return { ok: false, confirmado: false, error: LP.t("dir.tapa") };
    if (state >= 0 && state & PAPER_OUT) return { ok: false, confirmado: false, error: LP.t("dir.papel") };
    return { ok: true, confirmado: r.after >= 0, error: null };
  }

  function errorText(e) {
    var known = {
      BLUETOOTH_OFF: "dir.apagado",
      PERMISSION: "dir.permiso",
      NOT_FOUND: "dir.noEsta",
      LOST: "dir.cortado",
    };
    return LP.t(known[e && e.code] || "dir.noConecta");
  }

  /** Paired devices, the ones that say they are printers first. Asks for the Bluetooth permission the first time. */
  function printers() {
    return plugin()
      .list()
      .then(
        function (r) {
          return r.printers.slice().sort(function (a, b) {
            return Number(b.printer) - Number(a.printer) || a.name.localeCompare(b.name);
          });
        },
        function (e) {
          throw new Error(errorText(e));
        }
      );
  }

  /**
   * Prints receipt lines. op = { puntos, cols, copias, lenguaje, direccion }
   * → Promise<{ ok, confirmado, error }>; confirmado = the printer answered after the receipt.
   */
  function print(lines, op) {
    if (!op.direccion) return Promise.resolve({ ok: false, confirmado: false, error: LP.t("dir.elegir") });
    if (busy) return Promise.resolve({ ok: false, confirmado: false, error: LP.t("dir.ocupada") });
    busy = true;
    return LP.recibo
      .aLienzo(lines, { puntos: op.puntos, cols: op.cols, tramado: true })
      .then(function (canvas) {
        var image = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
        var j = job(toBits(image), op.lenguaje, op.copias);
        return plugin().print({
          address: op.direccion,
          ask: base64(j.ask),
          askWaitMs: j.askWaitMs,
          stopMask: j.stopMask,
          data: base64(j.data),
          confirm: base64(j.confirm),
          confirmWaitMs: j.confirmWaitMs,
        });
      })
      .then(readAnswer, function (e) {
        return { ok: false, confirmado: false, error: errorText(e) };
      })
      .then(function (r) {
        busy = false;
        return r;
      });
  }

  function openSettings() {
    return plugin().openSettings();
  }

  return {
    disponible: available,
    impresoras: printers,
    imprimir: print,
    abrirAjustes: openSettings,
    toBits: toBits,
    job: job,
    readAnswer: readAnswer,
  };
})();
