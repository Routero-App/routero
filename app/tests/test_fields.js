/* =====================================================================
   tests/test_fields.js — Custom fields for customers and products (pure Node)
   LP.pers (normalize/paraServidor of "campos"), LP.campos (list, form with validation, detail, CSV, import, editor)
   and the permissions. Sync is in test_entity_sync.js; the server, in supabase/tests/test_fields.sql.
   Usage: node tests/test_fields.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  DOM = require("./helper_fake_dom");
var ROOT = path.join(__dirname, "..");
var queue = [],
  ok = 0,
  bad = 0;
function check(n, f) {
  queue.push([n, f]);
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " expected " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}

/** Minimal "browser": the real LP.pers + LP.permisos + LP.campos, with the configuration and records in memory. */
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
  ctx.document = DOM.documento(DOM.elemento("body"));
  ctx.document.documentElement = DOM.elemento("html");
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx, language);
  ctx.LP = {
    datos: {
      config: function () {
        return cfg;
      },
      guardarConfig: function (c) {
        cfg = c;
      },
    },
    ui: { toast: function () {}, IC: { basura: null } },
    // the real marcarError (11-common.js, covered by e2e_empty_states.mts) marks the field and focuses it; the fake form here records the focus
    comun: {
      marcarError: function (input) {
        input.focus();
      },
      limpiarErrores: function () {},
    },
  };
  [
    "public/js/02-util.js",
    "public/js/05-customization.js",
    "public/js/06-permissions.js",
    "public/js/28-fields.js",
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
function form(K, ent, values, o) {
  return DOM.marcado(K.formNode(ent, values, o));
}
function data(K, ent, values) {
  return DOM.marcado(K.dataNode(ent, values));
}
var CUSTOMERS = [
  field("fabcd1", "Birthday", "texto"),
  field("fabcd2", "Credit limit", "numero", { requerido: true }),
  field("fabcd3", "Tax exempt", "sino"),
  field("fabcd4", "Old code", "texto", { activo: false }),
];

/** A fake form container: controls are looked up by id (#cpv-<entity>-<id>) and keep what the person "typed". */
function buildForm(ctx, ent, values, disabled) {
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

check(
  "A new company brings no fields: empty lists, empty form, no CSV column, and the defaults do not change",
  function () {
    var C = load(undefined, "dueno");
    igual(C.LP.campos.lista("clientes"), []);
    igual(C.LP.campos.lista("productos"), []);
    igual(form(C.LP.campos, "clientes", {}), "");
    igual(data(C.LP.campos, "productos", {}), "");
    igual(C.LP.campos.columnas("clientes"), []);
    igual(C.LP.campos.celdas("productos", { x: 1 }), []);
    igual(C.LP.pers.normalizar(undefined).campos, { clientes: [], productos: [] });
    igual(C.LP.pers.esDeFabrica({ campos: { clientes: [], productos: [] } }), true);
    igual(
      "campos" in C.LP.pers.paraServidor(undefined),
      false,
      "with no fields the key is not sent (the older server still accepts the same thing)"
    );
    igual(
      C.LP.pers.esDeFabrica({ campos: { clientes: [field("fabcd1", "X", "texto")] } }),
      false,
      "a company with fields has already customized something"
    );
  }
);

check(
  "normalize: unique valid ids, known type, clean label (≤40, no < >), at most 20, order is kept and damaged ones are dropped",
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
      "input order, no duplicates or invalid ones"
    );
    igual(n.campos.clientes[0].etiqueta, "B b x /b", "limpia etiquetas (sin < >, espacios colapsados)");
    igual(n.campos.clientes[1], { id: "faaaa", etiqueta: "A", tipo: "numero", requerido: true, activo: false });
    igual(n.campos.clientes[2].etiqueta.length, 40);
    igual(n.campos.productos.length, 20, "cap of 20 per list");
    igual(L.normalizar({ campos: "x" }).campos, { clientes: [], productos: [] });
    var f = L.fusionar({ campos: { clientes: [field("fabcd1", "Uno", "texto")] } }, { aspecto: { tema: "oscuro" } });
    igual(f.campos.clientes.length, 1, "fusionar otra cosa conserva los campos");
    igual(
      L.paraServidor({ campos: { clientes: [field("fabcd1", "Uno", "texto")] } }).campos.clientes[0].id,
      "fabcd1",
      "with fields they are sent"
    );
  }
);

check("Only active fields are shown, in list order; renaming does not lose values (stored by id)", function () {
  var C = load({ clientes: CUSTOMERS }, "dueno"),
    K = C.LP.campos;
  igual(
    K.lista("clientes").map(function (c) {
      return c.etiqueta;
    }),
    ["Birthday", "Credit limit", "Tax exempt"],
    "the disabled one is hidden"
  );
  igual(K.todos("clientes").length, 4);
  var vals = { fabcd1: "May 3", fabcd2: 1500, fabcd3: false, fabcd4: "viejo" };
  igual(K.columnas("clientes"), ["Birthday", "Credit limit", "Tax exempt"]);
  igual(K.celdas("clientes", vals), ["May 3", "1500", "No"]);
  igual(
    data(K, "clientes", vals),
    "<dt>Birthday</dt><dd>May 3</dd><dt>Credit limit</dt><dd>1500</dd><dt>Tax exempt</dt><dd>No</dd>"
  );
  igual(data(K, "clientes", { fabcd1: "", fabcd4: "viejo" }), "", "empty and disabled ones are not shown");
  var C2 = load({ clientes: [field("fabcd1", "Date of birth", "texto"), CUSTOMERS[1], CUSTOMERS[2]] });
  igual(C2.LP.campos.celdas("clientes", vals)[0], "May 3", "mismo id, otra etiqueta, mismo valor");
  igual(C2.LP.campos.columnas("clientes")[0], "Date of birth", "the CSV header is the label");
  var esc = data(load({ clientes: [field("fabcd1", "<b>x</b>", "texto")] }).LP.campos, "clientes", {
    fabcd1: "<i>y</i>",
  });
  igual(esc.indexOf("<i>"), -1, "the value is escaped");
  igual(esc.indexOf("<b>"), -1, "the label is escaped");
});

check(
  "Form: one input per active field, label tied to the control (for/id), required marked, values prefilled",
  function () {
    var K = load({ clientes: CUSTOMERS }).LP.campos,
      h = form(K, "clientes", { fabcd1: "May 3", fabcd2: 10, fabcd3: true });
    igual((h.match(/<label for="cpv-clientes-f[a-z0-9]+"/g) || []).length, 3, "tres etiquetas");
    ["fabcd1", "fabcd2", "fabcd3"].forEach(function (id) {
      igual(h.indexOf('id="cpv-clientes-' + id + '"') > 0 && h.indexOf('for="cpv-clientes-' + id + '"') > 0, true, id);
    });
    igual(h.indexOf("fabcd4"), -1, "the disabled one is not there");
    igual(/for="cpv-clientes-fabcd2" class="obligatorio"/.test(h), true, "obligatorio");
    igual(/id="cpv-clientes-fabcd2"[^>]*aria-required="true"/.test(h), true, "aria-required");
    igual(/id="cpv-clientes-fabcd2"[^>]*inputmode="decimal"/.test(h), true, "numeric keypad");
    igual(
      /<select id="cpv-clientes-fabcd3"/.test(h) && /<option value="1" selected>/.test(h),
      true,
      "yes/no is a select with the chosen value"
    );
    igual(
      form(K, "clientes", {}, { deshabilitado: true }).split(" disabled").length - 1,
      3,
      "deshabilitado sin permiso"
    );
    igual(form(K, "productos", {}), "", "otra entidad sin campos");
  }
);

check(
  "read: required, number and yes/no are validated; empty optional is dropped; values of disabled fields are kept; the first error focuses its field",
  function () {
    var C = load({ clientes: CUSTOMERS }),
      K = C.LP.campos,
      previous = { fabcd4: "viejo", fabcd1: "antes" };
    var f = buildForm(C, "clientes", { fabcd1: "  May 3 ", fabcd2: "1,250.5", fabcd3: "1" });
    var r = K.leer(f, "clientes", previous);
    igual(
      JSON.stringify(r.valores, Object.keys(r.valores).sort()),
      JSON.stringify({ fabcd1: "May 3", fabcd2: 1250.5, fabcd3: true, fabcd4: "viejo" })
    );
    igual(previous.fabcd1, "antes", "does not change the input values");
    r = K.leer(buildForm(C, "clientes", { fabcd1: "", fabcd2: "12,5", fabcd3: "0" }), "clientes", previous);
    igual(
      ord(r.valores),
      { fabcd2: 12.5, fabcd3: false, fabcd4: "viejo" },
      "empty text is dropped; decimal comma; No = false"
    );
    r = K.leer(buildForm(C, "clientes", { fabcd1: "x", fabcd2: "  ", fabcd3: "" }), "clientes", {});
    igual(r.error && r.error.id, "fabcd2", "required empty");
    igual(r.error.mensaje, "Credit limit es obligatorio.");
    f = buildForm(C, "clientes", { fabcd1: "x", fabcd2: "abc", fabcd3: "" });
    r = K.leer(f, "clientes", {});
    igual(r.error.mensaje, "Credit limit debe ser un número.");
    igual(f.marcados, ["fabcd2"], "focuses the field with the error");
    ["1e5", "12abc", "--3", "1.2.3", "Infinity", "$5"].forEach(function (t) {
      igual(!!K.leer(buildForm(C, "clientes", { fabcd2: t }), "clientes", {}).error, true, t);
    });
    ["0", "-3", "0.5", ".5", "1000000"].forEach(function (t) {
      igual(!!K.leer(buildForm(C, "clientes", { fabcd2: t }), "clientes", {}).error, false, t);
    });
    igual(
      K.leer(buildForm(C, "clientes", { fabcd1: new Array(300).join("a"), fabcd2: "1" }), "clientes", {}).valores.fabcd1
        .length,
      200,
      "text is trimmed to 200"
    );
    // without permission the form comes out disabled: the previous values are returned untouched
    r = K.leer(
      buildForm(C, "clientes", { fabcd1: "hack", fabcd2: "9", fabcd3: "1" }, { fabcd1: 1, fabcd2: 1, fabcd3: 1 }),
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
      "a form with no fields keeps what was there"
    );
  }
);

check(
  'leerNumero: "1,234" depends on the language (English → 1234, Spanish → 1.234); unambiguous values are the same in both',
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

check("Language: form labels and messages come out in English when the language is English (no Spanish)", function () {
  var C = load({ clientes: CUSTOMERS }, null, "en"),
    K = C.LP.campos;
  var r = K.leer(buildForm(C, "clientes", { fabcd2: "" }), "clientes", {});
  igual(r.error.mensaje, "Credit limit is required.");
  igual(K.celdas("clientes", { fabcd3: true })[2], "Yes");
  igual(form(K, "clientes", {}).indexOf("Custom fields") > 0 && form(K, "clientes", {}).indexOf("Choose") > 0, true);
});

check(
  "Import: fields are mapped by header (label), number and yes/no are parsed in both languages, and a bad value flags the row",
  function () {
    var K = load({ clientes: CUSTOMERS, productos: [field("fprod1", "Shelf life", "numero")] }).LP.campos;
    igual(K.importFields("clientes"), [
      { k: "cp:fabcd1", t: "Birthday" },
      { k: "cp:fabcd2", t: "Credit limit" },
      { k: "cp:fabcd3", t: "Tax exempt" },
    ]);
    igual(K.fromText("clientes", { "cp:fabcd1": "x", "cp:fabcd2": "2,5", "cp:fabcd3": "Sí" }), {
      valores: { fabcd1: "x", fabcd2: 2.5, fabcd3: true },
      error: "",
      faltantes: [],
    });
    igual(K.fromText("clientes", { "cp:fabcd3": "yes" }).valores.fabcd3, true);
    igual(K.fromText("clientes", { "cp:fabcd3": "no" }).valores.fabcd3, false);
    igual(K.fromText("clientes", { "cp:fabcd2": "mucho" }).error, "Credit limit");
    igual(K.fromText("clientes", { "cp:fabcd3": "quizá" }).error, "Tax exempt");
    igual(
      K.fromText("clientes", {}),
      { valores: {}, error: "", faltantes: ["Credit limit"] },
      "missing columns: no values and no error; the required one is reported in missing"
    );
    igual(K.fromText("productos", { "cp:fprod1": "30" }).valores, { fprod1: 30 });
    // the importer uses these functions and leaves the generic mapping intact
    var imp = fs.readFileSync(path.join(ROOT, "public/js/29-import.js"), "utf8");
    igual(
      /importFields\("clientes"\)/.test(imp) &&
        /importFields\("productos"\)/.test(imp) &&
        /fromText\("clientes"/.test(imp),
      true
    );
  }
);

check(
  "Permissions: field settings belong to whoever configures the company; the value is edited with clientes:editar / catalogo:editar (dispatch does not edit the catalog)",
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
    igual(by.despacho[3], false, "dispatch does not edit the catalog");
    igual(by.vendedor, [false, false, true, false, false]);
    igual(by.chofer[0] || by.chofer[2] || by.chofer[3], false);
    igual(
      load(undefined, null).LP.permisos.puede("config:campos"),
      true,
      "without sign-in (classic mode) everything is allowed"
    );
  }
);

check(
  "Settings editor: without permission it only shows the notice; with permission it shows both groups and the save button (saving is tested in e2e_fields.mts)",
  function () {
    var el = Object.assign(DOM.elemento(), {
      addEventListener: function () {},
      querySelector: function () {
        return null;
      },
    });
    var V = load(undefined, "vendedor");
    V.LP.campos.pintar(el);
    igual(/Only the person who configures|Solo quien configura/.test(el.innerHTML), true);
    igual(el.innerHTML.indexOf("campos-guardar"), -1, "no save button");
    var D = load(undefined, "dueno"),
      el2 = Object.assign(DOM.elemento(), {
        addEventListener: function () {},
        querySelector: function () {
          return null;
        },
      });
    D.LP.campos.pintar(el2);
    igual(
      el2.innerHTML.indexOf("campos-guardar") > 0 &&
        el2.innerHTML.indexOf('data-grupo="clientes"') > 0 &&
        el2.innerHTML.indexOf('data-grupo="productos"') > 0,
      true
    );
    igual(/<label for="cpe-clientes/.test(el2.innerHTML), false, "with no fields yet there are no rows");
  }
);

check(
  "Editor as dispatch (config:empresa without catalogo:editar): the products group is read-only with its notice; the customers one is editable; saving does not touch the saved product list",
  function () {
    var PROD = [field("fprod1", "Shelf life", "numero"), { id: "fprod2", etiqueta: "Legacy", tipo: "texto" }]; // the second one, without requerido/activo: kept AS IS
    function mount(role) {
      var C = load(
          { clientes: [field("fabcd1", "Birthday", "texto")], productos: JSON.parse(JSON.stringify(PROD)) },
          role
        ),
        listeners = [];
      var el = Object.assign(DOM.elemento(), {
        addEventListener: function (t, f) {
          listeners.push([t, f]);
        },
        querySelector: function () {
          return null;
        },
      });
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
    igual(groups.length, 2, "there is a products group");
    var prod = groups[1].split("</fieldset>")[0],
      cli = groups[0].split('data-grupo="clientes"')[1];
    igual(/data-solo-lectura="1"/.test(html), true);
    igual(prod.indexOf('role="note"') > 0, true, "with its notice");
    igual(/permission to edit the catalog|permiso para editar el cat/.test(prod), true);
    igual(/<(input|select|button)\b(?![^>]*\bdisabled)[^>]*>/.test(prod), false, "no product control is left enabled");
    igual(/<(input|select|button)\b(?![^>]*\bdisabled)[^>]*>/.test(cli), true, "the customer ones stay enabled");
    igual(
      /data-a="agregar" disabled/.test(prod) || /data-a="agregar"[^>]*disabled/.test(prod),
      true,
      "agregar deshabilitado"
    );
    // the owner: nothing disabled and no notice
    var O = mount("dueno");
    igual(/data-solo-lectura|campos-guardar"[^>]*disabled/.test(O.el.innerHTML), false);
    igual(
      /<(input|select|button)\b(?![^>]*\bdisabled)[^>]*>/.test(
        O.el.innerHTML.split('data-grupo="productos"')[1].split("</fieldset>")[0]
      ),
      true
    );
    // dispatch adds a customer field and saves: customers change, products stay exactly as they were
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
    igual(!!newOne, true, "the new row was drawn");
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
    igual(c.productos, PROD, "the saved product list did not change (not even normalized)");
    // an attempt to change products through the draft doesn't get through either: what's saved wins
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
    // with no saved product fields, the list stays empty
    var D3 = load({ clientes: [field("fabcd1", "Birthday", "texto")] }, "despacho"),
      op3 = [],
      el3 = Object.assign(DOM.elemento(), {
        addEventListener: function (t, f) {
          op3.push([t, f]);
        },
        querySelector: function () {
          return null;
        },
      });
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
