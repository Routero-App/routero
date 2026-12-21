"use strict";
// Deleting a business also ends its billing in Stripe (privacy policy §8; Matías, Nov 30 2026).
// Core of the worker (supabase/functions/_shared/borrado.mjs) and deleteInStripe (stripe.mjs), offline.
var assert = require("assert"),
  path = require("path"),
  url = require("url");
var root = path.join(__dirname, "../../supabase/functions/_shared");
async function main() {
  var core = await import(url.pathToFileURL(path.join(root, "borrado.mjs")));
  var stripeMod = await import(url.pathToFileURL(path.join(root, "stripe.mjs")));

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
  function work(stripe) {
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

  // Without a Stripe key nothing is deleted: billing can't stay active for a business that no longer exists.
  var calls = [];
  await assert.rejects(
    core.processDeletion(
      admin(work([{ suscripcion: "sub_A1", cliente: "cus_A1" }]), calls),
      "job",
      async () => "h",
      null
    ),
    /STRIPE_SECRET_KEY/
  );
  assert(!calls.includes("remove") && !calls.includes("routero_borrado_datos"));
  console.log("✓ Without a Stripe key, a business with a subscription is not deleted (the worker retries)");

  // With a key: cancels the subscription and deletes the customer BEFORE deleting photos and data.
  calls = [];
  var stripe = async function (route) {
    calls.push("stripe " + route);
    return {};
  };
  var r = await core.processDeletion(
    admin(
      work([
        { suscripcion: "sub_A1", cliente: "cus_A1" },
        { suscripcion: "sub_B2", cliente: null },
      ]),
      calls
    ),
    "job",
    async () => "h",
    stripe
  );
  assert.strictEqual(r.estado, "completo");
  assert.deepStrictEqual(
    calls.filter((l) => l.indexOf("stripe ") === 0),
    ["stripe subscriptions/sub_A1", "stripe customers/cus_A1", "stripe subscriptions/sub_B2"]
  );
  assert(calls.indexOf("stripe customers/cus_A1") < calls.indexOf("remove"));
  assert(calls.indexOf("stripe subscriptions/sub_B2") < calls.indexOf("routero_borrado_datos"));
  console.log(
    "✓ Cancels the subscription and deletes the customer in Stripe before deleting photos and data; a shared customer is not touched"
  );

  // A Stripe failure stops the deletion; a business without Stripe doesn't need the key.
  calls = [];
  await assert.rejects(
    core.processDeletion(
      admin(work([{ suscripcion: "sub_A1", cliente: null }]), calls),
      "job",
      async () => "h",
      async function () {
        throw new Error("Stripe caído");
      }
    ),
    /Stripe caído/
  );
  assert(!calls.includes("routero_borrado_datos"));
  calls = [];
  assert.strictEqual(
    (await core.processDeletion(admin(work([]), calls), "job", async () => "h", null)).estado,
    "completo"
  );
  calls = [];
  assert.strictEqual(
    (await core.processDeletion(admin(work(undefined), calls), "job", async () => "h", null)).estado,
    "completo"
  );
  console.log("✓ A Stripe failure stops the deletion; without Stripe data it deletes without a key");

  // Ids with an odd shape never reach the URL.
  await assert.rejects(
    core.processDeletion(
      admin(work([{ suscripcion: "sub_x/../../customers/cus_otro" }]), []),
      "job",
      async () => "h",
      stripe
    ),
    /inválida/
  );
  await assert.rejects(
    core.processDeletion(admin(work([{ cliente: "cus_a?expand=x" }]), []), "job", async () => "h", stripe),
    /inválido/
  );
  console.log("✓ Rejects Stripe ids with an invalid shape");

  // deleteInStripe: DELETE with the key; 404 resource_missing = already done (safe retry); other errors fail.
  var orders = [];
  function fetcher(status, body) {
    return async function (u, op) {
      orders.push([u, op]);
      return { ok: status < 300, status: status, json: async () => body };
    };
  }
  var done = await stripeMod.deleteInStripe(
    fetcher(200, { id: "sub_A1", status: "canceled" }),
    "sk_test_x",
    "subscriptions/sub_A1"
  );
  assert.strictEqual(done.status, "canceled");
  assert.strictEqual(orders[0][0], "https://api.stripe.com/v1/subscriptions/sub_A1");
  assert.strictEqual(orders[0][1].method, "DELETE");
  assert.strictEqual(orders[0][1].headers.authorization, "Bearer sk_test_x");
  assert.deepStrictEqual(
    await stripeMod.deleteInStripe(
      fetcher(404, { error: { code: "resource_missing", message: "No such customer" } }),
      "k",
      "customers/cus_A1"
    ),
    { ausente: true }
  );
  await assert.rejects(
    stripeMod.deleteInStripe(fetcher(404, { error: { code: "otro", message: "x" } }), "k", "customers/cus_A1")
  );
  await assert.rejects(
    stripeMod.deleteInStripe(fetcher(500, { error: { message: "caído" } }), "k", "customers/cus_A1"),
    /caído/
  );
  console.log("✓ deleteInStripe: authenticated DELETE; what no longer exists counts as done, other errors fail");
}
main().catch((e) => {
  console.error("✗ " + e.stack);
  process.exitCode = 1;
});
