/* Login real con DOM y Supabase simulados: ninguna conexión ni cuenta real. */
"use strict";
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
var pausa = function () {
  return new Promise(function (ok) {
    setTimeout(ok, 5);
  });
};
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
        m;
      while ((m = re.exec(h))) {
        var n = elemento(),
          v = m[0].match(/value="([^"]*)"/);
        n.value = v ? v[1] : "";
        n.id = m[1];
        n.parentNode = this;
        this.hijos["#" + m[1]] = n;
      }
    },
  });
  return el;
}
function mundo(opc) {
  opc = opc || {};
  var m = { guardado: opc.guardado || new Map(), rpc: [], sesiones: [], correo: "uno@x.com" },
    body = elemento();
  m.sesion = { user: { id: opc.usuario || "u1", email: m.correo, user_metadata: {} } };
  var sb = {
    auth: {
      getSession: async function () {
        return { data: { session: m.sesion } };
      },
      onAuthStateChange: function (f) {
        m.evento = f;
      },
      updateUser: async function (args) {
        m.nuevaClave = args.password;
        return { data: {} };
      },
      signOut: async function () {
        m.sesion = null;
        m.evento("SIGNED_OUT");
      },
      signInWithPassword: async function () {
        return { data: { session: m.sesion } };
      },
      signUp: async function (args) {
        m.registro = args;
        return { data: { user: { identities: [{}] }, session: null } };
      },
    },
    rpc: async function (fn, args) {
      m.rpc.push([fn, args]);
      if (fn === "routero_mis_membresias") {
        if (m.espera) return m.espera;
        if (m.fallo) return { error: m.fallo };
        return {
          data: [{ empresa_id: "e1", empresa: "Empresa Uno", rol: "vendedor", marca: { colorPrincipal: "#123456" } }],
        };
      }
      if (fn === "routero_mis_preferencias") return { data: {} };
      return { data: {} };
    },
  };
  var ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    location: {
      hash: opc.hash || "",
      search: "",
      origin: "https://prueba.invalid",
      pathname: "/app",
      reload: function () {},
    },
    history: { replaceState: function () {} },
    Math: Math,
    sessionStorage: {
      getItem: function (k) {
        return m.guardado.has(k) ? m.guardado.get(k) : null;
      },
      setItem: function (k, v) {
        m.guardado.set(k, v);
      },
      removeItem: function (k) {
        m.guardado.delete(k);
      },
      clear: function () {
        m.guardado.clear();
      },
    },
    document: { body: body, createElement: elemento },
    ROUTERO: { url: "https://simulado.invalid", publishableKey: "fake" },
    supabase: {
      createClient: function () {
        return sb;
      },
    },
    LP: {
      util: {
        esc: function (s) {
          return String(s || "").replace(/</g, "&lt;");
        },
      },
      permisos: {
        poner: function (s) {
          m.sesiones.push(s);
        },
        puede: function () {
          return false;
        },
        inicio: function () {
          return "inicio";
        },
      },
      datos: {
        asistentePendiente: function () {
          return false;
        },
        config: function () {
          return { empresa: {}, marca: {} };
        },
        guardarConfig: function () {},
        iniciar: async function (o) {
          m.empresasAbiertas = (m.empresasAbiertas || []).concat(o.empresaId);
        },
      },
      syncEntidad: {
        abrir: async function () {
          m.aperturas = (m.aperturas || 0) + 1;
        },
      },
      marca: { aplicar: function () {} },
      ui: { ir: function () {}, toast: function () {} },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/02-preferencias.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/15-login.js"), "utf8"), ctx);
  m.L = ctx.LP.login;
  m.ctx = ctx;
  m.sb = sb;
  m.capa = function () {
    return body.querySelector("#login");
  };
  m.boton = function (id) {
    var b = m.capa().querySelector(id);
    assert(b, id);
    return b;
  };
  return m;
}
async function main() {
  var m = mundo({ hash: "#access_token=falso&type=recovery&refresh_token=falso" });
  m.L.iniciar();
  await pausa();
  assert(m.boton("#lg-k1"));
  assert.equal(m.rpc.length, 0);
  m.evento("PASSWORD_RECOVERY");
  await pausa();
  m.boton("#lg-k1").value = "nueva1234";
  m.boton("#lg-k2").value = "nueva1234";
  m.boton("#lg-guardar").onclick();
  await pausa();
  assert.equal(m.nuevaClave, "nueva1234");
  assert.equal(m.L.sesion().usuarioId, "u1");
  console.log("✓ Recuperación: getSession antes del evento no quita el formulario y guarda la clave");

  assert.equal(m.aperturas, 1, "the company was read from the server before showing the app");
  assert.deepEqual(m.empresasAbiertas, ["e1"]);
  assert.ok(
    Array.from(m.guardado.keys()).some(function (k) {
      return /^routero:[0-9a-f]{8}:empresa$/.test(k);
    }),
    "the chosen company is remembered in this tab, keyed by the user's hash"
  );
  assert.ok(
    !Array.from(m.guardado.keys()).some(function (k) {
      return /membresias|perfil|marca-cache/.test(k);
    }),
    "nothing else of the account is kept"
  );
  var guardado = m.guardado;
  m = mundo({ guardado: guardado });
  m.fallo = { message: "TypeError: Failed to fetch", code: "" };
  m.L.iniciar();
  await pausa();
  assert.equal(m.L.sesion(), null, "no network, no cache: the app does not enter");
  assert.match(m.capa().innerHTML, /No se pudo entrar/);
  m = mundo({ guardado: guardado });
  m.fallo = { message: "permission denied", code: "42501", status: 403 };
  m.L.iniciar();
  await pausa();
  assert.equal(m.L.sesion(), null);
  console.log("✓ Online only: without the server nobody enters (no cached memberships); 403 neither");

  m = mundo();
  var resolver;
  m.espera = new Promise(function (ok) {
    resolver = ok;
  });
  m.L.iniciar();
  await pausa();
  m.evento("SIGNED_OUT");
  await pausa();
  resolver({ data: [{ empresa_id: "e1", empresa: "Vieja", rol: "dueno" }] });
  await pausa();
  assert.equal(m.L.sesion(), null);
  assert(m.boton("#lg-entrar"));
  console.log("✓ SIGNED_OUT pide entrar e ignora respuestas de la sesión anterior");

  m = mundo({ hash: "#/invitacion/ABCD1234" });
  m.L.iniciar();
  await pausa();
  assert(m.boton("#lg-aceptar"));
  assert.equal(m.rpc.length, 0);
  m.boton("#lg-aceptar").onclick();
  await pausa();
  assert.equal(m.rpc[0][0], "routero_aceptar_invitacion");
  assert.equal(m.rpc[0][1].p_codigo, "ABCD1234");
  assert.equal(m.L.sesion().empresaId, "e1");
  console.log("✓ Invitación con sesión guardada pide confirmar y usa el código antes de elegir empresa");

  m = mundo({ hash: "#/invitacion/ABCD1234" });
  m.sesion = null;
  m.L.iniciar();
  await pausa();
  m.boton("#lg-correo").value = "nuevo@x.com";
  m.boton("#lg-clave").value = "clave1234";
  m.boton("#lg-unir").onclick();
  await pausa();
  assert.equal(m.registro.options.emailRedirectTo, "https://prueba.invalid/app?invitacion=ABCD1234");
  assert(!fs.readFileSync(path.join(__dirname, "../public/js/15-login.js"), "utf8").includes("\ufffd"));
  console.log("✓ Alta: confirmación vuelve a la app conservando invitación; texto sin mojibake");
}
main().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
