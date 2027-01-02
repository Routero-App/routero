/* =====================================================================
   tests/test_server_notices.js — A rejected write to Routero is never silent (Node puro, sin navegador)
   Covers LP.ui.avisoServidor (js/10-app.js, loaded for real with a minimal DOM) and its callers:
   the sync queue (js/04-entity-sync.js, subscription read-only / other rejections / network) and the brand and
   customization uploads (js/15-login.js). Uso: node tests/test_server_notices.js
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
var A = require("./helper_entity_sync.js");
var JS = path.join(__dirname, "..", "public", "js");
var ok = 0;
async function check(name, fn) {
  await fn();
  ok++;
  console.log("✓ " + name);
}

/* Minimal DOM: only what LP.ui.toast touches (#toasts container, createElement, appendChild/removeChild, attributes). */
function node() {
  var n = {
    children: [],
    attrs: {},
    className: "",
    textContent: "",
    parentNode: null,
    style: {},
    classes: [],
    setAttribute: function (k, v) {
      n.attrs[k] = String(v);
    },
    getAttribute: function (k) {
      return k in n.attrs ? n.attrs[k] : null;
    },
    appendChild: function (c) {
      c.parentNode = n;
      n.children.push(c);
    },
    removeChild: function (c) {
      n.children.splice(n.children.indexOf(c), 1);
      c.parentNode = null;
    },
    addEventListener: function () {},
    querySelector: function () {
      return null;
    },
    querySelectorAll: function () {
      return []; // nothing is laid out here, so nothing moves
    },
    classList: {
      add: function (c) {
        if (n.classes.indexOf(c) < 0) n.classes.push(c);
      },
      remove: function (c) {
        n.classes = n.classes.filter(function (x) {
          return x !== c;
        });
      },
      contains: function (c) {
        return n.classes.indexOf(c) >= 0;
      },
      toggle: function (c, on) {
        if (on) n.classList.add(c);
        else n.classList.remove(c);
      },
    },
  };
  return n;
}
function loadApp(language, withContainer) {
  var toasts = node(),
    ctx = {
      console: console,
      setTimeout: function () {},
      clearTimeout: function () {},
      navigator: { onLine: true },
      addEventListener: function () {},
      matchMedia: () => ({ matches: false, addEventListener: function () {} }),
      document: {
        getElementById: function (id) {
          return id === "toasts" && withContainer !== false ? toasts : null;
        },
        body: { classList: { toggle: function () {}, contains: () => false } },
        createElement: node,
        createElementNS: function () {
          return node();
        },
        addEventListener: function () {},
      },
    };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx, language);
  ctx.LP.util = {};
  ctx.esc = String;
  vm.runInContext(fs.readFileSync(path.join(JS, "10-app.js"), "utf8"), ctx, { filename: "10-app.js" });
  return { LP: ctx.LP, toasts: toasts };
}
/** The text of a toast: only the elements with a text of their own (the SVG icon has none). */
function text(t) {
  return (t.textContent || "") + t.children.map(text).join("");
}

(async function () {
  await check("avisoServidor: read-only subscription gets its own human message, tipo peligro (EN)", function () {
    var a = loadApp("en");
    a.LP.ui.avisoServidor({
      code: "P0402",
      message: "Subscription is read-only. View, export and account deletion remain available.",
    });
    assert.equal(a.toasts.children.length, 1);
    var t = a.toasts.children[0];
    assert.match(t.className, /peligro/);
    assert.equal(t.getAttribute("role"), "alert");
    assert.match(text(t), /Read-only plan: change not saved/);
    assert.ok(!/Subscription is read-only\. View/.test(text(t)), "the raw server text is not shown");
  });
  await check("avisoServidor: the same message in Spanish", function () {
    var a = loadApp("es");
    a.LP.ui.avisoServidor(new Error("Subscription is read-only. View, export and account deletion remain available."));
    assert.match(text(a.toasts.children[0]), /Plan en solo lectura/);
  });
  await check("avisoServidor: any other rejection says 'Could not save to Routero: <server message>'", function () {
    var a = loadApp("en");
    a.LP.ui.avisoServidor({ code: "22023", message: "invalid variant" });
    assert.match(a.toasts.children[0].className, /peligro/);
    assert.equal(text(a.toasts.children[0]), "Could not save to Routero: invalid variant");
    var b = loadApp("es");
    b.LP.ui.avisoServidor({ message: "variante invalida" });
    assert.equal(text(b.toasts.children[0]), "No se pudo guardar en Routero: variante invalida");
  });
  await check("avisoServidor: a burst of failures shows ONE toast (same group)", function () {
    var a = loadApp("en");
    for (var i = 0; i < 5; i++) a.LP.ui.avisoServidor({ message: "boom " + i });
    assert.equal(a.toasts.children.length, 1);
    assert.match(text(a.toasts.children[0]), /boom 4/);
  });
  await check("avisoServidor: without a toast container (no page) it does nothing and does not throw", function () {
    var a = loadApp("en", false);
    a.LP.ui.avisoServidor({ message: "x" });
    assert.equal(a.toasts.children.length, 0);
  });

  /* The brand and customization uploads of js/15-login.js go through the same helper (no second path). */
  var DOM = require("./helper_fake_dom"),
    element = DOM.elemento;
  async function loginWorld(rpcResponse) {
    var m = { avisos: [], rpc: [], toasts: [], modales: [] },
      sbSession = { user: { id: "u1", email: "uno@x.com", user_metadata: {} } };
    var sb = {
      auth: {
        getSession: async function () {
          return { data: { session: sbSession } };
        },
        onAuthStateChange: function () {},
      },
      rpc: async function (fn, args) {
        m.rpc.push([fn, args]);
        if (fn === "routero_mis_membresias")
          return {
            data: [{ empresa_id: "e1", empresa: "Empresa Uno", rol: "dueno", marca: { colorPrincipal: "#123456" } }],
          };
        if (rpcResponse && (fn === "routero_guardar_marca" || fn === "routero_guardar_personalizacion"))
          return rpcResponse(fn);
        if (fn === "routero_equipo")
          return {
            data: {
              miembros: [{ usuario_id: "u2", correo: "dos@x.com", activa: true, perfil_id: "p1" }],
              invitaciones: [],
            },
          };
        if (fn === "routero_perfiles") return { data: [{ id: "p1", nombre: "Seller" }] };
        if (fn === "routero_invitar_perfil")
          return { data: { id: "inv-1", correo: args.p_correo, vence: "2026-12-12T00:00:00Z" } };
        if (fn === "routero_asignar_perfil") return { data: {} };
        return { data: {} };
      },
    };
    var ctx = {
      console: console,
      setTimeout: setTimeout,
      clearTimeout: clearTimeout,
      Promise: Promise,
      location: { hash: "", search: "", origin: "https://prueba.invalid", pathname: "/app", reload: function () {} },
      history: { replaceState: function () {} },
      Math: Math,
      sessionStorage: {
        getItem: () => null,
        setItem: function () {},
        removeItem: function () {},
        clear: function () {},
      },
      document: DOM.documento(element("body")),
      ROUTERO: { url: "https://simulado.invalid", publishableKey: "fake" },
      supabase: { createClient: () => sb },
      LP: {
        util: {},
        permisos: { poner: function () {}, puede: () => true, inicio: () => "inicio" },
        pers: {
          paraServidor: (x) => x || {},
          refrescar: function () {},
        },
        datos: {
          asistentePendiente: () => false,
          config: () => ({ empresa: {}, marca: { colorPrincipal: "#123456" }, personalizacion: {} }),
          guardarConfig: function () {},
          iniciar: async function () {},
        },
        syncEntidad: { abrir: async function () {}, alLeerPagina: function () {} },
        marca: { aplicar: function () {} },
        ui: {
          ir: function () {},
          esqueletoFilas: function () {
            return ctx.document.createElement("div");
          },
          toast: function (t) {
            if (rpcResponse) throw new Error("a rejected write must go through avisoServidor, not a raw toast");
            m.toasts.push(t);
          },
          modal: function (op) {
            m.modales.push(op);
            return {};
          },
          avisoServidor: function (e) {
            m.avisos.push(e);
          },
        },
      },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    require("./helper_i18n").preparar(ctx, "en");
    vm.runInContext(fs.readFileSync(path.join(JS, "02-preferences.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(JS, "15-password.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(JS, "00-splash.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(JS, "15-captcha.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(JS, "17-native.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(JS, "15-guest.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(JS, "15-login.js"), "utf8"), ctx);
    m.ctx = ctx;
    ctx.dom = DOM.dom(ctx.document);
    m.L = ctx.LP.login;
    m.L.iniciar();
    await new Promise((r) => setTimeout(r, 20));
    return m;
  }
  await check("subirMarca: a server error (read-only subscription) reaches avisoServidor", async function () {
    var err = {
      code: "P0402",
      message: "Subscription is read-only. View, export and account deletion remain available.",
    };
    var m = await loginWorld(() => ({ error: err }));
    await m.L.subirMarca();
    assert.equal(m.avisos.length, 1);
    assert.equal(m.avisos[0].code, "P0402");
  });
  await check("subirMarca: a thrown network error reaches avisoServidor", async function () {
    var m = await loginWorld(() => {
      throw new Error("Failed to fetch");
    });
    await m.L.subirMarca();
    assert.equal(m.avisos.length, 1);
    assert.match(m.avisos[0].message, /Failed to fetch/);
  });
  await check(
    "subirPersonalizacion: a server error reaches avisoServidor; a silent upload does not",
    async function () {
      var m = await loginWorld(() => ({ error: { code: "P0402", message: "Subscription is read-only. x" } }));
      assert.equal(await m.L.subirPersonalizacion(true), false);
      assert.equal(m.avisos.length, 1);
      assert.equal(await m.L.subirPersonalizacion(true, true), false);
      assert.equal(m.avisos.length, 1, "silent uploads (retried in the background) announce nothing");
    }
  );
  await check("subirMarca: a successful upload shows nothing", async function () {
    var m = await loginWorld(() => ({ data: {} }));
    await m.L.subirMarca();
    assert.equal(m.avisos.length, 0);
  });

  /* Settings -> Team: the invitation toast after the modal closes, and the role / deactivate confirmations. */
  async function team() {
    var m = await loginWorld(null),
      el = element();
    m.L.paintTeam(el);
    await new Promise((r) => setTimeout(r, 20));
    m.panel = el.querySelector("#eq-personas");
    return m;
  }
  await check(
    "Team: inviting shows a toast 'Invitation created for <email>. Ask them to sign up or sign in with this email.' (no dialog, no code)",
    async function () {
      var m = await team(),
        p = m.panel;
      p.querySelector("#eq-correo").value = "Nuevo@Correo.com";
      var sel = p.querySelector("#eq-perfil");
      sel.options = [{ text: "Seller" }];
      sel.selectedIndex = 0;
      sel.value = "p1";
      await p.querySelector("#eq-invitar").onclick();
      assert.equal(m.modales.length, 0, "no dialog: there is no code or link to hand over");
      assert.deepEqual(m.toasts, [
        "Invitation created for nuevo@correo.com. Ask them to sign up or sign in with this email.",
      ]);
    }
  );
  await check("Team: Save role / Deactivate confirm with a toast", async function () {
    var m = await team(),
      p = m.panel;
    function tap(attribute) {
      var row = { getAttribute: () => "u2", querySelector: () => ({ value: "p1" }) },
        b = { closest: () => row, hasAttribute: (a) => a === attribute, getAttribute: () => "1" };
      p.onclick({ target: { closest: () => b } });
    }
    tap("data-guardar");
    await new Promise((r) => setTimeout(r, 20));
    tap("data-baja");
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(m.toasts, ["Done", "Done"]);
  });

  await check("prefs: claveValida and guardar reject dotted keys in local mode (matches SQL regex)", async function () {
    var m = await loginWorld(null);
    var P = m.L && m.ctx ? m.ctx.LP.prefs : null;
    assert.ok(P, "LP.prefs loaded");
    assert.equal(P.claveValida("guia_vista"), true);
    assert.equal(P.claveValida("guia_inicio"), true);
    assert.equal(P.claveValida("a11y"), true);
    assert.equal(P.claveValida("guia.vista"), false);
    assert.equal(P.claveValida(""), false);
    P.descargar();
    await assert.rejects(
      () => P.guardar("guia.vista", { pos: true }),
      (e) => e && e.code === "22023"
    );
  });

  await check("prefs: server rejection uses non-blocking avisoServidor and never calls ui.avisar", async function () {
    var m = await loginWorld(null);
    var notifyCalls = 0;
    m.ctx.LP.ui.avisar = function () {
      notifyCalls++;
    };
    var fakeSb = {
      rpc: async function (fn) {
        if (fn === "routero_guardar_preferencia")
          return { error: { code: "22023", message: "clave de preferencia invalida" } };
        return { data: {} };
      },
    };
    await m.ctx.LP.prefs.cargar(fakeSb, "u-pref-test");
    await assert.rejects(() => m.ctx.LP.prefs.guardar("guia_vista", { pos: true }));
    assert.equal(notifyCalls, 0, "must never open blocking Got it modal");
    assert.equal(m.avisos.length, 1, "must route error to discrete avisoServidor toast");
  });

  console.log("\n" + ok + " passed, 0 failed");
})().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
