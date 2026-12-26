import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function createElement(id = "") {
  const classNames = new Set();
  const attrs = new Map();
  let focused = false;
  const el = {
    id,
    innerHTML: "",
    textContent: "",
    inert: false,
    offsetHeight: 56,
    className: "",
    style: { setProperty() {} },
    classList: {
      add: (...cs) => cs.forEach((c) => classNames.add(c)),
      remove: (...cs) => cs.forEach((c) => classNames.delete(c)),
      contains: (c) => classNames.has(c),
      toggle: (c, force) => {
        const next = force === undefined ? !classNames.has(c) : !!force;
        if (next) classNames.add(c);
        else classNames.delete(c);
        return next;
      },
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    hasAttribute: (k) => attrs.has(k),
    addEventListener() {},
    querySelectorAll: () => [],
    querySelector: () => null,
    contains: () => false,
    appendChild() {},
    cloneNode: () => createElement(id),
    parentNode: {
      replaceChild(newOne, old) {
        if (old && old._map && id) old._map.set(id, newOne);
      },
    },
    focus() {
      focused = true;
      el._ownerDoc.activeElement = el;
    },
    get _focused() {
      return focused;
    },
    onclick: null,
    _ownerDoc: null,
  };
  return el;
}

/* The sidebar preference is the person's "barraOculta" preference (LP.prefs). Here LP.prefs is a fake with a store the tests
   can read and hand to a "reloaded" environment; `sinPrefs` leaves LP.prefs out (nothing to save to). */
function loadEnv({ ancho: width = 1440, storageInicial: initialStorage = {}, sinPrefs: withoutPrefs = false } = {}) {
  const store = new Map(Object.entries(initialStorage));
  const elements = new Map();
  for (const id of [
    "nav-lateral",
    "barra-inferior",
    "vendedor-actual",
    "btn-mas-menu",
    "btn-ocultar-barra",
    "btn-mostrar-barra",
    "principal",
    "barra",
    "titulo",
    "subtitulo",
    "acciones-encabezado",
    "chip-estado",
    "contenido",
    "cajon-fondo",
  ]) {
    elements.set(id, createElement(id));
  }
  const body = createElement("body");
  const docEl = createElement("html");
  const document = {
    title: "",
    body,
    documentElement: docEl,
    activeElement: null,
    getElementById: (id) => elements.get(id) || null,
    querySelector: (sel) => {
      if (sel === ".encabezado") return elements.get("encabezado") || null;
      if (sel.includes("#nav-lateral")) return elements.get("nav-lateral");
      return null;
    },
    querySelectorAll: () => [],
    addEventListener() {},
    createElementNS: () => createElement(""),
    createTextNode: (data) => ({ data }),
    createElement: (tag) => Object.assign(createElement(""), { tagName: tag.toUpperCase() }),
  };
  for (const el of elements.values()) el._ownerDoc = document;
  body._ownerDoc = document;

  const prefsListeners = [];
  const prefs = {
    leer: (k) => (store.has(k) ? store.get(k) : undefined),
    guardar: (k, v) => {
      if (v === undefined) store.delete(k);
      else store.set(k, v);
      return Promise.resolve();
    },
    alCambiar: (fn) => prefsListeners.push(fn),
    llegaron: () => prefsListeners.forEach((fn) => fn(null)),
  };

  const listeners = new Map();
  const windowObj = {
    innerWidth: width,
    location: { hash: "#/inicio" },
    navigator: { onLine: true },
    addEventListener: (t, fn) => {
      const list = listeners.get(t) || [];
      list.push(fn);
      listeners.set(t, list);
    },
    scrollTo() {},
  };

  const LP = {
    voc: (k) => String(k),
    pantallas: {
      inicio: { render() {} },
      pos: { render() {} },
      ventas: { render() {} },
    },
    permisos: {
      puede: () => true,
      puedeRuta: () => true,
      actual: () => null,
      perfil: () => ({ nombre: "Owner" }),
    },
    datos: {
      config: () => ({ vendedores: ["Alex"], vendedorActual: "Alex" }),
      alCambiar() {},
    },
  };
  if (!withoutPrefs) LP.prefs = prefs;

  const ctx = {
    LP,
    window: windowObj,
    location: windowObj.location,
    document,
    navigator: windowObj.navigator,
    setTimeout,
    requestAnimationFrame: (f) => setTimeout(f, 0),
    clearTimeout,
    console,
  };
  windowObj.LP = LP;
  vm.createContext(ctx);
  for (const file of [
    "public/js/03-i18n.js",
    "public/js/i18n/en.js",
    "public/js/02-util.js",
    "public/js/10-app.js",
    "public/js/10-guide.js",
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), ctx);
  }
  return { ctx, LP, document, elementos: elements, prefs, windowObj, store };
}

test("sidebar starts visible by default across all routes including POS", () => {
  const env = loadEnv();
  env.LP.ui.iniciar();
  assert.equal(env.LP.ui.barraOculta(), false);
  assert.equal(env.document.body.classList.contains("barra-oculta"), false);

  env.windowObj.location.hash = "#/pos/nueva";
  env.LP.ui.mostrar();
  assert.equal(env.document.body.getAttribute("data-pantalla"), "pos");
  assert.equal(env.LP.ui.barraOculta(), false, "POS must never force-hide desktop sidebar");
});

test("toggling sidebar persists preference across routes and reloads", () => {
  const env = loadEnv();
  env.LP.ui.iniciar();

  // Hide sidebar via desktop button and move focus to show button
  env.elementos.get("btn-ocultar-barra").onclick();
  assert.equal(env.LP.ui.barraOculta(), true);
  assert.equal(env.store.get("barraOculta"), true);
  assert.equal(env.document.activeElement, env.elementos.get("btn-mostrar-barra"));
  assert.equal(env.elementos.get("btn-mostrar-barra").getAttribute("aria-expanded"), "false");

  // Navigating across routes keeps sidebar hidden
  for (const hash of ["#/pos/nueva", "#/ventas", "#/inicio"]) {
    env.windowObj.location.hash = hash;
    env.LP.ui.mostrar();
    assert.equal(env.LP.ui.barraOculta(), true, `sidebar must remain hidden on ${hash}`);
  }

  // Fresh reload: the preference arrives from the server (after sign-in) and the sidebar follows it
  const reloaded = loadEnv({ storageInicial: Object.fromEntries(env.store) });
  reloaded.LP.ui.iniciar();
  reloaded.prefs.llegaron();
  assert.equal(reloaded.LP.ui.barraOculta(), true);

  // Clicking show expands sidebar and returns focus to hide button
  reloaded.elementos.get("btn-mostrar-barra").onclick();
  assert.equal(reloaded.LP.ui.barraOculta(), false);
  assert.equal(reloaded.store.has("barraOculta"), false);
  assert.equal(reloaded.document.activeElement, reloaded.elementos.get("btn-ocultar-barra"));
  assert.equal(reloaded.elementos.get("btn-ocultar-barra").getAttribute("aria-expanded"), "true");
});

test("without LP.prefs the toggle still works (nothing to save to)", () => {
  const env = loadEnv({ sinPrefs: true });
  assert.equal(env.LP.ui.readHiddenBar(), false);
  assert.equal(env.LP.ui.saveHiddenBar(true), false);
  env.LP.ui.iniciar();
  assert.equal(env.LP.ui.toggleBar(true), true);
  assert.equal(env.LP.ui.barraOculta(), true);
  assert.equal(env.LP.ui.toggleBar(false), false);
  assert.equal(env.LP.ui.barraOculta(), false);
});
