/* Resend of the sign-up confirmation email (js/15-login.js), with a simulated DOM and Supabase: no connection, no real account.
   Covers: the "check your inbox" screen (new company and invitation), the "email not confirmed" sign-in error, the redirect,
   the 60 s cooldown (also after a redraw), one request for rapid taps, rate-limit / network / other errors (never raw server text),
   and that nothing about the email is stored. */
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

/* Minimal DOM: every element with an id inside an innerHTML string becomes a node (searchable at any depth) with its inner text. */
function elemento() {
  var el = {
    hijos: {},
    value: "",
    attrs: {},
    textContent: "",
    addEventListener: function () {},
    removeEventListener: function () {},
    focus: function () {},
    setAttribute: function (k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute: function (k) {
      return k in this.attrs ? this.attrs[k] : null;
    },
    querySelector: function (q) {
      if (this.hijos[q]) return this.hijos[q];
      for (var k in this.hijos) {
        var r = this.hijos[k].querySelector(q);
        if (r) return r;
      }
      return null;
    },
    querySelectorAll: function () {
      return [];
    },
    appendChild: function (n) {
      n.parentNode = this;
      this.hijos["#" + n.id] = n;
    },
    removeChild: function (n) {
      delete this.hijos["#" + n.id];
      n.parentNode = null;
    },
  };
  Object.defineProperty(el, "innerHTML", {
    get: function () {
      return this.html || "";
    },
    set: function (h) {
      this.html = h;
      this.hijos = {};
      var re = /<[^>]*\bid="([^"]+)"[^>]*>([^<]*)/g,
        m;
      while ((m = re.exec(h))) {
        var n = elemento(),
          v = m[0].match(/value="([^"]*)"/);
        n.value = v ? v[1] : "";
        n.textContent = m[2];
        this.hijos["#" + m[1]] = n;
      }
    },
  });
  return el;
}
function mundo(opc) {
  opc = opc || {};
  var m = { guardado: new Map(), reenvios: [], t: 1000000, correo: "uno@x.com", resend: "ok" },
    body = elemento();
  m.sesion = null;
  var sb = {
    auth: {
      getSession: async function () {
        return { data: { session: m.sesion } };
      },
      onAuthStateChange: function (f) {
        m.evento = f;
      },
      signOut: async function () {},
      signInWithPassword: async function (args) {
        m.entrada = args;
        if (m.entradaError) return { data: { session: null }, error: m.entradaError };
        return { data: { session: null } };
      },
      signUp: async function (args) {
        m.registro = args;
        return { data: { user: { identities: [{}] }, session: null } };
      },
      resend: function (args) {
        m.reenvios.push(JSON.parse(JSON.stringify(args)));
        if (m.resend === "lenta")
          return new Promise(function (ok) {
            m.soltar = function () {
              ok({ data: { user: null, session: null }, error: null });
            };
          });
        if (m.resend === "limite")
          return Promise.resolve({
            data: {},
            error: {
              name: "AuthApiError",
              status: 429,
              code: "over_email_send_rate_limit",
              message: "For security purposes, you can only request this once every 60 seconds",
            },
          });
        if (m.resend === "red")
          return Promise.resolve({
            data: {},
            error: { name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" },
          });
        if (m.resend === "lanza") return Promise.reject(new TypeError("Failed to fetch"));
        if (m.resend === "otro")
          return Promise.resolve({
            data: {},
            error: {
              name: "AuthApiError",
              status: 500,
              code: "unexpected_failure",
              message: "smtp host mail.interno.example refused",
            },
          });
        return Promise.resolve({ data: { user: null, session: null }, error: null });
      },
    },
    rpc: async function () {
      return { data: [] };
    },
  };
  var ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    Date: {
      now: function () {
        return m.t;
      },
    },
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
        poner: function () {},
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
      },
      marca: { aplicar: function () {} },
      ui: { ir: function () {}, toast: function () {} },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx, opc.idioma);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/02-preferencias.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/15-login.js"), "utf8"), ctx);
  m.L = ctx.LP.login;
  m.ctx = ctx;
  m.t_ = function (k, p) {
    return ctx.LP.t(k, p);
  };
  m.capa = function () {
    return body.querySelector("#login");
  };
  m.nodo = function (id) {
    var b = m.capa().querySelector(id);
    assert(b, "falta " + id);
    return b;
  };
  m.hay = function (id) {
    return !!m.capa().querySelector(id);
  };
  m.error = function () {
    return m.nodo("#lg-error").textContent;
  };
  m.aviso = function () {
    return m.nodo("#lg-reenvio-msg").textContent;
  };
  m.todoLoGuardado = function () {
    return JSON.stringify(Array.from(m.guardado.entries()));
  };
  return m;
}
async function nuevaEmpresaSinSesion(m, correo) {
  m.L.iniciar();
  await pausa();
  m.nodo("#lg-crear").onclick();
  await pausa();
  m.nodo("#lg-empresa").value = "Mi Empresa SA";
  m.nodo("#lg-correo").value = correo;
  m.nodo("#lg-clave").value = "clave1234";
  m.nodo("#lg-crear-ok").onclick();
  await pausa();
}

async function main() {
  /* 1) New company, "Confirm email" ON: no session -> check-inbox screen with the resend action */
  var m = mundo();
  await nuevaEmpresaSinSesion(m, "Nueva@Correo.com");
  assert.equal(m.registro.email, "nueva@correo.com");
  assert(m.hay("#lg-reenviar"), "la pantalla de revisar el correo ofrece reenviar");
  assert.match(
    m.capa().innerHTML,
    /<button type="button" class="lg-enlace" id="lg-reenviar"/,
    "es un botón real con el estilo de las acciones secundarias"
  );
  assert.equal(m.nodo("#lg-reenviar").textContent, m.t_("login.reenviar"));
  assert.match(m.capa().innerHTML, /id="lg-reenvio-msg"[^>]*role="status"/, "el resultado se anuncia (role=status)");
  assert.equal(m.reenvios.length, 0, "abrir la pantalla no envía nada");
  m.nodo("#lg-reenviar").onclick();
  await pausa();
  assert.equal(m.reenvios.length, 1);
  assert.deepEqual(m.reenvios[0], {
    type: "signup",
    email: "nueva@correo.com",
    options: { emailRedirectTo: m.registro.options.emailRedirectTo },
  });
  assert.equal(m.registro.options.emailRedirectTo, "https://prueba.invalid/app");
  assert.equal(m.aviso(), m.t_("login.reenvioOk"));
  assert.equal(m.error(), "");
  assert(
    !/existe|already|confirmad/i.test(m.aviso()),
    "el mensaje no revela si la dirección existe o ya está confirmada"
  );
  assert.equal(m.nodo("#lg-reenviar").getAttribute("aria-disabled"), "true");
  assert.match(m.nodo("#lg-reenviar").textContent, /60/);
  m.nodo("#lg-reenviar").onclick();
  m.nodo("#lg-reenviar").onclick();
  await pausa();
  assert.equal(m.reenvios.length, 1, "dentro de los 60 s no se envía nada");
  console.log(
    "✓ Nueva empresa sin sesión: pantalla de revisar el correo, reenvío con tipo signup, correo escrito y el mismo redirect; segundo toque sin envío"
  );

  /* the cooldown survives a redraw of the screen; after 60 s it is available again */
  m.t += 20000;
  m.capa()._redib();
  await pausa();
  assert(
    m.hay("#lg-reenviar") && m.nodo("#lg-reenviar").getAttribute("aria-disabled") === "true",
    "tras redibujar sigue la espera"
  );
  assert.match(m.nodo("#lg-reenviar").textContent, /40/);
  assert.equal(m.aviso(), m.t_("login.reenvioOk"), "el resultado anterior se conserva al redibujar");
  m.nodo("#lg-reenviar").onclick();
  await pausa();
  assert.equal(m.reenvios.length, 1);
  m.t += 41000;
  m.capa()._redib();
  await pausa();
  assert.equal(m.nodo("#lg-reenviar").getAttribute("aria-disabled"), "false");
  assert.equal(m.nodo("#lg-reenviar").textContent, m.t_("login.reenviar"));
  m.nodo("#lg-reenviar").onclick();
  await pausa();
  assert.equal(m.reenvios.length, 2);
  console.log("✓ La espera de 60 s sobrevive a redibujar la pantalla y termina a los 60 s");

  /* nothing about the email is stored (only the pending company name that already existed) */
  assert(!/correo\.com/i.test(m.todoLoGuardado()), m.todoLoGuardado());
  assert.deepEqual(Array.from(m.guardado.keys()), ["routero:anon:empresa-pendiente"]);
  console.log("✓ El correo no se guarda en la pestaña (solo el nombre de la empresa pendiente, en sessionStorage)");

  /* 2) rapid taps: one request while the first is in flight */
  m = mundo();
  m.resend = "lenta";
  await nuevaEmpresaSinSesion(m, "rapido@x.com");
  var b = m.nodo("#lg-reenviar");
  b.onclick();
  b.onclick();
  b.onclick();
  await pausa();
  assert.equal(m.reenvios.length, 1);
  m.soltar();
  await pausa();
  assert.equal(m.aviso(), m.t_("login.reenvioOk"));
  console.log("✓ Toques rápidos: una sola petición");

  /* 3) rate limit */
  m = mundo();
  m.resend = "limite";
  await nuevaEmpresaSinSesion(m, "limite@x.com");
  m.nodo("#lg-reenviar").onclick();
  await pausa();
  assert.equal(m.error(), m.t_("login.reenvioLimite"));
  assert(!/security purposes|once every/i.test(m.error()) && m.aviso() === "");
  assert.equal(m.nodo("#lg-reenviar").getAttribute("aria-disabled"), "true", "tras el límite sigue la espera");
  console.log("✓ Límite de envíos del servidor: mensaje propio, sin texto del servidor");

  /* 4) network failure (returned or thrown): message, and retry allowed right away */
  for (var modo of ["red", "lanza"]) {
    m = mundo();
    m.resend = modo;
    await nuevaEmpresaSinSesion(m, "red@x.com");
    m.nodo("#lg-reenviar").onclick();
    await pausa();
    assert.equal(m.error(), m.t_("login.k"), modo);
    assert(!/fetch/i.test(m.error()));
    assert.equal(m.nodo("#lg-reenviar").getAttribute("aria-disabled"), "false", "sin red no se gasta la espera");
    m.resend = "ok";
    m.nodo("#lg-reenviar").onclick();
    await pausa();
    assert.equal(m.reenvios.length, 2);
    assert.equal(m.aviso(), m.t_("login.reenvioOk"));
    assert.equal(m.error(), "");
  }
  console.log("✓ Falla de red: mensaje de conexión y se puede reintentar enseguida");

  /* 5) other server errors: generic message, never the raw text */
  m = mundo();
  m.resend = "otro";
  await nuevaEmpresaSinSesion(m, "otro@x.com");
  m.nodo("#lg-reenviar").onclick();
  await pausa();
  assert.equal(m.error(), m.t_("login.m"));
  assert(!/smtp|interno/i.test(m.capa().innerHTML));
  console.log("✓ Otro error del servidor: mensaje genérico, nunca el texto crudo");

  /* 6) invitation path: same redirect as the sign-up (with the code) */
  m = mundo({ hash: "#/invitacion/ABCD1234" });
  m.L.iniciar();
  await pausa();
  m.nodo("#lg-correo").value = "Invitado@X.com";
  m.nodo("#lg-clave").value = "clave1234";
  m.nodo("#lg-unir").onclick();
  await pausa();
  assert(m.hay("#lg-reenviar"));
  m.nodo("#lg-reenviar").onclick();
  await pausa();
  assert.equal(m.reenvios.length, 1);
  assert.deepEqual(m.reenvios[0], {
    type: "signup",
    email: "invitado@x.com",
    options: { emailRedirectTo: "https://prueba.invalid/app?invitacion=ABCD1234" },
  });
  assert.equal(m.registro.options.emailRedirectTo, m.reenvios[0].options.emailRedirectTo);
  console.log("✓ Invitación: mismo redirect que el alta (conserva el código)");

  /* 7) sign-in that fails because the email is not confirmed */
  m = mundo();
  m.entradaError = { message: "Email not confirmed", code: "email_not_confirmed", status: 400 };
  m.L.iniciar();
  await pausa();
  assert(!m.hay("#lg-reenviar"), "antes del error no se ofrece reenviar");
  m.nodo("#lg-correo").value = "Pendiente@X.com";
  m.nodo("#lg-clave").value = "clave1234";
  m.nodo("#lg-entrar").onclick();
  await pausa();
  assert.equal(m.error(), m.t_("login.3"));
  assert(m.hay("#lg-reenviar"), "login.3 ofrece reenviar");
  m.nodo("#lg-reenviar").onclick();
  await pausa();
  assert.deepEqual(m.reenvios, [
    { type: "signup", email: "pendiente@x.com", options: { emailRedirectTo: "https://prueba.invalid/app" } },
  ]);
  assert.equal(m.aviso(), m.t_("login.reenvioOk"));
  m.capa()._redib();
  await pausa();
  assert(
    m.hay("#lg-reenviar") && m.nodo("#lg-reenviar").getAttribute("aria-disabled") === "true",
    "tras redibujar sigue ofreciéndose, con su espera"
  );
  assert(!/pendiente@x/i.test(m.todoLoGuardado()));
  console.log("✓ Entrar sin confirmar el correo (login.3): ofrece reenviar a la dirección escrita");

  m = mundo();
  m.entradaError = { message: "Invalid login credentials", code: "invalid_credentials", status: 400 };
  m.L.iniciar();
  await pausa();
  m.nodo("#lg-correo").value = "a@x.com";
  m.nodo("#lg-clave").value = "mala";
  m.nodo("#lg-entrar").onclick();
  await pausa();
  assert.equal(m.error(), m.t_("login.2"));
  assert(!m.hay("#lg-reenviar"));
  console.log("✓ Una contraseña incorrecta no ofrece reenviar");

  /* the same offer on the invitation screen when the person says "I already have an account" and is not confirmed */
  m = mundo({ hash: "#/invitacion/ABCD1234" });
  m.entradaError = { message: "Email not confirmed", code: "email_not_confirmed", status: 400 };
  m.L.iniciar();
  await pausa();
  m.nodo("#lg-correo").value = "viejo@x.com";
  m.nodo("#lg-clave").value = "clave1234";
  m.nodo("#lg-ya").checked = true;
  m.nodo("#lg-unir").onclick();
  await pausa();
  assert.equal(m.error(), m.t_("login.3"));
  assert(m.hay("#lg-reenviar"));
  m.nodo("#lg-reenviar").onclick();
  await pausa();
  assert.deepEqual(m.reenvios, [
    {
      type: "signup",
      email: "viejo@x.com",
      options: { emailRedirectTo: "https://prueba.invalid/app?invitacion=ABCD1234" },
    },
  ]);
  console.log("✓ Invitación con cuenta existente sin confirmar: también ofrece reenviar");

  /* 8) English: keys exist and read as expected */
  m = mundo({ idioma: "en" });
  await nuevaEmpresaSinSesion(m, "en@x.com");
  assert.equal(m.nodo("#lg-reenviar").textContent, "Send the email again");
  m.nodo("#lg-reenviar").onclick();
  await pausa();
  assert.match(m.aviso(), /^If this address has a sign-up waiting/);
  console.log("✓ Inglés: textos del reenvío");
}
main().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
