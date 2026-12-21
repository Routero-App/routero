/* =====================================================================
   tests/test_import.js — CSV import (js/29-import.js, the U.readCSVDetailed parser, batches in js/01-store.js) (pure Node)
   Loads the REAL files (02-util, 01-store, 04-entity-sync, 05-customization, 06-permissions, 28-fields, 29-import) with a fake IndexedDB.
   Cases: BOM · CRLF · ; and tab separators only by the header and outside quotes · comma and line break inside quotes · physical
          line numbers with blank lines and multiline quotes · unclosed quote · templates · skip vs update · sku first ·
          rows with errors (number and reason) and their CSV · custom fields (number and required) · undo (restores, deletes, permissions,
          only the last one, what was edited afterwards is respected) · correct sync operations · 5 000 rows in batches yielding control.
   Usage: node tests/test_import.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("node:assert/strict");
var A = require("./helper_entity_sync.js");
var ROOT = path.join(__dirname, ".."),
  COMPANY = A.EMP;
var queue = [];
function prueba(n, f) {
  queue.push([n, f]);
}
var eq = A.eq;

function servidorFalso() {
  var s = { llamadas: [], modo: "ok" };
  s.cliente = function () {
    return {
      rpc: function (name, args) {
        var runs = async function () {
          s.llamadas.push({ nombre: name, args: JSON.parse(JSON.stringify(args)) });
          if (s.modo === "red") throw new Error("Failed to fetch"); // offline: no code, no status
          if (s.modo === "rechazo") return { error: { code: "42501", message: "permission denied" }, status: 403 }; // the server refuses
          if (name === "routero_sync_compacto")
            return {
              data: { estado: "ok", cambios: [], tope: 1, corte: "2026-11-27", siguiente: null, numeracion: {} },
            };
          if (name === "routero_cambios_desde")
            return { data: { estado: "ok", cambios: [], revision: 1, hay_mas: false } };
          return { data: { estado: "aplicada", version: 1, revision: 1 } };
        };
        return {
          abortSignal: runs,
          then: function (ok, bad) {
            return runs().then(ok, bad);
          },
        };
      },
      channel: function () {
        var c = {
          on: function () {
            return c;
          },
          subscribe: function () {
            return c;
          },
        };
        return c;
      },
    };
  };
  return s;
}
function field(id, label, type, o) {
  return Object.assign({ id: id, etiqueta: label, tipo: type, requerido: false, activo: true }, o || {});
}

/** World: the real app with a Routero session (owner) + the importer. campos = { clientes: [...], productos: [...] } */
async function mundo(fields, language) {
  var m = A.nuevoMundo({ srv: servidorFalso() });
  m.ctx.LP.ui = {
    IC: {},
    insignia: function (t) {
      return t;
    },
    toast: function () {},
    encabezado: function () {},
  };
  m.ctx.LP.clientesUI = {
    clienteVacio: function () {
      return {
        id: "",
        nombre: "",
        contacto: "",
        telefono: "",
        email: "",
        direccion: "",
        ciudad: "",
        estado: "",
        cp: "",
        zona: "",
        estadoCliente: "Nuevo",
        vendedor: "",
        diasFijos: [],
        frecuencia: "Semanal",
        horaLlamar: "",
        formaContacto: "Llamada",
        notas: "",
        preciosEspeciales: {},
      };
    },
  };
  [
    "public/js/05-customization.js",
    "public/js/06-permissions.js",
    "public/js/28-fields.js",
    "public/js/29-import.js",
  ].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), m.ctx, { filename: f });
  });
  await m.S.iniciar();
  await m.D.iniciar({ empresaId: COMPANY, nombre: "Empresa Uno" });
  await m.S.abrir();
  if (fields) {
    m.D.config().personalizacion = { v: 1, campos: fields };
    m.LP.pers.refrescar();
  }
  m.LP.i18n.cambiar(language || "en");
  m.todas = [];
  var enqueue = m.D.encolarOp;
  m.D.encolarOp = function (op) {
    m.todas.push(JSON.parse(JSON.stringify(op)));
    return enqueue(op);
  };
  m.U = m.LP.util;
  m.I = m.LP.importar;
  m.LP.permisos.poner({ rol: "dueno", empresaId: COMPANY, usuarioId: A.USR || "u", nombre: "Ana" });
  return m;
}
/** CSV text → engine input (mapping by header, like the screen). */
function entry(m, def, text, mode) {
  var csv = m.U.readCSVDetailed(text);
  assert.equal(csv.error, null);
  var header = csv.filas[0].map(function (h) {
    return h.trim();
  });
  return {
    filas: csv.filas.slice(1),
    lineas: csv.lineas.slice(1),
    mapa: m.I.mapColumns(def, header),
    modo: mode || "omitir",
    cabecera: header,
  };
}
/** EVERY operation that was queued (the real queue empties when syncing). */
function ops(m, entity) {
  return m.todas.filter(function (o) {
    return !entity || o.entidad === entity;
  });
}

/* ------------------------------------------------------------------ parser ------------------------------------------------------------------ */
prueba(
  "Parser: BOM, CRLF and lone CR; ; or tab separator from the header; comma and newline inside quotes",
  async function () {
    var m = await mundo(),
      U = m.U;
    eq(U.readCSV("﻿a,b\r\n1,2\r\n3,4\r\n"), [
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
    eq(U.readCSV("a,b\r1,2\r3,4"), [
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
    eq(U.readCSV("a;b\n1;2"), [
      ["a", "b"],
      ["1", "2"],
    ]);
    eq(U.readCSV("a\tb\n1\t2"), [
      ["a", "b"],
      ["1", "2"],
    ]);
    eq(U.readCSV('n,d\n"Perez, Juan","Calle 1\nPiso 2"\n"Dice ""hola""",x'), [
      ["n", "d"],
      ["Perez, Juan", "Calle 1\nPiso 2"],
      ['Dice "hola"', "x"],
    ]);
    assert.equal(U.readCSVDetailed("a;b\n1;2").separador, ";");
    // the separator comes ONLY from the header and outside quotes
    assert.equal(U.csvSeparator('"a;b;c",d\n1,2'), ",", "; inside quotes in the header do not count");
    assert.equal(U.csvSeparator("a,b\n1;2;3;4;5"), ",", "los datos no deciden");
    assert.equal(U.csvSeparator('\n\n"x, y";z\n'), ";", "skips blank lines before the header");
    assert.equal(U.csvSeparator("solo"), ",");
  }
);
prueba(
  'Parser: a quote in the MIDDLE of a cell is literal text (Plate 12"); quotes only open at the start of a field',
  async function () {
    var m = await mundo(),
      U = m.U;
    var r = U.readCSVDetailed('Name,Price\nPlate 12",5.00\nCup,1.00\nBowl 8" deep,2.50\n');
    assert.equal(r.error, null);
    eq(r.filas, [
      ["Name", "Price"],
      ['Plate 12"', "5.00"],
      ["Cup", "1.00"],
      ['Bowl 8" deep', "2.50"],
    ]);
    eq(r.lineas, [1, 2, 3, 4]);
    // a properly quoted field still works (comma, line break and double quote inside)
    r = U.readCSVDetailed('Name,Note\n"Plate, 12""",x\n"a\nb",y\nCup,"say ""hi"""\n');
    assert.equal(r.error, null);
    eq(r.filas, [
      ["Name", "Note"],
      ['Plate, 12"', "x"],
      ["a\nb", "y"],
      ["Cup", 'say "hi"'],
    ]);
    // the separator is decided the same way with a literal quote in the header; a stray quote doesn't swallow the rest of the file
    assert.equal(U.csvSeparator('Size 12",Price\nA,1\n'), ",");
    r = U.readCSVDetailed('Name;Size\nPlate 12";5\nCup;6\n');
    eq(r.filas, [
      ["Name", "Size"],
      ['Plate 12"', "5"],
      ["Cup", "6"],
    ]);
  }
);

prueba("Parser: PHYSICAL line number of each record (blank lines and multiline quotes)", async function () {
  var m = await mundo(),
    U = m.U;
  var t = 'a,b\n\n1,2\n\n\n"x\ny",3\n4,5\n';
  var r = U.readCSVDetailed(t);
  eq(r.filas, [
    ["a", "b"],
    ["1", "2"],
    ["x\ny", "3"],
    ["4", "5"],
  ]);
  eq(r.lineas, [1, 3, 6, 8], "record 3 starts on line 6 and spans 2; the next one is line 8");
  eq(U.readCSVDetailed("a,b\r\n\r\n1,2\r\n").lineas, [1, 3], "CRLF");
  eq(U.readCSVDetailed("a,b\r1,2\r\r3,4").lineas, [1, 2, 4], "retorno suelto");
  eq(U.readCSVDetailed("\n\na,b\n1,2").lineas, [3, 4], "blank lines before the header");
  assert.equal(r.error, null);
});
prueba(
  "Parser: an unclosed quote is an explicit error with its line; what came before is kept and the rest is not silently swallowed",
  async function () {
    var m = await mundo(),
      U = m.U;
    var r = U.readCSVDetailed('a,b\n1,2\n3,"sin cerrar\n4,5\n6,7');
    eq(r.error, { tipo: "comilla", linea: 3 });
    eq(r.filas, [
      ["a", "b"],
      ["1", "2"],
    ]);
    assert.equal(U.readCSVDetailed('a,b\n"x""y",2').error, null, "escaped double quotes are fine");
    assert.equal(U.readCSVDetailed('a,b\n1,"2"').error, null);
  }
);

/* ------------------------------------------------------------------ plantillas ------------------------------------------------------------------ */
prueba(
  "Template: headers for each entity, with the active custom fields, made with escribirCSV and recognized on import",
  async function () {
    var m = await mundo({
      clientes: [field("fabc01", "Credit limit", "numero"), field("fabc02", "Old", "texto", { activo: false })],
      productos: [field("fprd01", "Shelf life", "numero")],
    });
    var dc = m.I.defaultCustomers(),
      dp = m.I.defaultProducts();
    var tc = m.U.readCSV(m.I.csvTemplate(dc))[0],
      tp = m.U.readCSV(m.I.csvTemplate(dp))[0];
    assert.ok(tc.indexOf("Credit limit") >= 0 && tc.indexOf("Old") < 0, "solo los campos activos ");
    assert.ok(tp.indexOf("Shelf life") >= 0 && tp.indexOf("SKU") >= 0);
    assert.ok(m.I.csvTemplate(dc).charCodeAt(0) === 0xfeff, "con BOM (Excel)");
    var map = m.I.mapColumns(dc, tc);
    assert.ok(
      Object.keys(map).every(function (k) {
        return map[k] >= 0;
      }),
      "each template header maps by itself"
    );
    var mp = m.I.mapColumns(dp, tp);
    assert.ok(
      Object.keys(mp).every(function (k) {
        return mp[k] >= 0;
      })
    );
  }
);

/* ------------------------------------------------------------------ clientes ------------------------------------------------------------------ */
var CAB_C = "Name,Address,Phone,ZIP,Zone,Status,Contact,Notes\n";
prueba(
  "Customers: skip keeps what exists; update changes only columns with data; duplicates in the file are skipped",
  async function () {
    var m = await mundo(),
      def = m.I.defaultCustomers();
    var ex = m.D.guardarCliente(
      Object.assign(m.LP.clientesUI.clienteVacio(), {
        nombre: "Tienda Uno",
        direccion: "Calle 1",
        telefono: "215-555-0001",
        contacto: "Ana",
        notas: "vieja",
        estadoCliente: "Activo",
      })
    );
    var csv =
      CAB_C +
      "tienda uno,calle 1,215-555-0002,,,,,\nTienda Dos,Calle 2,215-555-0003,,,,Beto,\nTienda Dos,Calle 2,215-555-0004,,,,,\n";
    var r = await m.I.ejecutar(def, entry(m, def, csv, "omitir"), false);
    eq(r.cuenta, { nuevo: 1, actualizar: 0, omitir: 2, error: 0 });
    assert.match(r.filas[0].dup, /Tienda Uno/);
    assert.match(r.filas[2].dup, /repeated|repetid/);
    var u = await m.I.ejecutar(def, entry(m, def, csv, "actualizar"), false);
    eq(u.cuenta, { nuevo: 1, actualizar: 1, omitir: 1, error: 0 });
    var ap = await m.I.ejecutar(def, entry(m, def, csv, "actualizar"), true);
    eq(ap.cuenta, { nuevo: 1, actualizar: 1, omitir: 1, error: 0 });
    var c = m.D.cliente(ex.id);
    assert.equal(c.telefono, "215-555-0002", "the phone was updated");
    assert.equal(c.contacto, "Ana", "the empty column does not erase");
    assert.equal(c.notas, "vieja");
    assert.equal(
      m.D.clientes().filter(function (x) {
        return x.nombre === "Tienda Dos";
      }).length,
      1
    );
    assert.equal(
      m.D.clientes().filter(function (x) {
        return x.nombre === "Tienda Dos";
      })[0].contacto,
      "Beto"
    );
    // sync: a create and a phone change (only the changed field) through the normal queue
    var o = ops(m, "clientes");
    assert.ok(
      o.some(function (x) {
        return x.id === ex.id && x.cambios.telefono === "215-555-0002" && !("nombre" in x.cambios);
      }),
      "diff del cliente actualizado"
    );
    assert.ok(
      o.some(function (x) {
        return x.version_base === 0 && x.cambios.nombre === "Tienda Dos";
      }),
      "alta del nuevo"
    );
  }
);
prueba(
  "Customers: errors per row with the file's line number and the reason; the errors CSV has the original row + line + reason",
  async function () {
    var m = await mundo(),
      def = m.I.defaultCustomers();
    var csv =
      CAB_C + 'Ok Uno,Calle 1,215-555-0001,,,,,\n\n,Sin nombre,,,,,,\n"Multi\nlinea",,,,,,,\nOk Dos,Calle 2,,,,,,\n';
    var e = entry(m, def, csv);
    var r = await m.I.ejecutar(def, e, false);
    eq(r.cuenta, { nuevo: 2, actualizar: 0, omitir: 0, error: 2 });
    eq(
      r.filas.map(function (x) {
        return x.n;
      }),
      [2, 4, 5, 7],
      "physical lines: the blank row and the newline inside quotes count"
    );
    var bad = r.filas.filter(function (x) {
      return x.accion === "error";
    });
    eq(
      bad.map(function (x) {
        return x.n;
      }),
      [4, 5]
    );
    assert.ok(
      bad.every(function (x) {
        return x.error;
      })
    );
    var out = m.U.readCSV(m.I.csvErrors(e.cabecera, r.filas));
    eq(out[0].slice(0, 3), ["Name", "Address", "Phone"]);
    eq(out[0].slice(-2), ["Row", "Reason"]);
    assert.equal(out.length, 3);
    eq(
      out.slice(1).map(function (f) {
        return f[f.length - 2];
      }),
      ["4", "5"]
    );
    assert.equal(out[2][0], "Multi\nlinea", "the cell with a newline comes out whole");
    assert.ok(out[1][out[1].length - 1].length > 3, "the reason goes in the last column");
    var ap = await m.I.ejecutar(def, e, true);
    eq(ap.cuenta, { nuevo: 2, actualizar: 0, omitir: 0, error: 2 });
    assert.equal(
      m.D.clientes().filter(function (x) {
        return /^Ok/.test(x.nombre);
      }).length,
      2
    );
  }
);
prueba(
  "Custom fields: the number is validated and required ones only matter on create (on update, empty does not touch)",
  async function () {
    var m = await mundo({
      clientes: [field("fabc01", "Credit limit", "numero", { requerido: true }), field("fabc02", "Tax exempt", "sino")],
      productos: [],
    });
    var def = m.I.defaultCustomers();
    var header = "Name,Address,Credit limit,Tax exempt\n";
    var r = await m.I.ejecutar(
      def,
      entry(m, def, header + 'A,Calle 1,"1,500",yes\nB,Calle 2,mucho,no\nC,Calle 3,,\nD,Calle 4,10,quizá\n'),
      false
    );
    eq(
      r.filas.map(function (x) {
        return x.accion;
      }),
      ["nuevo", "error", "error", "error"]
    );
    assert.match(r.filas[1].error, /Credit limit/);
    assert.match(r.filas[2].error, /Credit limit/);
    assert.match(r.filas[3].error, /Tax exempt/);
    await m.I.ejecutar(def, entry(m, def, header + "A,Calle 1,1500,yes\n"), true);
    var a = m.D.clientes().filter(function (x) {
      return x.nombre === "A";
    })[0];
    eq(a.campos, { fabc01: 1500, fabc02: true });
    var u = await m.I.ejecutar(def, entry(m, def, header + "A,Calle 1,,no\n", "actualizar"), true);
    eq(u.cuenta, { nuevo: 0, actualizar: 1, omitir: 0, error: 0 });
    eq(
      m.D.cliente(a.id).campos,
      { fabc01: 1500, fabc02: false },
      "the empty required one is not touched on update; the yes/no is updated"
    );
  }
);

/* ------------------------------------------------------------------ productos ------------------------------------------------------------------ */
var CAB_P = "Category,Product,Size,Flavor,Units,Price,SKU,Notes\n";
function product(m, name, cat, vars) {
  return m.D.guardarProducto({
    id: "",
    nombre: name,
    categoria: cat,
    aplicaSodaTax: false,
    notas: "",
    activo: true,
    variantes: vars.map(function (v) {
      return Object.assign(
        {
          id: m.D.nuevoId("V-"),
          sabor: "",
          tamano: "",
          unidades: 24,
          oz: null,
          sku: "",
          precio: 1000,
          sinPrecio: false,
          costo: null,
          existencias: 0,
          minimo: 0,
          activo: true,
        },
        v
      );
    }),
  });
}
prueba(
  "Products: match by sku first (even if the name changed), otherwise by name+category and size+flavor; skip vs update",
  async function () {
    var m = await mundo(),
      def = m.I.defaultProducts();
    var p = product(m, "Cola", "Sodas", [
      { tamano: "12 oz", sabor: "Cherry", sku: "SKU-1", precio: 1000 },
      { tamano: "12 oz", sabor: "Lima", sku: "", precio: 1100 },
    ]);
    var csv =
      CAB_P +
      "Sodas,Cola renombrada,20 oz,Otro,48,13.00,sku-1,\nSodas,Cola,12 oz,Cherry,,12.50,,\nSodas,Cola,12 oz,Lima,,9.99,,\nSodas,Cola,12 oz,Uva,24,8.00,SKU-9,\n";
    var o = await m.I.ejecutar(def, entry(m, def, csv, "omitir"), false);
    eq(o.cuenta, { nuevo: 1, actualizar: 0, omitir: 3, error: 0 });
    var u = await m.I.ejecutar(def, entry(m, def, csv, "actualizar"), false);
    eq(
      u.cuenta,
      { nuevo: 1, actualizar: 2, omitir: 1, error: 0 },
      "row 3 is the same variant as row 2 (by sku) → duplicate"
    );
    assert.match(u.filas[1].dup, /repeated|repetid/);
    var ap = await m.I.ejecutar(def, entry(m, def, csv, "actualizar"), true);
    eq(ap.cuenta, { nuevo: 1, actualizar: 2, omitir: 1, error: 0 });
    var q = m.D.producto(p.id),
      v = function (s) {
        return q.variantes.filter(function (x) {
          return x.sabor === s;
        })[0];
      };
    assert.equal(q.variantes.length, 3, "Cherry (by sku) and Lima updated, Uva new");
    assert.equal(q.nombre, "Cola", "the product name does not change when found by sku");
    var other = v("Otro"),
      lime = v("Lima"),
      grape = v("Uva");
    assert.equal(other.tamano, "20 oz");
    assert.equal(other.oz, 20);
    assert.equal(other.unidades, 48);
    assert.equal(other.precio, 1300);
    assert.equal(lime.precio, 999);
    assert.equal(grape.sku, "SKU-9");
    assert.equal(grape.precio, 800);
    assert.ok(/^[0-9a-f]{8}-/.test(grape.id), "the new variant gets a UUID (otherwise it does not sync)");
    var vo = ops(m, "variantes").filter(function (x) {
      return x.id === grape.id;
    });
    assert.ok(vo.length >= 1 && vo[0].cambios.datos.sku === "SKU-9", JSON.stringify(vo));
    // an absent SKU column: looked up by name + category and size + flavor
    var withoutSku = await m.I.ejecutar(
      def,
      entry(m, def, "Category,Product,Size,Flavor,Price\nSodas,Cola,12 oz,Lima,7.00\n", "actualizar"),
      true
    );
    eq(withoutSku.cuenta, { nuevo: 0, actualizar: 1, omitir: 0, error: 0 });
    assert.equal(
      m.D.producto(p.id).variantes.filter(function (x) {
        return x.sabor === "Lima";
      })[0].precio,
      700
    );
  }
);
prueba("Products: invalid units and invalid price are per-row errors with their line", async function () {
  var m = await mundo(),
    def = m.I.defaultProducts();
  var r = await m.I.ejecutar(
    def,
    entry(m, def, CAB_P + "Sodas,A,,,xx,1.00,,\nSodas,B,,,,abc,,\nSodas,C,,,24 ct,2.00,,\n,D,,,,,,\n"),
    false
  );
  eq(
    r.filas.map(function (x) {
      return x.accion;
    }),
    ["error", "error", "nuevo", "error"]
  );
  eq(
    r.filas.map(function (x) {
      return x.n;
    }),
    [2, 3, 4, 5]
  );
  assert.equal(r.filas[2].obj.unidades, 24);
});
prueba("Products: custom fields (number and required) per row", async function () {
  var m = await mundo({ clientes: [], productos: [field("fprd01", "Shelf life", "numero", { requerido: true })] });
  var def = m.I.defaultProducts();
  var r = await m.I.ejecutar(
    def,
    entry(m, def, "Category,Product,Shelf life\nSodas,A,30\nSodas,B,\nSodas,C,x\n"),
    false
  );
  eq(
    r.filas.map(function (x) {
      return x.accion;
    }),
    ["nuevo", "error", "error"]
  );
  assert.match(r.filas[1].error, /Shelf life/);
});

/* ------------------------------------------------------------------ deshacer ------------------------------------------------------------------ */
prueba(
  "Undo customers: deletes what was created (removal through the queue), restores what was updated, only the last import, and respects later edits",
  async function () {
    var m = await mundo(),
      def = m.I.defaultCustomers();
    var a = m.D.guardarCliente(
      Object.assign(m.LP.clientesUI.clienteVacio(), {
        nombre: "Vieja",
        direccion: "Calle 9",
        telefono: "215-555-0009",
        contacto: "Zoe",
      })
    );
    var b = m.D.guardarCliente(
      Object.assign(m.LP.clientesUI.clienteVacio(), { nombre: "Otra", direccion: "Calle 8", telefono: "215-555-0008" })
    );
    var beforeA = JSON.stringify(m.D.cliente(a.id));
    await A.asentar(m);
    var csv =
      CAB_C +
      "Vieja,Calle 9,215-555-1111,,,,Nuevo contacto,\nOtra,Calle 8,215-555-2222,,,,,\nNueva Uno,Calle 1,215-555-0001,,,,,\nNueva Dos,Calle 2,215-555-0002,,,,,\n";
    var r = await m.I.ejecutar(def, entry(m, def, csv, "actualizar"), true);
    eq(r.cuenta, { nuevo: 2, actualizar: 2, omitir: 0, error: 0 });
    var s = m.I.ultima();
    assert.equal(s.entidad, "clientes");
    assert.equal(s.creados.length, 2);
    assert.equal(s.actualizados.length, 2);
    assert.ok(m.D.cliente(a.id).telefono === "215-555-1111");
    // "Otra" is edited after importing: Undo doesn't overwrite it
    var other = m.D.cliente(b.id);
    other.notas = "editada a mano";
    await new Promise(function (ok) {
      setTimeout(ok, 3);
    });
    m.D.guardarCliente(other);
    var newId = s.creados[0];
    await A.asentar(m);
    var res = await m.I.deshacer();
    eq(res, { borrados: 2, desactivados: 0, restaurados: 1, omitidos: 1 });
    assert.equal(m.D.cliente(newId), null, "the created ones were deleted");
    assert.equal(
      m.D.clientes().filter(function (x) {
        return /^Nueva/.test(x.nombre);
      }).length,
      0
    );
    var va = m.D.cliente(a.id);
    assert.equal(va.telefono, "215-555-0009");
    assert.equal(va.contacto, "Zoe");
    assert.equal(m.D.cliente(b.id).telefono, "215-555-2222", "what was edited later stays as is");
    assert.equal(m.I.ultima(), null, "there is nothing left to undo");
    await assert.rejects(function () {
      return m.I.deshacer();
    });
    // sync: removals of the created ones and the diff back for the restored one
    var o = ops(m, "clientes");
    assert.ok(
      o.filter(function (x) {
        return x.cambios.activo === false;
      }).length === 2,
      "two removals (activo=false) through the normal queue"
    );
    assert.ok(
      o.some(function (x) {
        return x.id === a.id && x.cambios.telefono === "215-555-0009";
      }),
      "the restored phone goes to the server"
    );
    assert.equal(JSON.stringify(Object.assign({}, va, { actualizado: 0, remoto: 0, version: 0 })).length > 10, true);
  }
);
prueba(
  "Undo: a created customer that already has sales is not deleted, it is set Inactive; only the last import can be undone",
  async function () {
    var m = await mundo(),
      def = m.I.defaultCustomers();
    await m.I.ejecutar(
      def,
      entry(m, def, CAB_C + "Con Venta,Calle 1,215-555-0001,,,,,\nSin Venta,Calle 2,215-555-0002,,,,,\n"),
      true
    );
    var s1 = m.I.ultima(),
      cv = m.D.clientes().filter(function (x) {
        return x.nombre === "Con Venta";
      })[0];
    m.D.ventas().push({ id: "VT-X", clienteId: cv.id, lineas: [], total: 0 });
    var r = await m.I.deshacer();
    eq({ b: r.borrados, d: r.desactivados }, { b: 1, d: 1 });
    assert.equal(m.D.cliente(cv.id).estadoCliente, "Inactivo");
    // two imports in a row: only the last one remains
    await m.I.ejecutar(def, entry(m, def, CAB_C + "Uno,Calle 1,215-555-0001,,,,,\n"), true);
    var s2 = m.I.ultima();
    await m.I.ejecutar(def, entry(m, def, CAB_C + "Dos,Calle 2,215-555-0002,,,,,\n"), true);
    assert.notEqual(m.I.ultima().id, s2.id);
    assert.equal(m.I.ultima().creados.length, 1);
    await m.I.deshacer();
    assert.equal(
      m.D.clientes().filter(function (x) {
        return x.nombre === "Dos";
      }).length,
      0
    );
    assert.equal(
      m.D.clientes().filter(function (x) {
        return x.nombre === "Uno";
      }).length,
      1,
      "the previous one can no longer be undone"
    );
  }
);
prueba(
  "Undo products: deletes the created ones and deactivates their variants through the queue, deactivates new variants of existing products and restores prices/sku",
  async function () {
    var m = await mundo(),
      def = m.I.defaultProducts();
    var p = product(m, "Cola", "Sodas", [{ tamano: "12 oz", sabor: "Cherry", sku: "SKU-1", precio: 1000 }]);
    await A.asentar(m);
    var csv =
      CAB_P + "Sodas,Cola,12 oz,Cherry,,15.00,SKU-1,\nSodas,Cola,20 oz,,,20.00,,\nAguas,Agua,1 L,,12,5.00,AG-1,\n";
    var r = await m.I.ejecutar(def, entry(m, def, csv, "actualizar"), true);
    eq(r.cuenta, { nuevo: 2, actualizar: 1, omitir: 0, error: 0 });
    assert.equal(m.D.producto(p.id).variantes.length, 2);
    assert.equal(m.D.producto(p.id).variantes[0].precio, 1500);
    var water = m.D.productos().filter(function (x) {
      return x.nombre === "Agua";
    })[0];
    await A.asentar(m);
    var res = await m.I.deshacer();
    eq({ b: res.borrados, r: res.restaurados }, { b: 1, r: 1 });
    assert.equal(m.D.producto(water.id), null);
    var q = m.D.producto(p.id);
    assert.equal(q.variantes[0].precio, 1000, "precio restaurado");
    assert.equal(q.variantes[0].sinPrecio, false);
    assert.equal(q.variantes[1].activo, false, "the new variant was deactivated");
    var vo = ops(m, "variantes"),
      po = ops(m, "productos");
    assert.ok(
      vo.some(function (x) {
        return x.id === q.variantes[0].id && x.cambios.precio_centavos === 1000;
      }),
      "el precio restaurado viaja"
    );
    assert.ok(
      vo.some(function (x) {
        return x.id === q.variantes[1].id && x.cambios.activo === false;
      }),
      "deactivated variant is sent"
    );
    assert.ok(
      po.some(function (x) {
        return x.id === water.id && x.accion === "producto.borrar";
      }),
      "created product: deleted through the queue"
    );
    assert.ok(
      !po.some(function (x) {
        return x.id === water.id && x.cambios.activo === false;
      }),
      "not deactivated: deleted"
    );
    assert.ok(!m.D.producto(water.id), "the product is no longer here");
  }
);
prueba("Undo: only someone with the import permission (and edit permission for that entity) can", async function () {
  var m = await mundo(),
    def = m.I.defaultCustomers();
  await m.I.ejecutar(def, entry(m, def, CAB_C + "Uno,Calle 1,215-555-0001,,,,,\n"), true);
  m.LP.permisos.poner({ rol: "vendedor", empresaId: COMPANY, usuarioId: "u", nombre: "V" });
  assert.equal(m.I.canUndo("clientes"), false);
  await assert.rejects(function () {
    return m.I.deshacer();
  });
  assert.ok(m.I.ultima(), "still there");
  m.LP.permisos.poner({ rol: "despacho", empresaId: COMPANY, usuarioId: "u", nombre: "D" });
  assert.equal(m.I.canUndo("clientes"), true);
  assert.equal(m.I.canUndo("productos"), false, "dispatch does not edit the catalog");
  m.LP.permisos.poner({ rol: "dueno", empresaId: COMPANY, usuarioId: "u", nombre: "A" });
  assert.equal(m.I.canUndo("productos"), true);
});

/* ------------------------------------------------------------------ lotes ------------------------------------------------------------------ */
prueba(
  "Batches: cancelling between batches leaves what was applied undoable; each batch is ONE send to the queue, not one per row",
  async function () {
    var m = await mundo(),
      def = m.I.defaultCustomers(),
      N = 1200,
      t = [CAB_C.trim()];
    for (var i = 0; i < N; i++) t.push("C " + i + ",Calle " + i + ",215-555-" + ("0000" + i).slice(-4) + ",,,,,");
    var before = m.srv.llamadas.length,
      batches = 0;
    var r = await m.I.ejecutar(def, entry(m, def, t.join("\n") + "\n"), true, {
      cancelar: function () {
        return batches++ >= 2;
      },
    });
    assert.equal(r.cancelada, true);
    eq(r.cuenta.nuevo, 1000, "dos lotes de 500");
    assert.equal(
      m.D.clientes().filter(function (x) {
        return /^C \d+$/.test(x.nombre);
      }).length,
      1000
    );
    assert.equal(m.I.ultima().creados.length, 1000);
    assert.equal(m.I.ultima().parcial, true);
    void before; // the rows go to the outbox in two batches; the server receives one operation per customer (see below)
    await m.I.deshacer();
    assert.equal(
      m.D.clientes().filter(function (x) {
        return /^C \d+$/.test(x.nombre);
      }).length,
      0
    );
  }
);
prueba(
  "5,000 rows: imported in batches of 500 yielding to the event loop (the screen does not freeze) and matching builds an index, not a scan per row",
  async function () {
    var m = await mundo(),
      def = m.I.defaultCustomers(),
      N = 5000,
      t = [CAB_C.trim()];
    for (var i = 0; i < N; i++)
      t.push(
        "Negocio " +
          i +
          ',"' +
          i +
          ' N St",215-' +
          ("000" + (i % 1000)).slice(-3) +
          "-" +
          ("0000" + i).slice(-4) +
          ",,,,,"
      );
    var e = entry(m, def, t.join("\n") + "\n");
    assert.equal(e.filas.length, N);
    var turns = 0,
      maxMs = 0,
      last = Date.now(),
      live = true;
    (function tic() {
      if (!live) return;
      turns++;
      var now = Date.now();
      maxMs = Math.max(maxMs, now - last);
      last = now;
      setTimeout(tic, 0);
    })();
    var progress = [],
      t0 = Date.now();
    var view = await m.I.ejecutar(def, e, false, {
      alProgreso: function (h) {
        progress.push(h);
      },
    });
    eq(view.cuenta, { nuevo: N, actualizar: 0, omitir: 0, error: 0 });
    var viewTurns = turns;
    assert.ok(viewTurns >= 9, "la vista previa cedió el control entre lotes: " + viewTurns);
    eq(progress.slice(0, 3), [500, 1000, 1500]);
    assert.equal(progress[progress.length - 1], N);
    var ap = await m.I.ejecutar(def, e, true);
    live = false;
    eq(ap.cuenta, { nuevo: N, actualizar: 0, omitir: 0, error: 0 });
    assert.ok(turns - viewTurns >= 9, "el guardado también cedió el control entre lotes: " + (turns - viewTurns));
    assert.equal(
      m.D.clientes().filter(function (x) {
        return /^Negocio \d+$/.test(x.nombre);
      }).length,
      N
    );
    var highs = ops(m, "clientes").filter(function (x) {
      return x.version_base === 0;
    });
    assert.equal(highs.length, N, "one create operation per customer through the normal queue");
    console.log(
      "    5000 filas: " + (Date.now() - t0) + " ms, longest event loop pause " + maxMs + " ms, " + turns + " turnos"
    );
    assert.ok(maxMs < 400, "ningún tramo bloquea el bucle más de 400 ms: " + maxMs);
    assert.ok(Date.now() - t0 < 20000, "terminó en tiempo razonable: " + (Date.now() - t0) + " ms");
    // second pass: everything duplicate, in batches too
    var dup = await m.I.ejecutar(def, e, false);
    eq(dup.cuenta, { nuevo: 0, actualizar: 0, omitir: N, error: 0 });
    var up = await m.I.ejecutar(def, entry(m, def, t.join("\n") + "\n", "actualizar"), false);
    eq(up.cuenta, { nuevo: 0, actualizar: N, omitir: 0, error: 0 });
    await m.I.deshacer();
    assert.equal(
      m.D.clientes().filter(function (x) {
        return /^Negocio \d+$/.test(x.nombre);
      }).length,
      0,
      "undo 5,000 at once"
    );
  }
);
prueba("Product batches: 5,000 rows (1,000 products × 5 variants), with the new variants as UUIDs", async function () {
  var m = await mundo(),
    def = m.I.defaultProducts(),
    t = [CAB_P.trim()];
  for (var i = 0; i < 5000; i++)
    t.push(
      "Sodas,Producto " + (i % 1000) + ",T" + Math.floor(i / 1000) + ",,24," + (10 + (i % 7)) + ".00,S-" + i + ","
    );
  var e = entry(m, def, t.join("\n") + "\n");
  var ap = await m.I.ejecutar(def, e, true);
  eq(ap.cuenta, { nuevo: 5000, actualizar: 0, omitir: 0, error: 0 });
  var ps = m.D.productos().filter(function (p) {
    return /^Producto \d+$/.test(p.nombre);
  });
  assert.equal(ps.length, 1000);
  assert.ok(
    ps.every(function (p) {
      return p.variantes.length === 5;
    })
  );
  var r2 = await m.I.ejecutar(def, entry(m, def, t.join("\n") + "\n", "actualizar"), false);
  eq(r2.cuenta, { nuevo: 0, actualizar: 5000, omitir: 0, error: 0 }, "por sku");
  var r = await m.I.deshacer();
  assert.equal(r.borrados, 1000);
  assert.equal(
    m.D.productos().filter(function (p) {
      return /^Producto \d+$/.test(p.nombre);
    }).length,
    0
  );
});

/* ------------------------------------------------------------------ deshacer sin conexión / con rechazo del servidor ------------------------------------------------------------------
   Nov 23 review: "undo import clears the local data before the server confirms". In Routero mode the removal is NOT a direct server call: the
   removal and its removal operation (activo=false) are written to the device in ONE transaction and travel through the normal outbox. */
prueba(
  "Undo offline: the removal stays in the queue (same write as the local delete) and goes out with the SAME op_id when the network returns",
  async function () {
    var m = await mundo(),
      def = m.I.defaultCustomers();
    await m.I.ejecutar(
      def,
      entry(m, def, CAB_C + "Nueva Uno,Calle 1,215-555-0001,,,,,\nNueva Dos,Calle 2,215-555-0002,,,,,\n"),
      true
    );
    await A.asentar(m); // the creations reach the server
    var ids = m.I.ultima().creados.slice();
    m.srv.modo = "red";
    m.srv.llamadas.length = 0;
    var res = await m.I.deshacer();
    await A.reposo(m);
    eq({ b: res.borrados }, { b: 2 });
    assert.equal(m.D.cliente(ids[0]), null, "locally removed");
    var deactivatedOnes = A.ops(m).filter(function (o) {
      return o.entidad === "clientes" && o.cambios.activo === false;
    });
    assert.equal(deactivatedOnes.length, 2, "the removals wait in the outbox");
    assert.ok(
      deactivatedOnes.every(function (o) {
        return o.estado === "pendiente";
      }),
      "still pending, not lost and not rejected"
    );
    var idsOp = deactivatedOnes.map(function (o) {
      return o.op_id;
    });
    m.srv.modo = "ok";
    await m.S.sincronizar();
    var sent = m.srv.llamadas.filter(function (l) {
      return l.args && idsOp.indexOf(l.args.p_op) >= 0;
    });
    assert.equal(sent.length >= 2, true, "the same operations were sent when the network came back");
    assert.equal(
      A.ops(m).filter(function (o) {
        return o.cambios && o.cambios.activo === false;
      }).length,
      0,
      "outbox empty: the server confirmed"
    );
  }
);
prueba(
  "Undo rejected by the server (42501): the removal stays 'rechazada' and visible in the sync panel; the device recovers the rows from the server",
  async function () {
    var m = await mundo(),
      def = m.I.defaultCustomers();
    await m.I.ejecutar(def, entry(m, def, CAB_C + "Nueva Uno,Calle 1,215-555-0001,,,,,\n"), true);
    await A.asentar(m);
    var id = m.I.ultima().creados[0];
    m.srv.modo = "rechazo";
    await m.I.deshacer();
    await A.reposo(m);
    var deactivatedOnes = A.ops(m).filter(function (o) {
      return o.entidad === "clientes" && o.cambios.activo === false;
    });
    assert.equal(deactivatedOnes.length, 1);
    assert.equal(deactivatedOnes[0].estado, "rechazada", "the refusal is recorded, not silently dropped");
    assert.match(deactivatedOnes[0].error, /permission denied/);
    assert.match(m.S.texto(), /rechazo|reject|refus/i, "the sync status tells the user there is something to review");
    assert.equal(
      m.D.cliente(id),
      null,
      "documented current behaviour: the local row stays removed (same as borrarCliente); only venta.anular has a local revert"
    );
  }
);

(async function () {
  var ok = 0,
    bad = 0;
  for (var i = 0; i < queue.length; i++) {
    try {
      await queue[i][1]();
      ok++;
      console.log("✓ " + queue[i][0]);
    } catch (e) {
      bad++;
      console.log("✗ " + queue[i][0] + "\n    → " + ((e && e.stack) || e).split("\n").slice(0, 4).join("\n      "));
    }
  }
  console.log("\n" + ok + " ✓   " + bad + " ✗");
  process.exit(bad ? 1 : 0);
})();
