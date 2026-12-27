/* =====================================================================
   tests/test_legal_pages.js — The legal pages and their typed source (pure Node)
   The five pages in public/legal/ (the four legal ones and eliminar-cuenta), public/js/09-legal-documents.js and
   legal/manifest.json are generated from src/legal/ (TypeScript) with herramientas/generate-legal.js. The .html pages aren't in
   git: they're generated on every build. This test fails if:
     - an .html page is back in git or stops being in .gitignore (the source is TypeScript);
     - what the generator computes doesn't match byte for byte the generated files that are in the repository (someone edited one
       by hand, or changed the source and didn't regenerate);
     - the account deletion page loses an element eliminar-cuenta.js uses or changes the order of its scripts;
     - a page stops being static HTML: a <script>, an inline handler, an external resource or an extra link;
     - the start of the page, the navigation order or the footer with the identifier and the fingerprint changes;
     - the published fingerprint isn't that of the legal/<type>.md text with the legal/config.json placeholders;
     - a draft doesn't carry noindex, or a published version does;
     - a published version can be generated with an unfinished text;
     - the service worker stops precaching any of the pages.
   Usage: node tests/test_legal_pages.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  os = require("os"),
  path = require("path"),
  vm = require("vm"),
  crypto = require("crypto");
var ROOT = path.join(__dirname, "..");
var generador = require("../herramientas/generate-legal.js");

var ok = 0,
  bad = 0;
function testCase(name, f) {
  try {
    f();
    ok++;
    console.log("✓ " + name);
  } catch (e) {
    bad++;
    console.log("✗ " + name + " → " + e.message);
  }
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " expected " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "false condition");
}
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}
function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

/* Copies, ON PURPOSE, of what's published today: changing the order, a title or the start of the page is a decision. */
var TYPES = ["terminos", "privacidad", "cookies", "reembolsos"];
var TITULOS = {
  terminos: "Términos / Terms",
  privacidad: "Privacidad / Privacy",
  cookies: "Cookies",
  reembolsos: "Reembolsos / Refunds",
};
var COMIENZO_HTML =
  '<!doctype html>\n<html lang="es"><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>';
var NOINDEX = '<meta name="robots" content="noindex"/>';
var ENLACES = ["../index.html"].concat(
  TYPES.map(function (t) {
    return t + ".html";
  })
);

var font = generador.cargarFuente(); // compiled src/legal: the same the build uses
var calculado = generador.calcular();
var config = JSON.parse(read("legal/config.json"));
var LEGALES = (function () {
  var ctx = { window: {} };
  vm.runInNewContext(read("public/js/09-legal-documents.js"), ctx);
  return ctx.window.LP.LEGALES;
})();

var PAGINAS = TYPES.concat(["eliminar-cuenta"]).map(function (t) {
  return "public/legal/" + t + ".html";
});
function generada(t) {
  return calculado.archivos["public/legal/" + t + ".html"]; // what the build publishes (the file on disk isn't in git)
}

testCase("what the generator computes matches the files in the repository", function () {
  var routes = Object.keys(calculado.archivos);
  igual(
    routes,
    PAGINAS.concat(["public/native/captcha.html", "public/js/09-legal-documents.js", "legal/manifest.json"]),
    "archivos generados:"
  );
  ["public/js/09-legal-documents.js", "legal/manifest.json"].forEach(function (rel) {
    cierto(
      calculado.archivos[rel] === read(rel),
      rel + " no coincide con lo generado: corra `node herramientas/generate-legal.js` y no lo edite a mano"
    );
  });
});

testCase(".html pages are not in git: they are generated from TypeScript", function () {
  var git = require("child_process").spawnSync("git", ["ls-files", "--", "public/legal"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  cierto(git.status === 0, "git ls-files falló: " + git.stderr);
  igual(
    git.stdout.split("\n").filter(function (f) {
      return /\.html$/.test(f);
    }),
    [],
    ".html pages in git:"
  );
  var ignored = require("child_process").spawnSync("git", ["check-ignore"].concat(PAGINAS), {
    cwd: ROOT,
    encoding: "utf8",
  });
  igual(ignored.stdout.split("\n").filter(Boolean), PAGINAS, "public/legal/*.html must be in app/.gitignore:");
});

testCase("the account deletion page keeps what eliminar-cuenta.js uses", function () {
  var p = generada("eliminar-cuenta");
  cierto(/^<!doctype html>\n<html lang="es">/.test(p), "start of the page");
  cierto(p.indexOf("<title>Eliminar mi cuenta · Routero</title>") > 0, "title");
  ["borrado-form", "correo", "clave", "confirmacion", "solicitar", "resultado", "politica"].forEach(function (id) {
    cierto(p.indexOf(' id="' + id + '"') > 0, "falta #" + id);
  });
  igual(
    (p.match(/<script src="[^"]+"><\/script>/g) || []).map(function (s) {
      return s.slice(13, -11);
    }),
    ["../js/vendor/supabase.js", "../js/routero-config.js", "eliminar-cuenta.js"],
    "scripts:"
  );
  cierto(!/\son[a-z]+=/i.test(p), "inline handler");
});

/* The expected markup of the blocks, written apart from render.tsx: if the page drew something else, the comparison would show it. */
function escapar(t) {
  return t
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}
function lineToHtml(line) {
  return line
    .map(function (s) {
      var t = escapar(s.texto);
      return s.formato === "negrita"
        ? "<strong>" + t + "</strong>"
        : s.formato === "cursiva"
          ? "<em>" + t + "</em>"
          : t;
    })
    .join("");
}
function bloquesAHtml(blocks) {
  return blocks
    .map(function (b) {
      if (b.tipo === "titulo") return "<h" + b.nivel + ">" + lineToHtml(b.linea) + "</h" + b.nivel + ">";
      if (b.tipo === "lista")
        return (
          "<ul>" +
          b.items
            .map(function (i) {
              return "<li>" + lineToHtml(i) + "</li>";
            })
            .join("") +
          "</ul>"
        );
      return "<p>" + b.lineas.map(lineToHtml).join("<br/>") + "</p>";
    })
    .join("");
}

testCase("the typed source exposes the four documents in published order", function () {
  igual(Array.from(font.TYPES), TYPES, "TIPOS:");
  igual(font.NAMES, TITULOS, "NOMBRES:");
  igual(Object.keys(LEGALES.documentos), TYPES, "LP.LEGALES.documentos:");
  igual(
    Object.keys(LEGALES.documentos.terminos),
    ["id", "titulo", "sha256", "texto", "bloques"],
    "fields of a document:"
  );
  igual(LEGALES.config, config, "LP.LEGALES.config no es legal/config.json:");
});

testCase("each page is static HTML: no scripts, no inline handlers and no external resources", function () {
  TYPES.forEach(function (t) {
    var page = generada(t);
    cierto(!/<script/i.test(page), t + ": lleva un <script>");
    cierto(
      !/<(link|img|iframe|object|embed|form|base)\b/i.test(page),
      t + ": lleva una etiqueta que carga o envía algo"
    );
    var labels = page.match(/<[a-z][^>]*>/gi) || [];
    labels.forEach(function (e) {
      cierto(!/\son[a-z]+\s*=/i.test(e), t + ": manejador en línea en " + e);
      cierto(!/\s(src|srcset|action|style)\s*=/i.test(e), t + ": atributo no esperado en " + e);
    });
    var links = (page.match(/href="[^"]*"/g) || []).map(function (h) {
      return h.slice(6, -1);
    });
    igual(links, ENLACES, t + ": enlaces de la página:");
  });
});

testCase("each page keeps its start, its title, the navigation and the footer with the fingerprint", function () {
  TYPES.forEach(function (t) {
    var page = generada(t),
      doc = LEGALES.documentos[t];
    var head = COMIENZO_HTML + (config.publicado ? "" : NOINDEX) + "<title>Routero · " + TITULOS[t] + "</title><style>";
    cierto(page.indexOf(head) === 0, t + ": el comienzo de la página cambió");
    cierto(page.indexOf('<nav class="lg-nav" aria-label="Legal">') > 0, t + ": falta nav");
    cierto(page.indexOf('href="' + t + '.html" aria-current="page"') > 0, t + ": falta aria-current");
    igual(doc.id, t + "-" + config.version, t + ": identificador:");
    var end =
      "<main>" +
      bloquesAHtml(doc.bloques) +
      "</main><footer><small>Documento " +
      doc.id +
      " · SHA-256 " +
      doc.sha256 +
      "</small></footer></div></body></html>\n";
    cierto(page.slice(-end.length) === end, t + ": el texto o el pie de la página no son los del documento");
    igual((page.match(/<style>/g) || []).length, 1, t + ": hojas de estilo en línea:");
    igual(doc.titulo, TITULOS[t], t + ": título:");
  });
});

testCase("the published fingerprint is the source text's with the placeholders from legal/config.json", function () {
  var manifest = JSON.parse(read("legal/manifest.json"));
  igual(
    manifest.map(function (m) {
      return m.tipo;
    }),
    TYPES,
    "manifest.json:"
  );
  TYPES.forEach(function (t, i) {
    // the same calculation, written separately: if the typed source changed how it builds the text, it would show here
    var text = read("legal/" + t + ".md")
      .replace(/\r\n/g, "\n")
      .replace(/\{\{(\w+)\}\}/g, function (_, key) {
        return config[key] ? String(config[key]) : "[PENDIENTE: " + key + "]";
      });
    var doc = LEGALES.documentos[t];
    cierto(doc.texto === text, t + ": el texto publicado no es el de legal/" + t + ".md");
    igual(doc.sha256, sha256(text), t + ": huella:");
    igual(manifest[i], { tipo: t, id: doc.id, sha256: doc.sha256 }, t + ": manifest.json:");
    igual(doc.bloques, font.toBlocks(text), t + ": los bloques del documento no salen de su texto:");
    if (config.publicado) cierto(!/PENDIENTE|BORRADOR/i.test(text), t + ": publicado con texto sin finalizar");
  });
});

testCase("a draft carries noindex and a published version does not", function () {
  var doc = LEGALES.documentos.terminos;
  var draft = font.legalPage(doc, false),
    published = font.legalPage(doc, true);
  cierto(draft.indexOf(COMIENZO_HTML + NOINDEX + "<title>") === 0, "the draft has no noindex before the title");
  cierto(published.indexOf("noindex") < 0, "the published version carries noindex");
  igual(draft.replace(NOINDEX, ""), published, "the draft and the published version differ in more than noindex:");
  TYPES.forEach(function (t) {
    igual(generada(t).indexOf(NOINDEX) >= 0, !config.publicado, t + ": noindex en la página del repositorio:");
  });
});

testCase("text becomes headings, paragraphs, lists and bold, with nothing arriving as markup", function () {
  var N = function (t) {
    return { texto: t, formato: "normal" };
  };
  igual(font.toBlocks('# Uno\n\nprimera\nsegunda\n \n## Dos\n### Tres <b>&"x"\n#### no es título\n#tampoco\nfin'), [
    { tipo: "titulo", nivel: 1, linea: [N("Uno")] },
    { tipo: "parrafo", lineas: [[N("primera")], [N("segunda")]] },
    { tipo: "titulo", nivel: 2, linea: [N("Dos")] },
    { tipo: "titulo", nivel: 3, linea: [N('Tres <b>&"x"')] },
    { tipo: "parrafo", lineas: [[N("#### no es título")], [N("#tampoco")], [N("fin")]] },
  ]);
  igual(font.toBlocks(""), []);
  // bold, italic and bullet lists
  igual(font.toSegments("a **x** b *y* c"), [
    N("a "),
    { texto: "x", formato: "negrita" },
    N(" b "),
    { texto: "y", formato: "cursiva" },
    N(" c"),
  ]);
  igual(font.toSegments("**solo**"), [{ texto: "solo", formato: "negrita" }]);
  igual(font.toSegments("2 * 3 ** sin cierre"), [N("2 * 3 ** sin cierre")], "asteriscos sin pareja:");
  igual(font.toSegments("**abierta"), [N("**abierta")], "negrita sin cierre:");
  igual(font.toSegments("** x **"), [N("** x **")], "asteriscos con espacios:");
  igual(font.toBlocks("Intro **a**\n- uno **b**\n- dos\ncierra\n- tres\n\n- cuatro"), [
    { tipo: "parrafo", lineas: [[N("Intro "), { texto: "a", formato: "negrita" }]] },
    { tipo: "lista", items: [[N("uno "), { texto: "b", formato: "negrita" }], [N("dos")]] },
    { tipo: "parrafo", lineas: [[N("cierra")]] },
    { tipo: "lista", items: [[N("tres")]] },
    { tipo: "lista", items: [[N("cuatro")]] },
  ]);
  igual(font.toBlocks("<script>alert(1)</script>"), [{ tipo: "parrafo", lineas: [[N("<script>alert(1)</script>")]] }]);
  var doc = {
    id: 'x-<1>&"',
    titulo: "A & B",
    sha256: "00",
    texto: "",
    bloques: font.toBlocks("Dato **x**\n- <b>uno</b>\n- *dos*\n<img src=x onerror=alert(1)>"),
  };
  var page = font.legalPage(doc, true);
  cierto(page.indexOf("<title>Routero · A &amp; B</title>") > 0, "the title is not escaped");
  cierto(page.indexOf("<small>Documento x-&lt;1&gt;&amp;&quot; · SHA-256 00</small>") > 0, "the footer is not escaped");
  cierto(page.indexOf("<img") < 0 && page.indexOf("<b>") < 0, "the text arrives unescaped");
  cierto(
    page.indexOf("<main><p>Dato <strong>x</strong></p><ul><li>&lt;b&gt;uno&lt;/b&gt;</li><li><em>dos</em></li></ul>") >
      0,
    "bold, italics or the list are not drawn as elements"
  );
  cierto(page.indexOf("**") < 0, "quedan asteriscos a la vista");
  // the real documents: bold and lists are elements, no literal "**" is left, and every bullet of the source is a list item
  TYPES.forEach(function (t) {
    var d = LEGALES.documentos[t],
      p = generada(t),
      bullets = (d.texto.match(/^- /gm) || []).length;
    cierto(p.indexOf("**") < 0, t + ": la página muestra asteriscos de negrita");
    cierto(!/<p>[^<]*(<br\/>)?- /.test(p), t + ": una viñeta quedó como texto en un párrafo");
    igual((p.match(/<li>/g) || []).length, bullets, t + ": elementos de lista:");
    cierto(/<strong>/.test(p) === /\*\*\S/.test(d.texto), t + ": negritas del texto y de la página:");
  });
});

testCase("a placeholder without a value stays visible in a draft and blocks publishing", function () {
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "routero-legal-"));
  try {
    fs.mkdirSync(path.join(tmp, "legal"));
    fs.writeFileSync(
      path.join(tmp, "legal", "cookies.md"),
      "# Cookies\r\n\r\nOperador: {{operador}}\r\nCorreo: {{falta}}\r\n"
    );
    var draft = font.readDocument(tmp, "cookies", { version: "v1", publicado: false, operador: "Ejemplo" });
    igual(draft.texto, "# Cookies\n\nOperador: Ejemplo\nCorreo: [PENDIENTE: falta]\n");
    igual(draft.id, "cookies-v1");
    igual(draft.sha256, sha256(draft.texto));
    igual(draft.bloques, [
      { tipo: "titulo", nivel: 1, linea: [{ texto: "Cookies", formato: "normal" }] },
      {
        tipo: "parrafo",
        lineas: [
          [{ texto: "Operador: Ejemplo", formato: "normal" }],
          [{ texto: "Correo: [PENDIENTE: falta]", formato: "normal" }],
        ],
      },
    ]);
    var error = null;
    try {
      font.readDocument(tmp, "cookies", { version: "v1", publicado: true, operador: "Ejemplo" });
    } catch (e) {
      error = e;
    }
    cierto(
      error && /Documento sin finalizar: cookies/.test(error.message),
      "a published version accepted a placeholder without a value"
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

testCase("the service worker precaches the legal pages", function () {
  var sw = read("public/sw.js");
  TYPES.concat(["eliminar-cuenta"]).forEach(function (t) {
    cierto(sw.indexOf('"legal/' + t + '.html"') > 0, "public/sw.js no precarga legal/" + t + ".html");
  });
});

console.log(
  (bad ? "✗ " : "✓ ") +
    "Legal pages: " +
    ok +
    " checks green" +
    (bad ? ", " + bad + " with failures" : "") +
    " (typed source, generated files, fingerprints and HTML without scripts)"
);
process.exit(bad ? 1 : 0);
