/* Resend of the sign-up confirmation email (js/15-login.js), with a simulated DOM and Supabase: no connection, no real account.
   Covers: the "check your inbox" screen (new company and invitation), the "email not confirmed" sign-in error, the redirect,
   the 60 s cooldown (also after a redraw), one request for rapid taps, rate-limit / network / other errors (never raw server text),
   and that nothing about the email is stored. */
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

/* Minimal DOM: every element with an id inside an innerHTML string becomes a node (searchable at any depth) with its inner text. */
var DOM = require("./helper_fake_dom"),
  element = DOM.elemento;
function mundo(opts) {
  opts = opts || {};
  var m = { guardado: new Map(), reenvios: [], t: 1000000, correo: "uno@x.com", resend: "ok" },
    body = element("body");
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
        if (m.registroError) return { data: { user: null, session: null }, error: m.registroError };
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
    document: DOM.documento(body),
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
  ctx.crypto = globalThis.crypto;
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx, opts.idioma);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/02-preferences.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/15-password.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/00-splash.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/15-captcha.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/17-native.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/15-guest.js"), "utf8"), ctx);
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
async function newCompanyWithoutSession(m, email) {
  m.L.iniciar();
  await pause();
  m.nodo("#lg-crear").onclick();
  await pause();
  m.nodo("#lg-correo").value = email;
  m.nodo("#lg-crear-ok").onclick();
  await pause();
}

async function main() {
  /* 1) New company, "Confirm email" ON: no session -> check-inbox screen with the resend action */
  var m = mundo();
  await newCompanyWithoutSession(m, "Nueva@Correo.com");
  assert.equal(m.registro.email, "nueva@correo.com");
  assert(m.hay("#lg-reenviar"), "the check-your-email screen offers to resend");
  assert.match(
    m.capa().innerHTML,
    /<button type="button" class="lg-enlace" id="lg-reenviar"/,
    "it is a real button with the secondary action style"
  );
  assert.equal(m.nodo("#lg-reenviar").textContent, m.t_("login.reenviar"));
  assert.match(m.capa().innerHTML, /id="lg-reenvio-msg"[^>]*role="status"/, "the result is announced (role=status)");
  assert.equal(m.reenvios.length, 0, "opening the screen sends nothing");
  m.nodo("#lg-reenviar").onclick();
  await pause();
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
    "the message does not reveal whether the address exists or is already confirmed"
  );
  assert.equal(m.nodo("#lg-reenviar").getAttribute("aria-disabled"), "true");
  assert.match(m.nodo("#lg-reenviar").textContent, /60/);
  m.nodo("#lg-reenviar").onclick();
  m.nodo("#lg-reenviar").onclick();
  await pause();
  assert.equal(m.reenvios.length, 1, "within 60 s nothing is sent");
  console.log(
    "✓ New company without a session: check-your-email screen, resend with type signup, typed email and the same redirect; second tap sends nothing"
  );

  /* the cooldown survives a redraw of the screen; after 60 s it is available again */
  m.t += 20000;
  m.capa()._redib();
  await pause();
  assert(
    m.hay("#lg-reenviar") && m.nodo("#lg-reenviar").getAttribute("aria-disabled") === "true",
    "tras redibujar sigue la espera"
  );
  assert.match(m.nodo("#lg-reenviar").textContent, /40/);
  assert.equal(m.aviso(), m.t_("login.reenvioOk"), "the previous result is kept on redraw");
  m.nodo("#lg-reenviar").onclick();
  await pause();
  assert.equal(m.reenvios.length, 1);
  m.t += 41000;
  m.capa()._redib();
  await pause();
  assert.equal(m.nodo("#lg-reenviar").getAttribute("aria-disabled"), "false");
  assert.equal(m.nodo("#lg-reenviar").textContent, m.t_("login.reenviar"));
  m.nodo("#lg-reenviar").onclick();
  await pause();
  assert.equal(m.reenvios.length, 2);
  console.log("✓ The 60 s wait survives redrawing the screen and ends at 60 s");

  /* nothing about the email is stored */
  assert(!/correo\.com/i.test(m.todoLoGuardado()), m.todoLoGuardado());
  assert.deepEqual(Array.from(m.guardado.keys()), []);
  console.log("✓ The email is not stored in the tab, and neither is anything else");

  /* 2) rapid taps: one request while the first is in flight */
  m = mundo();
  m.resend = "lenta";
  await newCompanyWithoutSession(m, "rapido@x.com");
  var b = m.nodo("#lg-reenviar");
  b.onclick();
  b.onclick();
  b.onclick();
  await pause();
  assert.equal(m.reenvios.length, 1);
  m.soltar();
  await pause();
  assert.equal(m.aviso(), m.t_("login.reenvioOk"));
  console.log("✓ Fast taps: a single request");

  /* 3) rate limit */
  m = mundo();
  m.resend = "limite";
  await newCompanyWithoutSession(m, "limite@x.com");
  m.nodo("#lg-reenviar").onclick();
  await pause();
  assert.equal(m.error(), m.t_("login.reenvioLimite"));
  assert(!/security purposes|once every/i.test(m.error()) && m.aviso() === "");
  assert.equal(m.nodo("#lg-reenviar").getAttribute("aria-disabled"), "true", "after the limit the wait continues");
  console.log("✓ Server send limit: own message, no server text");

  /* 3b) the sign-up itself, when the server can't take more: the person is told it isn't their fault and keeps what they typed */
  for (var refusal of [
    { name: "AuthApiError", status: 429, code: "over_email_send_rate_limit", message: "email rate limit exceeded" },
    { name: "AuthRetryableFetchError", status: 504, message: "{}" },
  ]) {
    m = mundo();
    m.registroError = refusal;
    await newCompanyWithoutSession(m, "lleno@x.com");
    assert.equal(m.error(), m.t_("login.lleno"), String(refusal.status));
    assert.equal(m.nodo("#lg-correo").value, "lleno@x.com");
    assert(!m.hay("#lg-reenviar"), "nobody is sent to wait for an email that never left");
  }
  console.log("✓ Sign-up refused because the service is full: honest message, the form keeps its data");

  /* 4) network failure (returned or thrown): message, and retry allowed right away */
  for (var mode of ["red", "lanza"]) {
    m = mundo();
    m.resend = mode;
    await newCompanyWithoutSession(m, "red@x.com");
    m.nodo("#lg-reenviar").onclick();
    await pause();
    assert.equal(m.error(), m.t_("login.k"), mode);
    assert(!/fetch/i.test(m.error()));
    assert.equal(
      m.nodo("#lg-reenviar").getAttribute("aria-disabled"),
      "false",
      "without network the wait is not spent"
    );
    m.resend = "ok";
    m.nodo("#lg-reenviar").onclick();
    await pause();
    assert.equal(m.reenvios.length, 2);
    assert.equal(m.aviso(), m.t_("login.reenvioOk"));
    assert.equal(m.error(), "");
  }
  console.log("✓ Network failure: connection message and it can be retried right away");

  /* 5) other server errors: generic message, never the raw text */
  m = mundo();
  m.resend = "otro";
  await newCompanyWithoutSession(m, "otro@x.com");
  m.nodo("#lg-reenviar").onclick();
  await pause();
  assert.equal(m.error(), m.t_("login.m"));
  assert(!/smtp|interno/i.test(m.capa().innerHTML));
  console.log("✓ Other server error: generic message, never the raw text");

  /* 7) sign-in that fails because the email is not confirmed */
  m = mundo();
  m.entradaError = { message: "Email not confirmed", code: "email_not_confirmed", status: 400 };
  m.L.iniciar();
  await pause();
  assert(!m.hay("#lg-reenviar"), "before the error, resend is not offered");
  m.nodo("#lg-correo").value = "Pendiente@X.com";
  m.nodo("#lg-clave").value = "clave1234";
  m.nodo("#lg-entrar").onclick();
  await pause();
  assert.equal(m.error(), m.t_("login.3"));
  assert(m.hay("#lg-reenviar"), "login.3 ofrece reenviar");
  m.nodo("#lg-reenviar").onclick();
  await pause();
  assert.deepEqual(m.reenvios, [
    { type: "signup", email: "pendiente@x.com", options: { emailRedirectTo: "https://prueba.invalid/app" } },
  ]);
  assert.equal(m.aviso(), m.t_("login.reenvioOk"));
  m.capa()._redib();
  await pause();
  assert(
    m.hay("#lg-reenviar") && m.nodo("#lg-reenviar").getAttribute("aria-disabled") === "true",
    "after redraw it is still offered, with its wait"
  );
  assert(!/pendiente@x/i.test(m.todoLoGuardado()));
  console.log("✓ Sign in without confirming the email (login.3): offers to resend to the typed address");

  m = mundo();
  m.entradaError = { message: "Invalid login credentials", code: "invalid_credentials", status: 400 };
  m.L.iniciar();
  await pause();
  m.nodo("#lg-correo").value = "a@x.com";
  m.nodo("#lg-clave").value = "mala";
  m.nodo("#lg-entrar").onclick();
  await pause();
  assert.equal(m.error(), m.t_("login.2"));
  assert(!m.hay("#lg-reenviar"));
  console.log("✓ A wrong password does not offer to resend");

  /* 8) English: keys exist and read as expected */
  m = mundo({ idioma: "en" });
  await newCompanyWithoutSession(m, "en@x.com");
  assert.equal(m.nodo("#lg-reenviar").textContent, "Send the email again");
  m.nodo("#lg-reenviar").onclick();
  await pause();
  assert.match(m.aviso(), /^If this address has a sign-up waiting/);
  console.log("✓ English: resend texts");
}
main().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
