/* =====================================================================
   tests/test_direct_printing.js — Receipts straight to the Bluetooth printer (js/12-direct-printing.js): the bytes of both printer
   languages, checked by drawing them back as a printer would, and what each answer of the printer means. Node only.
   NOT covered: a real printer.   Usage: node tests/test_direct_printing.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("assert");
var ROOT = path.join(__dirname, "..");
var ok = 0,
  bad = 0,
  queue = [];
function check(n, f) {
  queue.push([n, f]);
}
function read(f) {
  return fs.readFileSync(path.join(ROOT, f), "utf8");
}

function load(plugin, platform) {
  var ctx = { console: console, Promise: Promise, btoa: btoa };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx, "en");
  ctx.Capacitor = { Plugins: plugin ? { ReceiptPrinter: plugin } : {} };
  ctx.LP.nativo = { activo: !!platform, plataforma: platform || "web" };
  vm.runInContext(read("public/js/12-direct-printing.js"), ctx, { filename: "12-direct-printing.js" });
  return ctx.LP;
}
var D = load().directPrinting;

/** A picture with known ink: a border, a diagonal and an empty stretch taller than one band. */
var WIDE = 576,
  HIGH = 301;
function ink(x, y) {
  if (y >= 100 && y < 190) return false;
  return x === 0 || x === WIDE - 1 || y === 0 || y === HIGH - 1 || x === y || (x * 7 + y * 3) % 11 === 0;
}
function picture() {
  var data = new Uint8ClampedArray(WIDE * HIGH * 4);
  for (var y = 0; y < HIGH; y++)
    for (var x = 0; x < WIDE; x++) {
      var i = (y * WIDE + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = ink(x, y) ? 0 : 255;
      data[i + 3] = 255;
    }
  return { width: WIDE, height: HIGH, data: data };
}
function samePicture(paper) {
  for (var y = 0; y < HIGH; y++)
    for (var x = 0; x < WIDE; x++)
      if (!!(paper[y] && paper[y][x]) !== ink(x, y)) throw new Error("wrong dot at " + x + "," + y);
}

/** Reads ESC/POS as the makers' manuals describe it. Throws on any command that is not in them. */
function printEscpos(bytes) {
  var paper = [],
    y = 0,
    spacing = 30,
    i = 0;
  while (i < bytes.length) {
    var b = bytes[i];
    if (b === 0x0a) {
      y += spacing;
      i++;
      continue;
    }
    assert.equal(b, 0x1b, "a loose byte at " + i + " would print as a letter");
    var c = bytes[i + 1];
    if (c === 0x40) {
      spacing = 30;
      i += 2;
    } else if (c === 0x33) {
      spacing = bytes[i + 2];
      i += 3;
    } else if (c === 0x4a) {
      y += bytes[i + 2];
      i += 3;
    } else if (c === 0x2a) {
      assert.equal(bytes[i + 2], 33);
      var n = bytes[i + 3] + bytes[i + 4] * 256;
      i += 5;
      for (var x = 0; x < n; x++)
        for (var part = 0; part < 3; part++, i++)
          for (var bit = 0; bit < 8; bit++)
            if (bytes[i] & (0x80 >> bit)) {
              var row = y + part * 8 + bit;
              (paper[row] = paper[row] || {})[x] = true;
            }
    } else throw new Error("unknown command ESC " + c);
  }
  return { paper: paper, y: y };
}
function printStar(bytes) {
  var paper = [],
    y = 0,
    i = 0;
  while (i < bytes.length) {
    assert.equal(bytes[i], 0x1b, "a loose byte at " + i);
    if (bytes[i + 1] === 0x40) i += 2;
    else if (bytes[i + 1] === 0x64) i += 3;
    else {
      assert.deepEqual([bytes[i + 1], bytes[i + 2], bytes[i + 3]], [0x1d, 0x53, 1]);
      var wide = bytes[i + 4] + bytes[i + 5] * 256,
        rows = bytes[i + 6] + bytes[i + 7] * 256;
      assert.equal(bytes[i + 8], 0, "black");
      i += 9;
      for (var r = 0; r < rows; r++, y++)
        for (var k = 0; k < wide; k++, i++)
          for (var bit = 0; bit < 8; bit++)
            if (bytes[i] & (0x80 >> bit)) (paper[y] = paper[y] || {})[k * 8 + bit] = true;
    }
  }
  return { paper: paper, y: y };
}

check("ESC/POS: the printer draws the same dots, and an empty stretch only feeds paper", function () {
  var bytes = D.job(D.toBits(picture()), "escpos", 1).data;
  samePicture(printEscpos(bytes).paper);
  var bands = Math.ceil(HIGH / 24);
  assert.ok(bytes.length < bands * (WIDE * 3 + 6), "the empty bands carry no dots");
});
check("automatic is ESC/POS", function () {
  var b = D.toBits(picture());
  assert.deepEqual(D.job(b, "auto", 1), D.job(b, "escpos", 1));
});
check("StarPRNT: the printer draws the same dots", function () {
  var p = printStar(D.job(D.toBits(picture()), "starprnt", 1).data);
  samePicture(p.paper);
  assert.equal(p.y, HIGH);
});
check("copies: the receipt goes as many times as asked, one after the other", function () {
  var b = D.toBits(picture());
  ["escpos", "starprnt"].forEach(function (l) {
    var one = D.job(b, l, 1),
      three = D.job(b, l, 3);
    assert.equal(three.data.length, one.data.length * 3);
    assert.ok(three.confirmWaitMs > one.confirmWaitMs);
  });
});
check("the printer's answers: out of paper, cover open, printed, silent", function () {
  var r = D.readAnswer;
  assert.match(r({ sent: false, before: 0x31, after: -1 }).error, /out of paper/);
  assert.match(r({ sent: false, before: 0x32, after: -1 }).error, /cover is open/);
  assert.match(r({ sent: true, before: 0x30, after: 0x31 }).error, /out of paper/, "it ran out halfway");
  [0x30, 0x34].forEach(function (normal) {
    assert.deepEqual(Object.assign({}, r({ sent: true, before: normal, after: normal })), {
      ok: true,
      confirmado: true,
      error: null,
    });
  });
  assert.equal(r({ sent: true, before: -1, after: -1 }).confirmado, false, "silence is never 'printed'");
});
check("an ordinary ESC/POS printer: its normal answers are not taken for an open cover", function () {
  var r = D.readAnswer,
    stop = Array.from(D.job(D.toBits(picture()), "escpos", 1).stop);
  // Epson's DLE EOT 4: 0x12 fine, 0x1e paper near its end, 0x72 and 0x7e no paper
  [0x12, 0x1e].forEach(function (fine) {
    assert.ok(stop.indexOf(fine) < 0, "prints");
    [0x00, 0x03].forEach(function (after) {
      assert.equal(r({ sent: true, before: fine, after: after }).confirmado, true);
    });
    assert.match(r({ sent: true, before: fine, after: 0x0c }).error, /out of paper/, "it ran out halfway");
    assert.equal(r({ sent: true, before: fine, after: -1 }).confirmado, false);
  });
  [0x72, 0x7e].forEach(function (none) {
    assert.ok(stop.indexOf(none) >= 0, "does not print");
    assert.match(r({ sent: false, before: none, after: -1 }).error, /out of paper/);
  });
  // and the Woosim and Star ones stop, or not, exactly as their bits 0 and 1 say
  for (var b = 0x30; b < 0x40; b++) assert.equal(stop.indexOf(b) >= 0, (b & 3) !== 0, "0x" + b.toString(16));
});
check("only the Android app offers it", function () {
  var p = { print: function () {} };
  assert.equal(load().directPrinting.disponible(), false, "browser");
  assert.equal(load(p, "ios").directPrinting.disponible(), false, "iPhone");
  assert.equal(load(null, "android").directPrinting.disponible(), false, "an older APK without the plugin");
  assert.equal(load(p, "android").directPrinting.disponible(), true);
});
check("printing: one job at a time, a clear message for each failure, and free again afterwards", async function () {
  var answer;
  var LP = load(
    {
      print: function () {
        return new Promise(function (yes, no) {
          answer = { yes: yes, no: no };
        });
      },
    },
    "android"
  );
  LP.recibo = {
    aLienzo: function () {
      return Promise.resolve({ width: WIDE, height: HIGH, getContext: () => ({ getImageData: picture }) });
    },
  };
  var op = { puntos: WIDE, cols: 42, copias: 1, lenguaje: "auto", direccion: "00:11:22:33:44:55" };
  assert.match((await LP.directPrinting.imprimir([], Object.assign({}, op, { direccion: "" }))).error, /Choose/);
  var codes = { BLUETOOTH_OFF: /is off/, PERMISSION: /permission/, NOT_FOUND: /no longer paired/, LOST: /was lost/ };
  codes.NO_CONNECTION = /Could not connect/;
  for (var code in codes) {
    var first = LP.directPrinting.imprimir([], op);
    assert.match((await LP.directPrinting.imprimir([], op)).error, /still printing/);
    await new Promise(setImmediate);
    answer.no({ code: code });
    var r = await first;
    assert.equal(r.ok, false);
    assert.match(r.error, codes[code]);
  }
});

(async function () {
  for (var i = 0; i < queue.length; i++) {
    try {
      await queue[i][1]();
      ok++;
      console.log("✓ " + queue[i][0]);
    } catch (e) {
      bad++;
      console.log("✗ " + queue[i][0] + "\n    → " + (e && e.message ? e.message : e));
    }
  }
  console.log(ok + " ok, " + bad + " bad");
  process.exit(bad ? 1 : 0);
})();
