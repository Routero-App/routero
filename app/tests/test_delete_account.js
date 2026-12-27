"use strict";
var assert = require("assert"),
  fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var root = path.join(__dirname, "..");
async function main() {
  var core = await import(require("url").pathToFileURL(path.join(root, "../supabase/functions/_shared/borrado.mjs")));
  var calls = [],
    storage = new Map([
      ["compartida", "foto"],
      ["empresa/foto", "borrar"],
    ]),
    property = new Map([["compartida", "usuario"]]),
    failure = false,
    authFailed = false;
  var b = {
    id: "job",
    usuario_id: "usuario",
    lease: "lease",
    tipo: "cuenta",
    estado: "procesando",
    fotos: ["empresa/foto"],
    objetos_compartidos: [{ bucket: "routero-fotos", name: "compartida" }],
  };
  function error404() {
    return { error: { statusCode: "404" } };
  }
  var seenTokens = [],
    vaultDown = false;
  var admin = {
    rpc: async function (fn, args) {
      calls.push(fn);
      // stands in for the database check against Vault (its SQL is tested in supabase/tests/test_event_deletion.sql)
      if (fn === "routero_borrado_worker_valido") {
        seenTokens.push(args.p_token);
        return vaultDown ? { error: { message: "vault caido" } } : { data: args.p_token === "secreto-de-prueba" };
      }
      if (fn === "routero_borrado_tomar") return { data: b };
      if (fn === "routero_borrado_objeto_listo") {
        b.objetos_compartidos = [];
        return {};
      }
      if (fn === "routero_borrado_datos") {
        b.estado = "datos_borrados";
        return {};
      }
      return {};
    },
    storage: {
      from: function (bucket) {
        assert.strictEqual(bucket, "routero-fotos");
        return {
          download: async function (k) {
            return storage.has(k) ? { data: storage.get(k) } : error404();
          },
          copy: async function (a, z) {
            calls.push("copy");
            storage.set(z, storage.get(a));
            property.set(z, null);
            return {};
          },
          remove: async function (ks) {
            calls.push("remove");
            ks.forEach(function (k) {
              storage.delete(k);
              property.delete(k);
            });
            return {};
          },
          move: async function (a, z) {
            if (failure) {
              failure = false;
              return { error: { status: 503 } };
            }
            calls.push("move");
            storage.set(z, storage.get(a));
            storage.delete(a);
            property.set(z, null);
            return {};
          },
        };
      },
    },
    auth: {
      admin: {
        deleteUser: async function (u, soft) {
          assert.strictEqual(u, "usuario");
          assert.strictEqual(soft, false);
          calls.push("deleteUser");
          return authFailed ? { error: { status: 503 } } : {};
        },
      },
    },
  };
  failure = true;
  await assert.rejects(core.processDeletion(admin, "job", async () => "huella"));
  assert(!storage.has("compartida"));
  assert(storage.has("__borrado/job/huella"));
  assert(!calls.includes("routero_borrado_datos"));
  await core.processDeletion(admin, "job", async () => "huella");
  assert.strictEqual(storage.get("compartida"), "foto");
  assert.strictEqual(property.get("compartida"), null);
  assert(!storage.has("empresa/foto"));
  assert(!storage.has("__borrado/job/huella"));
  assert(calls.indexOf("routero_borrado_datos") < calls.indexOf("deleteUser"));
  console.log(
    "✓ Storage by API: deletes the company and keeps shared photos without Auth ownership; recovery after failure"
  );
  authFailed = true;
  calls = [];
  await assert.rejects(core.processDeletion(admin, "job", async () => "huella"));
  assert(!calls.includes("routero_borrado_completar"));
  console.log("✓ An Auth failure does not mark the account as deleted");
  var op = {
    admin: admin,
    huella: async () => "hash",
    usuario: function (jwt) {
      return {
        auth: {
          getUser: async () =>
            jwt === "valido" ? { data: { user: { id: "usuario" } } } : { error: {}, data: { user: null } },
        },
        rpc: async function (fn, args) {
          calls.push([fn, args]);
          return { data: { id: "job", estado: "pendiente", locales: ["empresa"] } };
        },
      };
    },
  };
  var handler = core.createHandler(op);
  function req(body, token, worker) {
    return new Request("https://local.invalid", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: token ? "Bearer " + token : "",
        "x-routero-worker": worker || "",
      },
      body: JSON.stringify(body),
    });
  }
  assert.strictEqual((await handler(req({ accion: "solicitar", tipo: "cuenta" }))).status, 401);
  assert.strictEqual((await handler(req({ accion: "solicitar", tipo: "cuenta" }, "forjado"))).status, 401);
  assert.strictEqual((await handler(req({ accion: "procesar" }, "valido"))).status, 403);
  // The worker token is checked by the database against Vault (one source of truth, Dec 17); an empty header never asks
  seenTokens = [];
  assert.strictEqual((await handler(req({ accion: "procesar" }, "", ""))).status, 403);
  assert.strictEqual((await handler(req({ accion: "procesar" }, "", "secreto-de-prueb"))).status, 403);
  assert.notStrictEqual((await handler(req({ accion: "procesar" }, "", "secreto-de-prueba"))).status, 403);
  assert.deepStrictEqual(seenTokens, ["secreto-de-prueb", "secreto-de-prueba"]);
  vaultDown = true;
  calls = [];
  var down = await handler(req({ accion: "procesar" }, "", "secreto-de-prueba"));
  assert.notStrictEqual(down.status, 200);
  assert(!calls.includes("routero_borrado_tomar"), "without validating the token nothing is processed");
  vaultDown = false;
  calls = [];
  var resp = await handler(
    req(
      { accion: "solicitar", tipo: "cuenta", usuario: "VICTIMA", confirmacion: "ELIMINAR MI CUENTA", empresa: "AJENA" },
      "valido"
    )
  );
  assert.strictEqual(resp.status, 202);
  var args = calls.filter(Array.isArray).pop()[1];
  assert.strictEqual(args.p_empresa, null);
  assert(!("usuario" in args));
  assert.deepStrictEqual(
    calls.map((l) => l[0]),
    ["routero_solicitar_borrado"],
    "request must not process inline"
  );
  console.log(
    "✓ Endpoint: real getUser, protected worker, identity derived from the JWT and accepted response without claiming completion or processing inline (the trigger wakes it)"
  );
  var tabSession = { "routero-auth": "jwt", "routero:1a2b3c4d:empresa": "e" },
    localCalls = [];
  var ctx = {
    console: console,
    sessionStorage: {
      clear: function () {
        Object.keys(tabSession).forEach((k) => delete tabSession[k]);
      },
    },
    LP: {
      pantallas: {},
      ui: {},
      util: {},
      permisos: {},
      nativo: {
        borrarGuardado: async function () {
          localCalls.push("telefono");
        },
      },
      prefs: {
        descargar: function () {
          localCalls.push("descargar");
        },
      },
      syncEntidad: {
        detener: function () {
          localCalls.push("detener");
        },
      },
      datos: {
        iniciarSinEmpresa: async () => {
          localCalls.push("vaciar");
        },
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, "public/js/17-local-wipe.js"), "utf8"), ctx);
  await ctx.LP.localWipe({ locales: ["e"], usuario: "u", tipo: "empresa" });
  assert.deepStrictEqual(localCalls, ["detener", "vaciar", "telefono", "descargar"]);
  assert.deepStrictEqual(Object.keys(tabSession), [], "nothing of this tab survives (session, chosen company)");
  console.log("✓ Cleanup: stops sync, empties memory and clears the tab (nothing stays on the device)");
  vm.runInContext(fs.readFileSync(path.join(root, "public/js/17-account.js"), "utf8"), ctx);
  var invocations = [];
  var sb = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "token-actor" } } }),
      getUser: async (token) => {
        assert.strictEqual(token, "token-actor");
        return { data: { user: { id: "u" } } };
      },
    },
    functions: {
      invoke: async (fn, op) => {
        invocations.push(op);
        return { data: { id: "job", locales: ["e"] } };
      },
    },
  };
  await assert.rejects(ctx.LP.cuenta.pedir(sb, { tipo: "cuenta", usuario: "otra" }), /sesión cambió/);
  assert.strictEqual(invocations.length, 0);
  var work = await ctx.LP.cuenta.pedir(sb, { tipo: "cuenta", usuario: "u", confirmacion: "ELIMINAR MI CUENTA" });
  assert.strictEqual(invocations[0].headers.Authorization, "Bearer token-actor");
  assert.strictEqual(work.id, "job");
  console.log("✓ Client: captures the actor's token, rejects an account switch and returns the accepted request");

  // Confirm the account-deletion modal builds its body with DOM nodes (no HTML string, AGENTS.md rule 9).
  function fakeNode(tag) {
    var n = {
      tag: tag,
      id: "",
      className: "",
      textContent: "",
      htmlFor: "",
      type: "",
      href: "",
      target: "",
      rel: "",
      attrs: {},
      children: [],
      classList: {
        add: function () {
          Array.prototype.push.apply(n.children_cls || (n.children_cls = []), arguments);
        },
      },
      setAttribute: function (k, v) {
        n.attrs[k] = v;
      },
      append: function () {
        Array.prototype.push.apply(n.children, arguments);
      },
      appendChild: function (c) {
        n.children.push(c);
        return c;
      },
    };
    return n;
  }
  function searchBy(node, def) {
    if (!node) return null;
    if (def(node)) return node;
    for (var i = 0; i < (node.children || []).length; i++) {
      var h = searchBy(node.children[i], def);
      if (h) return h;
    }
    return null;
  }
  var modalSeen = null;
  ctx.document = {
    createElement: fakeNode,
    createDocumentFragment: function () {
      return fakeNode("#fragment");
    },
    createTextNode: function (t) {
      return { tag: "#text", textContent: t };
    },
  };
  ctx.LP.login = {
    sesion: () => ({ usuarioId: "u", empresaId: "e", correo: "persona@x.com", empresa: "Ejemplo" }),
  };
  ctx.LP.permisos = { puede: () => false };
  ctx.LP.ui = {
    modal: function (op) {
      modalSeen = op;
    },
  };
  var accountCount = fakeNode("div");
  ctx.LP.cuenta.pintar(accountCount);
  var btnDelete = searchBy(accountCount, (n) => n.id === "cu-borrar");
  assert(btnDelete, "missing #cu-borrar button");
  btnDelete.onclick();
  assert(modalSeen, "expected confirmation modal to open");
  assert.strictEqual(modalSeen.html, undefined, "confirmation modal must not pass raw HTML");
  assert(modalSeen.contenido && modalSeen.contenido.tag === "#fragment", "expected DOM DocumentFragment");
  assert(
    searchBy(modalSeen.contenido, (n) => n.tag === "label" && n.htmlFor === "cu-frase"),
    "missing label"
  );
  assert(
    searchBy(modalSeen.contenido, (n) => n.tag === "input" && n.id === "cu-frase"),
    "missing #cu-frase"
  );
  assert(
    searchBy(modalSeen.contenido, (n) => n.tag === "p" && n.id === "cu-error" && n.attrs.role === "alert"),
    "missing #cu-error alert"
  );
  console.log("✓ Deletion modal: built with the DOM (no HTML in text), keeps #cu-frase and #cu-error");
}
main().catch((e) => {
  console.error("✗ " + e.stack);
  process.exitCode = 1;
});
