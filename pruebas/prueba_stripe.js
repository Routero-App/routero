/* pruebas/prueba_stripe.js — Edge Functions de cobro (supabase/functions/_shared/stripe.mjs), sin red:
   firma del webhook, resumen de eventos (API vieja y nueva), sesión de Checkout, handlers con Supabase y Stripe simulados.
   Uso: node pruebas/prueba_stripe.js */
"use strict";
var path = require("path"), assert = require("assert");
var ok = 0, mal = 0, cola = [];
function prueba(n, f) { cola.push([n, f]); }

(async function () {
  var S = await import(require("url").pathToFileURL(path.join(__dirname, "..", "supabase/functions/_shared/stripe.mjs")));
  var EMP = "ec000000-0000-0000-0000-000000000001", APP = "https://app.routerodispatch.com", SEC = "whsec_prueba";

  function req(metodo, cuerpo, cab) {
    return new Request("https://x.supabase.co/functions/v1/f", { method: metodo, headers: Object.assign({ "content-type": "application/json", origin: APP }, cab || {}),
      body: metodo === "POST" ? (typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo)) : undefined });
  }
  function stripeFalso(respuesta, estado) {
    var llamadas = [];
    var f = async function (url, op) { llamadas.push({ url: url, op: op, params: new URLSearchParams(op.body) }); return new Response(JSON.stringify(respuesta), { status: estado || 200 }); };
    f.llamadas = llamadas; return f;
  }
  function sbFalso(respuestas) {
    var llamadas = [];
    var cliente = { rpc: async function (n, a) { llamadas.push({ n: n, a: a }); var r = respuestas[n]; return typeof r === "function" ? r(a) : r; } };
    return { usuario: function (jwt) { cliente.jwt = jwt; return cliente; }, cliente: cliente, llamadas: llamadas };
  }
  var DATOS = { empresa_id: EMP, empresa: "Stripe A", plan_id: "distribucion", ciclo: "mensual", precio: "price_distM", extras: 0, precio_extra: null, asistencia: null, cliente: null, correo: "owner@x.test", usuario_id: "u1" };
  var CONS = { terminos: true, privacidad: true, recurrente: true };

  prueba("formulario: claves anidadas como las pide Stripe, sin null", function () {
    assert.strictEqual(S.formulario({ a: 1, b: { c: [{ d: "x y" }, { d: 2 }] }, n: null }), "a=1&b%5Bc%5D%5B0%5D%5Bd%5D=x%20y&b%5Bc%5D%5B1%5D%5Bd%5D=2");
  });

  prueba("firma: válida, alterada, otra clave, vieja, sin v1 y varias v1", async function () {
    var cuerpo = '{"id":"evt_1"}', t = 1700000000, cab = await S.firmar(cuerpo, SEC, t);
    assert.strictEqual(await S.verificarFirma(cuerpo, cab, SEC, t + 10), true);
    assert.strictEqual(await S.verificarFirma(cuerpo + " ", cab, SEC, t), false, "cuerpo cambiado");
    assert.strictEqual(await S.verificarFirma(cuerpo, cab, "whsec_otra", t), false, "otro secreto");
    assert.strictEqual(await S.verificarFirma(cuerpo, cab, SEC, t + 301), false, "fuera de tolerancia");
    assert.strictEqual(await S.verificarFirma(cuerpo, "t=" + t, SEC, t), false, "sin firma");
    assert.strictEqual(await S.verificarFirma(cuerpo, cab, "", t), false, "sin secreto");
    var dos = "t=" + t + ",v1=" + "0".repeat(64) + "," + cab.split(",")[1];
    assert.strictEqual(await S.verificarFirma(cuerpo, dos, SEC, t), true, "rotación: vale si alguna coincide");
  });

  prueba("resumirEvento: checkout, invoice (API nueva y vieja), suscripción, y lo demás se ignora", function () {
    var c = S.resumirEvento({ id: "evt_c", type: "checkout.session.completed", data: { object: { mode: "subscription", client_reference_id: EMP, customer: "cus_A", subscription: "sub_A", metadata: { plan_id: "distribucion", ciclo: "anual" } } } });
    assert.deepStrictEqual(c, { id: "evt_c", tipo: "checkout.session.completed", empresa_id: EMP, cliente: "cus_A", suscripcion: "sub_A", plan_id: "distribucion", ciclo: "anual" });
    assert.strictEqual(S.resumirEvento({ id: "evt_p", type: "checkout.session.completed", data: { object: { mode: "payment" } } }), null, "pago único no es suscripción");
    var md = { empresa_id: EMP, plan_id: "distribucion", ciclo: "mensual" };
    var lineas = { data: [{ period: { start: 1700000000, end: 1702592000 } }, { period: { start: 1700000000, end: 1700000000 } }] };
    var nueva = S.resumirEvento({ id: "evt_n", type: "invoice.paid", data: { object: { id: "in_1", customer: "cus_A", amount_paid: 9900, currency: "usd", lines: lineas, parent: { subscription_details: { subscription: "sub_A", metadata: md } } } } });
    assert.deepStrictEqual([nueva.suscripcion, nueva.plan_id, nueva.periodo_fin, nueva.monto_centavos, nueva.moneda, nueva.factura, nueva.empresa_id], ["sub_A", "distribucion", 1702592000, 9900, "USD", "in_1", EMP]);
    var vieja = S.resumirEvento({ id: "evt_v", type: "invoice.paid", data: { object: { id: "in_2", customer: { id: "cus_A" }, subscription: "sub_A", subscription_details: { metadata: md }, amount_paid: 9900, currency: "usd", lines: lineas } } });
    assert.deepStrictEqual([vieja.suscripcion, vieja.cliente, vieja.plan_id, vieja.periodo_fin], ["sub_A", "cus_A", "distribucion", 1702592000]);
    var s = S.resumirEvento({ id: "evt_s", type: "customer.subscription.deleted", data: { object: { id: "sub_A", customer: "cus_A", metadata: md, items: { data: [{ current_period_end: 1702592000 }] } } } });
    assert.deepStrictEqual([s.suscripcion, s.periodo_fin, s.plan_id], ["sub_A", 1702592000, "distribucion"]);
    assert.strictEqual(S.resumirEvento({ id: "evt_r", type: "charge.refunded", data: { object: {} } }), null);
    assert.strictEqual(S.resumirEvento({ type: "invoice.paid" }), null);
    assert.strictEqual(S.resumirEvento({ id: "evt_x", type: "invoice.paid", data: { object: { customer: "acct_X", lines: {} } } }).cliente, null, "ids con prefijo equivocado no pasan");
  });

  prueba("sesionCheckout: suscripción, personas adicionales, puesta en marcha, metadatos y cliente existente", function () {
    var p = S.sesionCheckout(Object.assign({}, DATOS, { extras: 2, precio_extra: "price_extraM", asistencia: "price_setup" }), APP, "terminos-v3");
    assert.strictEqual(p.mode, "subscription");
    assert.deepStrictEqual(p.line_items, [{ price: "price_distM", quantity: 1 }, { price: "price_extraM", quantity: 2 }, { price: "price_setup", quantity: 1 }]);
    assert.strictEqual(p.client_reference_id, EMP);
    assert.deepStrictEqual(p.subscription_data.metadata, { empresa_id: EMP, plan_id: "distribucion", ciclo: "mensual", usuario_id: "u1", terminos: "terminos-v3" });
    assert.strictEqual(p.customer_email, "owner@x.test"); assert.strictEqual(p.customer, undefined);
    assert.ok(p.success_url.indexOf(APP + "/#/plan") === 0 && p.cancel_url.indexOf(APP + "/#/plan/billing") === 0);
    var q = S.sesionCheckout(Object.assign({}, DATOS, { cliente: "cus_A" }), APP);
    assert.strictEqual(q.customer, "cus_A"); assert.strictEqual(q.customer_email, undefined, "no se mezclan cliente y correo");
    assert.strictEqual(q.line_items.length, 1);
  });

  prueba("crear-checkout: CORS, método, JWT, cuerpo, permiso del servidor y la sesión creada", async function () {
    var sb = sbFalso({ routero_checkout_datos: { data: DATOS, error: null } }), st = stripeFalso({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    var h = S.crearHandlerPersona({ tipo: "checkout", usuario: sb.usuario, stripeClave: "sk_test_1", fetcher: st, appUrl: APP, terminos: "v3" });
    var o = await h(req("OPTIONS")); assert.strictEqual(o.status, 204); assert.strictEqual(o.headers.get("access-control-allow-origin"), APP);
    var ajeno = await h(req("OPTIONS", null, { origin: "https://evil.example" })); assert.strictEqual(ajeno.headers.get("access-control-allow-origin"), null, "otro origen no");
    assert.strictEqual((await h(req("GET"))).status, 405);
    assert.strictEqual((await h(req("POST", { empresa_id: EMP }))).status, 401, "sin JWT");
    assert.strictEqual((await h(req("POST", "{no json", { authorization: "Bearer j" }))).status, 400);
    assert.strictEqual((await h(req("POST", { empresa_id: "x", plan_id: "distribucion", ciclo: "mensual", consentimiento: CONS }, { authorization: "Bearer j" }))).status, 400);
    assert.strictEqual((await h(req("POST", { empresa_id: EMP, plan_id: "distribucion", ciclo: "semanal", consentimiento: CONS }, { authorization: "Bearer j" }))).status, 400);
    assert.strictEqual(sb.llamadas.length, 0, "nada llega al servidor si la petición está mal");
    var r = await h(req("POST", { empresa_id: EMP, plan_id: "distribucion", ciclo: "mensual", asistencia: "si", consentimiento: { terminos: true, privacidad: "true", recurrente: true } }, { authorization: "Bearer jwt-1" }));
    assert.strictEqual(r.status, 200); assert.deepStrictEqual(await r.json(), { url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    assert.strictEqual(sb.cliente.jwt, "jwt-1", "usa el JWT de la persona");
    assert.deepStrictEqual(sb.llamadas[0].a, { p_empresa: EMP, p_plan: "distribucion", p_ciclo: "mensual", p_asistencia: false, p_oferta: false, p_consentimiento: { terminos: true, privacidad: false, recurrente: true } }, "solo true estricto cuenta");
    var c = st.llamadas[0];
    assert.strictEqual(c.url, "https://api.stripe.com/v1/checkout/sessions");
    assert.strictEqual(c.op.headers.authorization, "Bearer sk_test_1");
    assert.ok(/^routero:/.test(c.op.headers["idempotency-key"]));
    assert.strictEqual(c.params.get("line_items[0][price]"), "price_distM");
    assert.strictEqual(c.params.get("metadata[terminos]"), "v3");
  });

  prueba("oferta nuevos: sesionCheckout agrega el precio único, trial_end y la marca; sin oferta no cambia nada", function () {
    var HASTA = 1706745600;
    var p = S.sesionCheckout(Object.assign({}, DATOS, { extras: 1, precio_extra: "price_extraM", oferta: { precio: "price_intro69", hasta: HASTA } }), APP, "v3");
    assert.deepStrictEqual(p.line_items, [{ price: "price_distM", quantity: 1 }, { price: "price_extraM", quantity: 1 }, { price: "price_intro69", quantity: 1 }]);
    assert.strictEqual(p.mode, "subscription");
    assert.strictEqual(p.subscription_data.trial_end, HASTA, "trial_end en segundos, el de la base");
    assert.strictEqual(p.metadata.oferta, "nuevo"); assert.strictEqual(p.subscription_data.metadata.oferta, "nuevo");
    var f = S.formulario(p);
    assert.ok(f.indexOf("subscription_data%5Btrial_end%5D=" + HASTA) >= 0 && f.indexOf("metadata%5Boferta%5D=nuevo") >= 0);
    var normal = S.sesionCheckout(DATOS, APP, "v3");
    assert.strictEqual(normal.subscription_data.trial_end, undefined); assert.strictEqual(normal.metadata.oferta, undefined);
    assert.strictEqual(normal.line_items.length, 1);
    assert.strictEqual(S.sesionCheckout(Object.assign({}, DATOS, { oferta: null }), APP).subscription_data.trial_end, undefined);
    for (var mala of [{ precio: "x", hasta: HASTA }, { precio: "price_a", hasta: "soon" }, { precio: "price_a", hasta: 1.5 }, { hasta: HASTA }])
      assert.throws(function () { S.sesionCheckout(Object.assign({}, DATOS, { oferta: mala }), APP); }, /Invalid offer/);
  });

  prueba("oferta nuevos: resumirEvento propaga la marca desde checkout, factura (API nueva y vieja) y suscripción; ningún otro valor", function () {
    var md = { empresa_id: EMP, plan_id: "distribucion", ciclo: "mensual", oferta: "nuevo" };
    var c = S.resumirEvento({ id: "evt_c", type: "checkout.session.completed", data: { object: { mode: "subscription", client_reference_id: EMP, customer: "cus_A", subscription: "sub_A", metadata: md } } });
    assert.strictEqual(c.oferta, "nuevo");
    // Primera factura de la oferta: US$69 = línea recurrente en prueba (US$0, termina al acabar la prueba) + línea única (inicio = fin)
    var TRIAL_END = 1706745600, lineas = { data: [{ amount: 0, period: { start: 1701475200, end: TRIAL_END } }, { amount: 6900, period: { start: 1701475200, end: 1701475200 } }] };
    var nueva = S.resumirEvento({ id: "evt_n", type: "invoice.paid", data: { object: { id: "in_o", customer: "cus_A", amount_paid: 6900, currency: "usd", lines: lineas, parent: { subscription_details: { subscription: "sub_A", metadata: md } } } } });
    assert.deepStrictEqual([nueva.oferta, nueva.periodo_fin, nueva.monto_centavos, nueva.plan_id], ["nuevo", TRIAL_END, 6900, "distribucion"], "el periodo pagado termina cuando acaba la prueba");
    var vieja = S.resumirEvento({ id: "evt_v", type: "invoice.paid", data: { object: { id: "in_p", customer: "cus_A", subscription: "sub_A", subscription_details: { metadata: md }, amount_paid: 6900, currency: "usd", lines: lineas } } });
    assert.deepStrictEqual([vieja.oferta, vieja.periodo_fin], ["nuevo", TRIAL_END]);
    var sub = S.resumirEvento({ id: "evt_s", type: "customer.subscription.updated", data: { object: { id: "sub_A", customer: "cus_A", metadata: md } } });
    assert.strictEqual(sub.oferta, "nuevo");
    var otro = S.resumirEvento({ id: "evt_o", type: "invoice.paid", data: { object: { id: "in_q", customer: "cus_A", lines: lineas, parent: { subscription_details: { subscription: "sub_A", metadata: Object.assign({}, md, { oferta: "si" }) } } } } });
    assert.ok(!("oferta" in otro), "solo el valor exacto nuevo");
    var sinmarca = S.resumirEvento({ id: "evt_m", type: "invoice.paid", data: { object: { id: "in_r", customer: "cus_A", lines: lineas, subscription_details: { metadata: { plan_id: "distribucion" } } } } });
    assert.ok(!("oferta" in sinmarca), "sin marca no hay clave");
  });

  prueba("oferta nuevos: crear-checkout reenvía oferta solo si es true estricto y arma la sesión con la oferta del servidor", async function () {
    var conOferta = Object.assign({}, DATOS, { oferta: { precio: "price_intro69", hasta: 1706745600 } });
    var sb = sbFalso({ routero_checkout_datos: { data: conOferta, error: null } }), st = stripeFalso({ url: "https://checkout.stripe.com/c/pay/cs_test_2" });
    var h = S.crearHandlerPersona({ tipo: "checkout", usuario: sb.usuario, stripeClave: "sk_test_1", fetcher: st, appUrl: APP, terminos: "v3" });
    var cuerpo = { empresa_id: EMP, plan_id: "distribucion", ciclo: "mensual", consentimiento: CONS };
    var r = await h(req("POST", Object.assign({ oferta: true }, cuerpo), { authorization: "Bearer j" }));
    assert.strictEqual(r.status, 200);
    assert.strictEqual(sb.llamadas[0].a.p_oferta, true);
    var par = st.llamadas[0].params;
    assert.strictEqual(par.get("line_items[1][price]"), "price_intro69"); assert.strictEqual(par.get("line_items[1][quantity]"), "1");
    assert.strictEqual(par.get("subscription_data[trial_end]"), "1706745600");
    assert.strictEqual(par.get("metadata[oferta]"), "nuevo"); assert.strictEqual(par.get("subscription_data[metadata][oferta]"), "nuevo");
    assert.ok(/:1706745600:/.test(st.llamadas[0].op.headers["idempotency-key"]), "la clave de idempotencia incluye el fin de la prueba");
    for (var raro of ["true", 1, "si", null]) {
      await h(req("POST", Object.assign({ oferta: raro }, cuerpo), { authorization: "Bearer j" }));
      assert.strictEqual(sb.llamadas[sb.llamadas.length - 1].a.p_oferta, false, "solo true estricto");
    }
    await h(req("POST", cuerpo, { authorization: "Bearer j" }));
    assert.strictEqual(sb.llamadas[sb.llamadas.length - 1].a.p_oferta, false);
    // El servidor la niega: no se llama a Stripe y el mensaje llega tal cual
    var sb2 = sbFalso({ routero_checkout_datos: { data: null, error: { code: "22023", message: "Offer not available for this business" } } }), st2 = stripeFalso({});
    var r2 = await S.crearHandlerPersona({ tipo: "checkout", usuario: sb2.usuario, stripeClave: "sk", fetcher: st2, appUrl: APP })(req("POST", Object.assign({ oferta: true }, cuerpo), { authorization: "Bearer j" }));
    assert.strictEqual(r2.status, 400); assert.strictEqual((await r2.json()).error, "Offer not available for this business"); assert.strictEqual(st2.llamadas.length, 0);
  });

  prueba("oferta nuevos: el webhook pasa la marca a routero_stripe_evento", async function () {
    var ahora = 1700000000000, llamadas = [];
    var admin = { rpc: async function (n, a) { llamadas.push({ n: n, a: a }); return { data: { accion: "stripe_payment" }, error: null }; } };
    var h = S.crearHandlerWebhook({ admin: admin, secreto: SEC, ahora: function () { return ahora; } });
    var ev = { id: "evt_of", type: "invoice.paid", data: { object: { id: "in_of", customer: "cus_A", subscription: "sub_A", subscription_details: { metadata: { plan_id: "distribucion", oferta: "nuevo" } }, amount_paid: 6900, currency: "usd", lines: { data: [{ period: { start: 1, end: 1706745600 } }] } } } };
    var cuerpo = JSON.stringify(ev);
    await h(new Request("https://x/f", { method: "POST", headers: { "stripe-signature": await S.firmar(cuerpo, SEC, ahora / 1000) }, body: cuerpo }));
    assert.strictEqual(llamadas[0].a.p.oferta, "nuevo"); assert.strictEqual(llamadas[0].a.p.periodo_fin, 1706745600);
  });

  prueba("crear-checkout: errores del servidor y de Stripe sin filtrar detalles", async function () {
    var casos = [[{ code: "42501", message: "x" }, 403], [{ code: "55000", message: "Online payments are not enabled yet" }, 409], [{ code: "22023", message: "Plan unavailable" }, 400]];
    for (var i = 0; i < casos.length; i++) {
      var sb = sbFalso({ routero_checkout_datos: { data: null, error: casos[i][0] } }), st = stripeFalso({});
      var r = await S.crearHandlerPersona({ tipo: "checkout", usuario: sb.usuario, stripeClave: "sk", fetcher: st, appUrl: APP })(req("POST", { empresa_id: EMP, plan_id: "p", ciclo: "anual", consentimiento: CONS }, { authorization: "Bearer j" }));
      assert.strictEqual(r.status, casos[i][1]); assert.strictEqual(st.llamadas.length, 0, "sin permiso no se llama a Stripe");
    }
    var j = await (await S.crearHandlerPersona({ tipo: "checkout", usuario: sbFalso({ routero_checkout_datos: { data: null, error: { code: "55000", message: "Online payments are not enabled yet" } } }).usuario, stripeClave: "sk", fetcher: stripeFalso({}), appUrl: APP })(req("POST", { empresa_id: EMP, plan_id: "p", ciclo: "anual", consentimiento: CONS }, { authorization: "Bearer j" }))).json();
    assert.strictEqual(j.error, "Online payments are not enabled yet");
    var mensajes = [], r2 = await S.crearHandlerPersona({ tipo: "checkout", usuario: sbFalso({ routero_checkout_datos: { data: DATOS, error: null } }).usuario, stripeClave: "sk", fetcher: stripeFalso({ error: { message: "No such price: price_distM; sk_live_secret" } }, 400), appUrl: APP, log: function (m) { mensajes.push(m); } })(req("POST", { empresa_id: EMP, plan_id: "p", ciclo: "mensual", consentimiento: CONS }, { authorization: "Bearer j" }));
    assert.strictEqual(r2.status, 502); assert.ok(!/price_|sk_/.test(JSON.stringify(await r2.json())), "el detalle de Stripe no llega al navegador"); assert.ok(mensajes.length === 1);
    var r3 = await S.crearHandlerPersona({ tipo: "checkout", usuario: sbFalso({}).usuario, stripeClave: "", fetcher: stripeFalso({}), appUrl: APP })(req("POST", {}, { authorization: "Bearer j" }));
    assert.strictEqual(r3.status, 503, "sin clave configurada");
  });

  prueba("portal-facturacion: pide el cliente al servidor y abre el portal", async function () {
    var sb = sbFalso({ routero_portal_datos: { data: { cliente: "cus_A" }, error: null } }), st = stripeFalso({ url: "https://billing.stripe.com/p/session/x" });
    var r = await S.crearHandlerPersona({ tipo: "portal", usuario: sb.usuario, stripeClave: "sk", fetcher: st, appUrl: APP })(req("POST", { empresa_id: EMP }, { authorization: "Bearer j" }));
    assert.deepStrictEqual(await r.json(), { url: "https://billing.stripe.com/p/session/x" });
    assert.strictEqual(st.llamadas[0].url, "https://api.stripe.com/v1/billing_portal/sessions");
    assert.strictEqual(st.llamadas[0].params.get("customer"), "cus_A"); assert.strictEqual(st.llamadas[0].params.get("return_url"), APP + "/#/plan");
    var sin = await S.crearHandlerPersona({ tipo: "portal", usuario: sbFalso({ routero_portal_datos: { data: null, error: { code: "55000", message: "No billing account yet" } } }).usuario, stripeClave: "sk", fetcher: stripeFalso({}), appUrl: APP })(req("POST", { empresa_id: EMP }, { authorization: "Bearer j" }));
    assert.strictEqual(sin.status, 409);
  });

  prueba("stripe-webhook: firma obligatoria, resumen al servidor, ignorados, inválidos y reintentos", async function () {
    var ahora = 1700000000000, llamadas = [], resp = { data: { accion: "stripe_payment" }, error: null };
    var admin = { rpc: async function (n, a) { llamadas.push({ n: n, a: a }); return resp; } };
    var h = S.crearHandlerWebhook({ admin: admin, secreto: SEC, ahora: function () { return ahora; } });
    var ev = { id: "evt_1", type: "invoice.paid", data: { object: { id: "in_1", customer: "cus_A", subscription: "sub_A", subscription_details: { metadata: { plan_id: "distribucion" } }, amount_paid: 9900, currency: "usd", lines: { data: [{ period: { start: 1, end: 1702592000 } }] } } } };
    var cuerpo = JSON.stringify(ev), firma = await S.firmar(cuerpo, SEC, ahora / 1000);
    function post(b, f) { return new Request("https://x/f", { method: "POST", headers: f ? { "stripe-signature": f } : {}, body: b }); }
    assert.strictEqual((await h(post(cuerpo))).status, 400, "sin firma");
    assert.strictEqual((await h(post(cuerpo.replace("9900", "1"), firma))).status, 400, "cuerpo alterado");
    assert.strictEqual(llamadas.length, 0);
    var r = await h(post(cuerpo, firma));
    assert.strictEqual(r.status, 200); assert.deepStrictEqual(await r.json(), { recibido: true, accion: "stripe_payment" });
    assert.strictEqual(llamadas[0].n, "routero_stripe_evento"); assert.strictEqual(llamadas[0].a.p.factura, "in_1"); assert.strictEqual(llamadas[0].a.p.monto_centavos, 9900);
    var otro = JSON.stringify({ id: "evt_2", type: "charge.refunded", data: { object: {} } });
    assert.deepStrictEqual(await (await h(post(otro, await S.firmar(otro, SEC, ahora / 1000)))).json(), { recibido: true, accion: "ignorado" });
    assert.strictEqual(llamadas.length, 1, "lo ignorado no llega a la base");
    resp = { data: null, error: { code: "22023", message: "Invalid Stripe event" } };
    assert.strictEqual((await h(post(cuerpo, firma))).status, 200, "dato inválido: 200 para que Stripe no reintente sin fin");
    resp = { data: null, error: { code: "57P01", message: "db down" } };
    assert.strictEqual((await h(post(cuerpo, firma))).status, 500, "falla temporal: Stripe reintenta");
    assert.strictEqual((await S.crearHandlerWebhook({ admin: admin, secreto: "" })(post(cuerpo, firma))).status, 503);
    assert.strictEqual((await h(new Request("https://x/f", { method: "GET" }))).status, 405);
  });

  for (var i = 0; i < cola.length; i++) {
    try { await cola[i][1](); ok++; console.log("✓ " + cola[i][0]); } catch (e) { mal++; console.log("✗ " + cola[i][0] + "\n    → " + (e && e.stack || e)); }
  }
  console.log("\n" + ok + " ✓, " + mal + " ✗"); process.exit(mal ? 1 : 0);
})();
