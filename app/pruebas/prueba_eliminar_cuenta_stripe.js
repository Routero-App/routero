"use strict";
// Borrar un negocio también termina su cobro en Stripe (política de privacidad §8; Matías, 30 nov 2026).
// Núcleo del worker (supabase/functions/_shared/borrado.mjs) y borrarEnStripe (stripe.mjs), sin red.
var assert = require("assert"),
  path = require("path"),
  url = require("url");
var raiz = path.join(__dirname, "../../supabase/functions/_shared");
async function main() {
  var nucleo = await import(url.pathToFileURL(path.join(raiz, "borrado.mjs")));
  var stripeMod = await import(url.pathToFileURL(path.join(raiz, "stripe.mjs")));

  function admin(b, llamadas) {
    return {
      rpc: async function (fn) {
        llamadas.push(fn);
        if (fn === "routero_borrado_tomar") return { data: b };
        if (fn === "routero_borrado_datos") b.estado = "datos_borrados";
        return {};
      },
      storage: {
        from: function () {
          return {
            remove: async function () {
              llamadas.push("remove");
              return {};
            },
          };
        },
      },
      auth: {
        admin: {
          deleteUser: async function () {
            llamadas.push("deleteUser");
            return {};
          },
        },
      },
    };
  }
  function trabajo(stripe) {
    return {
      id: "job",
      lease: "lease",
      tipo: "empresa",
      estado: "procesando",
      fotos: ["e/foto"],
      objetos_compartidos: [],
      stripe: stripe,
    };
  }

  // Sin clave de Stripe no se borra nada: el cobro no puede quedar activo para un negocio que ya no existe.
  var llamadas = [];
  await assert.rejects(
    nucleo.procesar(
      admin(trabajo([{ suscripcion: "sub_A1", cliente: "cus_A1" }]), llamadas),
      "job",
      async () => "h",
      null
    ),
    /STRIPE_SECRET_KEY/
  );
  assert(!llamadas.includes("remove") && !llamadas.includes("routero_borrado_datos"));
  console.log("✓ Sin clave de Stripe, un negocio con suscripción no se borra (el worker reintenta)");

  // Con clave: cancela la suscripción y borra el cliente ANTES de borrar fotos y datos.
  llamadas = [];
  var stripe = async function (ruta) {
    llamadas.push("stripe " + ruta);
    return {};
  };
  var r = await nucleo.procesar(
    admin(
      trabajo([
        { suscripcion: "sub_A1", cliente: "cus_A1" },
        { suscripcion: "sub_B2", cliente: null },
      ]),
      llamadas
    ),
    "job",
    async () => "h",
    stripe
  );
  assert.strictEqual(r.estado, "completo");
  assert.deepStrictEqual(
    llamadas.filter((l) => l.indexOf("stripe ") === 0),
    ["stripe subscriptions/sub_A1", "stripe customers/cus_A1", "stripe subscriptions/sub_B2"]
  );
  assert(llamadas.indexOf("stripe customers/cus_A1") < llamadas.indexOf("remove"));
  assert(llamadas.indexOf("stripe subscriptions/sub_B2") < llamadas.indexOf("routero_borrado_datos"));
  console.log(
    "✓ Cancela la suscripción y borra el cliente en Stripe antes de borrar fotos y datos; un cliente compartido no se toca"
  );

  // Un fallo de Stripe detiene el borrado; un negocio sin Stripe no necesita la clave.
  llamadas = [];
  await assert.rejects(
    nucleo.procesar(
      admin(trabajo([{ suscripcion: "sub_A1", cliente: null }]), llamadas),
      "job",
      async () => "h",
      async function () {
        throw new Error("Stripe caído");
      }
    ),
    /Stripe caído/
  );
  assert(!llamadas.includes("routero_borrado_datos"));
  llamadas = [];
  assert.strictEqual(
    (await nucleo.procesar(admin(trabajo([]), llamadas), "job", async () => "h", null)).estado,
    "completo"
  );
  llamadas = [];
  assert.strictEqual(
    (await nucleo.procesar(admin(trabajo(undefined), llamadas), "job", async () => "h", null)).estado,
    "completo"
  );
  console.log("✓ Un fallo de Stripe detiene el borrado; sin datos de Stripe se borra sin clave");

  // Ids con forma rara nunca llegan a la URL.
  await assert.rejects(
    nucleo.procesar(
      admin(trabajo([{ suscripcion: "sub_x/../../customers/cus_otro" }]), []),
      "job",
      async () => "h",
      stripe
    ),
    /inválida/
  );
  await assert.rejects(
    nucleo.procesar(admin(trabajo([{ cliente: "cus_a?expand=x" }]), []), "job", async () => "h", stripe),
    /inválido/
  );
  console.log("✓ Rechaza ids de Stripe con forma inválida");

  // borrarEnStripe: DELETE con la clave; 404 resource_missing = ya hecho (reintento seguro); otros errores fallan.
  var pedidos = [];
  function fetcher(status, cuerpo) {
    return async function (u, op) {
      pedidos.push([u, op]);
      return { ok: status < 300, status: status, json: async () => cuerpo };
    };
  }
  var hecho = await stripeMod.borrarEnStripe(
    fetcher(200, { id: "sub_A1", status: "canceled" }),
    "sk_test_x",
    "subscriptions/sub_A1"
  );
  assert.strictEqual(hecho.status, "canceled");
  assert.strictEqual(pedidos[0][0], "https://api.stripe.com/v1/subscriptions/sub_A1");
  assert.strictEqual(pedidos[0][1].method, "DELETE");
  assert.strictEqual(pedidos[0][1].headers.authorization, "Bearer sk_test_x");
  assert.deepStrictEqual(
    await stripeMod.borrarEnStripe(
      fetcher(404, { error: { code: "resource_missing", message: "No such customer" } }),
      "k",
      "customers/cus_A1"
    ),
    { ausente: true }
  );
  await assert.rejects(
    stripeMod.borrarEnStripe(fetcher(404, { error: { code: "otro", message: "x" } }), "k", "customers/cus_A1")
  );
  await assert.rejects(
    stripeMod.borrarEnStripe(fetcher(500, { error: { message: "caído" } }), "k", "customers/cus_A1"),
    /caído/
  );
  console.log("✓ borrarEnStripe: DELETE autenticado; lo que ya no existe cuenta como hecho, otros errores fallan");
}
main().catch((e) => {
  console.error("✗ " + e.stack);
  process.exitCode = 1;
});
