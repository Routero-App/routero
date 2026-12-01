"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { randomUUID } = require("node:crypto");

async function prueba() {
  const estado = { proyecto: "https://piloto.supabase.co", usuario: "ipad", revision: 3, pendientes: [] };
  const llamadas = [];
  let remoto = { revision: 3, data: {} };
  let fallo = false;
  let conflicto = false;
  let disco = true;
  const ctx = {
    LP_SUPABASE: { url: "https://piloto.supabase.co", publishableKey: "publica" },
    document: { getElementById() {}, addEventListener() {} },
    addEventListener() {},
    setInterval() {},
    crypto: { randomUUID },
    AbortSignal,
    URL,
    supabase: {
      createClient: () => ({
        auth: { onAuthStateChange() {}, getSession: async () => ({ data: { session: { user: { id: "ipad" } } } }) },
        channel: () => ({
          on() {
            return this;
          },
          subscribe() {
            return this;
          },
        }),
        rpc: (nombre, args) => ({
          abortSignal: async () => {
            if (nombre === "lp_snapshot") return { data: remoto };
            llamadas.push(args);
            if (fallo) return { error: { message: "Desconectado" } };
            if (conflicto) return { data: { status: "conflict", revision: 5 } };
            remoto = { revision: 4, data: args.p_data };
            return { data: { status: "applied", revision: 4 } };
          },
        }),
      }),
    },
    LP: {
      datos: {
        estadoSync: () => estado,
        motor: () => "indexeddb",
        estado: () => (disco ? "guardado" : "error"),
        guardarAhora: async () => {},
        guardarSync: async () => {},
        aplicarSync() {
          assert.fail("No se debe reemplazar una edición pendiente");
        },
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  vm.runInContext(fs.readFileSync(require.resolve("../public/js/02-util.js"), "utf8"), ctx); // 03-sync.js uses LP.util.crearReintentos
  vm.runInContext(fs.readFileSync(require.resolve("../public/js/03-sync.js"), "utf8"), ctx);
  await ctx.LP.sync.abrir();
  await new Promise(setImmediate);
  ctx.LP.sync.encolar({ ventas: [{ id: "venta" }] });
  disco = false;
  await ctx.LP.sync.sincronizar();
  assert.equal(llamadas.length, 0);
  disco = true;
  fallo = true;
  await ctx.LP.sync.sincronizar();
  assert.equal(estado.pendientes.length, 1);
  fallo = false;
  await ctx.LP.sync.sincronizar();
  assert.equal(llamadas[0].p_id, llamadas[1].p_id);
  assert.equal(estado.revision, 4);
  assert.equal(estado.pendientes.length, 0);
  ctx.LP.sync.encolar({ ventas: [{ id: "otra" }] });
  conflicto = true;
  await ctx.LP.sync.sincronizar();
  assert.equal(estado.revision, 4);
  assert.equal(estado.pendientes.length, 1);
  assert.match(ctx.LP.sync.texto(), /Conflicto/);
  console.log("✓ Persistencia previa al envío, reintento y conservación del conflicto");
}
prueba().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
