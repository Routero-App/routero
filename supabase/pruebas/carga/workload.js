/* The workload definition: what one "person" (device) sends and how often, derived from the real client (see README.md).
   Every request is one transaction made the way PostgREST makes it: role authenticated + the JWT claims for that transaction,
   then ONE public.routero_* function. Times are REAL seconds; the driver divides them by the compression factor. */
"use strict";
const crypto = require("node:crypto");
const uuid = () => crypto.randomUUID();
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const j = (o) => q(JSON.stringify(o)) + "::jsonb";

// --- cadence, from app/public/js (file:line in README.md) ---
const CADENCE = {
  pollSeconds: 20,             // 04-sync-entidad.js:30 INTERVALO = 20000 + :1527 setInterval(sincronizar, INTERVALO)
  pageSize: 200,               // 04-sync-entidad.js:30 PAGINA = 200 (routero_cambios_desde p_limite)
  compactPage: 1000,           // 04-sync-entidad.js:34 PAGINA_COMPACTA = 1000
  realtimeDelayMs: 250,        // Realtime delivery delay after a commit (assumed); every commit that bumps routero_senal wakes every device
};
// Per role: mean seconds between actions (exponential), REAL time. Defaults are the product's working hypothesis, see README.md.
const ROLES_LIST = {
  vendedor: { sale: 240, salePaidShare: 0.3, saleDeliveryShare: 0.4, abono: 900, newCustomer: 3600, editCustomer: 1800 },
  despacho: { sale: 600, salePaidShare: 0.5, saleDeliveryShare: 0.6, abono: 600, editCustomer: 1800, panel: 900 },
  dueno:    { panel: 300, panelMonth: 900, editProduct: 1800 },
  chofer:   { stop: 240 },
};

function txn(p, call) {
  const claims = { sub: p.usuario, role: "authenticated", session_id: p.session, aud: "authenticated" };
  return "begin; set local role authenticated; select set_config('request.jwt.claims', " + q(JSON.stringify(claims)) +
    ", true) is null, set_config('request.method', 'POST', true) is null; select (" + call + ")::text; commit;";
}

// Transport: "pg" (default) builds the SQL a PostgREST request runs; "http" builds the request itself ({ fn, args }) for
// POST <API_URL>/rest/v1/rpc/<fn>, the way supabase-js sends it (see carga.js, HttpPool).
const T = { http: false };
const rpc = (p, fn, args, sqlArgs) => (T.http ? { p, fn: "routero_" + fn, args } : txn(p, `public.routero_${fn}(${sqlArgs})`));
const RPC = {
  acceso_plan: (p) => rpc(p, "acceso_plan", { p_empresa: p.empresa }, q(p.empresa)),
  cambios_desde: (p, rev) => rpc(p, "cambios_desde", { p_empresa: p.empresa, p_revision: rev, p_limite: CADENCE.pageSize },
    `${q(p.empresa)}, ${rev}, ${CADENCE.pageSize}`),
  sync_compacto: (p, st, limit) => rpc(p, "sync_compacto", { p_empresa: p.empresa, p_modo: "inicial", p_tope: st ? st.tope : null,
      p_corte: st ? st.corte : null, p_dias: 90, p_entidad: st && st.sig ? st.sig.entidad : null,
      p_despues: st && st.sig && st.sig.despues ? st.sig.despues : null, p_limite: limit || CADENCE.compactPage },
    `${q(p.empresa)}, 'inicial', ${st ? st.tope : "null"}, ${st ? q(st.corte) : "null"}, 90, ` +
    `${st && st.sig ? q(st.sig.entidad) : "null"}, ${st && st.sig && st.sig.despues ? q(st.sig.despues) : "null"}, ${limit || CADENCE.compactPage}`),
  mis_membresias: (p) => rpc(p, "mis_membresias", {}, ""),
  personalizacion: (p) => rpc(p, "personalizacion", { p_empresa: p.empresa }, q(p.empresa)),
  panel: (p, period) => rpc(p, "panel", { p_empresa: p.empresa, p_periodo: period || "hoy" }, `${q(p.empresa)}, ${q(period || "hoy")}`),
  venta_confirmar: (p, sale) => { const op = uuid(); return rpc(p, "venta_confirmar", { p_empresa: p.empresa, p_op: op, p_venta: sale },
    `${q(p.empresa)}, ${q(op)}, ${j(sale)}`); },
  abono_registrar: (p, creditAmount) => { const op = uuid(); return rpc(p, "abono_registrar", { p_empresa: p.empresa, p_op: op, p_abono: creditAmount },
    `${q(p.empresa)}, ${q(op)}, ${j(creditAmount)}`); },
  aplicar: (p, entity, id, version, changes) => { const op = uuid(); return rpc(p, "aplicar",
    { p_empresa: p.empresa, p_op: op, p_entidad: entity, p_id: id, p_version: version, p_cambios: changes },
    `${q(p.empresa)}, ${q(op)}, ${q(entity)}, ${q(id)}, ${version}, ${j(changes)}`); },
};

/** A sale as app/public/js/04-sync-entidad.js opVenta() builds it (3-8 lines at list price, optional payment and delivery). */
function buildSale(p, co, rnd, opts) {
  const n = 3 + Math.floor(rnd() * 6), lines = [], used = new Set();
  let subtotal = 0;
  for (let i = 0; i < n; i++) {
    let v; do { v = co.variants[Math.floor(rnd() * co.variants.length)]; } while (used.has(v.id)); used.add(v.id);
    const qty = 1 + Math.floor(rnd() * 12);
    subtotal += qty * v.precio;
    lines.push({ id: uuid(), variante_id: v.id, cantidad: qty, precio_centavos: v.precio,
      datos: { productoId: "p", descripcion: "Variant", unidades: 12, oz: null, aplicaSodaTax: false, especial: false, sku: "SKU" } });
  }
  const customer = co.customers[Math.floor(rnd() * co.customers.length)];
  const sale = { id: uuid(), cliente_id: customer.id, lineas: lines, descuento_centavos: 0, cargos_centavos: 0,
    datos: { fecha: new Date().toISOString(), cliente: "Customer", vendedor: "Seller", iva: 0, sodaTax: 0, otrosCargos: 0,
             descuentoModo: "monto", descuentoValor: 0, notas: "" } };
  if (opts.paid) sale.pago = { id: uuid(), monto_centavos: subtotal, datos: { metodo: "efectivo", referencia: "", vendedor: "Seller", fecha: sale.datos.fecha } };
  if (opts.delivery && co.trucks.length) {
    const t = co.trucks[Math.floor(rnd() * co.trucks.length)], date = co.today;
    const key = date + "|" + t.camion;
    co.routeIds[key] = co.routeIds[key] || uuid();
    sale.asignar = { ruta_id: co.routeIds[key], camion_id: t.camion, chofer_id: t.chofer, fecha: date, parada_id: uuid() };
  }
  return { venta: sale, total: subtotal, paid: opts.paid ? subtotal : 0 };
}

module.exports = { CADENCE, ROLES: ROLES_LIST, RPC, buildSale, uuid, q, useHttp: (v) => { T.http = !!v; } };
