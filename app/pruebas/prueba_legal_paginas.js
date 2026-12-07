/* =====================================================================
   pruebas/prueba_legal_paginas.js — Las páginas legales y su fuente tipada (Node puro)
   Las cinco páginas de public/legal/ (las cuatro legales y eliminar-cuenta), public/js/09-legal-documentos.js y
   legal/manifest.json se generan desde src/legal/ (TypeScript) con herramientas/generar-legales.js. Las páginas .html no están en
   git: se generan en cada build. Esta prueba falla si:
     - una página .html vuelve a estar en git o deja de estar en .gitignore (la fuente es TypeScript);
     - lo que calcula el generador no coincide byte a byte con los generados que sí están en el repositorio (alguien editó uno a
       mano, o cambió la fuente y no regeneró);
     - la página de borrado de cuenta pierde un elemento que usa eliminar-cuenta.js o cambia el orden de sus scripts;
     - una página deja de ser HTML estático: un <script>, un manejador en línea, un recurso externo o un enlace de más;
     - cambia el comienzo de la página, el orden de la navegación o el pie con el identificador y la huella;
     - la huella publicada no es la del texto de legal/<tipo>.md con los marcadores de legal/config.json;
     - un borrador no lleva noindex, o una versión publicada sí;
     - se puede generar una versión publicada con un texto sin finalizar;
     - el service worker deja de precargar alguna de las páginas.
   Uso: node pruebas/prueba_legal_paginas.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  os = require("os"),
  path = require("path"),
  vm = require("vm"),
  crypto = require("crypto");
var RAIZ = path.join(__dirname, "..");
var generador = require("../herramientas/generar-legales.js");

var ok = 0,
  mal = 0;
function prueba(nombre, f) {
  try {
    f();
    ok++;
    console.log("✓ " + nombre);
  } catch (e) {
    mal++;
    console.log("✗ " + nombre + " → " + e.message);
  }
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "condición falsa");
}
function leer(rel) {
  return fs.readFileSync(path.join(RAIZ, rel), "utf8");
}
function sha256(texto) {
  return crypto.createHash("sha256").update(texto, "utf8").digest("hex");
}

/* Copias A PROPÓSITO de lo que hoy se publica: cambiar el orden, un título o el comienzo de la página es una decisión. */
var TIPOS = ["terminos", "privacidad", "cookies", "reembolsos"];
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
  TIPOS.map(function (t) {
    return t + ".html";
  })
);

var fuente = generador.cargarFuente(); // src/legal compilado: lo mismo que usa el build
var calculado = generador.calcular();
var config = JSON.parse(leer("legal/config.json"));
var LEGALES = (function () {
  var ctx = { window: {} };
  vm.runInNewContext(leer("public/js/09-legal-documentos.js"), ctx);
  return ctx.window.LP.LEGALES;
})();

var PAGINAS = TIPOS.concat(["eliminar-cuenta"]).map(function (t) {
  return "public/legal/" + t + ".html";
});
function generada(t) {
  return calculado.archivos["public/legal/" + t + ".html"]; // lo que el build publica (el archivo en disco no está en git)
}

prueba("lo que calcula el generador coincide con los archivos del repositorio", function () {
  var rutas = Object.keys(calculado.archivos);
  igual(rutas, PAGINAS.concat(["public/js/09-legal-documentos.js", "legal/manifest.json"]), "archivos generados:");
  ["public/js/09-legal-documentos.js", "legal/manifest.json"].forEach(function (rel) {
    cierto(
      calculado.archivos[rel] === leer(rel),
      rel + " no coincide con lo generado: corra `node herramientas/generar-legales.js` y no lo edite a mano"
    );
  });
});

prueba("las páginas .html no están en git: se generan desde TypeScript", function () {
  var git = require("child_process").spawnSync("git", ["ls-files", "--", "public/legal"], {
    cwd: RAIZ,
    encoding: "utf8",
  });
  cierto(git.status === 0, "git ls-files falló: " + git.stderr);
  igual(
    git.stdout.split("\n").filter(function (f) {
      return /\.html$/.test(f);
    }),
    [],
    "páginas .html en git:"
  );
  var ignorado = require("child_process").spawnSync("git", ["check-ignore"].concat(PAGINAS), {
    cwd: RAIZ,
    encoding: "utf8",
  });
  igual(ignorado.stdout.split("\n").filter(Boolean), PAGINAS, "public/legal/*.html debe estar en app/.gitignore:");
});

prueba("la página de borrado de cuenta conserva lo que usa eliminar-cuenta.js", function () {
  var p = generada("eliminar-cuenta");
  cierto(/^<!doctype html>\n<html lang="es">/.test(p), "comienzo de la página");
  cierto(p.indexOf("<title>Eliminar mi cuenta · Routero</title>") > 0, "título");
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
  cierto(!/\son[a-z]+=/i.test(p), "manejador en línea");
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
function lineaAHtml(linea) {
  return linea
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
function bloquesAHtml(bloques) {
  return bloques
    .map(function (b) {
      if (b.tipo === "titulo") return "<h" + b.nivel + ">" + lineaAHtml(b.linea) + "</h" + b.nivel + ">";
      if (b.tipo === "lista")
        return (
          "<ul>" +
          b.items
            .map(function (i) {
              return "<li>" + lineaAHtml(i) + "</li>";
            })
            .join("") +
          "</ul>"
        );
      return "<p>" + b.lineas.map(lineaAHtml).join("<br/>") + "</p>";
    })
    .join("");
}

prueba("la fuente tipada expone los cuatro documentos en el orden publicado", function () {
  igual(Array.from(fuente.TIPOS), TIPOS, "TIPOS:");
  igual(fuente.NOMBRES, TITULOS, "NOMBRES:");
  igual(Object.keys(LEGALES.documentos), TIPOS, "LP.LEGALES.documentos:");
  igual(
    Object.keys(LEGALES.documentos.terminos),
    ["id", "titulo", "sha256", "texto", "bloques"],
    "campos de un documento:"
  );
  igual(LEGALES.config, config, "LP.LEGALES.config no es legal/config.json:");
});

prueba("cada página es HTML estático: sin scripts, sin manejadores en línea y sin recursos externos", function () {
  TIPOS.forEach(function (t) {
    var pagina = generada(t);
    cierto(!/<script/i.test(pagina), t + ": lleva un <script>");
    cierto(
      !/<(link|img|iframe|object|embed|form|base)\b/i.test(pagina),
      t + ": lleva una etiqueta que carga o envía algo"
    );
    var etiquetas = pagina.match(/<[a-z][^>]*>/gi) || [];
    etiquetas.forEach(function (e) {
      cierto(!/\son[a-z]+\s*=/i.test(e), t + ": manejador en línea en " + e);
      cierto(!/\s(src|srcset|action|style)\s*=/i.test(e), t + ": atributo no esperado en " + e);
    });
    var enlaces = (pagina.match(/href="[^"]*"/g) || []).map(function (h) {
      return h.slice(6, -1);
    });
    igual(enlaces, ENLACES, t + ": enlaces de la página:");
  });
});

prueba("cada página conserva su comienzo, su título, la navegación y el pie con la huella", function () {
  TIPOS.forEach(function (t) {
    var pagina = generada(t),
      doc = LEGALES.documentos[t];
    var cabeza =
      COMIENZO_HTML + (config.publicado ? "" : NOINDEX) + "<title>Routero · " + TITULOS[t] + "</title><style>";
    cierto(pagina.indexOf(cabeza) === 0, t + ": el comienzo de la página cambió");
    cierto(pagina.indexOf('<nav class="lg-nav" aria-label="Legal">') > 0, t + ": falta nav");
    cierto(pagina.indexOf('href="' + t + '.html" aria-current="page"') > 0, t + ": falta aria-current");
    igual(doc.id, t + "-" + config.version, t + ": identificador:");
    var final =
      "<main>" +
      bloquesAHtml(doc.bloques) +
      "</main><footer><small>Documento " +
      doc.id +
      " · SHA-256 " +
      doc.sha256 +
      "</small></footer></div></body></html>\n";
    cierto(pagina.slice(-final.length) === final, t + ": el texto o el pie de la página no son los del documento");
    igual((pagina.match(/<style>/g) || []).length, 1, t + ": hojas de estilo en línea:");
    igual(doc.titulo, TITULOS[t], t + ": título:");
  });
});

prueba("la huella publicada es la del texto fuente con los marcadores de legal/config.json", function () {
  var manifiesto = JSON.parse(leer("legal/manifest.json"));
  igual(
    manifiesto.map(function (m) {
      return m.tipo;
    }),
    TIPOS,
    "manifest.json:"
  );
  TIPOS.forEach(function (t, i) {
    // el mismo cálculo, escrito aparte: si la fuente tipada cambiara cómo arma el texto, aquí se vería
    var texto = leer("legal/" + t + ".md")
      .replace(/\r\n/g, "\n")
      .replace(/\{\{(\w+)\}\}/g, function (_, clave) {
        return config[clave] ? String(config[clave]) : "[PENDIENTE: " + clave + "]";
      });
    var doc = LEGALES.documentos[t];
    cierto(doc.texto === texto, t + ": el texto publicado no es el de legal/" + t + ".md");
    igual(doc.sha256, sha256(texto), t + ": huella:");
    igual(manifiesto[i], { tipo: t, id: doc.id, sha256: doc.sha256 }, t + ": manifest.json:");
    igual(doc.bloques, fuente.bloques(texto), t + ": los bloques del documento no salen de su texto:");
    if (config.publicado) cierto(!/PENDIENTE|BORRADOR/i.test(texto), t + ": publicado con texto sin finalizar");
  });
});

prueba("un borrador lleva noindex y una versión publicada no", function () {
  var doc = LEGALES.documentos.terminos;
  var borrador = fuente.paginaLegal(doc, false),
    publicada = fuente.paginaLegal(doc, true);
  cierto(borrador.indexOf(COMIENZO_HTML + NOINDEX + "<title>") === 0, "el borrador no lleva noindex antes del título");
  cierto(publicada.indexOf("noindex") < 0, "la versión publicada lleva noindex");
  igual(
    borrador.replace(NOINDEX, ""),
    publicada,
    "el borrador y la versión publicada difieren en algo más que noindex:"
  );
  TIPOS.forEach(function (t) {
    igual(generada(t).indexOf(NOINDEX) >= 0, !config.publicado, t + ": noindex en la página del repositorio:");
  });
});

prueba("el texto se convierte en títulos, párrafos, listas y negritas, sin que nada llegue como marcado", function () {
  var N = function (t) {
    return { texto: t, formato: "normal" };
  };
  igual(fuente.bloques('# Uno\n\nprimera\nsegunda\n \n## Dos\n### Tres <b>&"x"\n#### no es título\n#tampoco\nfin'), [
    { tipo: "titulo", nivel: 1, linea: [N("Uno")] },
    { tipo: "parrafo", lineas: [[N("primera")], [N("segunda")]] },
    { tipo: "titulo", nivel: 2, linea: [N("Dos")] },
    { tipo: "titulo", nivel: 3, linea: [N('Tres <b>&"x"')] },
    { tipo: "parrafo", lineas: [[N("#### no es título")], [N("#tampoco")], [N("fin")]] },
  ]);
  igual(fuente.bloques(""), []);
  // bold, italic and bullet lists
  igual(fuente.segmentos("a **x** b *y* c"), [
    N("a "),
    { texto: "x", formato: "negrita" },
    N(" b "),
    { texto: "y", formato: "cursiva" },
    N(" c"),
  ]);
  igual(fuente.segmentos("**solo**"), [{ texto: "solo", formato: "negrita" }]);
  igual(fuente.segmentos("2 * 3 ** sin cierre"), [N("2 * 3 ** sin cierre")], "asteriscos sin pareja:");
  igual(fuente.segmentos("**abierta"), [N("**abierta")], "negrita sin cierre:");
  igual(fuente.segmentos("** x **"), [N("** x **")], "asteriscos con espacios:");
  igual(fuente.bloques("Intro **a**\n- uno **b**\n- dos\ncierra\n- tres\n\n- cuatro"), [
    { tipo: "parrafo", lineas: [[N("Intro "), { texto: "a", formato: "negrita" }]] },
    { tipo: "lista", items: [[N("uno "), { texto: "b", formato: "negrita" }], [N("dos")]] },
    { tipo: "parrafo", lineas: [[N("cierra")]] },
    { tipo: "lista", items: [[N("tres")]] },
    { tipo: "lista", items: [[N("cuatro")]] },
  ]);
  igual(fuente.bloques("<script>alert(1)</script>"), [{ tipo: "parrafo", lineas: [[N("<script>alert(1)</script>")]] }]);
  var doc = {
    id: 'x-<1>&"',
    titulo: "A & B",
    sha256: "00",
    texto: "",
    bloques: fuente.bloques("Dato **x**\n- <b>uno</b>\n- *dos*\n<img src=x onerror=alert(1)>"),
  };
  var pagina = fuente.paginaLegal(doc, true);
  cierto(pagina.indexOf("<title>Routero · A &amp; B</title>") > 0, "el título no se escapa");
  cierto(pagina.indexOf("<small>Documento x-&lt;1&gt;&amp;&quot; · SHA-256 00</small>") > 0, "el pie no se escapa");
  cierto(pagina.indexOf("<img") < 0 && pagina.indexOf("<b>") < 0, "el texto llega sin escapar");
  cierto(
    pagina.indexOf(
      "<main><p>Dato <strong>x</strong></p><ul><li>&lt;b&gt;uno&lt;/b&gt;</li><li><em>dos</em></li></ul>"
    ) > 0,
    "la negrita, la cursiva o la lista no se dibujan como elementos"
  );
  cierto(pagina.indexOf("**") < 0, "quedan asteriscos a la vista");
  // the real documents: bold and lists are elements, no literal "**" is left, and every bullet of the source is a list item
  TIPOS.forEach(function (t) {
    var d = LEGALES.documentos[t],
      p = generada(t),
      viñetas = (d.texto.match(/^- /gm) || []).length;
    cierto(p.indexOf("**") < 0, t + ": la página muestra asteriscos de negrita");
    cierto(!/<p>[^<]*(<br\/>)?- /.test(p), t + ": una viñeta quedó como texto en un párrafo");
    igual((p.match(/<li>/g) || []).length, viñetas, t + ": elementos de lista:");
    cierto(/<strong>/.test(p) === /\*\*\S/.test(d.texto), t + ": negritas del texto y de la página:");
  });
});

prueba("un marcador sin valor queda a la vista en un borrador e impide publicar", function () {
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "routero-legal-"));
  try {
    fs.mkdirSync(path.join(tmp, "legal"));
    fs.writeFileSync(
      path.join(tmp, "legal", "cookies.md"),
      "# Cookies\r\n\r\nOperador: {{operador}}\r\nCorreo: {{falta}}\r\n"
    );
    var borrador = fuente.leerDocumento(tmp, "cookies", { version: "v1", publicado: false, operador: "Ejemplo" });
    igual(borrador.texto, "# Cookies\n\nOperador: Ejemplo\nCorreo: [PENDIENTE: falta]\n");
    igual(borrador.id, "cookies-v1");
    igual(borrador.sha256, sha256(borrador.texto));
    igual(borrador.bloques, [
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
      fuente.leerDocumento(tmp, "cookies", { version: "v1", publicado: true, operador: "Ejemplo" });
    } catch (e) {
      error = e;
    }
    cierto(
      error && /Documento sin finalizar: cookies/.test(error.message),
      "una versión publicada aceptó un marcador sin valor"
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

prueba("el service worker precarga las páginas legales", function () {
  var sw = leer("public/sw.js");
  TIPOS.concat(["eliminar-cuenta"]).forEach(function (t) {
    cierto(sw.indexOf('"legal/' + t + '.html"') > 0, "public/sw.js no precarga legal/" + t + ".html");
  });
});

console.log(
  (mal ? "✗ " : "✓ ") +
    "Páginas legales: " +
    ok +
    " comprobaciones en verde" +
    (mal ? ", " + mal + " con fallas" : "") +
    " (fuente tipada, archivos generados, huellas y HTML sin scripts)"
);
process.exit(mal ? 1 : 0);
