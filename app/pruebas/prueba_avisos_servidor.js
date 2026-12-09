/* =====================================================================
   pruebas/prueba_avisos_servidor.js — A rejected write to Routero is never silent (Node puro, sin navegador)
   Covers LP.ui.avisoServidor (js/10-app.js, loaded for real with a minimal DOM) and its callers:
   the sync queue (js/04-sync-entidad.js, subscription read-only / other rejections / network) and the brand and
   customization uploads (js/15-login.js). Uso: node pruebas/prueba_avisos_servidor.js
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
var A = require("./ayuda_sync_entidad.js");
var JS = path.join(__dirname, "..", "public", "js");
var ok = 0;
async function prueba(nombre, fn) {
  await fn();
  ok++;
  console.log("✓ " + nombre);
}

/* Minimal DOM: only what LP.ui.toast touches (#toasts container, createElement, appendChild/removeChild, attributes). */
function nodo() {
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
function cargarApp(idioma, conContenedor) {
  var toasts = nodo(),
    ctx = {
      console: console,
      setTimeout: function () {},
      clearTimeout: function () {},
      navigator: { onLine: true },
      addEventListener: function () {},
      matchMedia: () => ({ matches: false, addEventListener: function () {} }),
      document: {
        getElementById: function (id) {
          return id === "toasts" && conContenedor !== false ? toasts : null;
        },
        body: { classList: { toggle: function () {}, contains: () => false } },
        createElement: nodo,
        createElementNS: function () {
          return nodo();
        },
        addEventListener: function () {},
      },
    };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx, idioma);
  ctx.LP.util = { esc: String };
  ctx.esc = String;
  vm.runInContext(fs.readFileSync(path.join(JS, "10-app.js"), "utf8"), ctx, { filename: "10-app.js" });
  return { LP: ctx.LP, toasts: toasts };
}
/** The text of a toast: only the elements with a text of their own (the SVG icon has none). */
function texto(t) {
  return (t.textContent || "") + t.children.map(texto).join("");
}

(async function () {
  await prueba("avisoServidor: read-only subscription gets its own human message, tipo peligro (EN)", function () {
    var a = cargarApp("en");
    a.LP.ui.avisoServidor({
      code: "P0402",
      message: "Subscription is read-only. View, export and account deletion remain available.",
    });
    assert.equal(a.toasts.children.length, 1);
    var t = a.toasts.children[0];
    assert.match(t.className, /peligro/);
    assert.equal(t.getAttribute("role"), "alert");
    assert.match(texto(t), /Read-only plan: change not saved/);
    assert.ok(!/Subscription is read-only\. View/.test(texto(t)), "the raw server text is not shown");
  });
  await prueba("avisoServidor: the same message in Spanish", function () {
    var a = cargarApp("es");
    a.LP.ui.avisoServidor(new Error("Subscription is read-only. View, export and account deletion remain available."));
    assert.match(texto(a.toasts.children[0]), /Plan en solo lectura/);
  });
  await prueba("avisoServidor: any other rejection says 'Could not save to Routero: <server message>'", function () {
    var a = cargarApp("en");
    a.LP.ui.avisoServidor({ code: "22023", message: "invalid variant" });
    assert.match(a.toasts.children[0].className, /peligro/);
    assert.equal(texto(a.toasts.children[0]), "Could not save to Routero: invalid variant");
    var b = cargarApp("es");
    b.LP.ui.avisoServidor({ message: "variante invalida" });
    assert.equal(texto(b.toasts.children[0]), "No se pudo guardar en Routero: variante invalida");
  });
  await prueba("avisoServidor: a burst of failures shows ONE toast (same group)", function () {
    var a = cargarApp("en");
    for (var i = 0; i < 5; i++) a.LP.ui.avisoServidor({ message: "boom " + i });
    assert.equal(a.toasts.children.length, 1);
    assert.match(texto(a.toasts.children[0]), /boom 4/);
  });
  await prueba("avisoServidor: without a toast container (no page) it does nothing and does not throw", function () {
    var a = cargarApp("en", false);
    a.LP.ui.avisoServidor({ message: "x" });
    assert.equal(a.toasts.children.length, 0);
  });

  /* The brand and customization uploads of js/15-login.js go through the same helper (no second path). */
  function elemento() {
    var el = {
      hijos: {},
      value: "",
      addEventListener: function () {},
      removeEventListener: function () {},
      focus: function () {},
      querySelector: function (q) {
        return this.hijos[q] || null;
      },
      querySelectorAll: function () {
        return [];
      },
      appendChild: function (n) {
        n.parentNode = this;
        this.hijos["#" + n.id] = n;
      },
      insertBefore: function (n) {
        n.parentNode = this;
        if (n.id) this.hijos["#" + n.id] = n;
      },
      removeChild: function (n) {
        delete this.hijos["#" + n.id];
        n.parentNode = null;
      },
      nextSibling: null,
    };
    Object.defineProperty(el, "innerHTML", {
      get: function () {
        return this.html || "";
      },
      set: function (h) {
        this.html = h;
        this.hijos = {};
        var re = /<[^>]*\bid="([^"]+)"[^>]*>/g,
          x;
        while ((x = re.exec(h))) {
          var n = elemento();
          n.id = x[1];
          n.parentNode = this;
          this.hijos["#" + x[1]] = n;
        }
      },
    });
    return el;
  }
  async function mundoLogin(respuestaRpc) {
    var m = { avisos: [], rpc: [], toasts: [], modales: [] },
      sesionSb = { user: { id: "u1", email: "uno@x.com", user_metadata: {} } };
    var sb = {
      auth: {
        getSession: async function () {
          return { data: { session: sesionSb } };
        },
        onAuthStateChange: function () {},
      },
      rpc: async function (fn, args) {
        m.rpc.push([fn, args]);
        if (fn === "routero_mis_membresias")
          return {
            data: [{ empresa_id: "e1", empresa: "Empresa Uno", rol: "dueno", marca: { colorPrincipal: "#123456" } }],
          };
        if (respuestaRpc && (fn === "routero_guardar_marca" || fn === "routero_guardar_personalizacion"))
          return respuestaRpc(fn);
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
      document: { body: elemento(), createElement: elemento },
      ROUTERO: { url: "https://simulado.invalid", publishableKey: "fake" },
      supabase: { createClient: () => sb },
      LP: {
        util: { esc: String },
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
        syncEntidad: { abrir: async function () {} },
        marca: { aplicar: function () {} },
        ui: {
          ir: function () {},
          toast: function (t) {
            if (respuestaRpc) throw new Error("a rejected write must go through avisoServidor, not a raw toast");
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
    require("./ayuda_i18n").preparar(ctx, "en");
    vm.runInContext(fs.readFileSync(path.join(JS, "02-preferencias.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(JS, "15-clave.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(JS, "15-captcha.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(JS, "15-login.js"), "utf8"), ctx);
    m.ctx = ctx;
    m.L = ctx.LP.login;
    m.L.iniciar();
    await new Promise((r) => setTimeout(r, 20));
    return m;
  }
  await prueba("subirMarca: a server error (read-only subscription) reaches avisoServidor", async function () {
    var err = {
      code: "P0402",
      message: "Subscription is read-only. View, export and account deletion remain available.",
    };
    var m = await mundoLogin(() => ({ error: err }));
    await m.L.subirMarca();
    assert.equal(m.avisos.length, 1);
    assert.equal(m.avisos[0].code, "P0402");
  });
  await prueba("subirMarca: a thrown network error reaches avisoServidor", async function () {
    var m = await mundoLogin(() => {
      throw new Error("Failed to fetch");
    });
    await m.L.subirMarca();
    assert.equal(m.avisos.length, 1);
    assert.match(m.avisos[0].message, /Failed to fetch/);
  });
  await prueba(
    "subirPersonalizacion: a server error reaches avisoServidor; a silent upload does not",
    async function () {
      var m = await mundoLogin(() => ({ error: { code: "P0402", message: "Subscription is read-only. x" } }));
      assert.equal(await m.L.subirPersonalizacion(true), false);
      assert.equal(m.avisos.length, 1);
      assert.equal(await m.L.subirPersonalizacion(true, true), false);
      assert.equal(m.avisos.length, 1, "silent uploads (retried in the background) announce nothing");
    }
  );
  await prueba("subirMarca: a successful upload shows nothing", async function () {
    var m = await mundoLogin(() => ({ data: {} }));
    await m.L.subirMarca();
    assert.equal(m.avisos.length, 0);
  });

  /* Settings -> Team: the invitation toast after the modal closes, and the role / deactivate confirmations. */
  async function equipo() {
    var m = await mundoLogin(null),
      el = elemento();
    m.L.pintarEquipo(el);
    await new Promise((r) => setTimeout(r, 20));
    m.panel = el.querySelector("#eq-personas");
    return m;
  }
  await prueba(
    "Team: inviting shows a toast 'Invitation created for <email>. Ask them to sign up or sign in with this email.' (no dialog, no code)",
    async function () {
      var m = await equipo(),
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
  await prueba("Team: Save role / Deactivate confirm with a toast", async function () {
    var m = await equipo(),
      p = m.panel;
    function toque(atributo) {
      var fila = { getAttribute: () => "u2", querySelector: () => ({ value: "p1" }) },
        b = { closest: () => fila, hasAttribute: (a) => a === atributo, getAttribute: () => "1" };
      p.onclick({ target: { closest: () => b } });
    }
    toque("data-guardar");
    await new Promise((r) => setTimeout(r, 20));
    toque("data-baja");
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(m.toasts, ["Done", "Done"]);
  });

  await prueba(
    "prefs: claveValida and guardar reject dotted keys in local mode (matches SQL regex)",
    async function () {
      var m = await mundoLogin(null);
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
    }
  );

  await prueba("prefs: server rejection uses non-blocking avisoServidor and never calls ui.avisar", async function () {
    var m = await mundoLogin(null);
    var avisarCalls = 0;
    m.ctx.LP.ui.avisar = function () {
      avisarCalls++;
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
    assert.equal(avisarCalls, 0, "must never open blocking Got it modal");
    assert.equal(m.avisos.length, 1, "must route error to discrete avisoServidor toast");
  });

  console.log("\n" + ok + " passed, 0 failed");
})().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
