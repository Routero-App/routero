/* Unit tests for Settings dedicated section switching and sidebar Accessibility deduplication. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const JS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "js");

function crearNodo(tag) {
  const attrs = new Map();
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  const nodo = {
    tagName: String(tag || "div").toUpperCase(),
    id: "",
    type: "",
    href: "",
    hidden: false,
    parentNode: null,
    style: { setProperty() {} },
    classList: {
      add(...c) {
        c.forEach((x) => classes.add(x));
      },
      remove(...c) {
        c.forEach((x) => classes.delete(x));
      },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains(c) {
        return classes.has(c);
      },
    },
    get className() {
      return [...classes].join(" ");
    },
    set className(v) {
      classes.clear();
      String(v || "")
        .split(/\s+/)
        .filter(Boolean)
        .forEach((x) => classes.add(x));
    },
    _text: "",
    get textContent() {
      return this._text;
    },
    set textContent(v) {
      this._text = String(v || "");
      children.length = 0;
    },
    _html: "",
    get innerHTML() {
      return this._html;
    },
    set innerHTML(v) {
      this._html = String(v || "");
    },
    children,
    appendChild(child) {
      child.parentNode = this;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentNode = this;
      const idx = children.indexOf(ref);
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === "id") this.id = String(v);
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, ev = {}) {
      (listeners.get(type) || []).forEach((fn) => fn(ev));
    },
    focus() {},
    closest() {
      return null;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (sel.startsWith("#") && c.id === sel.slice(1)) out.push(c);
          else if (sel.startsWith(".") && c.classList.contains(sel.slice(1))) out.push(c);
          else if (sel === "section" && c.tagName === "SECTION") out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
  };
  return nodo;
}

function cargarConfig() {
  const LP = {
    util: { esc: (s) => String(s ?? "") },
    ui: { IC: {}, encabezado() {}, toast() {}, al() {} },
    datos: { config: () => ({ empresa: { nombre: "Demo" } }) },
    voc: (k) => k,
    i18n: { vivo: (fn) => fn(), idioma: () => "en" },
    t: (k) => k,
    permisos: { puede: () => true, actual: () => null },
    pantallas: {},
    bases: { t: (k) => k },
    a11y: { t: (k) => k, pintar() {} },
    cuenta: { pintar() {} },
    personalizarUI: { pintar() {} },
    campos: { pintar() {} },
  };
  const sandbox = {
    LP,
    esc: LP.util.esc,
    window: { addEventListener() {}, removeEventListener() {}, scrollTo() {} },
    document: {
      createElement: crearNodo,
      querySelector: () => null,
      getElementById: () => null,
    },
    history: { replaceState() {} },
    getComputedStyle: () => ({ position: "static" }),
    console,
  };
  const src = fs.readFileSync(path.join(JS_DIR, "28-config.js"), "utf8");
  vm.runInNewContext(src, sandbox, { filename: "28-config.js" });
  return LP.pantallas.config;
}

test("resolverSeccion picks requested visible section or falls back to first visible section", () => {
  const cfg = cargarConfig();
  const grupos = [
    {
      id: "negocio",
      titulo: "Business",
      secs: [
        ["empresa", "Company"],
        ["personalizar", "Customize"],
      ],
    },
    {
      id: "ventas",
      titulo: "Sales",
      secs: [
        ["impresora", "Printer"],
        ["impuestos", "Taxes"],
      ],
    },
  ];
  assert.equal(cfg.resolverSeccion(grupos, null), "empresa");
  assert.equal(cfg.resolverSeccion(grupos, "impuestos"), "impuestos");
  assert.equal(cfg.resolverSeccion(grupos, "desconocida"), "empresa");
  assert.equal(cfg.resolverSeccion([], "empresa"), null);
});

test("buscarGrupo locates the exact parent category for any Settings section", () => {
  const cfg = cargarConfig();
  const grupos = [
    { id: "negocio", titulo: "Business", secs: [["empresa", "Company"]] },
    {
      id: "dispositivo",
      titulo: "This Device",
      secs: [
        ["idioma", "Language"],
        ["accesibilidad", "Accessibility"],
      ],
    },
  ];
  assert.equal(cfg.buscarGrupo(grupos, "accesibilidad").id, "dispositivo");
  assert.equal(cfg.buscarGrupo(grupos, "empresa").id, "negocio");
  assert.equal(cfg.buscarGrupo(grupos, "inexistente").id, "negocio");
});

test("18-accesibilidad hides sidebar Accessibility button when user has Settings permission and shows it otherwise", () => {
  const btn = crearNodo("button");
  btn.id = "a11y-abrir";
  let puedeConfig = true;
  const lp = {
    permisos: { puede: (p) => (p === "ver:config" ? puedeConfig : false) },
    i18n: { idioma: () => "en" },
    t: (k) => k,
  };
  const win = { LP: lp, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  const sandbox = {
    LP: lp,
    window: win,
    document: {
      documentElement: crearNodo("html"),
      readyState: "complete",
      getElementById: (id) => (id === "a11y-abrir" ? btn : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: crearNodo,
      addEventListener() {},
      body: crearNodo("body"),
    },
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout: () => 0,
    clearTimeout: () => {},
    console,
  };
  const src = fs.readFileSync(path.join(JS_DIR, "18-accesibilidad.js"), "utf8");
  vm.runInNewContext(src, sandbox, { filename: "18-accesibilidad.js" });

  lp.a11y.sincronizarAccesoBarra();
  assert.equal(btn.hidden, true, "hidden when Settings already includes Accessibility");

  puedeConfig = false;
  lp.a11y.sincronizarAccesoBarra();
  assert.equal(btn.hidden, false, "shown for roles without access to Settings");
});
