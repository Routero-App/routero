/* =====================================================================
   pruebas/prueba_campos.js — Campos personalizados de clientes y productos (Node puro)
   LP.pers (normalizar/paraServidor de "campos"), LP.campos (lista, formulario con validación, detalle, CSV, importación, editor)
   y los permisos. La sincronización está en prueba_sync_entidad.js; el servidor, en supabase/pruebas/pruebas_campos.sql.
   Uso: node pruebas/prueba_campos.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var ROOT = path.join(__dirname, "..");
var queue = [],
  ok = 0,
  bad = 0;
function prueba(n, f) {
  queue.push([n, f]);
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}

/** "Navegador" mínimo: LP.pers + LP.permisos + LP.campos reales, con la configuración y los registros en memoria. */
function load(fields, role, language) {
  var cfg = { personalizacion: fields ? { v: 1, campos: fields } : undefined };
  var ctx = {
    console: console,
    localStorage: {
      getItem: function () {
        return null;
      },
      setItem: function () {},
    },
  };
  ctx.document = {
    body: { classList: { toggle: function () {} } },
    documentElement: { setAttribute: function () {}, removeAttribute: function () {}, style: {} },
    createElement: function () {
      return { setAttribute: function () {} };
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx, language);
  ctx.LP = {
    datos: {
      config: function () {
        return cfg;
      },
      guardarConfig: function (c) {
        cfg = c;
      },
    },
    ui: { toast: function () {}, IC: { basura: "" } },
    // the real marcarError (11-comunes.js, covered by e2e_vacios.mts) marks the field and focuses it; the fake form here records the focus
    comun: {
      marcarError: function (input) {
        input.focus();
      },
      limpiarErrores: function () {},
    },
  };
  [
    "public/js/02-util.js",
    "public/js/05-personalizar.js",
    "public/js/06-permisos.js",
    "public/js/28-campos.js",
  ].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  });
  ctx.LP.pers.refrescar();
  if (role) ctx.LP.permisos.poner({ rol: role, empresaId: "e", usuarioId: "u", nombre: "N" });
  ctx.cfg = function () {
    return cfg;
  };
  return ctx;
}
function ord(o) {
  var r = {};
  Object.keys(o)
    .sort()
    .forEach(function (k) {
      r[k] = o[k];
    });
  return r;
}
function field(id, label, type, o) {
  return Object.assign({ id: id, etiqueta: label, tipo: type, requerido: false, activo: true }, o || {});
}
var CLIENTES = [
  field("fabcd1", "Birthday", "texto"),
  field("fabcd2", "Credit limit", "numero", { requerido: true }),
  field("fabcd3", "Tax exempt", "sino"),
  field("fabcd4", "Old code", "texto", { activo: false }),
];

/** Un contenedor de formulario falso: los controles se buscan por id (#cpv-<entidad>-<id>) y guardan lo que "escribió" la persona. */
function formulario(ctx, ent, values, disabled) {
  var inputs = {},
    cont = {
      classList: { add: function () {}, remove: function () {} },
      querySelector: function () {
        return null;
      },
      appendChild: function () {},
    };
  var marked = [];
  Object.keys(values).forEach(function (id) {
    inputs["#cpv-" + ent + "-" + id] = {
      value: values[id],
      disabled: !!(disabled && disabled[id]),
      closest: function () {
        return cont;
      },
      parentNode: cont,
      setAttribute: function () {},
      removeAttribute: function () {},
      focus: function () {
        marked.push(id);
      },
    };
  });
  return {
    marcados: marked,
    querySelector: function (sel) {
      return sel.indexOf("[data-campos=") === 0 ? cont : inputs[sel] || null;
    },
    querySelectorAll: function () {
      return [];
    },
  };
}

prueba(
  "Una empresa nueva no trae campos: listas vacías, formulario vacío, ninguna columna de CSV y lo de fábrica no cambia",
  function () {
    var C = load(undefined, "dueno");
    igual(C.LP.campos.lista("clientes"), []);
    igual(C.LP.campos.lista("productos"), []);
    igual(C.LP.campos.formHtml("clientes", {}), "");
    igual(C.LP.campos.datosHtml("productos", {}), "");
    igual(C.LP.campos.columnas("clientes"), []);
    igual(C.LP.campos.celdas("productos", { x: 1 }), []);
    igual(C.LP.pers.normalizar(undefined).campos, { clientes: [], productos: [] });
    igual(C.LP.pers.esDeFabrica({ campos: { clientes: [], productos: [] } }), true);
    igual(
      "campos" in C.LP.pers.paraServidor(undefined),
      false,
      "sin campos no se manda la clave (el servidor de antes sigue aceptando lo mismo)"
    );
    igual(
      C.LP.pers.esDeFabrica({ campos: { clientes: [field("fabcd1", "X", "texto")] } }),
      false,
      "una empresa con campos ya personalizó algo"
    );
  }
);

prueba(
  "normalizar: ids únicos y válidos, tipo conocido, etiqueta limpia (≤40, sin < >), máximo 20, el orden se conserva y lo dañado se descarta",
  function () {
    var L = load(undefined).LP.pers,
      longOnes = [];
    for (var i = 0; i < 25; i++) longOnes.push(field("f" + (1000 + i), "Campo " + i, "texto"));
    var n = L.normalizar({
      campos: {
        clientes: [
          field("fbbbb", "  B   <b>x</b> ", "texto"),
          field("faaaa", "A", "numero", { requerido: true, activo: false }),
          field("fbbbb", "Repetido", "texto"),
          field("Fmal", "Mayúscula", "texto"),
          field("fcccc", "", "texto"),
          field("fdddd", "Tipo raro", "fecha"),
          null,
          "x",
          field("feeee", new Array(80).join("z"), "sino"),
        ],
        productos: longOnes,
      },
    });
    igual(
      n.campos.clientes.map(function (c) {
        return c.id;
      }),
      ["fbbbb", "faaaa", "feeee"],
      "orden de entrada, sin repetidos ni inválidos"
    );
    igual(n.campos.clientes[0].etiqueta, "B b x /b", "limpia etiquetas (sin < >, espacios colapsados)");
    igual(n.campos.clientes[1], { id: "faaaa", etiqueta: "A", tipo: "numero", requerido: true, activo: false });
    igual(n.campos.clientes[2].etiqueta.length, 40);
    igual(n.campos.productos.length, 20, "tope de 20 por lista");
    igual(L.normalizar({ campos: "x" }).campos, { clientes: [], productos: [] });
    var f = L.fusionar({ campos: { clientes: [field("fabcd1", "Uno", "texto")] } }, { aspecto: { tema: "oscuro" } });
    igual(f.campos.clientes.length, 1, "fusionar otra cosa conserva los campos");
    igual(
      L.paraServidor({ campos: { clientes: [field("fabcd1", "Uno", "texto")] } }).campos.clientes[0].id,
      "fabcd1",
      "con campos sí se mandan"
    );
  }
);

prueba(
  "Solo los campos activos se muestran, en el orden de la lista; renombrar no pierde valores (se guardan por id)",
  function () {
    var C = load({ clientes: CLIENTES }, "dueno"),
      K = C.LP.campos;
    igual(
      K.lista("clientes").map(function (c) {
        return c.etiqueta;
      }),
      ["Birthday", "Credit limit", "Tax exempt"],
      "el desactivado se oculta"
    );
    igual(K.todos("clientes").length, 4);
    var vals = { fabcd1: "May 3", fabcd2: 1500, fabcd3: false, fabcd4: "viejo" };
    igual(K.columnas("clientes"), ["Birthday", "Credit limit", "Tax exempt"]);
    igual(K.celdas("clientes", vals), ["May 3", "1500", "No"]);
    igual(
      K.datosHtml("clientes", vals),
      "<dt>Birthday</dt><dd>May 3</dd><dt>Credit limit</dt><dd>1500</dd><dt>Tax exempt</dt><dd>No</dd>"
    );
    igual(K.datosHtml("clientes", { fabcd1: "", fabcd4: "viejo" }), "", "vacíos y desactivados no se ven");
    var C2 = load({ clientes: [field("fabcd1", "Date of birth", "texto"), CLIENTES[1], CLIENTES[2]] });
    igual(C2.LP.campos.celdas("clientes", vals)[0], "May 3", "mismo id, otra etiqueta, mismo valor");
    igual(C2.LP.campos.columnas("clientes")[0], "Date of birth", "el encabezado del CSV es la etiqueta");
    var esc = load({ clientes: [field("fabcd1", "<b>x</b>", "texto")] }).LP.campos.datosHtml("clientes", {
      fabcd1: "<i>y</i>",
    });
    igual(esc.indexOf("<i>"), -1, "el valor se escapa");
    igual(esc.indexOf("<b>"), -1, "la etiqueta se escapa");
  }
);

prueba(
  "Formulario: una entrada por campo activo, etiqueta atada al control (for/id), obligatorio marcado, valores precargados",
  function () {
    var K = load({ clientes: CLIENTES }).LP.campos,
      h = K.formHtml("clientes", { fabcd1: "May 3", fabcd2: 10, fabcd3: true });
    igual((h.match(/<label for="cpv-clientes-f[a-z0-9]+"/g) || []).length, 3, "tres etiquetas");
    ["fabcd1", "fabcd2", "fabcd3"].forEach(function (id) {
      igual(h.indexOf('id="cpv-clientes-' + id + '"') > 0 && h.indexOf('for="cpv-clientes-' + id + '"') > 0, true, id);
    });
    igual(h.indexOf("fabcd4"), -1, "el desactivado no está");
    igual(/for="cpv-clientes-fabcd2" class="obligatorio"/.test(h), true, "obligatorio");
    igual(/id="cpv-clientes-fabcd2"[^>]*aria-required="true"/.test(h), true, "aria-required");
    igual(/id="cpv-clientes-fabcd2"[^>]*inputmode="decimal"/.test(h), true, "teclado numérico");
    igual(
      /<select id="cpv-clientes-fabcd3"/.test(h) && /<option value="1" selected>/.test(h),
      true,
      "sí/no es una lista con el valor elegido"
    );
    igual(
      K.formHtml("clientes", {}, { deshabilitado: true }).split(" disabled").length - 1,
      3,
      "deshabilitado sin permiso"
    );
    igual(K.formHtml("productos", {}), "", "otra entidad sin campos");
  }
);

prueba(
  "leer: obligatorio, número y sí/no se validan; opcional vacío se quita; lo de campos desactivados se conserva; el primer error enfoca su campo",
  function () {
    var C = load({ clientes: CLIENTES }),
      K = C.LP.campos,
      previous = { fabcd4: "viejo", fabcd1: "antes" };
    var f = formulario(C, "clientes", { fabcd1: "  May 3 ", fabcd2: "1,250.5", fabcd3: "1" });
    var r = K.leer(f, "clientes", previous);
    igual(
      JSON.stringify(r.valores, Object.keys(r.valores).sort()),
      JSON.stringify({ fabcd1: "May 3", fabcd2: 1250.5, fabcd3: true, fabcd4: "viejo" })
    );
    igual(previous.fabcd1, "antes", "no altera los valores de entrada");
    r = K.leer(formulario(C, "clientes", { fabcd1: "", fabcd2: "12,5", fabcd3: "0" }), "clientes", previous);
    igual(
      ord(r.valores),
      { fabcd2: 12.5, fabcd3: false, fabcd4: "viejo" },
      "texto vacío se quita; coma decimal; No = false"
    );
    r = K.leer(formulario(C, "clientes", { fabcd1: "x", fabcd2: "  ", fabcd3: "" }), "clientes", {});
    igual(r.error && r.error.id, "fabcd2", "obligatorio vacío");
    igual(r.error.mensaje, "Credit limit es obligatorio.");
    f = formulario(C, "clientes", { fabcd1: "x", fabcd2: "abc", fabcd3: "" });
    r = K.leer(f, "clientes", {});
    igual(r.error.mensaje, "Credit limit debe ser un número.");
    igual(f.marcados, ["fabcd2"], "enfoca el campo con error");
    ["1e5", "12abc", "--3", "1.2.3", "Infinity", "$5"].forEach(function (t) {
      igual(!!K.leer(formulario(C, "clientes", { fabcd2: t }), "clientes", {}).error, true, t);
    });
    ["0", "-3", "0.5", ".5", "1000000"].forEach(function (t) {
      igual(!!K.leer(formulario(C, "clientes", { fabcd2: t }), "clientes", {}).error, false, t);
    });
    igual(
      K.leer(formulario(C, "clientes", { fabcd1: new Array(300).join("a"), fabcd2: "1" }), "clientes", {}).valores
        .fabcd1.length,
      200,
      "el texto se recorta a 200"
    );
    // sin permiso el formulario sale deshabilitado: se devuelven los valores de antes sin tocarlos
    r = K.leer(
      formulario(C, "clientes", { fabcd1: "hack", fabcd2: "9", fabcd3: "1" }, { fabcd1: 1, fabcd2: 1, fabcd3: 1 }),
      "clientes",
      { fabcd1: "ok", fabcd2: 5 }
    );
    igual(r.valores, { fabcd1: "ok", fabcd2: 5 });
    igual(
      K.leer(
        {
          querySelector: function () {
            return null;
          },
        },
        "clientes",
        { fabcd1: "ok" }
      ).valores,
      { fabcd1: "ok" },
      "un formulario sin campos conserva lo que había"
    );
  }
);

prueba(
  'leerNumero: "1,234" depende del idioma (inglés → 1234, español → 1.234); lo inequívoco vale igual en los dos',
  function () {
    var en = load(undefined, null, "en").LP.campos.leerNumero,
      es = load(undefined, null, "es").LP.campos.leerNumero;
    igual(en("1,234"), 1234);
    igual(es("1,234"), 1.234);
    igual(en("-1,234"), -1234);
    igual(es("-1,234"), -1.234);
    igual(en("123,456"), 123456);
    igual(es("123,456"), 123.456);
    [en, es].forEach(function (f, i) {
      var n = i ? "es" : "en";
      igual(f("12,5"), 12.5, n);
      igual(f("12.5"), 12.5, n);
      igual(f("1,234.50"), 1234.5, n);
      igual(f("1.234,50"), 1234.5, n);
      igual(f("1,234,567"), 1234567, n);
      igual(f("0,75"), 0.75, n);
      igual(f("1234"), 1234, n);
      igual(f("abc"), null, n);
      igual(f("1,2,3"), null, n);
    });
  }
);

prueba(
  "Idioma: etiquetas del formulario y mensajes salen en inglés cuando el idioma es inglés (sin español)",
  function () {
    var C = load({ clientes: CLIENTES }, null, "en"),
      K = C.LP.campos;
    var r = K.leer(formulario(C, "clientes", { fabcd2: "" }), "clientes", {});
    igual(r.error.mensaje, "Credit limit is required.");
    igual(K.celdas("clientes", { fabcd3: true })[2], "Yes");
    igual(
      K.formHtml("clientes", {}).indexOf("Custom fields") > 0 && K.formHtml("clientes", {}).indexOf("Choose") > 0,
      true
    );
  }
);

prueba(
  "Importación: los campos se mapean por el encabezado (etiqueta), el número y el sí/no se interpretan en ambos idiomas y un valor malo marca la fila",
  function () {
    var K = load({ clientes: CLIENTES, productos: [field("fprod1", "Shelf life", "numero")] }).LP.campos;
    igual(K.camposImportar("clientes"), [
      { k: "cp:fabcd1", t: "Birthday" },
      { k: "cp:fabcd2", t: "Credit limit" },
      { k: "cp:fabcd3", t: "Tax exempt" },
    ]);
    igual(K.desdeTexto("clientes", { "cp:fabcd1": "x", "cp:fabcd2": "2,5", "cp:fabcd3": "Sí" }), {
      valores: { fabcd1: "x", fabcd2: 2.5, fabcd3: true },
      error: "",
      faltantes: [],
    });
    igual(K.desdeTexto("clientes", { "cp:fabcd3": "yes" }).valores.fabcd3, true);
    igual(K.desdeTexto("clientes", { "cp:fabcd3": "no" }).valores.fabcd3, false);
    igual(K.desdeTexto("clientes", { "cp:fabcd2": "mucho" }).error, "Credit limit");
    igual(K.desdeTexto("clientes", { "cp:fabcd3": "quizá" }).error, "Tax exempt");
    igual(
      K.desdeTexto("clientes", {}),
      { valores: {}, error: "", faltantes: ["Credit limit"] },
      "columnas ausentes: sin valores y sin error; el obligatorio se informa en faltantes"
    );
    igual(K.desdeTexto("productos", { "cp:fprod1": "30" }).valores, { fprod1: 30 });
    // el importador usa estas funciones y deja el mapeo genérico intacto
    var imp = fs.readFileSync(path.join(ROOT, "public/js/29-importar.js"), "utf8");
    igual(
      /camposImportar\("clientes"\)/.test(imp) &&
        /camposImportar\("productos"\)/.test(imp) &&
        /desdeTexto\("clientes"/.test(imp),
      true
    );
  }
);

prueba(
  "Permisos: la configuración de campos es de quien configura la empresa; el valor lo editan clientes:editar / catalogo:editar (el despacho no edita el catálogo)",
  function () {
    var by = {};
    ["dueno", "despacho", "vendedor", "chofer"].forEach(function (role) {
      var P = load(undefined, role).LP.permisos;
      by[role] = [
        P.puede("config:campos"),
        P.puede("config:empresa"),
        P.puede("clientes:editar"),
        P.puede("catalogo:editar"),
        P.puedeRuta({ nombre: "config", args: ["campos"] }),
      ];
      igual(by[role][0], by[role][1], role + ": config:campos sigue a config:empresa");
    });
    igual(by.dueno, [true, true, true, true, true]);
    igual(by.despacho[3], false, "el despacho no edita el catálogo");
    igual(by.vendedor, [false, false, true, false, false]);
    igual(by.chofer[0] || by.chofer[2] || by.chofer[3], false);
    igual(
      load(undefined, null).LP.permisos.puede("config:campos"),
      true,
      "sin inicio de sesión (modo de siempre) se puede todo"
    );
  }
);

prueba(
  "Editor de Configuración: sin permiso solo muestra el aviso; con permiso muestra los dos grupos y el botón de guardar (el guardado se prueba en e2e_campos.mts)",
  function () {
    var el = {
      innerHTML: "",
      addEventListener: function () {},
      querySelector: function () {
        return null;
      },
    };
    var V = load(undefined, "vendedor");
    V.LP.campos.pintar(el);
    igual(/Only the person who configures|Solo quien configura/.test(el.innerHTML), true);
    igual(el.innerHTML.indexOf("campos-guardar"), -1, "sin botón de guardar");
    var D = load(undefined, "dueno"),
      el2 = {
        innerHTML: "",
        addEventListener: function () {},
        querySelector: function () {
          return null;
        },
      };
    D.LP.campos.pintar(el2);
    igual(
      el2.innerHTML.indexOf("campos-guardar") > 0 &&
        el2.innerHTML.indexOf('data-grupo="clientes"') > 0 &&
        el2.innerHTML.indexOf('data-grupo="productos"') > 0,
      true
    );
    igual(/<label for="cpe-clientes/.test(el2.innerHTML), false, "sin campos aún no hay filas");
  }
);

prueba(
  "Editor con despacho (config:empresa sin catalogo:editar): el grupo de productos es de solo lectura con su aviso; el de clientes se edita; guardar no toca la lista de productos guardada",
  function () {
    var PROD = [field("fprod1", "Shelf life", "numero"), { id: "fprod2", etiqueta: "Legacy", tipo: "texto" }]; // el segundo, sin requerido/activo: se conserva TAL CUAL
    function mount(role) {
      var C = load(
          { clientes: [field("fabcd1", "Birthday", "texto")], productos: JSON.parse(JSON.stringify(PROD)) },
          role
        ),
        listeners = [];
      var el = {
        innerHTML: "",
        addEventListener: function (t, f) {
          listeners.push([t, f]);
        },
        querySelector: function () {
          return null;
        },
      };
      C.LP.campos.pintar(el);
      C.el = el;
      C.disparar = function (type, ev) {
        listeners.forEach(function (o) {
          if (o[0] === type) o[1](ev);
        });
      };
      return C;
    }
    var D = mount("despacho"),
      html = D.el.innerHTML,
      groups = html.split('data-grupo="productos"');
    igual(
      D.LP.permisos.puede("config:empresa") && !D.LP.permisos.puede("catalogo:editar"),
      true,
      "despacho: config:empresa sin catalogo:editar"
    );
    igual(groups.length, 2, "hay grupo de productos");
    var prod = groups[1].split("</fieldset>")[0],
      cli = groups[0].split('data-grupo="clientes"')[1];
    igual(/data-solo-lectura="1"/.test(html), true);
    igual(prod.indexOf('role="note"') > 0, true, "con su aviso");
    igual(/permission to edit the catalog|permiso para editar el cat/.test(prod), true);
    igual(
      /<(input|select|button)\b(?![^>]*\bdisabled)[^>]*>/.test(prod),
      false,
      "ningún control de productos queda habilitado"
    );
    igual(/<(input|select|button)\b(?![^>]*\bdisabled)[^>]*>/.test(cli), true, "los de clientes siguen habilitados");
    igual(
      /data-a="agregar" disabled/.test(prod) || /data-a="agregar"[^>]*disabled/.test(prod),
      true,
      "agregar deshabilitado"
    );
    // el dueño: nada deshabilitado ni aviso
    var O = mount("dueno");
    igual(/data-solo-lectura|campos-guardar"[^>]*disabled/.test(O.el.innerHTML), false);
    igual(
      /<(input|select|button)\b(?![^>]*\bdisabled)[^>]*>/.test(
        O.el.innerHTML.split('data-grupo="productos"')[1].split("</fieldset>")[0]
      ),
      true
    );
    // el despacho agrega un campo de clientes y guarda: clientes cambia, productos queda exactamente como estaba
    var li = {
        getAttribute: function () {
          return "fnuevo1";
        },
      },
      g = {
        getAttribute: function () {
          return "clientes";
        },
      };
    var before = D.cfg().personalizacion.campos.clientes.length;
    D.disparar("click", {
      target: {
        closest: function (s) {
          return s === "[data-a]"
            ? {
                disabled: false,
                getAttribute: function () {
                  return "agregar";
                },
                closest: function () {
                  return g;
                },
              }
            : null;
        },
      },
    });
    var newOne = D.el.innerHTML.match(/cpe-clientes-(f[a-z0-9]{8})-name/);
    igual(!!newOne, true, "se dibujó la fila nueva");
    var row = {
      getAttribute: function () {
        return newOne[1];
      },
    };
    D.disparar("input", {
      target: {
        value: "Nickname",
        getAttribute: function () {
          return "etiqueta";
        },
        closest: function (s) {
          return s === "li.campo-fila" ? row : s === "[data-grupo]" ? g : null;
        },
      },
    });
    D.disparar("click", {
      target: {
        closest: function (s) {
          return s === "#campos-guardar" ? {} : null;
        },
      },
    });
    var c = D.cfg().personalizacion.campos;
    igual(c.clientes.length, before + 1);
    igual(c.clientes[c.clientes.length - 1].etiqueta, "Nickname");
    igual(c.productos, PROD, "la lista de productos guardada no cambió (ni normalizada)");
    // un intento de cambiar productos por el borrador tampoco prospera: lo guardado manda
    var D2 = mount("despacho"),
      g2 = {
        getAttribute: function () {
          return "productos";
        },
      };
    D2.disparar("click", {
      target: {
        closest: function (s) {
          return s === "[data-a]"
            ? {
                disabled: true,
                getAttribute: function () {
                  return "agregar";
                },
                closest: function () {
                  return g2;
                },
              }
            : null;
        },
      },
    });
    D2.disparar("click", {
      target: {
        closest: function (s) {
          return s === "#campos-guardar" ? {} : null;
        },
      },
    });
    igual(D2.cfg().personalizacion.campos.productos, PROD);
    // sin campos de productos guardados, queda la lista vacía
    var D3 = load({ clientes: [field("fabcd1", "Birthday", "texto")] }, "despacho"),
      op3 = [],
      el3 = {
        innerHTML: "",
        addEventListener: function (t, f) {
          op3.push([t, f]);
        },
        querySelector: function () {
          return null;
        },
      };
    D3.LP.campos.pintar(el3);
    op3.forEach(function (o) {
      if (o[0] === "click")
        o[1]({
          target: {
            closest: function (s) {
              return s === "#campos-guardar" ? {} : null;
            },
          },
        });
    });
    igual(D3.cfg().personalizacion.campos.productos, []);
  }
);

(function next(i) {
  if (i >= queue.length) {
    console.log("\n" + ok + " ✓   " + bad + " ✗");
    process.exit(bad ? 1 : 0);
  }
  Promise.resolve()
    .then(queue[i][1])
    .then(
      function () {
        ok++;
        console.log("✓ " + queue[i][0]);
      },
      function (e) {
        bad++;
        console.log("✗ " + queue[i][0] + "\n    → " + (e && e.message));
      }
    )
    .then(function () {
      next(i + 1);
    });
})(0);
