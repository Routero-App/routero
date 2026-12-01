/* =====================================================================
   prueba_i18n.js — Guardas de idiomas (Node puro, sin navegador)
   (a) Toda clave usada con LP.t(...) / LP.t.plural(...) en js/ existe en inglés y en español.
   (b) Inglés y español tienen EXACTAMENTE las mismas claves y los mismos {marcadores}.
   (c) No quedan textos visibles en español dentro del código de la interfaz (heurística, con lista de permitidos).
   (d) El núcleo (js/03-i18n.js): interpolación, plurales, respaldo al inglés, agregar(), tiene(), registrar() de un tercer idioma.
   Lista de permitidos: pruebas/i18n_permitidos.json  { "archivo.js": ["texto exacto o /regex/", ...] }
   Para ver los hallazgos de (c) con su línea:  I18N_VERBOSO=1 node pruebas/prueba_i18n.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var RAIZ = path.join(__dirname, "..");
var PUB = path.join(RAIZ, "public"); // el código servido (js/, css/, sw.js...) vive en app/public/
var leerIndex = require("./ayuda_pagina").leerIndex; // the page comes from Next: app/out/index.html
var JS = path.join(PUB, "js");
var ok = 0,
  fallas = 0;
function prueba(nombre, cond, detalle) {
  if (cond) {
    ok++;
    console.log("✓ " + nombre);
  } else {
    fallas++;
    console.log("✗ " + nombre + (detalle ? "\n    " + detalle : ""));
  }
}

/* ---------- cargar los diccionarios con el núcleo real ---------- */
function contexto() {
  var ctx = { window: null, console: console };
  ctx.window = ctx;
  vm.createContext(ctx);
  ["03-i18n.js"]
    .concat(
      fs
        .readdirSync(path.join(JS, "i18n"))
        .sort()
        .map(function (f) {
          return "i18n/" + f;
        })
    )
    .forEach(function (f) {
      vm.runInContext(fs.readFileSync(path.join(JS, f), "utf8"), ctx, { filename: f });
    });
  return ctx;
}
var ctx = contexto();
var I = ctx.LP.i18n;
var en = I.diccionario("en"),
  es = I.diccionario("es");

/* ---------- escáner de literales (cadenas, plantillas; salta comentarios y regex) ---------- */
function literales(s) {
  var out = [],
    i = 0,
    n = s.length,
    ult = "";
  function regexOk() {
    return /[(,=:\[!&|?{};+\-*%<>~^]$/.test(ult) || ult === "" || /(^|\W)(return|typeof|case|in|of)$/.test(ult);
  }
  while (i < n) {
    var c = s[i],
      d = s[i + 1];
    if (c === "/" && d === "/") {
      while (i < n && s[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && d === "*") {
      i = s.indexOf("*/", i + 2);
      if (i < 0) break;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'") {
      var j = i + 1;
      while (j < n && s[j] !== c) {
        if (s[j] === "\\") j++;
        j++;
      }
      out.push({ ini: i, fin: j + 1, q: c, raw: s.slice(i + 1, j) });
      ult = "s";
      i = j + 1;
      continue;
    }
    if (c === "`") {
      var j2 = i + 1,
        prof = 0;
      while (j2 < n) {
        if (s[j2] === "\\") {
          j2 += 2;
          continue;
        }
        if (s[j2] === "`" && !prof) break;
        if (s[j2] === "$" && s[j2 + 1] === "{") {
          prof++;
          j2 += 2;
          continue;
        }
        if (s[j2] === "}" && prof) prof--;
        j2++;
      }
      out.push({ ini: i, fin: j2 + 1, q: "`", raw: s.slice(i + 1, j2) });
      ult = "s";
      i = j2 + 1;
      continue;
    }
    if (c === "/" && regexOk()) {
      var k = i + 1,
        cl = false;
      while (k < n && (s[k] !== "/" || cl) && s[k] !== "\n") {
        if (s[k] === "\\") k++;
        else if (s[k] === "[") cl = true;
        else if (s[k] === "]") cl = false;
        k++;
      }
      i = k + 1;
      while (/[a-z]/.test(s[i] || "")) i++;
      ult = "r";
      continue;
    }
    if (!/\s/.test(c)) ult = /\w/.test(c) ? (/\w+$/.exec(s.slice(Math.max(0, i - 8), i + 1)) || [c])[0] : c;
    i++;
  }
  return out;
}
function linea(s, pos) {
  return s.slice(0, pos).split("\n").length;
}

var NO_UI = /^(00-datos-semilla|09-legal-documentos|00-plantillas-datos|supabase-config|routero-config)\.js$/;
var archivos = fs.readdirSync(JS).filter(function (f) {
  return /\.js$/.test(f) && f !== "03-i18n.js";
});
var fuentes = {};
archivos.forEach(function (f) {
  fuentes[f] = fs.readFileSync(path.join(JS, f), "utf8");
});

/* ---------- (a) claves usadas ---------- */
var faltan = [],
  dinamicas = [],
  usadas = {};
archivos.forEach(function (f) {
  if (NO_UI.test(f) && f !== "00-plantillas-datos.js") return;
  var s = fuentes[f],
    re = /\bLP\.t(\.plural)?\(\s*(["'])([^"'\n]+)\2\s*(\+)?/g,
    m;
  while ((m = re.exec(s))) {
    var k = m[3],
      plural = !!m[1],
      concat = !!m[4];
    if (concat) {
      // prefijo dinámico: debe existir alguna clave con ese prefijo
      dinamicas.push(f + ": " + k);
      if (
        !Object.keys(en).some(function (x) {
          return x.indexOf(k) === 0;
        })
      )
        faltan.push(f + ":" + linea(s, m.index) + " prefijo " + k);
      continue;
    }
    usadas[k] = 1;
    if (plural) {
      if (!(en[k + ".one"] !== undefined && en[k + ".other"] !== undefined) && en[k] === undefined)
        faltan.push(f + ":" + linea(s, m.index) + " " + k + " (.one/.other)");
      if (es[k + ".other"] === undefined && es[k] === undefined) faltan.push(f + ":" + linea(s, m.index) + " es " + k);
    } else {
      if (en[k] === undefined) faltan.push(f + ":" + linea(s, m.index) + " en " + k);
      if (es[k] === undefined) faltan.push(f + ":" + linea(s, m.index) + " es " + k);
    }
  }
});
prueba(
  "(a) toda clave usada con LP.t existe en inglés y en español",
  faltan.length === 0,
  faltan.slice(0, 15).join("\n    ")
);

/* ---------- (b) mismas claves y marcadores ---------- */
var soloEn = Object.keys(en).filter(function (k) {
  return es[k] === undefined && k !== "_locale";
});
var soloEs = Object.keys(es).filter(function (k) {
  return en[k] === undefined && k !== "_locale";
});
prueba(
  "(b) inglés y español tienen las mismas claves",
  !soloEn.length && !soloEs.length,
  (soloEn.length ? "solo en: " + soloEn.slice(0, 8).join(", ") : "") +
    (soloEs.length ? " solo es: " + soloEs.slice(0, 8).join(", ") : "")
);
function marcadores(t) {
  return (String(t).match(/\{\w+\}/g) || []).sort().join(",");
}
/* un idioma puede usar marcadores extra que el otro no necesita (p. ej. el género {g} del español); lo que no vale es que falte uno que el texto base usa */
function cubre(a, b) {
  var m = String(a).match(/\{\w+\}/g) || [];
  return m.every(function (x) {
    return String(b).indexOf(x) >= 0;
  });
}
var difMarc = Object.keys(en).filter(function (k) {
  return (
    es[k] !== undefined && !(cubre(en[k], es[k]) && (marcadores(en[k]) === marcadores(es[k]) || /^ini\.vend$/.test(k)))
  );
});
prueba("(b) los {marcadores} coinciden entre idiomas", !difMarc.length, difMarc.slice(0, 8).join(", "));
var vacias = Object.keys(en).filter(function (k) {
  return typeof en[k] !== "string" || (en[k] === "" && es[k] !== "");
});
prueba("(b) ningún texto en inglés vacío o que no sea cadena", !vacias.length, vacias.slice(0, 8).join(", "));
var sinUso = Object.keys(en).filter(function (k) {
  return (
    !usadas[k] &&
    !/\.(one|other|zero|few|many|two)$/.test(k) &&
    !/^(voc|dia|a11y)\./.test(k) &&
    !dinamicas.some(function (d) {
      return d.split(": ")[1] && k.indexOf(d.split(": ")[1]) === 0;
    })
  );
});
if (process.env.I18N_VERBOSO)
  console.log("   claves sin uso estático (" + sinUso.length + "): " + sinUso.slice(0, 40).join(", "));

/* ---------- (c) español suelto en el código de la interfaz ---------- */
var PALABRAS = (
  "de del la las los el un una unos unas por para con sin que se su sus al hay está están es son muy más cuando como pero porque si ya aquí ahí " +
  "todo todos todas esta este esto ese esa esos estos otra otro otros nuevo nueva nuevos sobre entre hasta desde hacia según mientras " +
  "cliente clientes producto productos venta ventas pedido pedidos guardar guardado cancelar aceptar borrar eliminar editar agregar quitar elegir escriba elija " +
  "toque pulse debe deben falta faltan tiene tienen puede pueden vuelva intente revise no_se saldo cobro cobros pago pagos precio precios existencias camión camiones " +
  "chofer vendedor ruta rutas entrega entregas anulada anulado anular nota notas fecha hoy mañana ayer día días semana mes año años hora horas minutos " +
  "primero primera último última siguiente anterior total subtotal descuento impuesto cantidad nombre dirección teléfono correo contraseña " +
  "sesión cuenta empresa equipo perfil permiso inicio configuración respaldo imprimir recibo cotización factura ticket caja cajas " +
  "ninguna ninguno ningún presentación presentaciones activos activas cotizaciones cobrar entregado entregada entregados entregadas entregar " +
  "parada paradas sabor sabores movimiento movimientos pendientes guardada registrado registrada registrar público " +
  "mostrador resultados dueño usuario usted copia copias diferencia filas hace pulgadas desde"
).split(/\s+/);
var PAL = {};
PALABRAS.forEach(function (p) {
  PAL[p] = 1;
});
var ACENTOS = /[áéíóúñÁÉÍÓÚÑ¿¡]/;
var permitidos = {};
try {
  permitidos = JSON.parse(fs.readFileSync(path.join(__dirname, "i18n_permitidos.json"), "utf8"));
} catch (e) {
  /* sin lista */
}
function permitido(f, texto) {
  var l = (permitidos[f] || []).concat(permitidos["*"] || []);
  return l.some(function (p) {
    if (p.charAt(0) === "/") {
      var m = /^\/(.*)\/([a-z]*)$/.exec(p);
      return new RegExp(m[1], m[2]).test(texto);
    }
    return p === texto;
  });
}
/* Texto visible de un trozo de HTML o de una cadena: etiquetas y atributos fuera, salvo los atributos que se ven (title, aria-label, placeholder, alt). */
function visible(texto) {
  var partes = [];
  texto.replace(/\b(?:title|aria-label|placeholder|alt)=\\?["']([^"']*)/g, function (m, v) {
    partes.push(v);
    return m;
  });
  var t = texto
    .replace(/<[^<>]*>?/g, " ")
    .replace(/\b[\w:-]+=\\?["'][^"']*\\?["']?/g, " ")
    .replace(/\\?["']\s*\/?>/g, " ")
    .replace(/&[a-z]+;/g, " ")
    .replace(/\{\w+\}/g, " ");
  return (t + " " + partes.join(" ")).trim();
}
function huele(texto) {
  var t = visible(texto);
  if (!t) return false;
  // trozos de HTML: cualquier palabra suelta de 3+ letras en el texto visible es sospechosa (los textos van con LP.t)
  if (
    /[<>]|\b[\w-]+=\\?["']/.test(texto) &&
    /[A-Za-záéíóúñÁÉÍÓÚÑ]{3}/.test(
      t.replace(
        /\b(?:px|em|rem|http|https|www|id|btn|class|none|auto|nowrap|center|flex|block|inline|bold|red|true|false|null|undefined)\b/g,
        " "
      )
    )
  )
    return true;
  if (/^\s*(?:[.#\[]|[a-z]*\[)/.test(t)) return false; // selectores CSS
  if (/\b(?:COBRAR|GUARDAR|CANCELAR|ENTREGADO)\b/.test(t)) return true; // botones en mayúsculas
  var yaPal = t
    .toLowerCase()
    .replace(/[^a-záéíóúñ_ ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .some(function (w, i, a) {
      return (
        PAL[w] &&
        (a.length > 1 ||
          /^\s|[\s,:;.]$/.test(texto) ||
          /^(de|del|para|ninguna|ninguno|activos|presentaciones)$/.test(w))
      );
    });
  if (
    !yaPal &&
    /^[a-z0-9_.:\/#\[\]="'*>,~+ -]+$/.test(t) &&
    !/ [a-z]+ [a-z]+/.test(t) &&
    !/[áéíóúñ]/.test(t) &&
    !/^[a-z]+( [a-z]+)+$/.test(t)
  )
    return false; // ids, selectores, claves de permiso
  if (/^[a-z][a-z0-9_.:\/-]*$/.test(t) && !PAL[t]) return false; // un identificador suelto (salvo que sea una palabra en español de la lista)
  if (ACENTOS.test(t)) return true;
  var ws = t
    .toLowerCase()
    .replace(/[^a-záéíóúñ_ ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  return ws.some(function (w) {
    return PAL[w];
  });
}
var sueltos = [],
  volcado = {}; // I18N_VOLCAR=1 imprime la lista de permitidos actual (para revisarla antes de aceptarla)
archivos.forEach(function (f) {
  if (NO_UI.test(f)) return;
  var s = fuentes[f];
  literales(s).forEach(function (l) {
    var t = l.raw;
    if (!/[A-Za-záéíóúñÁÉÍÓÚÑ]{2}/.test(t)) return;
    if (/^\s*(https?:|\/|\.\/|#)/.test(t)) return;
    if (/\bLP\.t\(/.test(t)) return;
    if (!huele(t)) return;
    if (permitido(f, t.trim()) || permitido(f, t)) return;
    if (process.env.I18N_VOLCAR) {
      (volcado[f] = volcado[f] || []).indexOf(t.trim()) < 0 && volcado[f].push(t.trim());
      return;
    }
    sueltos.push(f + ":" + linea(s, l.ini) + "  " + t.replace(/\s+/g, " ").slice(0, 80));
  });
});
if (process.env.I18N_VOLCAR) {
  console.log(JSON.stringify(volcado, null, 1));
  process.exit(0);
}
prueba(
  "(c) sin textos en español sueltos en el código de la interfaz (" + sueltos.length + ")",
  sueltos.length === 0,
  process.env.I18N_VERBOSO
    ? sueltos.join("\n    ")
    : sueltos.slice(0, 12).join("\n    ") + (sueltos.length > 12 ? "\n    … (I18N_VERBOSO=1 muestra todos)" : "")
);

/* (c3) El diccionario inglés no puede traer palabras en español (los textos de ejemplo "ej.*" son nombres inventados). */
var ES_EN_INGLES =
  /\b(de|del|para|ninguna|ninguno|presentaci[oó]n|presentaciones|activos|cotizaci[oó]n|cotizaciones|cobrar|entregado|entregada|entregados|guardar|guardado|cliente|clientes|venta|ventas|parada|paradas|pago|pagos|hoy|hace|desde|nuevo|nueva|cancelar|aceptar|borrar|eliminar|editar|buscar|agregar|saldo|precio|fecha|d[ií]as|m[aá]s|est[aá]|hay|por|los|las|con|sin|una|que|pagado|pendiente|efectivo|cr[eé]dito|p[uú]blico|usted|puede|sesi[oó]n)\b/i;
var enEspanol = Object.keys(en).filter(function (k) {
  return !/^(ej|val|dia)\./.test(k) && k !== "idioma.rot" && ES_EN_INGLES.test(String(en[k]).replace(/\{\w+\}/g, " "));
});
prueba(
  "(c3) el diccionario inglés no tiene palabras en español (" + enEspanol.length + ")",
  enEspanol.length === 0,
  enEspanol
    .slice(0, 10)
    .map(function (k) {
      return k + ": " + en[k];
    })
    .join("\n    ")
);

/* (c2) Plurales armados a mano: U.plural(n, "venta", "ventas") con palabras escritas en el código no se traducen. Las dos formas deben venir de LP.t / LP.voc / una variable.
   También se rechazan los plurales hechos con "s" pegada (p. ej. + "s" / (n === 1 ? "" : "s") junto a un texto de la interfaz). */
var pluralesFijos = [];
archivos.forEach(function (f) {
  if (NO_UI.test(f)) return;
  var s = fuentes[f],
    re = /\b(?:U|LP\.util|util)\.plural\(/g,
    m;
  while ((m = re.exec(s))) {
    var i = m.index + m[0].length,
      prof = 1,
      j = i;
    while (j < s.length && prof) {
      var ch = s[j];
      if (ch === "(") prof++;
      else if (ch === ")") prof--;
      j++;
    }
    var args = s.slice(i, j - 1).replace(/\b(?:LP\.)?(?:t|voc)(?:\.\w+)?\((?:[^()]|\([^()]*\))*\)/g, " ");
    if (/(?:^|,)\s*(["'])[A-Za-záéíóúñ ]+\1\s*(?:,|$)/.test(args) && !permitido(f, "plural:" + args.trim()))
      pluralesFijos.push(f + ":" + linea(s, m.index) + "  plural(" + args.replace(/\s+/g, " ").slice(0, 60));
  }
});
prueba(
  "(c2) ningún plural armado con palabras fijas (" + pluralesFijos.length + ")",
  pluralesFijos.length === 0,
  pluralesFijos.slice(0, 12).join("\n    ")
);

/* index.html: texto visible en español debe llevar data-i18n */
(function () {
  var h = leerIndex()
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<noscript>[\s\S]*?<\/noscript>/g, ""); // noscript: sin JavaScript no hay traducción posible (queda en inglés)
  var malos = [],
    re = /<([a-z0-9]+)\b([^>]*)>([^<]+)</gi,
    m;
  while ((m = re.exec(h))) {
    var txt = m[3].trim();
    if (!txt || /data-i18n=/.test(m[2])) continue;
    if (huele(txt) || (/[A-Za-z]{3}/.test(txt) && !/^(ROUTERO|Routero)$/.test(txt))) malos.push(txt.slice(0, 50));
  }
  var attrs = [];
  h.replace(/\b(aria-label|title|placeholder|alt)="([^"]+)"/g, function (t, a, v) {
    if (!/data-i18n-attr/.test(t) && /[A-Za-zÁ-ú]{3}/.test(v)) attrs.push(a + "=" + v);
    return t;
  });
  prueba("(c) index.html: todo texto visible va con data-i18n", malos.length === 0, malos.slice(0, 8).join(" | "));
  void attrs;
})();

/* ---------- (d) el núcleo ---------- */
(function () {
  var c = contexto(),
    L = c.LP,
    X = L.i18n;
  X.registrar("en", "English", {
    "t.hola": "Hello {name}",
    "t.sololen": "Only English",
    "t.item.one": "{n} item",
    "t.item.other": "{n} items",
  });
  X.registrar("es", "Español", {
    "t.hola": "Hola {name}",
    "t.item.one": "{n} artículo",
    "t.item.other": "{n} artículos",
  });
  prueba("núcleo: idioma por defecto es inglés", X.idioma() === "en");
  prueba("núcleo: interpolación {name}", L.t("t.hola", { name: "Ana" }) === "Hello Ana");
  prueba("núcleo: clave inexistente devuelve la clave", L.t("t.no.existe") === "t.no.existe");
  prueba("núcleo: plural en inglés", L.t.plural("t.item", 1) === "1 item" && L.t.plural("t.item", 3) === "3 items");
  X.cambiar("es");
  prueba("núcleo: cambiar a español", X.idioma() === "es" && L.t("t.hola", { name: "Ana" }) === "Hola Ana");
  prueba("núcleo: respaldo al inglés si falta en español", L.t("t.sololen") === "Only English");
  prueba(
    "núcleo: plural en español",
    L.t.plural("t.item", 1) === "1 artículo" && L.t.plural("t.item", 2) === "2 artículos"
  );
  prueba("núcleo: tiene()", L.t.tiene("t.hola") && L.t.tiene("t.sololen") && !L.t.tiene("t.nada"));
  prueba("núcleo: locale es-US / en-US", X.locale() === "es-US" && (X.cambiar("en"), X.locale() === "en-US"));
  X.registrar("pt", "Português", { "t.hola": "Olá {name}" });
  prueba(
    "núcleo: un tercer idioma se agrega con un diccionario",
    X.disponibles()
      .map(function (d) {
        return d.code;
      })
      .join() === "en,es,pt" && (X.cambiar("pt"), L.t("t.hola", { name: "Ana" }) === "Olá Ana")
  );
  X.agregar("mod", { en: { "mod.uno": "One" }, es: { "mod.uno": "Uno" }, pt: { "mod.uno": "Um" } });
  prueba(
    "núcleo: agregar() mezcla el bloque de un módulo",
    L.t("mod.uno") === "Um" && (X.cambiar("es"), L.t("mod.uno") === "Uno")
  );
  X.agregar("mod", { en: { dos: "Two" } });
  prueba("núcleo: agregar() antepone el prefijo si falta", L.t.tiene("mod.dos"));
  var cambios = 0;
  X.alCambiar(function () {
    cambios++;
  });
  X.cambiar("en");
  prueba("núcleo: alCambiar() avisa", cambios === 1);
  prueba("núcleo: cambiar() a un idioma desconocido no hace nada", X.cambiar("xx") === false && X.idioma() === "en");
  var v = X.disponibles();
  prueba(
    "núcleo: disponibles() trae code y nombre",
    v[0].code === "en" && v[0].nombre === "English" && v[1].nombre === "Español"
  );
})();

console.log("\n" + ok + " ✓, " + fallas + " ✗");
process.exit(fallas ? 1 : 0);
