/* tests/test_adversarial_security.js — Adversarial test suite (Zero-Trust), offline:
   URLs, hashes, redirects, malformed encoding, prototype pollution, CSV/DDE,
   byte limits, strict CORS, HTTP verbs, key allowlists, UUIDs and timeouts in Edge Functions.
   Usage: node tests/test_adversarial_security.js */
"use strict";
var assert = require("assert"),
  fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  urlMod = require("url");

var ok = 0,
  bad = 0,
  queue = [];
function check(n, f) {
  queue.push([n, f]);
}

function loadUtil() {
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
  var U = loadUtil();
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
  check("util: decodeURISeguro nunca lanza con secuencias % malformadas", function () {
    assert.strictEqual(U.decodeURISeguro("%E0%A4%A"), "%E0%A4%A");
    assert.strictEqual(U.decodeURISeguro("%ZZ"), "%ZZ");
    assert.strictEqual(U.decodeURISeguro("%"), "%");
    assert.strictEqual(U.decodeURISeguro("hola%20mundo"), "hola mundo");
    assert.strictEqual(U.decodeURISeguro(""), "");
  });

  check("util: claveSegura bloquea prototype pollution", function () {
    assert.strictEqual(U.claveSegura("__proto__"), false);
    assert.strictEqual(U.claveSegura("constructor"), false);
    assert.strictEqual(U.claveSegura("prototype"), false);
    assert.strictEqual(U.claveSegura(""), false);
    assert.strictEqual(U.claveSegura("nombre"), true);
    assert.strictEqual(U.claveSegura("precio_venta"), true);
  });

  check("util: rutaHashSegura blocks open redirects, javascript:, tokens and control characters", function () {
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

  check("util: urlHttpsPermitida rechaza subdominio falso, credenciales y http:", function () {
    assert.strictEqual(
      U.urlHttpsPermitida("https://checkout.stripe.com.evil.example/s", ["checkout.stripe.com"]),
      false
    );
    assert.strictEqual(U.urlHttpsPermitida("https://user:pass@checkout.stripe.com/s", ["checkout.stripe.com"]), false);
    assert.strictEqual(U.urlHttpsPermitida("http://checkout.stripe.com/s", ["checkout.stripe.com"]), false);
    assert.strictEqual(U.urlHttpsPermitida("javascript:alert(1)", ["checkout.stripe.com"]), false);
    assert.strictEqual(U.urlHttpsPermitida("https://checkout.stripe.com/c/pay/cs_123", ["checkout.stripe.com"]), true);
  });

  check("util: leerJsonSeguro refuses __proto__, constructor and prototype at any depth", function () {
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

  check("util: celdaSegura neutralizes CSV/DDE formulas even with leading spaces", function () {
    assert.strictEqual(U.celdaSegura("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
    assert.strictEqual(U.celdaSegura("   =1+1"), "'   =1+1");
    assert.strictEqual(U.celdaSegura("+SUM(A1:A2)"), "'+SUM(A1:A2)");
    assert.strictEqual(U.celdaSegura("@IMPORTXML(1)"), "'@IMPORTXML(1)");
    assert.strictEqual(U.celdaSegura("|cmd"), "'|cmd");
    assert.strictEqual(U.celdaSegura("\t=1+1"), "'\t=1+1");
    assert.strictEqual(U.celdaSegura("\r=1+1"), "'\r=1+1");
    // Negative numbers and legitimate phones are kept intact
    assert.strictEqual(U.celdaSegura("-12.50"), "-12.50");
    assert.strictEqual(U.celdaSegura("+1 (215) 555-0142"), "+1 (215) 555-0142");
  });

  // ==================== 2. Stripe Edge Function Hardening ====================
  check("stripe person: 405+Allow, strict CORS, 413 bytes, key allowlist, __proto__ and headers", async function () {
    var h = S.createPersonHandler({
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
  });

  check("stripe person: a TimeoutError in the fetch to Stripe answers 504 (checkout and portal)", async function () {
    var timeoutFetch = async function () {
      var err = new Error("timeout");
      err.name = "TimeoutError";
      throw err;
    };
    var hCheckout = S.createPersonHandler({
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

    var hPortal = S.createPersonHandler({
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

  check("stripe webhook: 405+Allow, 413 before HMAC and nosniff/no-store", async function () {
    var h = S.createWebhookHandler({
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
  check(
    "deletion: no CORS wildcard, 405+Allow, 403 for a foreign origin, 413, extra keys, __proto__ and an invalid UUID",
    async function () {
      var h = B.createHandler({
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
        origenes: [APP].concat(B.NATIVE_ORIGINS),
      });

      for (var native of ["capacitor://localhost", "https://localhost"]) {
        var rNative = await h(
          new Request("https://x.supabase.co/functions/v1/eliminar", { method: "OPTIONS", headers: { origin: native } })
        );
        assert.strictEqual(rNative.headers.get("access-control-allow-origin"), native);
        var rNativePost = await h(
          new Request("https://x.supabase.co/functions/v1/eliminar", {
            method: "POST",
            headers: { origin: native, authorization: "Bearer tok", "content-type": "application/json" },
            body: JSON.stringify({ accion: "estado", id: COMPANY }),
          })
        );
        assert.strictEqual(rNativePost.status, 200);
      }
      assert.match(
        fs.readFileSync(path.join(__dirname, "../../supabase/functions/eliminar-cuenta/index.ts"), "utf8"),
        /origenes: \[appUrl, \.\.\.NATIVE_ORIGINS\]/
      );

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
