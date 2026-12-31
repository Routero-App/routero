/* Real login with simulated DOM and Supabase: no real connection or account. */
"use strict";
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
var pause = function () {
  return new Promise(function (ok) {
    setTimeout(ok, 5);
  });
};
var DOM = require("./helper_fake_dom"),
  element = DOM.elemento;
function mundo(opts) {
  opts = opts || {};
  var m = { guardado: opts.guardado || new Map(), rpc: [], sesiones: [], escuchas: [], correo: "uno@x.com" },
    body = element("body");
  m.sesion = { user: { id: opts.usuario || "u1", email: m.correo, user_metadata: {} } };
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
      if (fn === "routero_personalizacion" && m.esperaPers) return m.esperaPers; // a fetch that stays in flight
      if (fn === "routero_mis_preferencias") return { data: {} };
      if (fn === "routero_invitaciones_pendientes" && m.pendientesError)
        return { error: { message: "boom", code: "XX000" } };
      return { data: {} };
    },
  };
  var ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    location: {
      hash: opts.hash || "",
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
    addEventListener: function (ev) {
      m.escuchas.push("window:" + ev);
    },
    document: Object.assign(DOM.documento(body), {
      addEventListener: function (ev) {
        m.escuchas.push("document:" + ev);
      },
    }),
    ROUTERO: { url: "https://simulado.invalid", publishableKey: "fake" },
    supabase: {
      createClient: function () {
        return sb;
      },
    },
    LP: {
      impresion: { takeReturn: () => null },
      util: {},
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
        alLeerPagina: function () {},
        abrir: async function () {
          m.aperturas = (m.aperturas || 0) + 1;
        },
      },
      marca: { aplicar: function () {} },
      ui: { ir: function () {}, toast: function () {} },
    },
  };
  ctx.crypto = globalThis.crypto;
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/02-preferences.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/15-password.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/00-splash.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/15-captcha.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/17-native.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/15-guest.js"), "utf8"), ctx);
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
  await pause();
  assert(m.boton("#lg-k1"));
  assert.equal(m.rpc.length, 0);
  m.evento("PASSWORD_RECOVERY");
  await pause();
  m.boton("#lg-k1").value = "nueva1234";
  m.boton("#lg-k2").value = "nueva1234";
  m.boton("#lg-guardar").onclick();
  await pause();
  assert.equal(m.nuevaClave, "nueva1234");
  assert.equal(m.L.sesion(), null, "the button first confirms that the password was saved (15-login.js exito)");
  await new Promise(function (ok) {
    setTimeout(ok, 700);
  });
  assert.equal(m.L.sesion().usuarioId, "u1");
  console.log("✓ Recovery: getSession before the event does not remove the form and stores the password");

  await pause();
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
  var saved = m.guardado;
  m = mundo({ guardado: saved });
  m.fallo = { message: "TypeError: Failed to fetch", code: "" };
  m.L.iniciar();
  await pause();
  assert.equal(m.L.sesion(), null, "no network, no cache: the app does not enter");
  assert.match(m.capa().innerHTML, /No se pudo entrar/);
  m = mundo({ guardado: saved });
  m.fallo = { message: "permission denied", code: "42501", status: 403 };
  m.L.iniciar();
  await pause();
  assert.equal(m.L.sesion(), null);
  console.log("✓ Online only: without the server nobody enters (no cached memberships); 403 neither");

  m = mundo();
  m.ctx.LP.datos.config = function () {
    return { empresa: {}, marca: {}, personalizacionMeta: { empresaId: "e1", version: 3 } };
  };
  m.ctx.LP.pers = {
    normalizar: function (x) {
      return x;
    },
    refrescar: function () {},
    paraServidor: function (x) {
      return x;
    },
    esDeFabrica: function () {
      return true;
    },
  };
  m.L.iniciar();
  await pause();
  assert.equal(m.L.sesion().empresaId, "e1");
  var requested = function () {
    return m.rpc.filter(function (r) {
      return r[0] === "routero_personalizacion";
    }).length;
  };
  assert.ok(
    !m.escuchas.some(function (e) {
      return e === "document:visibilitychange" || e === "window:online";
    }),
    "the login does not refetch the personalization on tab return or reconnect: " + m.escuchas
  );
  await m.L.personalizacionLeida(3);
  await m.L.personalizacionLeida(2);
  await m.L.personalizacionLeida(undefined);
  assert.equal(requested(), 0, "same, older or unknown version: nothing is fetched");
  await m.L.personalizacionLeida(4);
  assert.equal(requested(), 1, "a newer version announced by the read: one fetch");
  assert.equal(
    JSON.stringify(
      m.rpc.filter(function (r) {
        return r[0] === "routero_personalizacion";
      })[0][1]
    ),
    JSON.stringify({ p_empresa: "e1" })
  );
  console.log(
    "✓ Customization: only requested again when the read's version changed; no tab-return or reconnect listeners"
  );

  // every page of one multi-page read announces the version: while the fetch for that version is in flight, the others share it
  var before = requested(),
    release;
  m.esperaPers = new Promise(function (ok) {
    release = ok;
  });
  var pages = [m.L.personalizacionLeida(5), m.L.personalizacionLeida(5), m.L.personalizacionLeida(5)];
  await pause();
  assert.equal(requested() - before, 1, "three pages of one read, one fetch");
  var other = m.L.personalizacionLeida(6);
  await pause();
  assert.equal(requested() - before, 2, "another version is another fetch");
  release({ data: { version: 5, datos: {} } });
  await Promise.all(pages.concat([other]));
  m.esperaPers = null;
  await m.L.personalizacionLeida(5);
  assert.equal(requested() - before, 3, "once finished, the guard is released: the next announcement fetches again");
  console.log("✓ Customization: the pages of one read share a single request per version");

  m = mundo();
  var resolve;
  m.espera = new Promise(function (ok) {
    resolve = ok;
  });
  m.L.iniciar();
  await pause();
  m.evento("SIGNED_OUT");
  await pause();
  resolve({ data: [{ empresa_id: "e1", empresa: "Vieja", rol: "dueno" }] });
  await pause();
  assert.equal(m.L.sesion(), null);
  assert(m.boton("#lg-entrar"));
  console.log("✓ SIGNED_OUT asks to sign in and ignores responses from the previous session");

  /* invitations are matched by the signed-in email: no code, no link, no screen to type it */
  m = mundo({ hash: "#/invitacion/ABCD1234" });
  m.L.iniciar();
  await pause();
  assert(
    !m.rpc.some(function (r) {
      return r[0] === "routero_aceptar_invitacion";
    })
  );
  assert.equal(
    m.rpc.filter(function (r) {
      return r[0] === "routero_invitaciones_pendientes";
    }).length,
    1,
    "a single query on sign-in, even with one company"
  );
  assert.equal(m.L.sesion().empresaId, "e1");
  console.log(
    "✓ The #/invitacion/<code> link no longer exists: it is ignored; with a single company it enters directly (and queries once)"
  );

  /* a failing pending-invitations call never blocks sign-in (it is only a warning; that sign-in has no invitations) */
  m = mundo();
  m.pendientesError = true;
  m.ctx.console = {
    log: console.log,
    warn: function () {
      m.avisos = (m.avisos || 0) + 1;
    },
  };
  m.L.iniciar();
  await pause();
  assert.equal(m.L.sesion().empresaId, "e1", "enters their company even if the invitations query fails");
  assert.equal(m.avisos, 1, "a notice stays in the console");
  m = mundo();
  m.pendientesError = true;
  m.espera = Promise.resolve({ data: [] });
  m.ctx.console = { log: console.log, warn: function () {} };
  m.L.iniciar();
  await pause();
  assert(m.boton("#lg-empresa"), "no company and the query failed: create-company screen, no blocking error");
  assert.equal(m.capa().querySelector("#lg-reint"), null);
  console.log("✓ If routero_invitaciones_pendientes fails it still enters (console notice, no invitations)");

  m = mundo();
  m.espera = Promise.resolve({ data: [] });
  m.L.iniciar();
  await pause();
  var pending = m.rpc.filter(function (r) {
    return r[0] === "routero_invitaciones_pendientes";
  });
  assert.equal(pending.length, 1, "with no company the invitations for the session's email are queried");
  assert.equal(pending[0][1], undefined, "no arguments: the server uses the session's email");
  assert(m.boton("#lg-empresa"));
  assert(!m.capa().querySelector("#lg-unir") && !m.capa().querySelector("#lg-codigo"), "no code field");
  console.log("✓ No company: queries routero_invitaciones_pendientes without arguments and there is no code field");

  /* "Create account" asks for the email only: the user is created with a password nobody sees, and no company */
  m = mundo();
  m.sesion = null;
  m.L.iniciar();
  await pause();
  m.boton("#lg-crear").onclick();
  await pause();
  assert(!m.capa().querySelector("#lg-empresa") && !m.capa().querySelector("#lg-clave"), "only the email");
  m.boton("#lg-correo").value = "invitado@x.com";
  m.boton("#lg-crear-ok").onclick();
  await pause();
  assert.equal(m.registro.email, "invitado@x.com", "signed up with the email alone");
  assert(m.registro.password.length > 30, "a random password that the person never sees");
  assert(
    !m.rpc.some(function (r) {
      return r[0] === "routero_crear_empresa";
    })
  );
  assert.deepEqual([...m.guardado.keys()], [], "nothing is written on the device");
  console.log("✓ Create account: only the user is created (no company, no free trial)");

  /* An expired or already used email link (tester, Dec 10: #error=access_denied&error_code=otp_expired…): sign-in says so, offers a
     new link, and the error leaves the address */
  m = mundo({
    hash: "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
  });
  m.sesion = null;
  var addresses = [];
  m.ctx.history.replaceState = function (a, b, url) {
    addresses.push(url);
  };
  m.L.iniciar();
  await pause();
  var notice = m.boton("#lg-error").textContent;
  assert.equal(notice, m.ctx.LP.t("login.enlaceVencido"));
  assert.notEqual(notice, "login.enlaceVencido", "the text exists");
  assert(m.boton("#lg-olvide"), "Forgot my password is right there");
  assert(!m.capa().querySelector("#lg-k1"), "not the new-password form");
  assert.deepEqual(addresses, ["/app"], "the error leaves the address");
  console.log("✓ Expired email link: the sign-in says so and the address is left clean");

  m = mundo();
  m.sesion = null;
  m.L.iniciar();
  await pause();
  m.boton("#lg-crear").onclick();
  await pause();
  m.boton("#lg-correo").value = "nuevo@x.com";
  m.boton("#lg-crear-ok").onclick();
  await pause();
  assert.equal(m.registro.options.emailRedirectTo, "https://prueba.invalid/app");
  var font = fs.readFileSync(path.join(__dirname, "../public/js/15-login.js"), "utf8");
  assert(!font.includes("\ufffd"));
  assert(!/p_codigo|codigoPendiente|#\/invitacion|[?&]invitacion=/.test(font), "no trace of the code on the client");
  console.log(
    "✓ Signup: the confirmation returns to the app without a code; the client keeps no trace of the code flow"
  );

  /* while the company's first read runs, the loading screen shows the app skeleton; it goes away once the company opens */
  m = mundo();
  var openReady;
  m.ctx.LP.syncEntidad.abrir = function () {
    return new Promise(function (ok) {
      openReady = ok;
    });
  };
  m.L.iniciar();
  await pause();
  assert(openReady, "the first read is in flight");
  assert(
    m.capa().querySelector("#lg-esqueleto"),
    "the skeleton preview is on the loading screen while the first read runs"
  );
  openReady();
  await pause();
  assert.equal(m.capa(), null, "the loading screen (and its skeleton) is gone once the company is open");
  console.log("✓ Company load: skeleton on screen while the first read arrives, and it goes away on open");
}
main().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
