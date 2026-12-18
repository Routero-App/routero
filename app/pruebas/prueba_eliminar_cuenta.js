"use strict";
var assert = require("assert"),
  fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var raiz = path.join(__dirname, "..");
async function main() {
  var nucleo = await import(require("url").pathToFileURL(path.join(raiz, "../supabase/functions/_shared/borrado.mjs")));
  var llamadas = [],
    storage = new Map([
      ["compartida", "foto"],
      ["empresa/foto", "borrar"],
    ]),
    propiedad = new Map([["compartida", "usuario"]]),
    fallo = false,
    authFallo = false;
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
  var tokensVistos = [],
    vaultCaido = false;
  var admin = {
    rpc: async function (fn, args) {
      llamadas.push(fn);
      // stands in for the database check against Vault (its SQL is tested in supabase/pruebas/pruebas_borrado_evento.sql)
      if (fn === "routero_borrado_worker_valido") {
        tokensVistos.push(args.p_token);
        return vaultCaido ? { error: { message: "vault caido" } } : { data: args.p_token === "secreto-de-prueba" };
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
            llamadas.push("copy");
            storage.set(z, storage.get(a));
            propiedad.set(z, null);
            return {};
          },
          remove: async function (ks) {
            llamadas.push("remove");
            ks.forEach(function (k) {
              storage.delete(k);
              propiedad.delete(k);
            });
            return {};
          },
          move: async function (a, z) {
            if (fallo) {
              fallo = false;
              return { error: { status: 503 } };
            }
            llamadas.push("move");
            storage.set(z, storage.get(a));
            storage.delete(a);
            propiedad.set(z, null);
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
          llamadas.push("deleteUser");
          return authFallo ? { error: { status: 503 } } : {};
        },
      },
    },
  };
  fallo = true;
  await assert.rejects(nucleo.procesar(admin, "job", async () => "huella"));
  assert(!storage.has("compartida"));
  assert(storage.has("__borrado/job/huella"));
  assert(!llamadas.includes("routero_borrado_datos"));
  await nucleo.procesar(admin, "job", async () => "huella");
  assert.strictEqual(storage.get("compartida"), "foto");
  assert.strictEqual(propiedad.get("compartida"), null);
  assert(!storage.has("empresa/foto"));
  assert(!storage.has("__borrado/job/huella"));
  assert(llamadas.indexOf("routero_borrado_datos") < llamadas.indexOf("deleteUser"));
  console.log(
    "✓ Storage por API: elimina empresa y conserva fotos compartidas sin propiedad Auth; recuperación tras fallo"
  );
  authFallo = true;
  llamadas = [];
  await assert.rejects(nucleo.procesar(admin, "job", async () => "huella"));
  assert(!llamadas.includes("routero_borrado_completar"));
  console.log("✓ Un fallo de Auth no marca la cuenta como eliminada");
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
          llamadas.push([fn, args]);
          return { data: { id: "job", estado: "pendiente", locales: ["empresa"] } };
        },
      };
    },
  };
  var handler = nucleo.crearHandler(op);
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
  tokensVistos = [];
  assert.strictEqual((await handler(req({ accion: "procesar" }, "", ""))).status, 403);
  assert.strictEqual((await handler(req({ accion: "procesar" }, "", "secreto-de-prueb"))).status, 403);
  assert.notStrictEqual((await handler(req({ accion: "procesar" }, "", "secreto-de-prueba"))).status, 403);
  assert.deepStrictEqual(tokensVistos, ["secreto-de-prueb", "secreto-de-prueba"]);
  vaultCaido = true;
  llamadas = [];
  var caido = await handler(req({ accion: "procesar" }, "", "secreto-de-prueba"));
  assert.notStrictEqual(caido.status, 200);
  assert(!llamadas.includes("routero_borrado_tomar"), "sin validar el token no se procesa");
  vaultCaido = false;
  llamadas = [];
  var resp = await handler(
    req(
      { accion: "solicitar", tipo: "cuenta", usuario: "VICTIMA", confirmacion: "ELIMINAR MI CUENTA", empresa: "AJENA" },
      "valido"
    )
  );
  assert.strictEqual(resp.status, 202);
  var args = llamadas.filter(Array.isArray).pop()[1];
  assert.strictEqual(args.p_empresa, null);
  assert(!("usuario" in args));
  assert.deepStrictEqual(
    llamadas.map((l) => l[0]),
    ["routero_solicitar_borrado"],
    "solicitar no debe procesar en línea"
  );
  console.log(
    "✓ Endpoint: getUser real, worker protegido, identidad derivada del JWT y respuesta aceptada sin afirmar completado ni procesar en línea (lo despierta el trigger)"
  );
  var sesionTab = { "routero-auth": "jwt", "routero:1a2b3c4d:empresa": "e" },
    llamadasLocal = [];
  var ctx = {
    console: console,
    sessionStorage: {
      clear: function () {
        Object.keys(sesionTab).forEach((k) => delete sesionTab[k]);
      },
    },
    LP: {
      pantallas: {},
      ui: {},
      util: { esc: (s) => String(s) },
      permisos: {},
      prefs: {
        descargar: function () {
          llamadasLocal.push("descargar");
        },
      },
      syncEntidad: {
        detener: function () {
          llamadasLocal.push("detener");
        },
      },
      datos: {
        iniciarSinEmpresa: async () => {
          llamadasLocal.push("vaciar");
        },
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  vm.runInContext(fs.readFileSync(path.join(raiz, "public/js/17-borrado-local.js"), "utf8"), ctx);
  await ctx.LP.borradoLocal({ locales: ["e"], usuario: "u", tipo: "empresa" });
  assert.deepStrictEqual(llamadasLocal, ["detener", "vaciar", "descargar"]);
  assert.deepStrictEqual(Object.keys(sesionTab), [], "nothing of this tab survives (session, chosen company)");
  console.log(
    "✓ Limpieza: detiene la sincronización, vacía la memoria y limpia la pestaña (nada queda en el dispositivo)"
  );
  vm.runInContext(fs.readFileSync(path.join(raiz, "public/js/17-cuenta.js"), "utf8"), ctx);
  var invocaciones = [];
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
        invocaciones.push(op);
        return { data: { id: "job", locales: ["e"] } };
      },
    },
  };
  await assert.rejects(ctx.LP.cuenta.pedir(sb, { tipo: "cuenta", usuario: "otra" }), /sesión cambió/);
  assert.strictEqual(invocaciones.length, 0);
  var trabajo = await ctx.LP.cuenta.pedir(sb, { tipo: "cuenta", usuario: "u", confirmacion: "ELIMINAR MI CUENTA" });
  assert.strictEqual(invocaciones[0].headers.Authorization, "Bearer token-actor");
  assert.strictEqual(trabajo.id, "job");
  console.log("✓ Cliente: captura token del actor, rechaza cambio de cuenta y devuelve la solicitud aceptada");

  // Confirm the account-deletion modal builds its body with DOM nodes (no HTML string, AGENTS.md rule 9).
  function nodoFalso(tag) {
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
  function buscarPor(nodo, pred) {
    if (!nodo) return null;
    if (pred(nodo)) return nodo;
    for (var i = 0; i < (nodo.children || []).length; i++) {
      var h = buscarPor(nodo.children[i], pred);
      if (h) return h;
    }
    return null;
  }
  var modalVisto = null;
  ctx.document = {
    createElement: nodoFalso,
    createDocumentFragment: function () {
      return nodoFalso("#fragment");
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
      modalVisto = op;
    },
  };
  var contCuenta = nodoFalso("div");
  ctx.LP.cuenta.pintar(contCuenta);
  var btnBorrar = buscarPor(contCuenta, (n) => n.id === "cu-borrar");
  assert(btnBorrar, "missing #cu-borrar button");
  btnBorrar.onclick();
  assert(modalVisto, "expected confirmation modal to open");
  assert.strictEqual(modalVisto.html, undefined, "confirmation modal must not pass raw HTML");
  assert(modalVisto.contenido && modalVisto.contenido.tag === "#fragment", "expected DOM DocumentFragment");
  assert(
    buscarPor(modalVisto.contenido, (n) => n.tag === "label" && n.htmlFor === "cu-frase"),
    "missing label"
  );
  assert(
    buscarPor(modalVisto.contenido, (n) => n.tag === "input" && n.id === "cu-frase"),
    "missing #cu-frase"
  );
  assert(
    buscarPor(modalVisto.contenido, (n) => n.tag === "p" && n.id === "cu-error" && n.attrs.role === "alert"),
    "missing #cu-error alert"
  );
  console.log("✓ Modal de eliminación: construido con DOM (sin html en texto), conserva #cu-frase y #cu-error");
}
main().catch((e) => {
  console.error("✗ " + e.stack);
  process.exitCode = 1;
});
