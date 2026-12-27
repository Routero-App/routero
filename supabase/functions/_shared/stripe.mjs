/* Billing with Stripe Checkout (hosted by Stripe): logic of the crear-checkout, portal-facturacion and
   stripe-webhook Edge Functions. No SDK: the Stripe API through fetch (form) and the webhook signature with WebCrypto.
   Everything is injected (Supabase clients, fetch, clock) to test it in Node: tests/test_stripe.js.
   Prices and permission are decided by the server (routero_checkout_datos / routero_portal_datos); nothing is chosen here. */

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
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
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

/** Reads the HTTP body enforcing a hard byte limit before parsing JSON or verifying the HMAC. */
export async function readBoundedBody(req, maxBytes) {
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
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch (_) {
          /* stream cerrado */
        }
        return { ok: false, status: 413, error: "Payload too large" };
      }
      chunks.push(value);
    }
  } catch (_) {
    return { ok: false, status: 400, error: "Invalid request" };
  }
  const joined = new Uint8Array(total);
  let pos = 0;
  for (const t of chunks) {
    joined.set(t, pos);
    pos += t.byteLength;
  }
  return { ok: true, texto: new TextDecoder().decode(joined) };
}

function esObjetoPlanoSeguro(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  for (const k of Object.keys(v)) {
    if (FORBIDDEN_KEYS.has(k)) return false;
  }
  return true;
}

function soloClavesPermitidas(obj, allowed) {
  return Object.keys(obj).every((k) => allowed.has(k));
}

function parseJsonSeguro(text) {
  const obj = JSON.parse(text);
  if (!esObjetoPlanoSeguro(obj)) return null;
  if (/"(__proto__|constructor|prototype)"\s*:/.test(text)) return null;
  return obj;
}

/** {a:{b:[{c:1}]}} -> "a[b][0][c]=1" (the Stripe API's form format). Skips null/undefined. */
export function formEncode(obj) {
  const parts = [];
  (function put(prefix, v) {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) {
      v.forEach((x, i) => put(prefix + "[" + i + "]", x));
      return;
    }
    if (typeof v === "object") {
      Object.keys(v).forEach((k) => put(prefix ? prefix + "[" + k + "]" : k, v[k]));
      return;
    }
    parts.push(encodeURIComponent(prefix) + "=" + encodeURIComponent(String(v)));
  })("", obj);
  return parts.join("&");
}

function hex(buf) {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
function igualesTiempoConstante(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Verifies the Stripe-Signature header (t=...,v1=...) over the UNMODIFIED body. Returns true/false. */
export async function verifySignature(body, header, secret, nowSec, tolerance = TOLERANCIA_S) {
  if (typeof body !== "string" || typeof header !== "string" || typeof secret !== "string" || !secret) return false;
  let t = null;
  const signatures = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim(),
      v = part.slice(i + 1).trim();
    if (k === "t" && /^\d{1,12}$/.test(v)) t = Number(v);
    if (k === "v1" && /^[0-9a-f]{64}$/.test(v)) signatures.push(v);
  }
  if (t === null || !signatures.length || Math.abs(nowSec - t) > tolerance) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, enc.encode(t + "." + body)));
  return signatures.some((f) => igualesTiempoConstante(f, expected));
}

/** Signs a body the way Stripe would (tests only). */
export async function signPayload(body, secret, t) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return "t=" + t + ",v1=" + hex(await crypto.subtle.sign("HMAC", key, enc.encode(t + "." + body)));
}

function id(v, prefix) {
  const s = v && typeof v === "object" ? v.id : v;
  return typeof s === "string" && s.indexOf(prefix) === 0 ? s : null;
}
function uuidMin(v) {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v) ? v : null;
}
function ofertaId(v) {
  return typeof v === "string" && /^[a-z0-9-]{1,60}$/.test(v) ? v : null;
}
function meta(o) {
  return o && typeof o === "object" && o.metadata && typeof o.metadata === "object" ? o.metadata : {};
}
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

/** Stripe event -> summary for routero_stripe_evento (or null if it doesn't matter). API shape pinned in STRIPE_VERSION
    (invoice.parent.subscription_details, current_period_end in the items); the webhook in Stripe uses the same version. */
export function summarizeEvent(ev) {
  if (
    !ev ||
    typeof ev !== "object" ||
    typeof ev.id !== "string" ||
    typeof ev.type !== "string" ||
    !ev.data ||
    !ev.data.object
  )
    return null;
  const o = ev.data.object,
    base = { id: ev.id, tipo: ev.type };
  if (ev.type === "checkout.session.completed") {
    if (o.mode !== "subscription") return null;
    const m = meta(o);
    return Object.assign(base, {
      empresa_id: o.client_reference_id || m.empresa_id || null,
      cliente: id(o.customer, "cus_"),
      suscripcion: id(o.subscription, "sub_"),
      plan_id: m.plan_id || null,
      ciclo: m.ciclo || null,
      oferta: ofertaId(m.oferta),
      usuario_id: uuidMin(m.usuario_id),
    });
  }
  if (ev.type === "invoice.paid" || ev.type === "invoice.payment_failed") {
    const det = (o.parent && o.parent.subscription_details) || {};
    const m = meta(det);
    const lines = o.lines && Array.isArray(o.lines.data) ? o.lines.data : [];
    // The paid period: the subscription's line (not the setup one, which is a one-time payment).
    const ln = lines.filter(
      (l) => l && l.period && Number.isSafeInteger(l.period.end) && l.period.end > (l.period.start || 0)
    );
    const end = ln.length
      ? Math.max.apply(
          null,
          ln.map((l) => l.period.end)
        )
      : null;
    return Object.assign(base, {
      empresa_id: m.empresa_id || null,
      cliente: id(o.customer, "cus_"),
      suscripcion: id(det.subscription, "sub_"),
      plan_id: m.plan_id || null,
      ciclo: m.ciclo || null,
      periodo_fin: end,
      monto_centavos: Number.isSafeInteger(o.amount_paid) ? o.amount_paid : null,
      moneda: typeof o.currency === "string" ? o.currency.toUpperCase() : null,
      factura: id(o.id, "in_"),
    });
  }
  if (ev.type === "customer.subscription.updated" || ev.type === "customer.subscription.deleted") {
    const m = meta(o);
    return Object.assign(base, {
      empresa_id: m.empresa_id || null,
      cliente: id(o.customer, "cus_"),
      suscripcion: id(o.id, "sub_"),
      plan_id: m.plan_id || null,
      ciclo: m.ciclo || null,
      periodo_fin: finPeriodo(o),
      cancela_en: finProgramado(o),
    });
  }
  // Money at risk: refunds, disputes and early fraud warnings, recorded in the company's history. The company is found by the
  // Stripe customer; disputes and warnings don't carry one, so completeSummary looks it up from the payment (pago).
  if (
    ev.type === "charge.refunded" ||
    ev.type === "charge.dispute.created" ||
    ev.type === "radar.early_fraud_warning.created"
  ) {
    const refund = ev.type === "charge.refunded";
    const charge = refund ? id(o.id, "ch_") : id(o.charge, "ch_");
    const amount = refund ? o.amount_refunded : o.amount;
    const r = Object.assign(base, {
      empresa_id: null,
      cliente: id(o.customer, "cus_"),
      cargo: charge,
      pago: id(o.payment_intent, "pi_"),
      monto_centavos: Number.isSafeInteger(amount) ? amount : null,
      moneda: typeof o.currency === "string" ? o.currency.toUpperCase() : null,
    });
    if (refund) r.reembolso_total = o.refunded === true;
    return r;
  }
  return null;
}

/** Checkout Session parameters from what routero_checkout_datos returned.
    With a new-customer offer (d.oferta_id): besides the normal monthly price there's a one-time line (the offer's price)
    and, if there are additional people, another one-time line with their first months; subscription_data.trial_end (computed on the server)
    makes Stripe charge those lines now and start the monthly billing when it ends. With a discount/offer, promotion codes aren't allowed. */
export function checkoutSession(d, appUrl, terms) {
  const items = [{ price: d.precio, quantity: 1 }];
  if (d.extras > 0 && d.precio_extra) items.push({ price: d.precio_extra, quantity: d.extras });
  if (d.asistencia) items.push({ price: d.asistencia, quantity: 1 });
  const offer = d.oferta_id ? d : null;
  if (offer) {
    items.push({ price: d.oferta_precio, quantity: 1 });
    if (d.extras > 0 && Number.isSafeInteger(d.extra_centavos_promo) && d.extra_centavos_promo > 0)
      items.push({
        price_data: {
          currency: "usd",
          unit_amount: d.extra_centavos_promo,
          tax_behavior: "exclusive",
          product_data: { name: "Extra people — first " + (d.oferta_meses || 2) + " months", tax_code: TAX_CODE_SAAS },
        },
        quantity: d.extras,
      });
  }
  const md = {
    empresa_id: d.empresa_id,
    plan_id: d.plan_id,
    ciclo: d.ciclo,
    usuario_id: d.usuario_id || "",
    terminos: terms || "",
  };
  if (offer) md.oferta = d.oferta_id;
  const p = {
    mode: "subscription",
    line_items: items,
    client_reference_id: d.empresa_id,
    success_url: appUrl + "/#/plan?pago=listo",
    cancel_url: appUrl + "/#/plan/billing?pago=cancelado",
    // Stripe Tax: sales tax is added on top of the price where Routero is registered. It needs the full billing address;
    // business customers can add a tax ID for their invoice.
    automatic_tax: { enabled: "true" },
    billing_address_collection: "required",
    tax_id_collection: { enabled: "true" },
    // Routero bills companies: Checkout always asks the legal business name (it goes on the invoice and the customer);
    // the person's own name is optional.
    name_collection: { business: { enabled: "true" }, individual: { enabled: "true", optional: "true" } },
    integration_identifier: INTEGRATION_ID,
    metadata: md,
    subscription_data: { metadata: md, description: "Routero " + d.plan_id + " (" + d.ciclo + ")" },
  };
  if (offer) p.subscription_data.trial_end = d.trial_end;
  else p.allow_promotion_codes = "true";
  // An existing customer must take the address/name typed in Checkout, or Stripe rejects automatic tax (no address on file).
  if (d.cliente) {
    p.customer = d.cliente;
    p.customer_update = { address: "auto", name: "auto" };
  } else if (d.correo) p.customer_email = d.correo;
  return p;
}

export async function callStripe(fetcher, key, route, params, idem) {
  const header = {
    authorization: "Bearer " + key,
    "content-type": "application/x-www-form-urlencoded",
    "stripe-version": STRIPE_VERSION,
  };
  if (idem) header["idempotency-key"] = idem;
  let r;
  try {
    r = await fetcher(API + route, {
      method: "POST",
      headers: header,
      body: formEncode(params),
      signal: senalTimeout(),
    });
  } catch (e) {
    throw normalizarErrorFetch(e);
  }
  let j = null;
  try {
    j = await r.json();
  } catch (e) {
    /* cuerpo no JSON */
  }
  if (!r.ok || !j) {
    const e = new Error((j && j.error && j.error.message) || "Stripe error");
    e.status = r.status;
    throw e;
  }
  return j;
}

/** GET on the Stripe API (parameters in the URL, same form format). */
export async function queryStripe(fetcher, key, route, params) {
  const q = params ? "?" + formEncode(params) : "";
  let r;
  try {
    r = await fetcher(API + route + q, {
      method: "GET",
      headers: { authorization: "Bearer " + key, "stripe-version": STRIPE_VERSION },
      signal: senalTimeout(),
    });
  } catch (e) {
    throw normalizarErrorFetch(e);
  }
  let j = null;
  try {
    j = await r.json();
  } catch (e) {
    /* cuerpo no JSON */
  }
  if (!r.ok || !j) {
    const e = new Error((j && j.error && j.error.message) || "Stripe error");
    e.status = r.status;
    throw e;
  }
  return j;
}

/** What the event doesn't carry and the server needs, asked from Stripe with the restricted key:
    - dispute / fraud warning without a customer: the payment's customer (payment_intents, read);
    - full refund: the invoice that paid that charge (invoice_payments, read), to know whether it was the current period. */
export async function completeSummary(r, fetcher, key) {
  if ((r.tipo === "charge.dispute.created" || r.tipo === "radar.early_fraud_warning.created") && !r.cliente && r.pago) {
    const pi = await queryStripe(fetcher, key, "payment_intents/" + r.pago);
    r.cliente = id(pi.customer, "cus_");
  }
  if (r.tipo === "charge.refunded" && r.reembolso_total && r.pago) {
    const l = await queryStripe(fetcher, key, "invoice_payments", {
      "payment[type]": "payment_intent",
      "payment[payment_intent]": r.pago,
      limit: 1,
    });
    const f = l && Array.isArray(l.data) && l.data[0];
    r.factura = f ? id(f.invoice, "in_") : null;
  }
  return r;
}

/** DELETE on the Stripe API (cancel subscription, delete customer); used by the account deletion worker.
    If Stripe no longer has it (404 resource_missing) it counts as done, so the worker can retry without failing. */
export async function deleteInStripe(fetcher, key, route) {
  let r;
  try {
    r = await fetcher(API + route, {
      method: "DELETE",
      headers: { authorization: "Bearer " + key, "stripe-version": STRIPE_VERSION },
      signal: senalTimeout(),
    });
  } catch (e) {
    throw normalizarErrorFetch(e);
  }
  let j = null;
  try {
    j = await r.json();
  } catch (e) {
    /* cuerpo no JSON */
  }
  if (r.status === 404 && j && j.error && j.error.code === "resource_missing") return { ausente: true };
  if (!r.ok || !j) {
    const e = new Error((j && j.error && j.error.message) || "Stripe error");
    e.status = r.status;
    throw e;
  }
  return j;
}

function cabeceras(origins, req) {
  const o = req.headers.get("origin");
  const header = {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
    "access-control-allow-methods": "POST, OPTIONS",
    vary: "origin",
  };
  if (o && origins.includes(o)) header["access-control-allow-origin"] = o;
  return header;
}
const MESSAGES = {
  42501: [403, "Company management access required"],
  22023: [400, null],
  55000: [409, null],
  P0001: [400, null],
};
function errorRpc(e) {
  const m = MESSAGES[e && e.code];
  return m ? { status: m[0], error: m[1] || String(e.message || "Request not accepted").slice(0, 200) } : null;
}
function uuid(v) {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
const CLAVES_PORTAL = new Set(["empresa_id", "accion"]);
const CLAVES_CHECKOUT = new Set(["empresa_id", "plan_id", "ciclo", "asistencia", "consentimiento", "oferta"]);
const CLAVES_CONSENTIMIENTO = new Set(["terminos", "privacidad", "recurrente"]);

/** Edge Functions with the person's JWT: crear-checkout ("checkout") and portal-facturacion ("portal"). */
export function createPersonHandler(op) {
  const {
    tipo: type,
    usuario: user,
    stripeClave: stripeKey,
    fetcher,
    appUrl,
    origenes: origins,
    terminos: terms,
    log,
  } = op;
  const list = origins && origins.length ? origins : [appUrl];
  return async function (req) {
    const header = cabeceras(list, req);
    const origin = req.headers.get("origin");
    const respond = (x, status, extra) =>
      new Response(JSON.stringify(x), {
        status: status || 200,
        headers: extra ? Object.assign({}, header, extra) : header,
      });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: header });
    if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405, { allow: "POST, OPTIONS" });
    if (origin && !list.includes(origin)) return respond({ error: "Origin not allowed" }, 403);
    if (!stripeKey) return respond({ error: "Online payments are not configured" }, 503);
    const jwt = ((req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i) || [])[1];
    if (!jwt) return respond({ error: "Sign in again" }, 401);
    const read = await readBoundedBody(req, MAX_JSON_BYTES);
    if (!read.ok) return respond({ error: read.error }, read.status);
    let b;
    try {
      b = parseJsonSeguro(read.texto);
    } catch (e) {
      return respond({ error: "Invalid request" }, 400);
    }
    if (!b || !uuid(b.empresa_id)) return respond({ error: "Invalid request" }, 400);
    const sb = user(jwt);
    try {
      if (type === "portal") {
        if (!soloClavesPermitidas(b, CLAVES_PORTAL) || (b.accion !== undefined && b.accion !== "cancelar"))
          return respond({ error: "Invalid request" }, 400);
        const r = await sb.rpc("routero_portal_datos", { p_empresa: b.empresa_id });
        if (r.error) {
          const e = errorRpc(r.error);
          if (e) return respond({ error: e.error }, e.status);
          throw r.error;
        }
        const session = { customer: r.data.cliente, return_url: appUrl + "/#/plan" };
        if (b.accion === "cancelar") {
          // Straight to the page that cancels, without the rest of the portal in between (venta/PAYMENTS.md, "Cancelling")
          if (!r.data.suscripcion) return respond({ error: "There is no subscription to cancel" }, 409);
          session["flow_data[type]"] = "subscription_cancel";
          session["flow_data[subscription_cancel][subscription]"] = r.data.suscripcion;
        }
        const s = await callStripe(fetcher, stripeKey, "billing_portal/sessions", session);
        return respond({ url: s.url });
      }
      if (!soloClavesPermitidas(b, CLAVES_CHECKOUT)) return respond({ error: "Invalid request" }, 400);
      if (
        typeof b.plan_id !== "string" ||
        b.plan_id.length > 60 ||
        !["mensual", "anual"].includes(b.ciclo) ||
        !esObjetoPlanoSeguro(b.consentimiento) ||
        !soloClavesPermitidas(b.consentimiento, CLAVES_CONSENTIMIENTO)
      )
        return respond({ error: "Invalid request" }, 400);
      if (b.oferta !== undefined && b.oferta !== null && ofertaId(b.oferta) === null)
        return respond({ error: "Invalid request" }, 400);
      const offer = ofertaId(b.oferta);
      const c = b.consentimiento;
      const args = {
        p_empresa: b.empresa_id,
        p_plan: b.plan_id,
        p_ciclo: b.ciclo,
        p_asistencia: b.asistencia === true,
        p_consentimiento: {
          terminos: c.terminos === true,
          privacidad: c.privacidad === true,
          recurrente: c.recurrente === true,
        },
      };
      if (offer) args.p_oferta = offer;
      const r = await sb.rpc("routero_checkout_datos", args);
      if (r.error) {
        const e = errorRpc(r.error);
        if (e) return respond({ error: e.error }, e.status);
        throw r.error;
      }
      // Same request (company, plan, cycle, people, offer, minute) = same session: a double click doesn't create two.
      const idem = [
        "routero",
        r.data.empresa_id,
        r.data.plan_id,
        r.data.ciclo,
        r.data.extras,
        !!r.data.asistencia,
        r.data.oferta_id || "",
        Math.floor(Date.now() / 60000),
      ].join(":");
      const s = await callStripe(fetcher, stripeKey, "checkout/sessions", checkoutSession(r.data, appUrl, terms), idem);
      return respond({ url: s.url });
    } catch (e) {
      if (log) log("billing " + type + " failed: " + (e && e.message));
      if (esTimeout(e))
        return respond({ error: "Payments are taking too long right now. Try again in a moment." }, 504);
      return respond({ error: "Payments are not available right now. Try again in a few minutes." }, 502);
    }
  };
}

/** stripe-webhook Edge Function: no JWT; the authentication is Stripe's signature. Uses the restricted key to complete
    the summary (completeSummary) and to cancel the subscription when the server asks for it (full refund of the current period). */
export function createWebhookHandler(op) {
  const { admin, secreto: secret, stripeClave: stripeKey, fetcher, ahora: now, log } = op;
  const baseHeader = {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  };
  return async function (req) {
    const respond = (x, status, extra) =>
      new Response(JSON.stringify(x), {
        status: status || 200,
        headers: extra ? Object.assign({}, baseHeader, extra) : baseHeader,
      });
    if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405, { allow: "POST" });
    if (!secret || !stripeKey) return respond({ error: "Webhook not configured" }, 503);
    const read = await readBoundedBody(req, MAX_WEBHOOK_BYTES);
    if (!read.ok) return respond({ error: read.error }, read.status);
    const body = read.texto;
    const ok = await verifySignature(
      body,
      req.headers.get("stripe-signature") || "",
      secret,
      Math.floor((now ? now() : Date.now()) / 1000)
    );
    if (!ok) return respond({ error: "Invalid signature" }, 400);
    let ev;
    try {
      ev = parseJsonSeguro(body);
    } catch (e) {
      return respond({ error: "Invalid JSON" }, 400);
    }
    if (!ev) return respond({ error: "Invalid JSON" }, 400);
    const summary = summarizeEvent(ev);
    if (!summary) return respond({ recibido: true, accion: "ignorado" });
    // Lookups and the cancellation can fail for a moment: 500 and Stripe retries the event (the server answers a repeat with the
    // first result, so a pending cancellation is tried again).
    try {
      await completeSummary(summary, fetcher, stripeKey);
    } catch (e) {
      if (log) log("stripe event " + summary.id + " lookup failed: " + (e && e.message));
      return respond({ error: "Retry later" }, esTimeout(e) ? 504 : 500);
    }
    const r = await admin.rpc("routero_stripe_evento", { p: summary });
    if (r.error) {
      if (log) log("stripe event " + summary.id + " failed: " + r.error.message);
      // 22023 = event with invalid data: retrying doesn't fix it. Anything else: 500 and Stripe retries.
      return r.error.code === "22023"
        ? respond({ recibido: true, accion: "invalido" })
        : respond({ error: "Retry later" }, 500);
    }
    const cancel = r.data && id(r.data.cancelar, "sub_");
    if (cancel) {
      try {
        await deleteInStripe(fetcher, stripeKey, "subscriptions/" + cancel);
      } catch (e) {
        if (log) log("stripe event " + summary.id + " cancel failed: " + (e && e.message));
        return respond({ error: "Retry later" }, esTimeout(e) ? 504 : 500);
      }
    }
    return respond(Object.assign({ recibido: true }, r.data));
  };
}
