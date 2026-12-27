/* tests/test_stripe.js — Billing Edge Functions (supabase/functions/_shared/stripe.mjs), offline:
   webhook signature, event summary (pinned API version), Checkout session, handlers with simulated Supabase and Stripe.
   Usage: node tests/test_stripe.js */
"use strict";
var path = require("path"),
  assert = require("assert");
var ok = 0,
  bad = 0,
  queue = [];
function check(n, f) {
  queue.push([n, f]);
}

(async function () {
  var S = await import(
    require("url").pathToFileURL(path.join(__dirname, "..", "..", "supabase/functions/_shared/stripe.mjs"))
  );
  var COMPANY = "ec000000-0000-0000-0000-000000000001",
    APP = "https://app.routerodispatch.com",
    SEC = "whsec_prueba";

  function req(method, body, header) {
    return new Request("https://x.supabase.co/functions/v1/f", {
      method: method,
      headers: Object.assign({ "content-type": "application/json", origin: APP }, header || {}),
      body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
    });
  }
  function fakeStripe(response, state) {
    var calls = [];
    var f = async function (url, op) {
      calls.push({ url: url, op: op, params: new URLSearchParams(op.body) });
      return new Response(JSON.stringify(response), { status: state || 200 });
    };
    f.llamadas = calls;
    return f;
  }
  function fakeSb(responses) {
    var calls = [];
    var customer = {
      rpc: async function (n, a) {
        calls.push({ n: n, a: a });
        var r = responses[n];
        return typeof r === "function" ? r(a) : r;
      },
    };
    return {
      usuario: function (jwt) {
        customer.jwt = jwt;
        return customer;
      },
      cliente: customer,
      llamadas: calls,
    };
  }
  var DATA = {
    empresa_id: COMPANY,
    empresa: "Stripe A",
    plan_id: "distribucion",
    ciclo: "mensual",
    precio: "price_distM",
    extras: 0,
    precio_extra: null,
    asistencia: null,
    cliente: null,
    correo: "owner@x.test",
    usuario_id: "u1",
  };
  var CONS = { terminos: true, privacidad: true, recurrente: true };

  check("form: nested keys the way Stripe expects them, no null", function () {
    assert.strictEqual(
      S.formEncode({ a: 1, b: { c: [{ d: "x y" }, { d: 2 }] }, n: null }),
      "a=1&b%5Bc%5D%5B0%5D%5Bd%5D=x%20y&b%5Bc%5D%5B1%5D%5Bd%5D=2"
    );
  });

  check("signature: valid, altered, another key, old, without v1 and several v1", async function () {
    var body = '{"id":"evt_1"}',
      t = 1700000000,
      header = await S.signPayload(body, SEC, t);
    assert.strictEqual(await S.verifySignature(body, header, SEC, t + 10), true);
    assert.strictEqual(await S.verifySignature(body + " ", header, SEC, t), false, "cuerpo cambiado");
    assert.strictEqual(await S.verifySignature(body, header, "whsec_otra", t), false, "otro secreto");
    assert.strictEqual(await S.verifySignature(body, header, SEC, t + 301), false, "fuera de tolerancia");
    assert.strictEqual(await S.verifySignature(body, "t=" + t, SEC, t), false, "sin firma");
    assert.strictEqual(await S.verifySignature(body, header, "", t), false, "sin secreto");
    var pad2 = "t=" + t + ",v1=" + "0".repeat(64) + "," + header.split(",")[1];
    assert.strictEqual(await S.verifySignature(body, pad2, SEC, t), true, "rotation: valid if any one matches");
  });

  check(
    "summarizeEvent: checkout, invoice, subscription (and its scheduled end), and the rest is ignored",
    function () {
      var c = S.summarizeEvent({
        id: "evt_c",
        type: "checkout.session.completed",
        data: {
          object: {
            mode: "subscription",
            client_reference_id: COMPANY,
            customer: "cus_A",
            subscription: "sub_A",
            metadata: { plan_id: "distribucion", ciclo: "anual" },
          },
        },
      });
      assert.deepStrictEqual(c, {
        id: "evt_c",
        tipo: "checkout.session.completed",
        empresa_id: COMPANY,
        cliente: "cus_A",
        suscripcion: "sub_A",
        plan_id: "distribucion",
        ciclo: "anual",
        oferta: null,
        usuario_id: null,
      });
      assert.strictEqual(
        S.summarizeEvent({ id: "evt_p", type: "checkout.session.completed", data: { object: { mode: "payment" } } }),
        null,
        "a one-time payment is not a subscription"
      );
      var md = { empresa_id: COMPANY, plan_id: "distribucion", ciclo: "mensual" };
      var lines = {
        data: [{ period: { start: 1700000000, end: 1702592000 } }, { period: { start: 1700000000, end: 1700000000 } }],
      };
      var newOne = S.summarizeEvent({
        id: "evt_n",
        type: "invoice.paid",
        data: {
          object: {
            id: "in_1",
            customer: "cus_A",
            amount_paid: 9900,
            currency: "usd",
            lines: lines,
            parent: { subscription_details: { subscription: "sub_A", metadata: md } },
          },
        },
      });
      assert.deepStrictEqual(
        [
          newOne.suscripcion,
          newOne.plan_id,
          newOne.periodo_fin,
          newOne.monto_centavos,
          newOne.moneda,
          newOne.factura,
          newOne.empresa_id,
        ],
        ["sub_A", "distribucion", 1702592000, 9900, "USD", "in_1", COMPANY]
      );
      var s = S.summarizeEvent({
        id: "evt_s",
        type: "customer.subscription.deleted",
        data: {
          object: {
            id: "sub_A",
            customer: "cus_A",
            metadata: md,
            items: { data: [{ current_period_end: 1702592000 }] },
          },
        },
      });
      assert.deepStrictEqual(
        [s.suscripcion, s.periodo_fin, s.plan_id, s.cancela_en],
        ["sub_A", 1702592000, "distribucion", null]
      );
      function sub(extra) {
        return S.summarizeEvent({
          id: "evt_u",
          type: "customer.subscription.updated",
          data: {
            object: Object.assign(
              { id: "sub_A", customer: "cus_A", metadata: md, items: { data: [{ current_period_end: 1702592000 }] } },
              extra
            ),
          },
        }).cancela_en;
      }
      assert.strictEqual(
        sub({ cancel_at_period_end: true, cancel_at: null }),
        1702592000,
        "portal cancel: ends with the paid period"
      );
      assert.strictEqual(
        sub({ cancel_at_period_end: false, cancel_at: 1701000000 }),
        1701000000,
        "cancel_at: that date"
      );
      assert.strictEqual(sub({ cancel_at_period_end: false, cancel_at: null }), null, "renews: nothing scheduled");
      assert.strictEqual(S.summarizeEvent({ id: "evt_r", type: "payment_intent.created", data: { object: {} } }), null);
      assert.strictEqual(S.summarizeEvent({ type: "invoice.paid" }), null);
      assert.strictEqual(
        S.summarizeEvent({ id: "evt_x", type: "invoice.paid", data: { object: { customer: "acct_X", lines: {} } } })
          .cliente,
        null,
        "ids con prefijo equivocado no pasan"
      );
    }
  );

  check("checkoutSession: subscription, additional people, setup, metadata and existing customer", function () {
    var p = S.checkoutSession(
      Object.assign({}, DATA, { extras: 2, precio_extra: "price_extraM", asistencia: "price_setup" }),
      APP,
      "terminos-v3"
    );
    assert.strictEqual(p.mode, "subscription");
    assert.deepStrictEqual(p.line_items, [
      { price: "price_distM", quantity: 1 },
      { price: "price_extraM", quantity: 2 },
      { price: "price_setup", quantity: 1 },
    ]);
    assert.strictEqual(p.client_reference_id, COMPANY);
    assert.deepStrictEqual(p.subscription_data.metadata, {
      empresa_id: COMPANY,
      plan_id: "distribucion",
      ciclo: "mensual",
      usuario_id: "u1",
      terminos: "terminos-v3",
    });
    assert.strictEqual(p.customer_email, "owner@x.test");
    assert.strictEqual(p.customer, undefined);
    assert.ok(p.success_url.indexOf(APP + "/#/plan") === 0 && p.cancel_url.indexOf(APP + "/#/plan/billing") === 0);
    var q = S.checkoutSession(Object.assign({}, DATA, { cliente: "cus_A" }), APP);
    assert.strictEqual(q.customer, "cus_A");
    assert.strictEqual(q.customer_email, undefined, "customer and email are not mixed");
    assert.strictEqual(q.line_items.length, 1);
    assert.deepStrictEqual(
      q.customer_update,
      { address: "auto", name: "auto" },
      "existing customer: Checkout saves the address, or Stripe rejects automatic tax"
    );
    assert.strictEqual(p.customer_update, undefined, "new customer: nothing to update");
  });

  check(
    "checkoutSession: Stripe Tax on, full billing address, tax ID, business name, flow label (checked against a real sandbox on Dec 1 and Dec 4, 2026)",
    function () {
      var f = new URLSearchParams(S.formEncode(S.checkoutSession(DATA, APP)));
      assert.strictEqual(f.get("automatic_tax[enabled]"), "true");
      assert.strictEqual(f.get("billing_address_collection"), "required");
      assert.strictEqual(f.get("tax_id_collection[enabled]"), "true");
      assert.strictEqual(f.get("name_collection[business][enabled]"), "true", "business name always asked");
      assert.strictEqual(f.get("name_collection[business][optional]"), null, "business name is not optional");
      assert.strictEqual(f.get("name_collection[individual][enabled]"), "true");
      assert.strictEqual(f.get("name_collection[individual][optional]"), "true", "person's name optional");
      assert.strictEqual(f.get("ui_mode"), null, "hosted Checkout page: never the embedded form");
      assert.ok(/^routero-web-checkout-[a-z]{8}$/.test(f.get("integration_identifier")));
      assert.strictEqual(f.get("payment_method_types[0]"), null, "dynamic payment methods: never payment_method_types");
      var o = S.checkoutSession(
        Object.assign({}, DATA, {
          extras: 1,
          precio_extra: "price_extraM",
          extra_centavos_promo: 3000,
          oferta_id: "distribucion-2m-69",
          oferta_precio: "price_offer69",
          oferta_meses: 2,
          trial_end: 1706000000,
        }),
        APP
      );
      var g = new URLSearchParams(S.formEncode(o));
      assert.strictEqual(g.get("automatic_tax[enabled]"), "true", "the offer is taxed too");
      assert.strictEqual(g.get("line_items[3][price_data][tax_behavior]"), "exclusive");
      assert.strictEqual(g.get("line_items[3][price_data][product_data][tax_code]"), S.TAX_CODE_SAAS);
    }
  );

  check(
    "summarizeEvent: refunds, disputes and early fraud warnings are summarized (customer when present, charge, amount)",
    function () {
      var r = S.summarizeEvent({
        id: "evt_rf",
        type: "charge.refunded",
        data: { object: { id: "ch_1", customer: "cus_A", amount_refunded: 9900, currency: "usd" } },
      });
      assert.deepStrictEqual(r, {
        id: "evt_rf",
        tipo: "charge.refunded",
        empresa_id: null,
        cliente: "cus_A",
        cargo: "ch_1",
        pago: null,
        monto_centavos: 9900,
        moneda: "USD",
        reembolso_total: false,
      });
      var d = S.summarizeEvent({
        id: "evt_dp",
        type: "charge.dispute.created",
        data: { object: { id: "dp_1", charge: "ch_2", payment_intent: "pi_2", amount: 6900, currency: "usd" } },
      });
      assert.deepStrictEqual([d.cargo, d.pago, d.cliente, d.monto_centavos], ["ch_2", "pi_2", null, 6900]);
      assert.strictEqual(d.reembolso_total, undefined, "only refunds say whether they are full");
      var w = S.summarizeEvent({
        id: "evt_w",
        type: "radar.early_fraud_warning.created",
        data: { object: { id: "issfr_1", charge: { id: "ch_3" } } },
      });
      assert.deepStrictEqual([w.cargo, w.monto_centavos, w.moneda], ["ch_3", null, null]);
      assert.strictEqual(
        S.summarizeEvent({
          id: "evt_rf2",
          type: "charge.refunded",
          data: { object: { id: "py_1", customer: "acct_1" } },
        }).cargo,
        null,
        "wrong prefixes do not pass"
      );
    }
  );

  check("crear-checkout: CORS, method, JWT, body, server permission and the created session", async function () {
    var sb = fakeSb({ routero_checkout_datos: { data: DATA, error: null } }),
      st = fakeStripe({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    var h = S.createPersonHandler({
      tipo: "checkout",
      usuario: sb.usuario,
      stripeClave: "sk_test_1",
      fetcher: st,
      appUrl: APP,
      terminos: "v3",
    });
    var o = await h(req("OPTIONS"));
    assert.strictEqual(o.status, 204);
    assert.strictEqual(o.headers.get("access-control-allow-origin"), APP);
    var foreign = await h(req("OPTIONS", null, { origin: "https://evil.example" }));
    assert.strictEqual(foreign.headers.get("access-control-allow-origin"), null, "otro origen no");
    assert.strictEqual((await h(req("GET"))).status, 405);
    assert.strictEqual((await h(req("POST", { empresa_id: COMPANY }))).status, 401, "sin JWT");
    assert.strictEqual((await h(req("POST", "{no json", { authorization: "Bearer j" }))).status, 400);
    assert.strictEqual(
      (
        await h(
          req(
            "POST",
            { empresa_id: "x", plan_id: "distribucion", ciclo: "mensual", consentimiento: CONS },
            { authorization: "Bearer j" }
          )
        )
      ).status,
      400
    );
    assert.strictEqual(
      (
        await h(
          req(
            "POST",
            { empresa_id: COMPANY, plan_id: "distribucion", ciclo: "semanal", consentimiento: CONS },
            { authorization: "Bearer j" }
          )
        )
      ).status,
      400
    );
    assert.strictEqual(sb.llamadas.length, 0, "nothing reaches the server if the request is wrong");
    var r = await h(
      req(
        "POST",
        {
          empresa_id: COMPANY,
          plan_id: "distribucion",
          ciclo: "mensual",
          asistencia: "si",
          consentimiento: { terminos: true, privacidad: "true", recurrente: true },
        },
        { authorization: "Bearer jwt-1" }
      )
    );
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(await r.json(), { url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    assert.strictEqual(sb.cliente.jwt, "jwt-1", "uses the person's JWT");
    assert.deepStrictEqual(
      sb.llamadas[0].a,
      {
        p_empresa: COMPANY,
        p_plan: "distribucion",
        p_ciclo: "mensual",
        p_asistencia: false,
        p_consentimiento: { terminos: true, privacidad: false, recurrente: true },
      },
      "solo true estricto cuenta"
    );
    var c = st.llamadas[0];
    assert.strictEqual(c.url, "https://api.stripe.com/v1/checkout/sessions");
    assert.strictEqual(c.op.headers.authorization, "Bearer sk_test_1");
    assert.strictEqual(c.op.headers["stripe-version"], S.STRIPE_VERSION, "API version pinned");
    assert.ok(/^routero:/.test(c.op.headers["idempotency-key"]));
    assert.strictEqual(c.params.get("line_items[0][price]"), "price_distM");
    assert.strictEqual(c.params.get("metadata[terminos]"), "v3");
  });

  check(
    "new-customer offer: session with one-time price, trial_end, no promotion codes, metadata and extra people x2",
    function () {
      var UID = "ac000000-0000-0000-0000-000000000010",
        TRIAL = 1706000000;
      var d = Object.assign({}, DATA, {
        usuario_id: UID,
        oferta_id: "distribucion-2m-69",
        oferta_precio: "price_offer69",
        oferta_meses: 2,
        trial_end: TRIAL,
      });
      var p = S.checkoutSession(d, APP, "v3");
      assert.deepStrictEqual(p.line_items, [
        { price: "price_distM", quantity: 1 },
        { price: "price_offer69", quantity: 1 },
      ]);
      assert.strictEqual(p.subscription_data.trial_end, TRIAL);
      assert.ok(!("allow_promotion_codes" in p), "offers and promotion codes are never combined");
      assert.ok(!("discounts" in p));
      assert.strictEqual(p.metadata.oferta, "distribucion-2m-69");
      assert.strictEqual(p.subscription_data.metadata.oferta, "distribucion-2m-69");
      var f = new URLSearchParams(S.formEncode(p));
      assert.strictEqual(f.get("subscription_data[trial_end]"), String(TRIAL));
      assert.strictEqual(f.get("line_items[1][price]"), "price_offer69");
      var e = S.checkoutSession(
        Object.assign({}, d, { extras: 2, precio_extra: "price_extraM", extra_centavos_promo: 3000 }),
        APP
      );
      assert.deepStrictEqual(e.line_items, [
        { price: "price_distM", quantity: 1 },
        { price: "price_extraM", quantity: 2 },
        { price: "price_offer69", quantity: 1 },
        {
          price_data: {
            currency: "usd",
            unit_amount: 3000,
            tax_behavior: "exclusive",
            product_data: { name: "Extra people — first 2 months", tax_code: S.TAX_CODE_SAAS },
          },
          quantity: 2,
        },
      ]);
      var g = new URLSearchParams(S.formEncode(e));
      assert.strictEqual(g.get("line_items[3][price_data][unit_amount]"), "3000");
      assert.strictEqual(g.get("line_items[3][price_data][currency]"), "usd");
      assert.strictEqual(S.checkoutSession(DATA, APP).allow_promotion_codes, "true", "without an offer: unchanged");
      assert.ok(
        !("trial_end" in S.checkoutSession(DATA, APP).subscription_data) &&
          !S.checkoutSession(DATA, APP).metadata.oferta
      );
    }
  );

  check(
    "crear-checkout with an offer: validates the id, sends it to the server and includes it in the idempotency key",
    async function () {
      var d = Object.assign({}, DATA, {
        oferta_id: "distribucion-2m-69",
        oferta_precio: "price_offer69",
        oferta_meses: 2,
        trial_end: 1706000000,
      });
      var sb = fakeSb({ routero_checkout_datos: { data: d, error: null } }),
        st = fakeStripe({ url: "https://checkout.stripe.com/c/pay/cs_test_2" });
      var h = S.createPersonHandler({
        tipo: "checkout",
        usuario: sb.usuario,
        stripeClave: "sk_test_1",
        fetcher: st,
        appUrl: APP,
      });
      var base = { empresa_id: COMPANY, plan_id: "distribucion", ciclo: "mensual", consentimiento: CONS };
      for (var mala of ["Bad Offer", "x".repeat(61), "a_b", "", 5, {}, ["a"]]) {
        assert.strictEqual(
          (await h(req("POST", Object.assign({}, base, { oferta: mala }), { authorization: "Bearer j" }))).status,
          400,
          "invalid offer: " + JSON.stringify(mala)
        );
      }
      assert.strictEqual(sb.llamadas.length, 0, "nothing reaches the server");
      var r = await h(
        req("POST", Object.assign({}, base, { oferta: "distribucion-2m-69" }), { authorization: "Bearer j" })
      );
      assert.strictEqual(r.status, 200);
      assert.strictEqual(sb.llamadas[0].a.p_oferta, "distribucion-2m-69");
      var c = st.llamadas[0];
      assert.ok(
        c.op.headers["idempotency-key"].indexOf("distribucion-2m-69") > 0,
        "the offer is part of the idempotency key"
      );
      assert.strictEqual(c.params.get("subscription_data[trial_end]"), "1706000000");
      assert.strictEqual(c.params.get("allow_promotion_codes"), null);
      var sin = await h(req("POST", base, { authorization: "Bearer j" }));
      assert.strictEqual(sin.status, 200);
      assert.ok(!("p_oferta" in sb.llamadas[1].a), "without an offer p_oferta is not sent");
      var rejection = fakeSb({
        routero_checkout_datos: {
          data: null,
          error: { code: "22023", message: "This offer is not available for this business" },
        },
      });
      var rr = await S.createPersonHandler({
        tipo: "checkout",
        usuario: rejection.usuario,
        stripeClave: "sk",
        fetcher: fakeStripe({}),
        appUrl: APP,
      })(req("POST", Object.assign({}, base, { oferta: "distribucion-2m-69" }), { authorization: "Bearer j" }));
      assert.strictEqual(rr.status, 400);
      assert.strictEqual((await rr.json()).error, "This offer is not available for this business");
    }
  );

  check(
    "summarizeEvent with an offer: offer and usuario_id validated; the US$69 invoice.paid (one-time line + trialing line) ends at trial_end",
    function () {
      var UID = "ac000000-0000-0000-0000-000000000010";
      var ok = S.summarizeEvent({
        id: "evt_o",
        type: "checkout.session.completed",
        data: {
          object: {
            mode: "subscription",
            client_reference_id: COMPANY,
            customer: "cus_A",
            subscription: "sub_A",
            metadata: { plan_id: "distribucion", ciclo: "mensual", oferta: "distribucion-2m-69", usuario_id: UID },
          },
        },
      });
      assert.strictEqual(ok.oferta, "distribucion-2m-69");
      assert.strictEqual(ok.usuario_id, UID);
      var mal = S.summarizeEvent({
        id: "evt_o2",
        type: "checkout.session.completed",
        data: {
          object: {
            mode: "subscription",
            client_reference_id: COMPANY,
            metadata: { oferta: "Bad Offer!", usuario_id: "not-a-uuid" },
          },
        },
      });
      assert.strictEqual(mal.oferta, null);
      assert.strictEqual(mal.usuario_id, null);
      var TRIAL = 1706000000,
        T0 = 1700000000;
      var lines = {
        data: [
          { period: { start: T0, end: T0 }, amount: 6900 },
          { period: { start: T0, end: TRIAL }, amount: 0 },
        ],
      };
      var md = { empresa_id: COMPANY, plan_id: "distribucion", ciclo: "mensual", oferta: "distribucion-2m-69" };
      var inv = S.summarizeEvent({
        id: "evt_i",
        type: "invoice.paid",
        data: {
          object: {
            id: "in_69",
            customer: "cus_A",
            amount_paid: 6900,
            currency: "usd",
            lines: lines,
            parent: { subscription_details: { subscription: "sub_A", metadata: md } },
          },
        },
      });
      assert.deepStrictEqual(
        [inv.periodo_fin, inv.monto_centavos, inv.moneda, inv.plan_id],
        [TRIAL, 6900, "USD", "distribucion"]
      );
    }
  );

  check("crear-checkout: server and Stripe errors without leaking details", async function () {
    var cases = [
      [{ code: "42501", message: "x" }, 403],
      [{ code: "55000", message: "Online payments are not enabled yet" }, 409],
      [{ code: "22023", message: "Plan unavailable" }, 400],
    ];
    for (var i = 0; i < cases.length; i++) {
      var sb = fakeSb({ routero_checkout_datos: { data: null, error: cases[i][0] } }),
        st = fakeStripe({});
      var r = await S.createPersonHandler({
        tipo: "checkout",
        usuario: sb.usuario,
        stripeClave: "sk",
        fetcher: st,
        appUrl: APP,
      })(
        req(
          "POST",
          { empresa_id: COMPANY, plan_id: "p", ciclo: "anual", consentimiento: CONS },
          { authorization: "Bearer j" }
        )
      );
      assert.strictEqual(r.status, cases[i][1]);
      assert.strictEqual(st.llamadas.length, 0, "without permission Stripe is not called");
    }
    var j = await (
      await S.createPersonHandler({
        tipo: "checkout",
        usuario: fakeSb({
          routero_checkout_datos: {
            data: null,
            error: { code: "55000", message: "Online payments are not enabled yet" },
          },
        }).usuario,
        stripeClave: "sk",
        fetcher: fakeStripe({}),
        appUrl: APP,
      })(
        req(
          "POST",
          { empresa_id: COMPANY, plan_id: "p", ciclo: "anual", consentimiento: CONS },
          { authorization: "Bearer j" }
        )
      )
    ).json();
    assert.strictEqual(j.error, "Online payments are not enabled yet");
    var messages = [],
      r2 = await S.createPersonHandler({
        tipo: "checkout",
        usuario: fakeSb({ routero_checkout_datos: { data: DATA, error: null } }).usuario,
        stripeClave: "sk",
        fetcher: fakeStripe({ error: { message: "No such price: price_distM; sk_live_secret" } }, 400),
        appUrl: APP,
        log: function (m) {
          messages.push(m);
        },
      })(
        req(
          "POST",
          { empresa_id: COMPANY, plan_id: "p", ciclo: "mensual", consentimiento: CONS },
          { authorization: "Bearer j" }
        )
      );
    assert.strictEqual(r2.status, 502);
    assert.ok(!/price_|sk_/.test(JSON.stringify(await r2.json())), "Stripe's detail does not reach the browser");
    assert.ok(messages.length === 1);
    var r3 = await S.createPersonHandler({
      tipo: "checkout",
      usuario: fakeSb({}).usuario,
      stripeClave: "",
      fetcher: fakeStripe({}),
      appUrl: APP,
    })(req("POST", {}, { authorization: "Bearer j" }));
    assert.strictEqual(r3.status, 503, "sin clave configurada");
  });

  check("portal-facturacion: asks the server for the customer and opens the portal", async function () {
    var sb = fakeSb({ routero_portal_datos: { data: { cliente: "cus_A" }, error: null } }),
      st = fakeStripe({ url: "https://billing.stripe.com/p/session/x" });
    var r = await S.createPersonHandler({
      tipo: "portal",
      usuario: sb.usuario,
      stripeClave: "sk",
      fetcher: st,
      appUrl: APP,
    })(req("POST", { empresa_id: COMPANY }, { authorization: "Bearer j" }));
    assert.deepStrictEqual(await r.json(), { url: "https://billing.stripe.com/p/session/x" });
    assert.strictEqual(st.llamadas[0].url, "https://api.stripe.com/v1/billing_portal/sessions");
    assert.strictEqual(st.llamadas[0].op.headers["stripe-version"], S.STRIPE_VERSION);
    assert.strictEqual(st.llamadas[0].params.get("customer"), "cus_A");
    assert.strictEqual(st.llamadas[0].params.get("return_url"), APP + "/#/plan");
    assert.strictEqual(st.llamadas[0].params.get("flow_data[type]"), null, "the whole portal");
    var ask = async function (data, body) {
      var stripe = fakeStripe({ url: "https://billing.stripe.com/p/session/y" });
      var res = await S.createPersonHandler({
        tipo: "portal",
        usuario: fakeSb({ routero_portal_datos: { data: data, error: null } }).usuario,
        stripeClave: "sk",
        fetcher: stripe,
        appUrl: APP,
      })(req("POST", Object.assign({ empresa_id: COMPANY }, body), { authorization: "Bearer j" }));
      return { status: res.status, llamadas: stripe.llamadas };
    };
    var c = await ask({ cliente: "cus_A", suscripcion: "sub_A" }, { accion: "cancelar" });
    assert.strictEqual(c.status, 200);
    assert.strictEqual(c.llamadas[0].params.get("flow_data[type]"), "subscription_cancel", "straight to cancelling");
    assert.strictEqual(c.llamadas[0].params.get("flow_data[subscription_cancel][subscription]"), "sub_A");
    c = await ask({ cliente: "cus_A", suscripcion: null }, { accion: "cancelar" });
    assert.ok(c.status === 409 && c.llamadas.length === 0, "nothing to cancel");
    c = await ask({ cliente: "cus_A", suscripcion: "sub_A" }, { accion: "otra" });
    assert.ok(c.status === 400 && c.llamadas.length === 0, "no other action");
    c = await ask({ cliente: "cus_A", suscripcion: "sub_A" }, { accion: "cancelar", suscripcion: "sub_B" });
    assert.ok(
      c.status === 400 && c.llamadas.length === 0,
      "the subscription comes from the server, never from the browser"
    );
    var sin = await S.createPersonHandler({
      tipo: "portal",
      usuario: fakeSb({
        routero_portal_datos: { data: null, error: { code: "55000", message: "No billing account yet" } },
      }).usuario,
      stripeClave: "sk",
      fetcher: fakeStripe({}),
      appUrl: APP,
    })(req("POST", { empresa_id: COMPANY }, { authorization: "Bearer j" }));
    assert.strictEqual(sin.status, 409);
  });

  check("stripe-webhook: signature required, summary to the server, ignored, invalid and retries", async function () {
    var now = 1700000000000,
      calls = [],
      resp = { data: { accion: "stripe_payment" }, error: null };
    var admin = {
      rpc: async function (n, a) {
        calls.push({ n: n, a: a });
        return resp;
      },
    };
    var st = fakeStripe({});
    var h = S.createWebhookHandler({
      admin: admin,
      secreto: SEC,
      stripeClave: "rk_test_1",
      fetcher: st,
      ahora: function () {
        return now;
      },
    });
    var ev = {
      id: "evt_1",
      type: "invoice.paid",
      data: {
        object: {
          id: "in_1",
          customer: "cus_A",
          parent: { subscription_details: { subscription: "sub_A", metadata: { plan_id: "distribucion" } } },
          amount_paid: 9900,
          currency: "usd",
          lines: { data: [{ period: { start: 1, end: 1702592000 } }] },
        },
      },
    };
    var body = JSON.stringify(ev),
      signature = await S.signPayload(body, SEC, now / 1000);
    function post(b, f) {
      return new Request("https://x/f", { method: "POST", headers: f ? { "stripe-signature": f } : {}, body: b });
    }
    assert.strictEqual((await h(post(body))).status, 400, "sin firma");
    assert.strictEqual((await h(post(body.replace("9900", "1"), signature))).status, 400, "cuerpo alterado");
    assert.strictEqual(calls.length, 0);
    var r = await h(post(body, signature));
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(await r.json(), { recibido: true, accion: "stripe_payment" });
    assert.strictEqual(calls[0].n, "routero_stripe_evento");
    assert.strictEqual(calls[0].a.p.factura, "in_1");
    assert.strictEqual(calls[0].a.p.monto_centavos, 9900);
    var other = JSON.stringify({ id: "evt_2", type: "payment_intent.created", data: { object: {} } });
    assert.deepStrictEqual(await (await h(post(other, await S.signPayload(other, SEC, now / 1000)))).json(), {
      recibido: true,
      accion: "ignorado",
    });
    assert.strictEqual(calls.length, 1, "what is ignored does not reach the database");
    assert.strictEqual(st.llamadas.length, 0, "a payment needs nothing from Stripe");
    resp = { data: null, error: { code: "22023", message: "Invalid Stripe event" } };
    assert.strictEqual(
      (await h(post(body, signature))).status,
      200,
      "invalid data: 200 so Stripe does not retry forever"
    );
    resp = { data: null, error: { code: "57P01", message: "db down" } };
    assert.strictEqual((await h(post(body, signature))).status, 500, "falla temporal: Stripe reintenta");
    assert.strictEqual(
      (
        await S.createWebhookHandler({ admin: admin, secreto: "", stripeClave: "rk_test_1", fetcher: st })(
          post(body, signature)
        )
      ).status,
      503
    );
    assert.strictEqual(
      (
        await S.createWebhookHandler({ admin: admin, secreto: SEC, stripeClave: "", fetcher: st })(
          post(body, signature)
        )
      ).status,
      503,
      "the restricted key is required too"
    );
    assert.strictEqual((await h(new Request("https://x/f", { method: "GET" }))).status, 405);
  });

  check(
    "stripe-webhook: dispute and fraud warning get the customer from the payment; a full refund finds its invoice; the server's cancellation is sent to Stripe and retried",
    async function () {
      var now = 1700000000000,
        calls = [],
        resp = { data: { accion: "stripe_dispute" }, error: null };
      var admin = {
        rpc: async function (n, a) {
          calls.push({ n: n, a: a });
          return typeof resp === "function" ? resp(a) : resp;
        },
      };
      var responses = {},
        failures = {};
      var st = async function (url, op) {
        st.llamadas.push({ url: url, op: op });
        var route = url.replace("https://api.stripe.com/v1/", "").split("?")[0];
        if (failures[route]) return new Response(JSON.stringify({ error: { message: "down" } }), { status: 500 });
        return new Response(JSON.stringify(responses[route] || {}), { status: 200 });
      };
      st.llamadas = [];
      var h = S.createWebhookHandler({
        admin: admin,
        secreto: SEC,
        stripeClave: "rk_test_1",
        fetcher: st,
        ahora: function () {
          return now;
        },
      });
      async function send(ev) {
        var c = JSON.stringify(ev);
        return h(
          new Request("https://x/f", {
            method: "POST",
            headers: { "stripe-signature": await S.signPayload(c, SEC, now / 1000) },
            body: c,
          })
        );
      }
      // Dispute: no customer in the payload -> read the PaymentIntent with the restricted key
      responses["payment_intents/pi_9"] = { id: "pi_9", customer: "cus_A" };
      var r = await send({
        id: "evt_dp",
        type: "charge.dispute.created",
        data: { object: { id: "du_1", charge: "ch_9", payment_intent: "pi_9", amount: 100, currency: "usd" } },
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(st.llamadas[0].url, "https://api.stripe.com/v1/payment_intents/pi_9");
      assert.strictEqual(st.llamadas[0].op.method, "GET");
      assert.strictEqual(st.llamadas[0].op.headers.authorization, "Bearer rk_test_1");
      assert.strictEqual(st.llamadas[0].op.headers["stripe-version"], S.STRIPE_VERSION);
      assert.strictEqual(calls[0].a.p.cliente, "cus_A", "the server gets the customer, so the company is found");
      // Early fraud warning with the customer already in the payload: no lookup
      st.llamadas.length = 0;
      await send({
        id: "evt_fw",
        type: "radar.early_fraud_warning.created",
        data: { object: { id: "issfr_1", charge: "ch_9", payment_intent: "pi_9", customer: "cus_A" } },
      });
      assert.strictEqual(st.llamadas.length, 0);
      // Partial refund: history only, nothing asked to Stripe
      resp = { data: { accion: "stripe_refund", empresa_id: COMPANY }, error: null };
      await send({
        id: "evt_rp",
        type: "charge.refunded",
        data: {
          object: {
            id: "ch_5",
            customer: "cus_A",
            payment_intent: "pi_5",
            refunded: false,
            amount_refunded: 500,
            currency: "usd",
          },
        },
      });
      assert.strictEqual(st.llamadas.length, 0);
      assert.strictEqual(calls[calls.length - 1].a.p.reembolso_total, false);
      // Full refund: find the invoice it paid; the server says to end the plan -> DELETE the subscription
      responses["invoice_payments"] = { data: [{ id: "inpay_1", invoice: "in_7" }] };
      responses["subscriptions/sub_A"] = { id: "sub_A", status: "canceled" };
      resp = { data: { accion: "stripe_refund_end", empresa_id: COMPANY, cancelar: "sub_A" }, error: null };
      var total = {
        id: "evt_rt",
        type: "charge.refunded",
        data: {
          object: {
            id: "ch_7",
            customer: "cus_A",
            payment_intent: "pi_7",
            refunded: true,
            amount_refunded: 9900,
            currency: "usd",
          },
        },
      };
      r = await send(total);
      assert.strictEqual(r.status, 200);
      assert.deepStrictEqual(await r.json(), {
        recibido: true,
        accion: "stripe_refund_end",
        empresa_id: COMPANY,
        cancelar: "sub_A",
      });
      var q = new URL(st.llamadas[0].url);
      assert.strictEqual(q.pathname, "/v1/invoice_payments");
      assert.deepStrictEqual(
        [
          q.searchParams.get("payment[type]"),
          q.searchParams.get("payment[payment_intent]"),
          q.searchParams.get("limit"),
        ],
        ["payment_intent", "pi_7", "1"]
      );
      var p = calls[calls.length - 1].a.p;
      assert.deepStrictEqual([p.factura, p.reembolso_total, p.cargo], ["in_7", true, "ch_7"]);
      assert.strictEqual(st.llamadas[1].url, "https://api.stripe.com/v1/subscriptions/sub_A");
      assert.strictEqual(st.llamadas[1].op.method, "DELETE");
      // Stripe down while cancelling: 500 so Stripe retries; the repeat (server answers with the first result) cancels again
      failures["subscriptions/sub_A"] = true;
      st.llamadas.length = 0;
      assert.strictEqual((await send(total)).status, 500);
      delete failures["subscriptions/sub_A"];
      resp = {
        data: { accion: "stripe_refund_end", empresa_id: COMPANY, cancelar: "sub_A", duplicado: true },
        error: null,
      };
      assert.strictEqual((await send(total)).status, 200);
      assert.strictEqual(st.llamadas[st.llamadas.length - 1].op.method, "DELETE");
      // A lookup that fails: 500 before touching the database (Stripe retries)
      failures["payment_intents/pi_8"] = true;
      var n = calls.length;
      assert.strictEqual(
        (
          await send({
            id: "evt_dp2",
            type: "charge.dispute.created",
            data: { object: { id: "du_2", charge: "ch_8", payment_intent: "pi_8", amount: 100, currency: "usd" } },
          })
        ).status,
        500
      );
      assert.strictEqual(calls.length, n);
      // A cancellation id with a wrong prefix is never sent to Stripe
      resp = { data: { accion: "stripe_refund_end", cancelar: "acct_1" }, error: null };
      st.llamadas.length = 0;
      await send(Object.assign({}, total, { id: "evt_rt2" }));
      assert.ok(
        st.llamadas.every(function (c) {
          return c.op.method !== "DELETE";
        })
      );
    }
  );

  for (var i = 0; i < queue.length; i++) {
    try {
      await queue[i][1]();
      ok++;
      console.log("✓ " + queue[i][0]);
    } catch (e) {
      bad++;
      console.log("✗ " + queue[i][0] + "\n    → " + ((e && e.stack) || e));
    }
  }
  console.log("\n" + ok + " ✓, " + bad + " ✗");
  process.exit(bad ? 1 : 0);
})();
