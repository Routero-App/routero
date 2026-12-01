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
  var admin = {
    rpc: async function (fn, args) {
      llamadas.push(fn);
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
  var esperadas = [],
    op = {
      admin: admin,
      workerToken: "secreto-de-prueba",
      huella: async () => "hash",
      esperar: function (p) {
        esperadas.push(p);
      },
      error: function () {},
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
  // S-11: el token del worker se compara en tiempo constante (huellas), sin aceptar vacíos, prefijos ni otro largo
  assert(await nucleo.tokenIgual("secreto-de-prueba", "secreto-de-prueba"));
  for (var mal of [
    "",
    "secreto-de-prueba ",
    "secreto-de-prueb",
    "SECRETO-DE-PRUEBA",
    "otro-secreto-xx",
    null,
    undefined,
  ])
    assert(!(await nucleo.tokenIgual(mal, "secreto-de-prueba")), "token malo aceptado: " + mal);
  assert(!(await nucleo.tokenIgual("", "")));
  assert.strictEqual((await handler(req({ accion: "procesar" }, "", ""))).status, 403);
  assert.strictEqual((await handler(req({ accion: "procesar" }, "", "secreto-de-prueb"))).status, 403);
  assert.notStrictEqual((await handler(req({ accion: "procesar" }, "", "secreto-de-prueba"))).status, 403);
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
  await Promise.all(esperadas);
  console.log(
    "✓ Endpoint: getUser real, worker protegido, identidad derivada del JWT y respuesta aceptada sin afirmar completado"
  );
  var datos = {
      "routero:emp:e:config": "datos",
      "routero:emp:otra:cola": "pendientes",
      "routero:perfil:e:u": "perfil",
      "routero:membresias:u": "mem",
      "lapopular:clientes": "piloto",
      "routero:borrado:u": "job",
    },
    borradas = [];
  var local = {
    get length() {
      return Object.keys(datos).length;
    },
    key: (i) => Object.keys(datos)[i],
    removeItem: (k) => {
      delete datos[k];
    },
    setItem: (k, v) => {
      datos[k] = v;
    },
    getItem: (k) => datos[k] || null,
  };
  var ctx = {
    console: console,
    localStorage: local,
    indexedDB: {
      deleteDatabase: function (n) {
        borradas.push(n);
        var r = {};
        setTimeout(() => r.onsuccess(), 0);
        return r;
      },
    },
    LP: {
      pantallas: {},
      ui: {},
      util: { esc: (s) => String(s) },
      permisos: {},
      syncEntidad: {
        detener: function () {
          llamadas.push("detener");
        },
      },
      datos: {
        cerrarParaBorrado: async () => {
          llamadas.push("cerrar");
        },
      },
      fotosStorage: {
        borrarDeEmpresas: async function (ids) {
          assert.deepStrictEqual(Array.from(ids), ["e"]);
        },
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  vm.runInContext(fs.readFileSync(path.join(raiz, "public/js/17-borrado-local.js"), "utf8"), ctx);
  await ctx.LP.borradoLocal({ locales: ["e"], usuario: "u", tipo: "empresa" });
  assert.deepStrictEqual(borradas, ["routero-emp-e"]);
  assert(datos["lapopular:clientes"]);
  assert(datos["routero:emp:otra:cola"]);
  assert(!datos["routero:emp:e:config"]);
  console.log("✓ Limpieza de empresa: cierra almacenamiento/sync, borra su copia y conserva piloto y otra empresa");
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
  await ctx.LP.cuenta.pedir(sb, { tipo: "cuenta", usuario: "u", confirmacion: "ELIMINAR MI CUENTA" });
  assert.strictEqual(invocaciones[0].headers.Authorization, "Bearer token-actor");
  assert(JSON.parse(datos["routero:borrado:u"]).id === "job");
  console.log("✓ Cliente: captura token del actor, rechaza cambio de cuenta y persiste limpieza recuperable");
}
main().catch((e) => {
  console.error("✗ " + e.stack);
  process.exitCode = 1;
});
