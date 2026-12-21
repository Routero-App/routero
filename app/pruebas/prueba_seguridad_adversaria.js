/* pruebas/prueba_seguridad_adversaria.js — Suite de pruebas adversarias (Zero-Trust), sin red:
   URLs, hashes, redirecciones, codificación malformada, contaminación de prototipo, CSV/DDE,
   límites de bytes, CORS estricto, verbos HTTP, allowlists de claves, UUIDs y timeouts en Edge Functions.
   Uso: node pruebas/prueba_seguridad_adversaria.js */
"use strict";
var assert = require("assert"),
  fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  urlMod = require("url");

var ok = 0,
  bad = 0,
  queue = [];
function prueba(n, f) {
  queue.push([n, f]);
}

function cargarUtil() {
  var ctx = {
    window: {
      LP: {
        t: function (k) {
          return k;
        },
        i18n: {
          vivo: function (f) {
            return f();
          },
        },
      },
    },
    console: console,
    URL: URL,
    decodeURIComponent: decodeURIComponent,
    encodeURIComponent: encodeURIComponent,
    Date: Date,
    Math: Math,
    Number: Number,
    String: String,
    Boolean: Boolean,
    Array: Array,
    Object: Object,
    RegExp: RegExp,
    Error: Error,
    JSON: JSON,
    isNaN: isNaN,
    isFinite: isFinite,
    parseInt: parseInt,
    parseFloat: parseFloat,
  };
  ctx.globalThis = ctx;
  ctx.window.window = ctx.window;
  var src = fs.readFileSync(path.join(__dirname, "..", "public", "js", "02-util.js"), "utf8");
  vm.runInNewContext(src, ctx, { filename: "02-util.js" });
  return ctx.window.LP.util;
}

(async function () {
  var U = cargarUtil();
  var S = await import(urlMod.pathToFileURL(path.join(__dirname, "..", "..", "supabase/functions/_shared/stripe.mjs")));
  var B = await import(
    urlMod.pathToFileURL(path.join(__dirname, "..", "..", "supabase/functions/_shared/borrado.mjs"))
  );

  var APP = "https://app.routerodispatch.com";
  var COMPANY = "ec000000-0000-0000-0000-000000000001";

  function fakeSb(responses) {
    var customer = {
      rpc: async function (n, a) {
        var r = responses[n];
        return typeof r === "function" ? r(a) : r || { data: null };
      },
    };
    return {
      usuario: function () {
        return customer;
      },
    };
  }

  // ==================== 1. Client URL, Hash, JSON, Prototype & CSV Hardening ====================
  prueba("util: decodeURISeguro nunca lanza con secuencias % malformadas", function () {
    assert.strictEqual(U.decodeURISeguro("%E0%A4%A"), "%E0%A4%A");
    assert.strictEqual(U.decodeURISeguro("%ZZ"), "%ZZ");
    assert.strictEqual(U.decodeURISeguro("%"), "%");
    assert.strictEqual(U.decodeURISeguro("hola%20mundo"), "hola mundo");
    assert.strictEqual(U.decodeURISeguro(""), "");
  });

  prueba("util: claveSegura bloquea prototype pollution", function () {
    assert.strictEqual(U.claveSegura("__proto__"), false);
    assert.strictEqual(U.claveSegura("constructor"), false);
    assert.strictEqual(U.claveSegura("prototype"), false);
    assert.strictEqual(U.claveSegura(""), false);
    assert.strictEqual(U.claveSegura("nombre"), true);
    assert.strictEqual(U.claveSegura("precio_venta"), true);
  });

  prueba("util: rutaHashSegura bloquea open redirects, javascript:, tokens y caracteres de control", function () {
    assert.strictEqual(U.rutaHashSegura("//evil.example/x"), "/inicio");
    assert.strictEqual(U.rutaHashSegura("javascript:alert(1)"), "/inicio");
    assert.strictEqual(U.rutaHashSegura("#type=recovery&access_token=abc"), "/inicio");
    assert.strictEqual(U.rutaHashSegura("#/inicio?type=recovery"), "/inicio");
    assert.strictEqual(U.rutaHashSegura("#/ventas\\evil"), "/inicio");
    assert.strictEqual(U.rutaHashSegura("#/ventas\u0000x"), "/inicio");
    assert.strictEqual(U.rutaHashSegura("#https://evil.example"), "/inicio");
    assert.strictEqual(U.rutaHashSegura("ventas/123"), "/inicio");
    assert.strictEqual(U.rutaHashSegura("#/ventas/123?tab=pagos"), "/ventas/123?tab=pagos");
  });

  prueba("util: urlHttpsPermitida rechaza subdominio falso, credenciales y http:", function () {
    assert.strictEqual(
      U.urlHttpsPermitida("https://checkout.stripe.com.evil.example/s", ["checkout.stripe.com"]),
      false
    );
    assert.strictEqual(U.urlHttpsPermitida("https://user:pass@checkout.stripe.com/s", ["checkout.stripe.com"]), false);
    assert.strictEqual(U.urlHttpsPermitida("http://checkout.stripe.com/s", ["checkout.stripe.com"]), false);
    assert.strictEqual(U.urlHttpsPermitida("javascript:alert(1)", ["checkout.stripe.com"]), false);
    assert.strictEqual(U.urlHttpsPermitida("https://checkout.stripe.com/c/pay/cs_123", ["checkout.stripe.com"]), true);
  });

  prueba("util: leerJsonSeguro rechaza __proto__, constructor y prototype en cualquier profundidad", function () {
    assert.throws(function () {
      U.leerJsonSeguro('{"__proto__":{"admin":true}}');
    });
    assert.throws(function () {
      U.leerJsonSeguro('{"a":{"constructor":{"prototype":{"x":1}}}}');
    });
    assert.throws(function () {
      U.leerJsonSeguro('[{"prototype":{"x":1}}]');
    });
    var clean = U.leerJsonSeguro('{"ok":true,"items":[1,2]}');
    assert.strictEqual(clean.ok, true);
    assert.strictEqual(clean.items.length, 2);
  });

  prueba("util: celdaSegura neutraliza fórmulas CSV/DDE incluso con espacios previos", function () {
    assert.strictEqual(U.celdaSegura("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
    assert.strictEqual(U.celdaSegura("   =1+1"), "'   =1+1");
    assert.strictEqual(U.celdaSegura("+SUM(A1:A2)"), "'+SUM(A1:A2)");
    assert.strictEqual(U.celdaSegura("@IMPORTXML(1)"), "'@IMPORTXML(1)");
    assert.strictEqual(U.celdaSegura("|cmd"), "'|cmd");
    assert.strictEqual(U.celdaSegura("\t=1+1"), "'\t=1+1");
    assert.strictEqual(U.celdaSegura("\r=1+1"), "'\r=1+1");
    // Números negativos y teléfonos legítimos se conservan intactos
    assert.strictEqual(U.celdaSegura("-12.50"), "-12.50");
    assert.strictEqual(U.celdaSegura("+1 (215) 555-0142"), "+1 (215) 555-0142");
  });

  // ==================== 2. Stripe Edge Function Hardening ====================
  prueba(
    "stripe persona: 405+Allow, CORS estricto, 413 bytes, allowlist de claves, __proto__ y cabeceras",
    async function () {
      var h = S.crearHandlerPersona({
        tipo: "checkout",
        usuario: fakeSb({}).usuario,
        fetcher: async function () {
          throw new Error("no debe llamar a Stripe");
        },
        stripeClave: "sk_test_1",
        appUrl: APP,
      });

      var rGet = await h(new Request("https://x.supabase.co/functions/v1/f", { method: "GET" }));
      assert.strictEqual(rGet.status, 405);
      assert.strictEqual(rGet.headers.get("allow"), "POST, OPTIONS");
      assert.strictEqual(rGet.headers.get("x-content-type-options"), "nosniff");
      assert.strictEqual(rGet.headers.get("cache-control"), "no-store");

      var rOpt = await h(
        new Request("https://x.supabase.co/functions/v1/f", {
          method: "OPTIONS",
          headers: { origin: "https://evil.example" },
        })
      );
      assert.strictEqual(rOpt.status, 204);
      assert.strictEqual(rOpt.headers.get("access-control-allow-origin"), null);

      var rEvilPost = await h(
        new Request("https://x.supabase.co/functions/v1/f", {
          method: "POST",
          headers: { origin: "https://evil.example", authorization: "Bearer tok", "content-type": "application/json" },
          body: "{}",
        })
      );
      assert.strictEqual(rEvilPost.status, 403);

      var large = '{"x":"' + "a".repeat(20000) + '"}';
      var rBig = await h(
        new Request("https://x.supabase.co/functions/v1/f", {
          method: "POST",
          headers: { origin: APP, authorization: "Bearer tok", "content-type": "application/json" },
          body: large,
        })
      );
      assert.strictEqual(rBig.status, 413);

      var rExtra = await h(
        new Request("https://x.supabase.co/functions/v1/f", {
          method: "POST",
          headers: { origin: APP, authorization: "Bearer tok", "content-type": "application/json" },
          body: JSON.stringify({ empresa_id: COMPANY, plan_id: "distribucion", ciclo: "mensual", admin: true }),
        })
      );
      assert.strictEqual(rExtra.status, 400);

      var rProto = await h(
        new Request("https://x.supabase.co/functions/v1/f", {
          method: "POST",
          headers: { origin: APP, authorization: "Bearer tok", "content-type": "application/json" },
          body: '{"empresa_id":"' + COMPANY + '","__proto__":{"x":1}}',
        })
      );
      assert.strictEqual(rProto.status, 400);
    }
  );

  prueba("stripe persona: TimeoutError en fetch hacia Stripe responde 504 (checkout y portal)", async function () {
    var timeoutFetch = async function () {
      var err = new Error("timeout");
      err.name = "TimeoutError";
      throw err;
    };
    var hCheckout = S.crearHandlerPersona({
      tipo: "checkout",
      usuario: fakeSb({
        routero_checkout_datos: {
          data: {
            empresa_id: COMPANY,
            empresa: "Test",
            plan_id: "distribucion",
            ciclo: "mensual",
            stripe_price_id: "price_1",
            precio_plan: "price_1",
            precio_persona: "price_2",
            extras: 0,
            cliente: "cus_1",
            asistencia: false,
            prueba_usada: true,
            correo: "a@b.com",
            moneda: "usd",
            importe_centavos: 6900,
          },
        },
      }).usuario,
      fetcher: timeoutFetch,
      stripeClave: "sk_test_1",
      appUrl: APP,
    });
    var rCheckout = await hCheckout(
      new Request("https://x.supabase.co/functions/v1/f", {
        method: "POST",
        headers: { origin: APP, authorization: "Bearer tok", "content-type": "application/json" },
        body: JSON.stringify({
          empresa_id: COMPANY,
          plan_id: "distribucion",
          ciclo: "mensual",
          consentimiento: { terminos: true, privacidad: true, recurrente: true },
        }),
      })
    );
    assert.strictEqual(rCheckout.status, 504);

    var hPortal = S.crearHandlerPersona({
      tipo: "portal",
      usuario: fakeSb({
        routero_portal_datos: { data: { cliente: "cus_1" } },
      }).usuario,
      fetcher: timeoutFetch,
      stripeClave: "sk_test_1",
      appUrl: APP,
    });
    var rPortal = await hPortal(
      new Request("https://x.supabase.co/functions/v1/f", {
        method: "POST",
        headers: { origin: APP, authorization: "Bearer tok", "content-type": "application/json" },
        body: JSON.stringify({ empresa_id: COMPANY }),
      })
    );
    assert.strictEqual(rPortal.status, 504);
  });

  prueba("stripe webhook: 405+Allow, 413 antes de HMAC y nosniff/no-store", async function () {
    var h = S.crearHandlerWebhook({
      admin: fakeSb({}).usuario(),
      secreto: "whsec_1",
      stripeClave: "sk_test_1",
      fetcher: async function () {
        throw new Error("no");
      },
    });
    var rGet = await h(new Request("https://x.supabase.co/functions/v1/wh", { method: "GET" }));
    assert.strictEqual(rGet.status, 405);
    assert.strictEqual(rGet.headers.get("allow"), "POST");
    assert.strictEqual(rGet.headers.get("x-content-type-options"), "nosniff");
    assert.strictEqual(rGet.headers.get("cache-control"), "no-store");

    var rBig = await h(
      new Request("https://x.supabase.co/functions/v1/wh", {
        method: "POST",
        headers: { "stripe-signature": "t=1,v1=deadbeef" },
        body: "a".repeat(270000),
      })
    );
    assert.strictEqual(rBig.status, 413);
  });

  // ==================== 3. Account Deletion Edge Function Hardening ====================
  prueba(
    "borrado: sin wildcard CORS, 405+Allow, 403 origin ajeno, 413, claves extra, __proto__ y UUID inválido",
    async function () {
      var h = B.crearHandler({
        admin: fakeSb({}),
        usuario: function () {
          return {
            rpc: async function () {
              return { data: null };
            },
            auth: {
              getUser: async function () {
                return { data: { user: { id: COMPANY } } };
              },
            },
          };
        },
        origenes: [APP],
      });

      var rGet = await h(new Request("https://x.supabase.co/functions/v1/eliminar", { method: "GET" }));
      assert.strictEqual(rGet.status, 405);
      assert.strictEqual(rGet.headers.get("allow"), "POST, OPTIONS");
      assert.notStrictEqual(rGet.headers.get("access-control-allow-origin"), "*");
      assert.strictEqual(rGet.headers.get("x-content-type-options"), "nosniff");
      assert.strictEqual(rGet.headers.get("cache-control"), "no-store");

      var rOptEvil = await h(
        new Request("https://x.supabase.co/functions/v1/eliminar", {
          method: "OPTIONS",
          headers: { origin: "https://evil.example" },
        })
      );
      assert.strictEqual(rOptEvil.status, 204);
      assert.strictEqual(rOptEvil.headers.get("access-control-allow-origin"), null);

      var rPostEvil = await h(
        new Request("https://x.supabase.co/functions/v1/eliminar", {
          method: "POST",
          headers: { origin: "https://evil.example", authorization: "Bearer tok", "content-type": "application/json" },
          body: "{}",
        })
      );
      assert.strictEqual(rPostEvil.status, 403);

      var rBig = await h(
        new Request("https://x.supabase.co/functions/v1/eliminar", {
          method: "POST",
          headers: { origin: APP, authorization: "Bearer tok", "content-type": "application/json" },
          body: '{"a":"' + "z".repeat(20000) + '"}',
        })
      );
      assert.strictEqual(rBig.status, 413);

      var rExtra = await h(
        new Request("https://x.supabase.co/functions/v1/eliminar", {
          method: "POST",
          headers: { origin: APP, authorization: "Bearer tok", "content-type": "application/json" },
          body: JSON.stringify({ accion: "estado", id: COMPANY, extra: 1 }),
        })
      );
      assert.strictEqual(rExtra.status, 400);

      var rProto = await h(
        new Request("https://x.supabase.co/functions/v1/eliminar", {
          method: "POST",
          headers: { origin: APP, authorization: "Bearer tok", "content-type": "application/json" },
          body: '{"accion":"estado","id":"' + COMPANY + '","__proto__":{"x":1}}',
        })
      );
      assert.strictEqual(rProto.status, 400);

      var rUuid = await h(
        new Request("https://x.supabase.co/functions/v1/eliminar", {
          method: "POST",
          headers: { origin: APP, authorization: "Bearer tok", "content-type": "application/json" },
          body: JSON.stringify({ accion: "estado", id: "no-es-uuid" }),
        })
      );
      assert.strictEqual(rUuid.status, 400);
    }
  );

  // ==================== Run ====================
  for (var i = 0; i < queue.length; i++) {
    try {
      await queue[i][1]();
      ok++;
      console.log("✓ " + queue[i][0]);
    } catch (e) {
      bad++;
      console.error("✗ " + queue[i][0] + ": " + (e && e.stack ? e.stack : e));
    }
  }
  console.log("\n" + ok + " ✓, " + bad + " ✗");
  if (bad) process.exit(1);
})();
