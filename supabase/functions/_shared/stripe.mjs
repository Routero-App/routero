/* Cobro con Stripe Checkout (alojado por Stripe): lógica de las Edge Functions crear-checkout, portal-facturacion y
   stripe-webhook. Sin SDK: la API de Stripe por fetch (formulario) y la firma del webhook con WebCrypto.
   Todo se inyecta (clientes de Supabase, fetch, reloj) para probarlo en Node: pruebas/prueba_stripe.js.
   Los precios y el permiso los decide el servidor (routero_checkout_datos / routero_portal_datos); aquí no se elige nada. */

const API = "https://api.stripe.com/v1/";
/** API version pinned on every call, so a change of the account's default version can't change payloads.
    The webhook endpoint in Stripe must use the same version. */
export const STRIPE_VERSION = "2026-11-18.endive";
/** Stripe product tax code for the inline "extra people — first months" line (SaaS, business use). */
export const TAX_CODE_SAAS = "txcd_10103001";
/** Label for this flow in the Stripe Dashboard (integration_identifier: name + 8 random letters). */
export const INTEGRATION_ID = "routero-web-checkout-qkzmtwpd";
const TOLERANCIA_S = 300;
export const TIMEOUT_STRIPE_MS = 10000;
export const MAX_JSON_BYTES = 16384;
export const MAX_WEBHOOK_BYTES = 262144;
const CLAVES_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const enc = new TextEncoder();

function senalTimeout(ms = TIMEOUT_STRIPE_MS) {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(ms)
    : undefined;
}

function esTimeout(e) {
  return !!e && (e.name === "TimeoutError" || e.name === "AbortError" || e.status === 504);
}

function normalizarErrorFetch(e) {
  if (esTimeout(e)) {
    const err = new Error("Stripe timeout");
    err.status = 504;
    err.name = "TimeoutError";
    return err;
  }
  return e;
}

/** Lee el cuerpo HTTP imponiendo un límite duro de bytes antes de parsear JSON o verificar HMAC. */
export async function leerCuerpoAcotado(req, maxBytes) {
  const cl = req.headers.get("content-length");
  if (cl !== null && /^\d+$/.test(cl.trim()) && Number(cl.trim()) > maxBytes) {
    return { ok: false, status: 413, error: "Payload too large" };
  }
  if (!req.body || typeof req.body.getReader !== "function") {
    const buf = new Uint8Array(await req.arrayBuffer());
    if (buf.byteLength > maxBytes) return { ok: false, status: 413, error: "Payload too large" };
    return { ok: true, texto: new TextDecoder().decode(buf) };
  }
  const reader = req.body.getReader();
  const trozos = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch (_) { /* stream cerrado */ }
        return { ok: false, status: 413, error: "Payload too large" };
      }
      trozos.push(value);
    }
  } catch (_) {
    return { ok: false, status: 400, error: "Invalid request" };
  }
  const unido = new Uint8Array(total);
  let pos = 0;
  for (const t of trozos) {
    unido.set(t, pos);
    pos += t.byteLength;
  }
  return { ok: true, texto: new TextDecoder().decode(unido) };
}

function esObjetoPlanoSeguro(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  for (const k of Object.keys(v)) {
    if (CLAVES_PROHIBIDAS.has(k)) return false;
  }
  return true;
}

function soloClavesPermitidas(obj, permitidas) {
  return Object.keys(obj).every((k) => permitidas.has(k));
}

function parseJsonSeguro(texto) {
  const obj = JSON.parse(texto);
  if (!esObjetoPlanoSeguro(obj)) return null;
  if (/"(__proto__|constructor|prototype)"\s*:/.test(texto)) return null;
  return obj;
}

/** {a:{b:[{c:1}]}} -> "a[b][0][c]=1" (formato de formulario de la API de Stripe). Omite null/undefined. */
export function formulario(obj) {
  const partes = [];
  (function poner(prefijo, v) {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) { v.forEach((x, i) => poner(prefijo + "[" + i + "]", x)); return; }
    if (typeof v === "object") { Object.keys(v).forEach(k => poner(prefijo ? prefijo + "[" + k + "]" : k, v[k])); return; }
    partes.push(encodeURIComponent(prefijo) + "=" + encodeURIComponent(String(v)));
  })("", obj);
  return partes.join("&");
}

function hex(buf) { return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join(""); }
function igualesTiempoConstante(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Verifica la cabecera Stripe-Signature (t=...,v1=...) sobre el cuerpo SIN modificar. Devuelve true/false. */
export async function verificarFirma(cuerpo, cabecera, secreto, ahoraS, tolerancia = TOLERANCIA_S) {
  if (typeof cuerpo !== "string" || typeof cabecera !== "string" || typeof secreto !== "string" || !secreto) return false;
  let t = null; const firmas = [];
  for (const parte of cabecera.split(",")) {
    const i = parte.indexOf("="); if (i < 0) continue;
    const k = parte.slice(0, i).trim(), v = parte.slice(i + 1).trim();
    if (k === "t" && /^\d{1,12}$/.test(v)) t = Number(v);
    if (k === "v1" && /^[0-9a-f]{64}$/.test(v)) firmas.push(v);
  }
  if (t === null || !firmas.length || Math.abs(ahoraS - t) > tolerancia) return false;
  const clave = await crypto.subtle.importKey("raw", enc.encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const esperada = hex(await crypto.subtle.sign("HMAC", clave, enc.encode(t + "." + cuerpo)));
  return firmas.some(f => igualesTiempoConstante(f, esperada));
}

/** Firma un cuerpo como lo haría Stripe (solo para pruebas). */
export async function firmar(cuerpo, secreto, t) {
  const clave = await crypto.subtle.importKey("raw", enc.encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return "t=" + t + ",v1=" + hex(await crypto.subtle.sign("HMAC", clave, enc.encode(t + "." + cuerpo)));
}

function id(v, prefijo) { const s = v && typeof v === "object" ? v.id : v; return typeof s === "string" && s.indexOf(prefijo) === 0 ? s : null; }
function uuidMin(v) { return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v) ? v : null; }
function ofertaId(v) { return typeof v === "string" && /^[a-z0-9-]{1,60}$/.test(v) ? v : null; }
function meta(o) { return (o && typeof o === "object" && o.metadata && typeof o.metadata === "object") ? o.metadata : {}; }
function finPeriodo(o) {
  const items = o && o.items && Array.isArray(o.items.data) ? o.items.data : [];
  const v = items[0] && items[0].current_period_end;
  return Number.isSafeInteger(v) ? v : null;
}
/** When a subscription set to end will end: Stripe's cancel_at, or the end of the paid period for "cancel at period end".
    null when it renews normally. */
function finProgramado(o) {
  if (Number.isSafeInteger(o.cancel_at)) return o.cancel_at;
  return o.cancel_at_period_end === true ? finPeriodo(o) : null;
}

/** Evento de Stripe -> resumen para routero_stripe_evento (o null si no interesa). Forma de la API fijada en STRIPE_VERSION
    (invoice.parent.subscription_details, current_period_end en los items); el webhook en Stripe usa la misma versión. */
export function resumirEvento(ev) {
  if (!ev || typeof ev !== "object" || typeof ev.id !== "string" || typeof ev.type !== "string" || !ev.data || !ev.data.object) return null;
  const o = ev.data.object, base = { id: ev.id, tipo: ev.type };
  if (ev.type === "checkout.session.completed") {
    if (o.mode !== "subscription") return null;
    const m = meta(o);
    return Object.assign(base, { empresa_id: o.client_reference_id || m.empresa_id || null, cliente: id(o.customer, "cus_"),
      suscripcion: id(o.subscription, "sub_"), plan_id: m.plan_id || null, ciclo: m.ciclo || null,
      oferta: ofertaId(m.oferta), usuario_id: uuidMin(m.usuario_id) });
  }
  if (ev.type === "invoice.paid" || ev.type === "invoice.payment_failed") {
    const det = (o.parent && o.parent.subscription_details) || {};
    const m = meta(det);
    const lineas = o.lines && Array.isArray(o.lines.data) ? o.lines.data : [];
    // El periodo pagado: la línea de la suscripción (no la de la puesta en marcha, que es de pago único).
    const ln = lineas.filter(l => l && l.period && Number.isSafeInteger(l.period.end) && l.period.end > (l.period.start || 0));
    const fin = ln.length ? Math.max.apply(null, ln.map(l => l.period.end)) : null;
    return Object.assign(base, { empresa_id: m.empresa_id || null, cliente: id(o.customer, "cus_"),
      suscripcion: id(det.subscription, "sub_"), plan_id: m.plan_id || null, ciclo: m.ciclo || null,
      periodo_fin: fin, monto_centavos: Number.isSafeInteger(o.amount_paid) ? o.amount_paid : null,
      moneda: typeof o.currency === "string" ? o.currency.toUpperCase() : null, factura: id(o.id, "in_") });
  }
  if (ev.type === "customer.subscription.updated" || ev.type === "customer.subscription.deleted") {
    const m = meta(o);
    return Object.assign(base, { empresa_id: m.empresa_id || null, cliente: id(o.customer, "cus_"), suscripcion: id(o.id, "sub_"),
      plan_id: m.plan_id || null, ciclo: m.ciclo || null, periodo_fin: finPeriodo(o), cancela_en: finProgramado(o) });
  }
  // Money at risk: refunds, disputes and early fraud warnings, recorded in the company's history. The company is found by the
  // Stripe customer; disputes and warnings don't carry one, so completarResumen looks it up from the payment (pago).
  if (ev.type === "charge.refunded" || ev.type === "charge.dispute.created" || ev.type === "radar.early_fraud_warning.created") {
    const reembolso = ev.type === "charge.refunded";
    const cargo = reembolso ? id(o.id, "ch_") : id(o.charge, "ch_");
    const monto = reembolso ? o.amount_refunded : o.amount;
    const r = Object.assign(base, { empresa_id: null, cliente: id(o.customer, "cus_"), cargo: cargo, pago: id(o.payment_intent, "pi_"),
      monto_centavos: Number.isSafeInteger(monto) ? monto : null, moneda: typeof o.currency === "string" ? o.currency.toUpperCase() : null });
    if (reembolso) r.reembolso_total = o.refunded === true;
    return r;
  }
  return null;
}

/** Parámetros de la Checkout Session a partir de lo que devolvió routero_checkout_datos.
    Con oferta de cliente nuevo (d.oferta_id): además del precio mensual normal va una línea de pago único (el precio de la oferta)
    y, si hay personas adicionales, otra línea de pago único con sus primeros meses; subscription_data.trial_end (calculado en el servidor)
    hace que Stripe cobre esas líneas ahora y empiece el cobro mensual al terminar. Con descuento/oferta no se admiten códigos promocionales. */
export function sesionCheckout(d, appUrl, terminos) {
  const items = [{ price: d.precio, quantity: 1 }];
  if (d.extras > 0 && d.precio_extra) items.push({ price: d.precio_extra, quantity: d.extras });
  if (d.asistencia) items.push({ price: d.asistencia, quantity: 1 });
  const oferta = d.oferta_id ? d : null;
  if (oferta) {
    items.push({ price: d.oferta_precio, quantity: 1 });
    if (d.extras > 0 && Number.isSafeInteger(d.extra_centavos_promo) && d.extra_centavos_promo > 0)
      items.push({ price_data: { currency: "usd", unit_amount: d.extra_centavos_promo, tax_behavior: "exclusive",
        product_data: { name: "Extra people — first " + (d.oferta_meses || 2) + " months", tax_code: TAX_CODE_SAAS } }, quantity: d.extras });
  }
  const md = { empresa_id: d.empresa_id, plan_id: d.plan_id, ciclo: d.ciclo, usuario_id: d.usuario_id || "", terminos: terminos || "" };
  if (oferta) md.oferta = d.oferta_id;
  const p = {
    mode: "subscription", line_items: items, client_reference_id: d.empresa_id,
    success_url: appUrl + "/#/plan?pago=listo", cancel_url: appUrl + "/#/plan/billing?pago=cancelado",
    // Stripe Tax: sales tax is added on top of the price where Routero is registered. It needs the full billing address;
    // business customers can add a tax ID for their invoice.
    automatic_tax: { enabled: "true" }, billing_address_collection: "required", tax_id_collection: { enabled: "true" },
    // Routero bills companies: Checkout always asks the legal business name (it goes on the invoice and the customer);
    // the person's own name is optional.
    name_collection: { business: { enabled: "true" }, individual: { enabled: "true", optional: "true" } },
    integration_identifier: INTEGRATION_ID,
    metadata: md, subscription_data: { metadata: md, description: "Routero " + d.plan_id + " (" + d.ciclo + ")" }
  };
  if (oferta) p.subscription_data.trial_end = d.trial_end;
  else p.allow_promotion_codes = "true";
  // An existing customer must take the address/name typed in Checkout, or Stripe rejects automatic tax (no address on file).
  if (d.cliente) { p.customer = d.cliente; p.customer_update = { address: "auto", name: "auto" }; }
  else if (d.correo) p.customer_email = d.correo;
  return p;
}

export async function llamarStripe(fetcher, clave, ruta, params, idem) {
  const cab = { authorization: "Bearer " + clave, "content-type": "application/x-www-form-urlencoded", "stripe-version": STRIPE_VERSION };
  if (idem) cab["idempotency-key"] = idem;
  let r;
  try {
    r = await fetcher(API + ruta, { method: "POST", headers: cab, body: formulario(params), signal: senalTimeout() });
  } catch (e) {
    throw normalizarErrorFetch(e);
  }
  let j = null; try { j = await r.json(); } catch (e) { /* cuerpo no JSON */ }
  if (!r.ok || !j) { const e = new Error((j && j.error && j.error.message) || "Stripe error"); e.status = r.status; throw e; }
  return j;
}

/** GET en la API de Stripe (parámetros en la URL, mismo formato de formulario). */
export async function consultarStripe(fetcher, clave, ruta, params) {
  const q = params ? "?" + formulario(params) : "";
  let r;
  try {
    r = await fetcher(API + ruta + q, { method: "GET", headers: { authorization: "Bearer " + clave, "stripe-version": STRIPE_VERSION }, signal: senalTimeout() });
  } catch (e) {
    throw normalizarErrorFetch(e);
  }
  let j = null; try { j = await r.json(); } catch (e) { /* cuerpo no JSON */ }
  if (!r.ok || !j) { const e = new Error((j && j.error && j.error.message) || "Stripe error"); e.status = r.status; throw e; }
  return j;
}

/** Lo que el evento no trae y el servidor necesita, pedido a Stripe con la clave restringida:
    - disputa / alerta de fraude sin cliente: el cliente del pago (payment_intents, lectura);
    - reembolso total: la factura que pagó ese cargo (invoice_payments, lectura), para saber si era el periodo actual. */
export async function completarResumen(r, fetcher, clave) {
  if ((r.tipo === "charge.dispute.created" || r.tipo === "radar.early_fraud_warning.created") && !r.cliente && r.pago) {
    const pi = await consultarStripe(fetcher, clave, "payment_intents/" + r.pago);
    r.cliente = id(pi.customer, "cus_");
  }
  if (r.tipo === "charge.refunded" && r.reembolso_total && r.pago) {
    const l = await consultarStripe(fetcher, clave, "invoice_payments",
      { "payment[type]": "payment_intent", "payment[payment_intent]": r.pago, limit: 1 });
    const f = l && Array.isArray(l.data) && l.data[0];
    r.factura = f ? id(f.invoice, "in_") : null;
  }
  return r;
}

/** DELETE en la API de Stripe (cancelar suscripción, borrar cliente); lo usa el worker de borrado de cuentas.
    Si Stripe ya no lo tiene (404 resource_missing) se da por hecho, para que el worker pueda reintentar sin fallar. */
export async function borrarEnStripe(fetcher, clave, ruta) {
  let r;
  try {
    r = await fetcher(API + ruta, { method: "DELETE", headers: { authorization: "Bearer " + clave, "stripe-version": STRIPE_VERSION }, signal: senalTimeout() });
  } catch (e) {
    throw normalizarErrorFetch(e);
  }
  let j = null; try { j = await r.json(); } catch (e) { /* cuerpo no JSON */ }
  if (r.status === 404 && j && j.error && j.error.code === "resource_missing") return { ausente: true };
  if (!r.ok || !j) { const e = new Error((j && j.error && j.error.message) || "Stripe error"); e.status = r.status; throw e; }
  return j;
}

function cabeceras(origenes, req) {
  const o = req.headers.get("origin");
  const cab = {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
    "access-control-allow-methods": "POST, OPTIONS",
    vary: "origin",
  };
  if (o && origenes.includes(o)) cab["access-control-allow-origin"] = o;
  return cab;
}
const MENSAJES = { "42501": [403, "Company management access required"], "22023": [400, null], "55000": [409, null], P0001: [400, null] };
function errorRpc(e) {
  const m = MENSAJES[e && e.code];
  return m ? { status: m[0], error: m[1] || String(e.message || "Request not accepted").slice(0, 200) } : null;
}
function uuid(v) { return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v); }
const CLAVES_PORTAL = new Set(["empresa_id"]);
const CLAVES_CHECKOUT = new Set(["empresa_id", "plan_id", "ciclo", "asistencia", "consentimiento", "oferta"]);
const CLAVES_CONSENTIMIENTO = new Set(["terminos", "privacidad", "recurrente"]);

/** Edge Functions con JWT de la persona: crear-checkout ("checkout") y portal-facturacion ("portal"). */
export function crearHandlerPersona(op) {
  const { tipo, usuario, stripeClave, fetcher, appUrl, origenes, terminos, log } = op;
  const lista = origenes && origenes.length ? origenes : [appUrl];
  return async function (req) {
    const cab = cabeceras(lista, req);
    const origin = req.headers.get("origin");
    const responder = (x, status, extra) => new Response(JSON.stringify(x), { status: status || 200, headers: extra ? Object.assign({}, cab, extra) : cab });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cab });
    if (req.method !== "POST") return responder({ error: "Method not allowed" }, 405, { allow: "POST, OPTIONS" });
    if (origin && !lista.includes(origin)) return responder({ error: "Origin not allowed" }, 403);
    if (!stripeClave) return responder({ error: "Online payments are not configured" }, 503);
    const jwt = ((req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i) || [])[1];
    if (!jwt) return responder({ error: "Sign in again" }, 401);
    const leido = await leerCuerpoAcotado(req, MAX_JSON_BYTES);
    if (!leido.ok) return responder({ error: leido.error }, leido.status);
    let b; try { b = parseJsonSeguro(leido.texto); } catch (e) { return responder({ error: "Invalid request" }, 400); }
    if (!b || !uuid(b.empresa_id)) return responder({ error: "Invalid request" }, 400);
    const sb = usuario(jwt);
    try {
      if (tipo === "portal") {
        if (!soloClavesPermitidas(b, CLAVES_PORTAL)) return responder({ error: "Invalid request" }, 400);
        const r = await sb.rpc("routero_portal_datos", { p_empresa: b.empresa_id });
        if (r.error) { const e = errorRpc(r.error); if (e) return responder({ error: e.error }, e.status); throw r.error; }
        const s = await llamarStripe(fetcher, stripeClave, "billing_portal/sessions", { customer: r.data.cliente, return_url: appUrl + "/#/plan" });
        return responder({ url: s.url });
      }
      if (!soloClavesPermitidas(b, CLAVES_CHECKOUT)) return responder({ error: "Invalid request" }, 400);
      if (typeof b.plan_id !== "string" || b.plan_id.length > 60 || !["mensual", "anual"].includes(b.ciclo) || !esObjetoPlanoSeguro(b.consentimiento) || !soloClavesPermitidas(b.consentimiento, CLAVES_CONSENTIMIENTO))
        return responder({ error: "Invalid request" }, 400);
      if (b.oferta !== undefined && b.oferta !== null && ofertaId(b.oferta) === null) return responder({ error: "Invalid request" }, 400);
      const oferta = ofertaId(b.oferta);
      const c = b.consentimiento;
      const args = { p_empresa: b.empresa_id, p_plan: b.plan_id, p_ciclo: b.ciclo, p_asistencia: b.asistencia === true,
        p_consentimiento: { terminos: c.terminos === true, privacidad: c.privacidad === true, recurrente: c.recurrente === true } };
      if (oferta) args.p_oferta = oferta;
      const r = await sb.rpc("routero_checkout_datos", args);
      if (r.error) { const e = errorRpc(r.error); if (e) return responder({ error: e.error }, e.status); throw r.error; }
      // Misma petición (empresa, plan, ciclo, personas, oferta, minuto) = misma sesión: un doble clic no crea dos.
      const idem = ["routero", r.data.empresa_id, r.data.plan_id, r.data.ciclo, r.data.extras, !!r.data.asistencia, r.data.oferta_id || "", Math.floor(Date.now() / 60000)].join(":");
      const s = await llamarStripe(fetcher, stripeClave, "checkout/sessions", sesionCheckout(r.data, appUrl, terminos), idem);
      return responder({ url: s.url });
    } catch (e) {
      if (log) log("billing " + tipo + " failed: " + (e && e.message));
      if (esTimeout(e)) return responder({ error: "Payments are taking too long right now. Try again in a moment." }, 504);
      return responder({ error: "Payments are not available right now. Try again in a few minutes." }, 502);
    }
  };
}

/** Edge Function stripe-webhook: sin JWT; la autenticación es la firma de Stripe. Usa la clave restringida para completar
    el resumen (completarResumen) y para cancelar la suscripción cuando el servidor lo pide (reembolso total del periodo actual). */
export function crearHandlerWebhook(op) {
  const { admin, secreto, stripeClave, fetcher, ahora, log } = op;
  const baseCab = { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" };
  return async function (req) {
    const responder = (x, status, extra) => new Response(JSON.stringify(x), { status: status || 200, headers: extra ? Object.assign({}, baseCab, extra) : baseCab });
    if (req.method !== "POST") return responder({ error: "Method not allowed" }, 405, { allow: "POST" });
    if (!secreto || !stripeClave) return responder({ error: "Webhook not configured" }, 503);
    const leido = await leerCuerpoAcotado(req, MAX_WEBHOOK_BYTES);
    if (!leido.ok) return responder({ error: leido.error }, leido.status);
    const cuerpo = leido.texto;
    const ok = await verificarFirma(cuerpo, req.headers.get("stripe-signature") || "", secreto, Math.floor((ahora ? ahora() : Date.now()) / 1000));
    if (!ok) return responder({ error: "Invalid signature" }, 400);
    let ev; try { ev = parseJsonSeguro(cuerpo); } catch (e) { return responder({ error: "Invalid JSON" }, 400); }
    if (!ev) return responder({ error: "Invalid JSON" }, 400);
    const resumen = resumirEvento(ev);
    if (!resumen) return responder({ recibido: true, accion: "ignorado" });
    // Lookups and the cancellation can fail for a moment: 500 and Stripe retries the event (the server answers a repeat with the
    // first result, so a pending cancellation is tried again).
    try { await completarResumen(resumen, fetcher, stripeClave); }
    catch (e) { if (log) log("stripe event " + resumen.id + " lookup failed: " + (e && e.message)); return responder({ error: "Retry later" }, esTimeout(e) ? 504 : 500); }
    const r = await admin.rpc("routero_stripe_evento", { p: resumen });
    if (r.error) {
      if (log) log("stripe event " + resumen.id + " failed: " + r.error.message);
      // 22023 = evento con datos inválidos: reintentar no lo arregla. Lo demás: 500 y Stripe reintenta.
      return r.error.code === "22023" ? responder({ recibido: true, accion: "invalido" }) : responder({ error: "Retry later" }, 500);
    }
    const cancelar = r.data && id(r.data.cancelar, "sub_");
    if (cancelar) {
      try { await borrarEnStripe(fetcher, stripeClave, "subscriptions/" + cancelar); }
      catch (e) { if (log) log("stripe event " + resumen.id + " cancel failed: " + (e && e.message)); return responder({ error: "Retry later" }, esTimeout(e) ? 504 : 500); }
    }
    return responder(Object.assign({ recibido: true }, r.data));
  };
}
