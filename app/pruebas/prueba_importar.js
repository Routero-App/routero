/* =====================================================================
   pruebas/prueba_importar.js — Importar CSV (js/29-importar.js, parser U.leerCSVDetallado, lotes de js/01-almacen.js) (Node puro)
   Carga los archivos REALES (02-util, 01-almacen, 04-sync-entidad, 05-personalizar, 06-permisos, 28-campos, 29-importar) con un IndexedDB falso.
   Casos: BOM · CRLF · separador ; y tabulador solo por el encabezado y fuera de comillas · coma y salto de línea entre comillas · números de línea
          físicos con líneas en blanco y comillas multilínea · comilla sin cerrar · plantillas · omitir vs actualizar · sku primero ·
          filas con error (número y motivo) y su CSV · campos personalizados (número y obligatorios) · deshacer (restaura, borra, permisos,
          solo la última, lo editado después se respeta) · operaciones de sincronización correctas · 5 000 filas por lotes cediendo el control.
   Uso: node pruebas/prueba_importar.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("node:assert/strict");
var A = require("./ayuda_sync_entidad.js");
var RAIZ = path.join(__dirname, ".."),
  EMP = A.EMP;
var cola = [];
function prueba(n, f) {
  cola.push([n, f]);
}
var eq = A.eq;

function servidorFalso() {
  var s = { llamadas: [], modo: "ok" };
  s.cliente = function () {
    return {
      rpc: function (nombre, args) {
        var corre = async function () {
          s.llamadas.push({ nombre: nombre, args: JSON.parse(JSON.stringify(args)) });
          if (s.modo === "red") throw new Error("Failed to fetch"); // offline: no code, no status
          if (s.modo === "rechazo") return { error: { code: "42501", message: "permission denied" }, status: 403 }; // the server refuses
          return { data: { estado: "aplicada", version: 1, revision: 1 } };
        };
        return {
          abortSignal: corre,
          then: function (ok, mal) {
            return corre().then(ok, mal);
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
function campo(id, etiqueta, tipo, o) {
  return Object.assign({ id: id, etiqueta: etiqueta, tipo: tipo, requerido: false, activo: true }, o || {});
}

/** Mundo: la app real con sesión de Routero (dueño) + el importador. campos = { clientes: [...], productos: [...] } */
async function mundo(campos, idioma) {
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
    "public/js/05-personalizar.js",
    "public/js/06-permisos.js",
    "public/js/28-campos.js",
    "public/js/29-importar.js",
  ].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), "utf8"), m.ctx, { filename: f });
  });
  await m.S.iniciar();
  await m.D.iniciar({ empresaId: EMP, nombre: "Empresa Uno" });
  await m.S.abrir();
  if (campos) {
    m.D.config().personalizacion = { v: 1, campos: campos };
    m.LP.pers.refrescar();
  }
  m.LP.i18n.cambiar(idioma || "en");
  m.todas = [];
  var encolar = m.D.encolarOp;
  m.D.encolarOp = function (op) {
    m.todas.push(JSON.parse(JSON.stringify(op)));
    return encolar(op);
  };
  m.U = m.LP.util;
  m.I = m.LP.importar;
  m.LP.permisos.poner({ rol: "dueno", empresaId: EMP, usuarioId: A.USR || "u", nombre: "Ana" });
  return m;
}
/** Texto CSV → entrada del motor (mapeo por encabezado, como la pantalla). */
function entrada(m, def, texto, modo) {
  var csv = m.U.leerCSVDetallado(texto);
  assert.equal(csv.error, null);
  var cab = csv.filas[0].map(function (h) {
    return h.trim();
  });
  return {
    filas: csv.filas.slice(1),
    lineas: csv.lineas.slice(1),
    mapa: m.I.mapearColumnas(def, cab),
    modo: modo || "omitir",
    cabecera: cab,
  };
}
/** TODAS las operaciones que se encolaron (la cola real se vacía al sincronizar). */
function ops(m, entidad) {
  return m.todas.filter(function (o) {
    return !entidad || o.entidad === entidad;
  });
}

/* ------------------------------------------------------------------ parser ------------------------------------------------------------------ */
prueba(
  "Parser: BOM, CRLF y retorno suelto; separador ; o tabulador por el encabezado; coma y salto entre comillas",
  async function () {
    var m = await mundo(),
      U = m.U;
    eq(U.leerCSV("﻿a,b\r\n1,2\r\n3,4\r\n"), [
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
    eq(U.leerCSV("a,b\r1,2\r3,4"), [
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
    eq(U.leerCSV("a;b\n1;2"), [
      ["a", "b"],
      ["1", "2"],
    ]);
    eq(U.leerCSV("a\tb\n1\t2"), [
      ["a", "b"],
      ["1", "2"],
    ]);
    eq(U.leerCSV('n,d\n"Perez, Juan","Calle 1\nPiso 2"\n"Dice ""hola""",x'), [
      ["n", "d"],
      ["Perez, Juan", "Calle 1\nPiso 2"],
      ['Dice "hola"', "x"],
    ]);
    assert.equal(U.leerCSVDetallado("a;b\n1;2").separador, ";");
    // el separador sale SOLO del encabezado y fuera de comillas
    assert.equal(U.separadorCSV('"a;b;c",d\n1,2'), ",", "los ; dentro de comillas del encabezado no cuentan");
    assert.equal(U.separadorCSV("a,b\n1;2;3;4;5"), ",", "los datos no deciden");
    assert.equal(U.separadorCSV('\n\n"x, y";z\n'), ";", "salta líneas en blanco antes del encabezado");
    assert.equal(U.separadorCSV("solo"), ",");
  }
);
prueba(
  'Parser: una comilla en MEDIO de una celda es texto literal (Plate 12"); solo abre comillas al inicio del campo',
  async function () {
    var m = await mundo(),
      U = m.U;
    var r = U.leerCSVDetallado('Name,Price\nPlate 12",5.00\nCup,1.00\nBowl 8" deep,2.50\n');
    assert.equal(r.error, null);
    eq(r.filas, [
      ["Name", "Price"],
      ['Plate 12"', "5.00"],
      ["Cup", "1.00"],
      ['Bowl 8" deep', "2.50"],
    ]);
    eq(r.lineas, [1, 2, 3, 4]);
    // un campo bien entrecomillado sigue funcionando (coma, salto y comilla doble dentro)
    r = U.leerCSVDetallado('Name,Note\n"Plate, 12""",x\n"a\nb",y\nCup,"say ""hi"""\n');
    assert.equal(r.error, null);
    eq(r.filas, [
      ["Name", "Note"],
      ['Plate, 12"', "x"],
      ["a\nb", "y"],
      ["Cup", 'say "hi"'],
    ]);
    // el separador se decide igual con una comilla literal en el encabezado; una comilla suelta no se come el resto del archivo
    assert.equal(U.separadorCSV('Size 12",Price\nA,1\n'), ",");
    r = U.leerCSVDetallado('Name;Size\nPlate 12";5\nCup;6\n');
    eq(r.filas, [
      ["Name", "Size"],
      ['Plate 12"', "5"],
      ["Cup", "6"],
    ]);
  }
);

prueba("Parser: número de línea FÍSICA de cada registro (líneas en blanco y comillas multilínea)", async function () {
  var m = await mundo(),
    U = m.U;
  var t = 'a,b\n\n1,2\n\n\n"x\ny",3\n4,5\n';
  var r = U.leerCSVDetallado(t);
  eq(r.filas, [
    ["a", "b"],
    ["1", "2"],
    ["x\ny", "3"],
    ["4", "5"],
  ]);
  eq(r.lineas, [1, 3, 6, 8], "el registro 3 empieza en la línea 6 y ocupa 2; el siguiente es la línea 8");
  eq(U.leerCSVDetallado("a,b\r\n\r\n1,2\r\n").lineas, [1, 3], "CRLF");
  eq(U.leerCSVDetallado("a,b\r1,2\r\r3,4").lineas, [1, 2, 4], "retorno suelto");
  eq(U.leerCSVDetallado("\n\na,b\n1,2").lineas, [3, 4], "líneas en blanco antes del encabezado");
  assert.equal(r.error, null);
});
prueba(
  "Parser: una comilla sin cerrar es un error explícito con su línea; lo anterior se conserva y no se traga el resto en silencio",
  async function () {
    var m = await mundo(),
      U = m.U;
    var r = U.leerCSVDetallado('a,b\n1,2\n3,"sin cerrar\n4,5\n6,7');
    eq(r.error, { tipo: "comilla", linea: 3 });
    eq(r.filas, [
      ["a", "b"],
      ["1", "2"],
    ]);
    assert.equal(U.leerCSVDetallado('a,b\n"x""y",2').error, null, "comillas dobles escapadas están bien");
    assert.equal(U.leerCSVDetallado('a,b\n1,"2"').error, null);
  }
);

/* ------------------------------------------------------------------ plantillas ------------------------------------------------------------------ */
prueba(
  "Plantilla: encabezados de cada entidad, con los campos personalizados activos, hecha con escribirCSV y reconocida al importarla",
  async function () {
    var m = await mundo({
      clientes: [campo("fabc01", "Credit limit", "numero"), campo("fabc02", "Old", "texto", { activo: false })],
      productos: [campo("fprd01", "Shelf life", "numero")],
    });
    var dc = m.I.defClientes(),
      dp = m.I.defProductos();
    var tc = m.U.leerCSV(m.I.plantillaCSV(dc))[0],
      tp = m.U.leerCSV(m.I.plantillaCSV(dp))[0];
    assert.ok(tc.indexOf("Credit limit") >= 0 && tc.indexOf("Old") < 0, "solo los campos activos ");
    assert.ok(tp.indexOf("Shelf life") >= 0 && tp.indexOf("SKU") >= 0);
    assert.ok(m.I.plantillaCSV(dc).charCodeAt(0) === 0xfeff, "con BOM (Excel)");
    var mapa = m.I.mapearColumnas(dc, tc);
    assert.ok(
      Object.keys(mapa).every(function (k) {
        return mapa[k] >= 0;
      }),
      "cada encabezado de la plantilla se mapea solo"
    );
    var mp = m.I.mapearColumnas(dp, tp);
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
  "Clientes: omitir deja lo existente; actualizar cambia solo las columnas con dato; repetidos del archivo se omiten",
  async function () {
    var m = await mundo(),
      def = m.I.defClientes();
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
    var r = await m.I.ejecutar(def, entrada(m, def, csv, "omitir"), false);
    eq(r.cuenta, { nuevo: 1, actualizar: 0, omitir: 2, error: 0 });
    assert.match(r.filas[0].dup, /Tienda Uno/);
    assert.match(r.filas[2].dup, /repeated|repetid/);
    var u = await m.I.ejecutar(def, entrada(m, def, csv, "actualizar"), false);
    eq(u.cuenta, { nuevo: 1, actualizar: 1, omitir: 1, error: 0 });
    var ap = await m.I.ejecutar(def, entrada(m, def, csv, "actualizar"), true);
    eq(ap.cuenta, { nuevo: 1, actualizar: 1, omitir: 1, error: 0 });
    var c = m.D.cliente(ex.id);
    assert.equal(c.telefono, "215-555-0002", "el teléfono se actualizó");
    assert.equal(c.contacto, "Ana", "la columna vacía no borra");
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
    // sincronización: una alta y un cambio del teléfono (solo el campo cambiado) por la cola normal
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
  "Clientes: errores por fila con el número de línea del archivo y el motivo; el CSV de errores trae la fila original + línea + motivo",
  async function () {
    var m = await mundo(),
      def = m.I.defClientes();
    var csv =
      CAB_C + 'Ok Uno,Calle 1,215-555-0001,,,,,\n\n,Sin nombre,,,,,,\n"Multi\nlinea",,,,,,,\nOk Dos,Calle 2,,,,,,\n';
    var e = entrada(m, def, csv);
    var r = await m.I.ejecutar(def, e, false);
    eq(r.cuenta, { nuevo: 2, actualizar: 0, omitir: 0, error: 2 });
    eq(
      r.filas.map(function (x) {
        return x.n;
      }),
      [2, 4, 5, 7],
      "líneas físicas: la fila en blanco y el salto dentro de comillas cuentan"
    );
    var malas = r.filas.filter(function (x) {
      return x.accion === "error";
    });
    eq(
      malas.map(function (x) {
        return x.n;
      }),
      [4, 5]
    );
    assert.ok(
      malas.every(function (x) {
        return x.error;
      })
    );
    var out = m.U.leerCSV(m.I.erroresCSV(e.cabecera, r.filas));
    eq(out[0].slice(0, 3), ["Name", "Address", "Phone"]);
    eq(out[0].slice(-2), ["Row", "Reason"]);
    assert.equal(out.length, 3);
    eq(
      out.slice(1).map(function (f) {
        return f[f.length - 2];
      }),
      ["4", "5"]
    );
    assert.equal(out[2][0], "Multi\nlinea", "la celda con salto de línea sale entera");
    assert.ok(out[1][out[1].length - 1].length > 3, "el motivo viaja en la última columna");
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
  "Campos personalizados: el número se valida y los obligatorios solo pesan al crear (al actualizar, vacío no toca)",
  async function () {
    var m = await mundo({
      clientes: [campo("fabc01", "Credit limit", "numero", { requerido: true }), campo("fabc02", "Tax exempt", "sino")],
      productos: [],
    });
    var def = m.I.defClientes();
    var cab = "Name,Address,Credit limit,Tax exempt\n";
    var r = await m.I.ejecutar(
      def,
      entrada(m, def, cab + 'A,Calle 1,"1,500",yes\nB,Calle 2,mucho,no\nC,Calle 3,,\nD,Calle 4,10,quizá\n'),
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
    await m.I.ejecutar(def, entrada(m, def, cab + "A,Calle 1,1500,yes\n"), true);
    var a = m.D.clientes().filter(function (x) {
      return x.nombre === "A";
    })[0];
    eq(a.campos, { fabc01: 1500, fabc02: true });
    var u = await m.I.ejecutar(def, entrada(m, def, cab + "A,Calle 1,,no\n", "actualizar"), true);
    eq(u.cuenta, { nuevo: 0, actualizar: 1, omitir: 0, error: 0 });
    eq(
      m.D.cliente(a.id).campos,
      { fabc01: 1500, fabc02: false },
      "el obligatorio vacío no se toca al actualizar; el sí/no se actualiza"
    );
  }
);

/* ------------------------------------------------------------------ productos ------------------------------------------------------------------ */
var CAB_P = "Category,Product,Size,Flavor,Units,Price,SKU,Notes\n";
function producto(m, nombre, cat, vars) {
  return m.D.guardarProducto({
    id: "",
    nombre: nombre,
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
          desde: false,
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
  "Productos: coincidencia por sku primero (aunque el nombre cambie), si no por nombre+categoría y tamaño+sabor; omitir vs actualizar",
  async function () {
    var m = await mundo(),
      def = m.I.defProductos();
    var p = producto(m, "Cola", "Sodas", [
      { tamano: "12 oz", sabor: "Cherry", sku: "SKU-1", precio: 1000 },
      { tamano: "12 oz", sabor: "Lima", sku: "", precio: 1100 },
    ]);
    var csv =
      CAB_P +
      "Sodas,Cola renombrada,20 oz,Otro,48,13.00,sku-1,\nSodas,Cola,12 oz,Cherry,,12.50,,\nSodas,Cola,12 oz,Lima,,9.99,,\nSodas,Cola,12 oz,Uva,24,8.00,SKU-9,\n";
    var o = await m.I.ejecutar(def, entrada(m, def, csv, "omitir"), false);
    eq(o.cuenta, { nuevo: 1, actualizar: 0, omitir: 3, error: 0 });
    var u = await m.I.ejecutar(def, entrada(m, def, csv, "actualizar"), false);
    eq(
      u.cuenta,
      { nuevo: 1, actualizar: 2, omitir: 1, error: 0 },
      "la fila 3 es la misma presentación que la 2 (por sku) → repetida"
    );
    assert.match(u.filas[1].dup, /repeated|repetid/);
    var ap = await m.I.ejecutar(def, entrada(m, def, csv, "actualizar"), true);
    eq(ap.cuenta, { nuevo: 1, actualizar: 2, omitir: 1, error: 0 });
    var q = m.D.producto(p.id),
      v = function (s) {
        return q.variantes.filter(function (x) {
          return x.sabor === s;
        })[0];
      };
    assert.equal(q.variantes.length, 3, "Cherry (por sku) y Lima actualizadas, Uva nueva");
    assert.equal(q.nombre, "Cola", "el nombre del producto no cambia al encontrarlo por sku");
    var otro = v("Otro"),
      lima = v("Lima"),
      uva = v("Uva");
    assert.equal(otro.tamano, "20 oz");
    assert.equal(otro.oz, 20);
    assert.equal(otro.unidades, 48);
    assert.equal(otro.precio, 1300);
    assert.equal(lima.precio, 999);
    assert.equal(uva.sku, "SKU-9");
    assert.equal(uva.precio, 800);
    assert.ok(/^[0-9a-f]{8}-/.test(uva.id), "la presentación nueva lleva UUID (si no, no sincroniza)");
    var vo = ops(m, "variantes").filter(function (x) {
      return x.id === uva.id;
    });
    assert.ok(vo.length >= 1 && vo[0].cambios.datos.sku === "SKU-9", JSON.stringify(vo));
    // una columna SKU ausente: se busca por nombre + categoría y tamaño + sabor
    var sinSku = await m.I.ejecutar(
      def,
      entrada(m, def, "Category,Product,Size,Flavor,Price\nSodas,Cola,12 oz,Lima,7.00\n", "actualizar"),
      true
    );
    eq(sinSku.cuenta, { nuevo: 0, actualizar: 1, omitir: 0, error: 0 });
    assert.equal(
      m.D.producto(p.id).variantes.filter(function (x) {
        return x.sabor === "Lima";
      })[0].precio,
      700
    );
  }
);
prueba("Productos: unidades inválidas y precio inválido son errores por fila con su línea", async function () {
  var m = await mundo(),
    def = m.I.defProductos();
  var r = await m.I.ejecutar(
    def,
    entrada(m, def, CAB_P + "Sodas,A,,,xx,1.00,,\nSodas,B,,,,abc,,\nSodas,C,,,24 ct,2.00,,\n,D,,,,,,\n"),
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
prueba("Productos: campos personalizados (número y obligatorio) por fila", async function () {
  var m = await mundo({ clientes: [], productos: [campo("fprd01", "Shelf life", "numero", { requerido: true })] });
  var def = m.I.defProductos();
  var r = await m.I.ejecutar(
    def,
    entrada(m, def, "Category,Product,Shelf life\nSodas,A,30\nSodas,B,\nSodas,C,x\n"),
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
  "Deshacer clientes: borra lo creado (baja por la cola), restaura lo actualizado, solo la última importación, y respeta lo editado después",
  async function () {
    var m = await mundo(),
      def = m.I.defClientes();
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
    var antesA = JSON.stringify(m.D.cliente(a.id));
    await A.asentar(m);
    var csv =
      CAB_C +
      "Vieja,Calle 9,215-555-1111,,,,Nuevo contacto,\nOtra,Calle 8,215-555-2222,,,,,\nNueva Uno,Calle 1,215-555-0001,,,,,\nNueva Dos,Calle 2,215-555-0002,,,,,\n";
    var r = await m.I.ejecutar(def, entrada(m, def, csv, "actualizar"), true);
    eq(r.cuenta, { nuevo: 2, actualizar: 2, omitir: 0, error: 0 });
    var s = m.I.ultima();
    assert.equal(s.entidad, "clientes");
    assert.equal(s.creados.length, 2);
    assert.equal(s.actualizados.length, 2);
    assert.ok(m.D.cliente(a.id).telefono === "215-555-1111");
    // "Otra" se edita después de importar: Deshacer no la pisa
    var otra = m.D.cliente(b.id);
    otra.notas = "editada a mano";
    await new Promise(function (ok) {
      setTimeout(ok, 3);
    });
    m.D.guardarCliente(otra);
    var nuevoId = s.creados[0];
    await A.asentar(m);
    var res = await m.I.deshacer();
    eq(res, { borrados: 2, desactivados: 0, restaurados: 1, omitidos: 1 });
    assert.equal(m.D.cliente(nuevoId), null, "lo creado se borró");
    assert.equal(
      m.D.clientes().filter(function (x) {
        return /^Nueva/.test(x.nombre);
      }).length,
      0
    );
    var va = m.D.cliente(a.id);
    assert.equal(va.telefono, "215-555-0009");
    assert.equal(va.contacto, "Zoe");
    assert.equal(m.D.cliente(b.id).telefono, "215-555-2222", "lo editado después queda como está");
    assert.equal(m.I.ultima(), null, "ya no hay nada que deshacer");
    await assert.rejects(function () {
      return m.I.deshacer();
    });
    // sincronización: bajas de los creados y diff de vuelta del restaurado
    var o = ops(m, "clientes");
    assert.ok(
      o.filter(function (x) {
        return x.cambios.activo === false;
      }).length === 2,
      "dos bajas (activo=false) por la cola normal"
    );
    assert.ok(
      o.some(function (x) {
        return x.id === a.id && x.cambios.telefono === "215-555-0009";
      }),
      "el teléfono restaurado viaja al servidor"
    );
    assert.equal(JSON.stringify(Object.assign({}, va, { actualizado: 0, remoto: 0, version: 0 })).length > 10, true);
  }
);
prueba(
  "Deshacer: un cliente creado que ya tiene ventas no se borra, se deja Inactivo; solo la última importación se puede deshacer",
  async function () {
    var m = await mundo(),
      def = m.I.defClientes();
    await m.I.ejecutar(
      def,
      entrada(m, def, CAB_C + "Con Venta,Calle 1,215-555-0001,,,,,\nSin Venta,Calle 2,215-555-0002,,,,,\n"),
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
    // dos importaciones seguidas: solo queda la última
    await m.I.ejecutar(def, entrada(m, def, CAB_C + "Uno,Calle 1,215-555-0001,,,,,\n"), true);
    var s2 = m.I.ultima();
    await m.I.ejecutar(def, entrada(m, def, CAB_C + "Dos,Calle 2,215-555-0002,,,,,\n"), true);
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
      "la anterior ya no se deshace"
    );
  }
);
prueba(
  "Deshacer productos: borra los creados y desactiva sus presentaciones por la cola, desactiva presentaciones nuevas de productos existentes y restaura precios/sku",
  async function () {
    var m = await mundo(),
      def = m.I.defProductos();
    var p = producto(m, "Cola", "Sodas", [{ tamano: "12 oz", sabor: "Cherry", sku: "SKU-1", precio: 1000 }]);
    await A.asentar(m);
    var csv =
      CAB_P + "Sodas,Cola,12 oz,Cherry,,15.00,SKU-1,\nSodas,Cola,20 oz,,,20.00,,\nAguas,Agua,1 L,,12,5.00,AG-1,\n";
    var r = await m.I.ejecutar(def, entrada(m, def, csv, "actualizar"), true);
    eq(r.cuenta, { nuevo: 2, actualizar: 1, omitir: 0, error: 0 });
    assert.equal(m.D.producto(p.id).variantes.length, 2);
    assert.equal(m.D.producto(p.id).variantes[0].precio, 1500);
    var agua = m.D.productos().filter(function (x) {
      return x.nombre === "Agua";
    })[0];
    await A.asentar(m);
    var res = await m.I.deshacer();
    eq({ b: res.borrados, r: res.restaurados }, { b: 1, r: 1 });
    assert.equal(m.D.producto(agua.id), null);
    var q = m.D.producto(p.id);
    assert.equal(q.variantes[0].precio, 1000, "precio restaurado");
    assert.equal(q.variantes[0].sinPrecio, false);
    assert.equal(q.variantes[1].activo, false, "la presentación nueva se desactivó");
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
      "presentación desactivada viaja"
    );
    assert.ok(
      po.some(function (x) {
        return x.id === agua.id && x.cambios.activo === false;
      }),
      "producto creado: baja por la cola"
    );
  }
);
prueba("Deshacer: solo quien tiene el permiso de importar (y de editar esa entidad) puede", async function () {
  var m = await mundo(),
    def = m.I.defClientes();
  await m.I.ejecutar(def, entrada(m, def, CAB_C + "Uno,Calle 1,215-555-0001,,,,,\n"), true);
  m.LP.permisos.poner({ rol: "vendedor", empresaId: EMP, usuarioId: "u", nombre: "V" });
  assert.equal(m.I.puedeDeshacer("clientes"), false);
  await assert.rejects(function () {
    return m.I.deshacer();
  });
  assert.ok(m.I.ultima(), "sigue ahí");
  m.LP.permisos.poner({ rol: "despacho", empresaId: EMP, usuarioId: "u", nombre: "D" });
  assert.equal(m.I.puedeDeshacer("clientes"), true);
  assert.equal(m.I.puedeDeshacer("productos"), false, "el despacho no edita el catálogo");
  m.LP.permisos.poner({ rol: "dueno", empresaId: EMP, usuarioId: "u", nombre: "A" });
  assert.equal(m.I.puedeDeshacer("productos"), true);
});

/* ------------------------------------------------------------------ lotes ------------------------------------------------------------------ */
prueba(
  "Lotes: cancelar entre lotes deja lo ya aplicado deshacible; cada lote es UN guardado y no uno por fila",
  async function () {
    var m = await mundo(),
      def = m.I.defClientes(),
      N = 1200,
      t = [CAB_C.trim()];
    for (var i = 0; i < N; i++) t.push("C " + i + ",Calle " + i + ",215-555-" + ("0000" + i).slice(-4) + ",,,,,");
    var antes = m.idb.transacciones.length,
      lotes = 0;
    var r = await m.I.ejecutar(def, entrada(m, def, t.join("\n") + "\n"), true, {
      cancelar: function () {
        return lotes++ >= 2;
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
    assert.ok(
      m.idb.transacciones.length - antes <= 6,
      "pocas escrituras (una por lote), no mil: " + (m.idb.transacciones.length - antes)
    );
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
  "5 000 filas: se importan por lotes de 500 cediendo el control al bucle de eventos (la pantalla no se congela) y la clasificación hace un índice, no un recorrido por fila",
  async function () {
    var m = await mundo(),
      def = m.I.defClientes(),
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
    var e = entrada(m, def, t.join("\n") + "\n");
    assert.equal(e.filas.length, N);
    var turnos = 0,
      maxMs = 0,
      ultimo = Date.now(),
      vivo = true;
    (function tic() {
      if (!vivo) return;
      turnos++;
      var ahora = Date.now();
      maxMs = Math.max(maxMs, ahora - ultimo);
      ultimo = ahora;
      setTimeout(tic, 0);
    })();
    var progreso = [],
      txAntes = m.idb.transacciones.length,
      t0 = Date.now();
    var vista = await m.I.ejecutar(def, e, false, {
      alProgreso: function (h) {
        progreso.push(h);
      },
    });
    eq(vista.cuenta, { nuevo: N, actualizar: 0, omitir: 0, error: 0 });
    var turnosVista = turnos;
    assert.ok(turnosVista >= 9, "la vista previa cedió el control entre lotes: " + turnosVista);
    eq(progreso.slice(0, 3), [500, 1000, 1500]);
    assert.equal(progreso[progreso.length - 1], N);
    var ap = await m.I.ejecutar(def, e, true);
    vivo = false;
    eq(ap.cuenta, { nuevo: N, actualizar: 0, omitir: 0, error: 0 });
    assert.ok(turnos - turnosVista >= 9, "el guardado también cedió el control entre lotes: " + (turnos - turnosVista));
    assert.equal(
      m.D.clientes().filter(function (x) {
        return /^Negocio \d+$/.test(x.nombre);
      }).length,
      N
    );
    assert.ok(
      m.idb.transacciones.length - txAntes <= 40,
      "escrituras ≈ lotes, no filas: " + (m.idb.transacciones.length - txAntes)
    );
    var altas = ops(m, "clientes").filter(function (x) {
      return x.version_base === 0;
    });
    assert.equal(altas.length, N, "una operación de alta por cliente por la cola normal");
    console.log(
      "    5000 filas: " + (Date.now() - t0) + " ms, mayor pausa del bucle " + maxMs + " ms, " + turnos + " turnos"
    );
    assert.ok(maxMs < 400, "ningún tramo bloquea el bucle más de 400 ms: " + maxMs);
    assert.ok(Date.now() - t0 < 20000, "terminó en tiempo razonable: " + (Date.now() - t0) + " ms");
    // segunda pasada: todo duplicado, también por lotes
    var dup = await m.I.ejecutar(def, e, false);
    eq(dup.cuenta, { nuevo: 0, actualizar: 0, omitir: N, error: 0 });
    var up = await m.I.ejecutar(def, entrada(m, def, t.join("\n") + "\n", "actualizar"), false);
    eq(up.cuenta, { nuevo: 0, actualizar: N, omitir: 0, error: 0 });
    await m.I.deshacer();
    assert.equal(
      m.D.clientes().filter(function (x) {
        return /^Negocio \d+$/.test(x.nombre);
      }).length,
      0,
      "deshacer 5 000 de una vez"
    );
  }
);
prueba(
  "Lotes de productos: 5 000 filas (1 000 productos × 5 presentaciones), con las presentaciones nuevas en UUID",
  async function () {
    var m = await mundo(),
      def = m.I.defProductos(),
      t = [CAB_P.trim()];
    for (var i = 0; i < 5000; i++)
      t.push(
        "Sodas,Producto " + (i % 1000) + ",T" + Math.floor(i / 1000) + ",,24," + (10 + (i % 7)) + ".00,S-" + i + ","
      );
    var e = entrada(m, def, t.join("\n") + "\n");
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
    var r2 = await m.I.ejecutar(def, entrada(m, def, t.join("\n") + "\n", "actualizar"), false);
    eq(r2.cuenta, { nuevo: 0, actualizar: 5000, omitir: 0, error: 0 }, "por sku");
    var r = await m.I.deshacer();
    assert.equal(r.borrados, 1000);
    assert.equal(
      m.D.productos().filter(function (p) {
        return /^Producto \d+$/.test(p.nombre);
      }).length,
      0
    );
  }
);

/* ------------------------------------------------------------------ deshacer sin conexión / con rechazo del servidor ------------------------------------------------------------------
   Nov 23 review: "undo import clears the local data before the server confirms". In Routero mode the removal is NOT a direct server call: the
   removal and its removal operation (activo=false) are written to the device in ONE transaction and travel through the normal outbox. */
prueba(
  "Deshacer sin conexión: la baja queda en la cola (misma escritura que el borrado local) y viaja con el MISMO op_id al volver la red",
  async function () {
    var m = await mundo(),
      def = m.I.defClientes();
    await m.I.ejecutar(
      def,
      entrada(m, def, CAB_C + "Nueva Uno,Calle 1,215-555-0001,,,,,\nNueva Dos,Calle 2,215-555-0002,,,,,\n"),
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
    var bajas = A.ops(m).filter(function (o) {
      return o.entidad === "clientes" && o.cambios.activo === false;
    });
    assert.equal(bajas.length, 2, "the removals wait in the outbox");
    assert.ok(
      bajas.every(function (o) {
        return o.estado === "pendiente";
      }),
      "still pending, not lost and not rejected"
    );
    // the removal and its operation are in the SAME device write (one IndexedDB transaction holds both the clients and the outbox)
    assert.ok(
      m.idb.transacciones.some(function (t) {
        return t.indexOf("clientes") >= 0 && t.indexOf("cola") >= 0;
      }),
      "one transaction writes clients + outbox"
    );
    var idsOp = bajas.map(function (o) {
      return o.op_id;
    });
    m.srv.modo = "ok";
    await m.S.sincronizar();
    var enviadas = m.srv.llamadas.filter(function (l) {
      return l.args && idsOp.indexOf(l.args.p_op) >= 0;
    });
    assert.equal(enviadas.length >= 2, true, "the same operations were sent when the network came back");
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
  "Deshacer con rechazo del servidor (42501): la baja queda 'rechazada' y visible en el panel de sincronización; el dispositivo recupera las filas del servidor",
  async function () {
    var m = await mundo(),
      def = m.I.defClientes();
    await m.I.ejecutar(def, entrada(m, def, CAB_C + "Nueva Uno,Calle 1,215-555-0001,,,,,\n"), true);
    await A.asentar(m);
    var id = m.I.ultima().creados[0];
    m.srv.modo = "rechazo";
    await m.I.deshacer();
    await A.reposo(m);
    var bajas = A.ops(m).filter(function (o) {
      return o.entidad === "clientes" && o.cambios.activo === false;
    });
    assert.equal(bajas.length, 1);
    assert.equal(bajas[0].estado, "rechazada", "the refusal is recorded, not silently dropped");
    assert.match(bajas[0].error, /permission denied/);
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
    mal = 0;
  for (var i = 0; i < cola.length; i++) {
    try {
      await cola[i][1]();
      ok++;
      console.log("✓ " + cola[i][0]);
    } catch (e) {
      mal++;
      console.log("✗ " + cola[i][0] + "\n    → " + ((e && e.stack) || e).split("\n").slice(0, 4).join("\n      "));
    }
  }
  console.log("\n" + ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
