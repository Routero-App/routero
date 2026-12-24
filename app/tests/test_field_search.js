/* Customer-list search regression: real rendering, event handlers, custom-field formatting and translations. */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const root = path.join(__dirname, "..");

function setup(language) {
  const cfg = {
    zonas: ["East", "West"],
    vendedores: [],
    tiposCliente: [],
    personalizacion: {
      v: 1,
      campos: {
        clientes: [
          { id: "ftxt1", etiqueta: "Secret label", tipo: "texto", activo: true },
          { id: "fnum1", etiqueta: "Number label", tipo: "numero", activo: true },
          { id: "fbool", etiqueta: "Boolean label", tipo: "sino", activo: true },
          { id: "finact", etiqueta: "Inactive label", tipo: "texto", activo: false },
        ],
        productos: [{ id: "fprod", etiqueta: "Product label", tipo: "texto", activo: true }],
      },
    },
  };
  const records = [
    {
      id: "CL-UNIQUE",
      nombre: "Alpha Record",
      direccion: "Market Avenue",
      telefono: "111-222-3333",
      estadoCliente: "Activo",
      zona: "East",
      campos: {
        ftxt1: "Café spécial",
        fnum1: 0,
        fbool: false,
        finact: "inactivevalue",
        funknown: "unknownvalue",
        fprod: "productonlyvalue",
      },
    },
    {
      id: "CL-OTHER",
      nombre: "Beta Record",
      direccion: "Park Road",
      estadoCliente: "Nuevo",
      zona: "West",
      campos: { ftxt1: "different", fnum1: 42.75, fbool: true },
    },
  ];
  records.push({
    id: "CL-NAMESI",
    nombre: "Basil Foods",
    direccion: "Lake Street",
    estadoCliente: "Activo",
    zona: "East",
  }); // NAME contains "si", no yes/no value
  for (let i = 0; i < 54; i++)
    records.push({
      id: "CL-F" + i,
      nombre: "Filler " + String(i).padStart(2, "0"),
      direccion: "Road",
      estadoCliente: "Activo",
      zona: "East",
    });
  const ctx = {
    console,
    localStorage: { getItem: () => null, setItem: () => {} },
    document: {
      addEventListener: () => {},
      body: { classList: { toggle: () => {} } },
      documentElement: { setAttribute: () => {}, removeAttribute: () => {}, style: {} },
      createElement: () => ({ setAttribute: () => {} }),
    },
    scrollTo: () => {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx, language);
  const events = {},
    delegated = {},
    table = {
      innerHTML: "",
      replaceChildren: (node) => {
        table.innerHTML = String(node);
      },
    };
  const controls = {
    "#c-tabla": table,
    "#c-q": {
      addEventListener: (name, cb) => {
        events.search = cb;
      },
    },
    "#c-filtros": {
      addEventListener: (name, cb) => {
        events.filter = cb;
      },
    },
    "#c-saldo": {},
  };
  const el = { innerHTML: "", querySelector: (selector) => controls[selector] };
  const voc = () => "Customer";
  voc.nuevo = () => "New Customer";
  ctx.LP = {
    datos: { config: () => cfg, clientes: () => records, ventas: () => [], receivables: () => () => ({ saldo: 0 }) },
    ui: {
      IC: { buscar: "", mas: "", subir: "", basura: "" },
      encabezado: () => {},
      opciones: () => "",
      insignia: (s) => s,
      vacio: () => "NO RESULTS",
      al: (node, event, selector, cb) => {
        delegated[selector] = cb;
      },
    },
    comun: {
      insigniaPrueba: () => "",
      vacio: () => "NO RESULTS", // the empty state is a DOM node built by 11-common.js; the test reads the table text
      paginador: (page, count) => `<div data-test-page="${page}" data-test-count="${count}"></div>`,
    },
    pantallas: {},
    voc,
  };
  [
    "public/js/02-util.js",
    "public/js/05-customization.js",
    "public/js/06-permissions.js",
    "public/js/28-fields.js",
  ].forEach((f) => vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f }));
  ctx.LP.pers.refrescar();
  ctx.LP.pers.modulo = () => false;
  ctx.LP.util.debounce = (fn) => fn;
  ctx.esc = ctx.LP.util.esc;
  vm.runInContext(fs.readFileSync(path.join(root, "public/js/23-customers.js"), "utf8"), ctx, {
    filename: "public/js/23-customers.js",
  });
  ctx.LP.pantallas.clientes.render(el, []);
  return {
    query: (q) => events.search({ target: { value: q } }),
    filter: (name, value) => events.filter({ target: { value, getAttribute: () => name } }),
    page: (n) => delegated["[data-pagina]"]({ getAttribute: () => String(n) }),
    html: () => table.innerHTML,
  };
}

for (const language of ["en", "es"]) {
  const ui = setup(language);
  const contains = (q, expected) => {
    ui.query(q);
    assert.match(ui.html(), new RegExp(expected));
  };
  contains("cafe SPECIAL", "Alpha Record");
  contains("0", "Alpha Record");
  contains("42.75", "Beta Record");
  contains(language === "en" ? "yes" : "si", "Beta Record");
  contains("no", "Alpha Record");
  // yes/no values are searchable in the words of BOTH languages, whatever the UI language is (accent- and case-insensitive)
  for (const q of ["yes", "YES", "si", "sí", "SÍ"]) {
    ui.query(q);
    assert.match(ui.html(), /Beta Record/, `${language}: "${q}" finds the row whose value is yes`);
    assert.doesNotMatch(ui.html(), /Alpha Record/, `${language}: "${q}" must not match a "no" value`);
  }
  ui.query("si");
  assert.match(ui.html(), /Basil Foods/, `${language}: a NAME containing "si" still matches as before`);
  ui.query("yes");
  assert.doesNotMatch(ui.html(), /Basil Foods/, `${language}: "yes" does not match through names or empty values`);
  for (const q of ["no", "NO"]) {
    ui.query(q);
    assert.match(ui.html(), /Alpha Record/, `${language}: "${q}" finds the row whose value is no`);
    assert.doesNotMatch(ui.html(), /Beta Record/, `${language}: "${q}" must not match a "yes" value`);
  }
  for (const q of ["inactivevalue", "unknownvalue", "productonlyvalue", "Secret label"]) {
    ui.query(q);
    assert.equal(ui.html(), "NO RESULTS", `${language}: ${q}`);
  }
  contains("market avenue", "Alpha Record");
  contains("CL-UNIQUE", "Alpha Record");
  contains("Beta Record", "Beta Record");
  ui.query("");
  ui.filter("zona", "West");
  contains("different", "Beta Record");
  ui.query("cafe");
  assert.equal(ui.html(), "NO RESULTS", "search respects selected zone");
  ui.filter("zona", "");
  ui.query("");
  ui.page(1);
  assert.match(ui.html(), /data-test-page="1"/);
  contains("cafe", "Alpha Record");
  assert.match(ui.html(), /data-test-page="0"/, "new search resets pagination");
  console.log(`✓ Customer custom-field search and existing list behavior (${language})`);
}
