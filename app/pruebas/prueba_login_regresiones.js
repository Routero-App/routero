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
    setAttribute: function () {},
    getAttribute: function () {
      return null;
    },
    closest: function () {
      return null;
    },
    classList: { add: function () {}, remove: function () {}, toggle: function () {} },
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
  var m = { guardado: opc.guardado || new Map(), rpc: [], sesiones: [], escuchas: [], correo: "uno@x.com" },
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
    addEventListener: function (ev) {
      m.escuchas.push("window:" + ev);
    },
    document: {
      body: body,
      createElement: elemento,
      createElementNS: elemento,
      addEventListener: function (ev) {
        m.escuchas.push("document:" + ev);
      },
    },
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
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/15-clave.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/15-captcha.js"), "utf8"), ctx);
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
  assert.equal(m.L.sesion(), null, "the button first confirms that the password was saved (15-login.js exito)");
  await new Promise(function (ok) {
    setTimeout(ok, 700);
  });
  assert.equal(m.L.sesion().usuarioId, "u1");
  console.log("✓ Recuperación: getSession antes del evento no quita el formulario y guarda la clave");

  await pausa();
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
  await pausa();
  assert.equal(m.L.sesion().empresaId, "e1");
  var pedidas = function () {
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
  assert.equal(pedidas(), 0, "same, older or unknown version: nothing is fetched");
  await m.L.personalizacionLeida(4);
  assert.equal(pedidas(), 1, "a newer version announced by the read: one fetch");
  assert.equal(
    JSON.stringify(
      m.rpc.filter(function (r) {
        return r[0] === "routero_personalizacion";
      })[0][1]
    ),
    JSON.stringify({ p_empresa: "e1" })
  );
  console.log(
    "✓ Personalización: solo se vuelve a pedir cuando la versión de la lectura cambió; sin oyentes de volver a la pestaña ni reconexión"
  );

  // every page of one multi-page read announces the version: while the fetch for that version is in flight, the others share it
  var antes = pedidas(),
    liberar;
  m.esperaPers = new Promise(function (ok) {
    liberar = ok;
  });
  var paginas = [m.L.personalizacionLeida(5), m.L.personalizacionLeida(5), m.L.personalizacionLeida(5)];
  await pausa();
  assert.equal(pedidas() - antes, 1, "three pages of one read, one fetch");
  var otra = m.L.personalizacionLeida(6);
  await pausa();
  assert.equal(pedidas() - antes, 2, "another version is another fetch");
  liberar({ data: { version: 5, datos: {} } });
  await Promise.all(paginas.concat([otra]));
  m.esperaPers = null;
  await m.L.personalizacionLeida(5);
  assert.equal(pedidas() - antes, 3, "once finished, the guard is released: the next announcement fetches again");
  console.log("✓ Personalización: las páginas de una misma lectura comparten una sola petición por versión");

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

  /* invitations are matched by the signed-in email: no code, no link, no screen to type it */
  m = mundo({ hash: "#/invitacion/ABCD1234" });
  m.L.iniciar();
  await pausa();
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
    "una sola consulta al iniciar sesión, aunque tenga una empresa"
  );
  assert.equal(m.L.sesion().empresaId, "e1");
  console.log(
    "✓ El enlace #/invitacion/<código> ya no existe: se ignora; con una sola empresa se entra directo (y se consulta una vez)"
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
  await pausa();
  assert.equal(m.L.sesion().empresaId, "e1", "entra a su empresa aunque falle la consulta de invitaciones");
  assert.equal(m.avisos, 1, "queda un aviso en la consola");
  m = mundo();
  m.pendientesError = true;
  m.espera = Promise.resolve({ data: [] });
  m.ctx.console = { log: console.log, warn: function () {} };
  m.L.iniciar();
  await pausa();
  assert(
    m.boton("#lg-empresa"),
    "sin empresa y con la consulta fallida: pantalla de crear empresa, sin error bloqueante"
  );
  assert.equal(m.capa().querySelector("#lg-reint"), null);
  console.log("✓ Si falla routero_invitaciones_pendientes se entra igual (aviso en consola, sin invitaciones)");

  m = mundo();
  m.espera = Promise.resolve({ data: [] });
  m.L.iniciar();
  await pausa();
  var pend = m.rpc.filter(function (r) {
    return r[0] === "routero_invitaciones_pendientes";
  });
  assert.equal(pend.length, 1, "sin empresa se consultan las invitaciones del correo de la sesión");
  assert.equal(pend[0][1], undefined, "sin argumentos: el servidor usa el correo de la sesión");
  assert(m.boton("#lg-empresa"));
  assert(!m.capa().querySelector("#lg-unir") && !m.capa().querySelector("#lg-codigo"), "sin campo de código");
  console.log("✓ Sin empresa: consulta routero_invitaciones_pendientes sin argumentos y no hay campo de código");

  /* "Create account" with the company name blank (someone invited the person): only the user is created, nothing is saved or created */
  m = mundo();
  m.sesion = null;
  m.L.iniciar();
  await pausa();
  m.boton("#lg-crear").onclick();
  await pausa();
  m.boton("#lg-empresa").value = "";
  m.boton("#lg-correo").value = "invitado@x.com";
  m.boton("#lg-clave").value = "clave1234";
  m.boton("#lg-crear-ok").onclick();
  await pausa();
  assert.equal(m.registro.email, "invitado@x.com", "se registró sin pedir nombre de empresa");
  assert(
    !m.rpc.some(function (r) {
      return r[0] === "routero_crear_empresa";
    })
  );
  assert(
    ![...m.guardado.keys()].some(function (k) {
      return /empresa-pendiente/.test(k);
    }),
    "no se guarda un nombre de empresa vacío"
  );
  console.log("✓ Crear cuenta con la empresa en blanco: solo se crea el usuario (sin empresa, sin prueba gratis)");

  /* An expired or already used email link (tester, Dec 10: #error=access_denied&error_code=otp_expired…): sign-in says so, offers a
     new link, and the error leaves the address */
  m = mundo({
    hash: "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
  });
  m.sesion = null;
  var direcciones = [];
  m.ctx.history.replaceState = function (a, b, url) {
    direcciones.push(url);
  };
  m.L.iniciar();
  await pausa();
  var aviso = m.boton("#lg-error").textContent;
  assert.equal(aviso, m.ctx.LP.t("login.enlaceVencido"));
  assert.notEqual(aviso, "login.enlaceVencido", "the text exists");
  assert(m.boton("#lg-olvide"), "Forgot my password is right there");
  assert(!m.capa().querySelector("#lg-k1"), "not the new-password form");
  assert.deepEqual(direcciones, ["/app"], "the error leaves the address");
  console.log("✓ Enlace del correo vencido: el inicio de sesión lo dice y la dirección queda limpia");

  m = mundo();
  m.sesion = null;
  m.L.iniciar();
  await pausa();
  m.boton("#lg-crear").onclick();
  await pausa();
  m.boton("#lg-empresa").value = "Mi Empresa SA";
  m.boton("#lg-correo").value = "nuevo@x.com";
  m.boton("#lg-clave").value = "clave1234";
  m.boton("#lg-crear-ok").onclick();
  await pausa();
  assert.equal(m.registro.options.emailRedirectTo, "https://prueba.invalid/app");
  var fuente = fs.readFileSync(path.join(__dirname, "../public/js/15-login.js"), "utf8");
  assert(!fuente.includes("\ufffd"));
  assert(
    !/p_codigo|codigoPendiente|#\/invitacion|[?&]invitacion=/.test(fuente),
    "ningún rastro del código en el cliente"
  );
  console.log("✓ Alta: la confirmación vuelve a la app sin código; el cliente no conserva rastro del flujo por código");

  /* while the company's first read runs, the loading screen shows the app skeleton; it goes away once the company opens */
  m = mundo();
  var abrirListo;
  m.ctx.LP.syncEntidad.abrir = function () {
    return new Promise(function (ok) {
      abrirListo = ok;
    });
  };
  m.L.iniciar();
  await pausa();
  assert(abrirListo, "the first read is in flight");
  assert(
    m.capa().querySelector("#lg-esqueleto"),
    "the skeleton preview is on the loading screen while the first read runs"
  );
  abrirListo();
  await pausa();
  assert.equal(m.capa(), null, "the loading screen (and its skeleton) is gone once the company is open");
  console.log("✓ Carga de la empresa: esqueleto en pantalla mientras llega la primera lectura, y se va al abrir");
}
main().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
