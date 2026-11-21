/* Subscription UI. All authority and limits are checked again by server RPCs.
   English strings are grouped here until ingles-primero lands. */
var LP = window.LP = window.LP || {};
LP.suscripciones = (function () {
  "use strict";
  var esc = LP.util.esc, acceso = null, revision = 0;
  var EN = { title: "My plan", admin: "Routero administration", refresh: "Refresh", loading: "Loading…", error: "Unable to load. Check your connection and try again.",
    readonly: "Your company is read-only. You can view and export data and request account or company deletion. Pending changes are preserved.",
    expired: "Your subscription has expired. The server applies the plan's grace period before read-only mode.",
    contact: "Contact support to discuss your plan. No purchases or payment links are offered here.", unpriced: "Not configured", save: "Save", cancel: "Cancel", reason: "Reason", confirm: "Confirm change", history: "History", plans: "Manage plans", devices: "Device slots" };
  function t(k) { return LP.t && LP.t.tiene && LP.t.tiene("subscriptions." + k) ? LP.t("subscriptions." + k) : EN[k] || k; }
  function s() { return LP.login && LP.login.sesion(); }
  function key(x) { return x ? x.usuarioId + "/" + x.empresaId : ""; }
  function cacheKey(x) { return "routero:emp:" + x.empresaId + ":plan:" + x.usuarioId; }
  function actual() {
    var x = s(), scope = key(x);
    if (!x) return null;
    if (acceso && acceso.key === scope) return acceso.datos;
    try {
      var guardado = JSON.parse(localStorage.getItem(cacheKey(x)) || "null");
      if (guardado && guardado.key === scope && guardado.datos && typeof guardado.datos.solo_lectura === "boolean") { acceso = guardado; return guardado.datos; }
    } catch (e) { /* Storage unavailable; the server still enforces every write. */ }
    return null;
  }
  function soloLectura() {
    var d = actual();
    if (!d) return false;
    if (d.solo_lectura) return true;
    return !!(d.gracia_hasta && Date.now() >= Date.parse(d.gracia_hasta));
  }
  async function rpc(nombre, args) {
    var actor = key(s()), c = LP.login && LP.login.cliente();
    if (!c || !actor) throw new Error("Sign in to continue.");
    var r = await c.rpc(nombre, args || {});
    if (key(s()) !== actor) throw new Error("Your session changed. Refresh to continue.");
    if (r.error) throw r.error;
    return r.data;
  }
  function aviso() {
    if (typeof document === "undefined") return;
    var el = document.getElementById("plan-aviso"), d = actual();
    if (!el) return;
    el.hidden = !d || (!soloLectura() && d.estado !== "vencida");
    el.textContent = !el.hidden ? t(soloLectura() ? "readonly" : "expired") : "";
  }
  async function actualizar() {
    var x = s(); if (!x || !x.empresaId) { acceso = null; aviso(); return null; }
    var actor = key(x), rev = ++revision;
    try {
      var d = await rpc("routero_acceso_plan", { p_empresa: x.empresaId });
      if (rev !== revision || actor !== key(s()) || !d || typeof d.solo_lectura !== "boolean") return actual();
      acceso = { key: actor, datos: d };
      try { localStorage.setItem(cacheKey(x), JSON.stringify(acceso)); } catch (e) { /* Keep in memory. */ }
      aviso(); return d;
    } catch (e) { aviso(); return actual(); } // Keep the last restriction on network failure. Server remains authoritative.
  }
  function fecha(v) { return v ? String(v).replace("T", " ").slice(0, 16) : "—"; }
  function valor(v) { return v === null || v === undefined ? t("unpriced") : String(v); }
  function par(k, v) { return '<dt>' + esc(k) + '</dt><dd>' + esc(valor(v)) + '</dd>'; }
  function limites(d) { return '<dl class="ficha-datos">' + par("Plan", d.plan) + par("Status", d.estado) + par("Trial days remaining", d.dias_prueba) +
    par("Trial ends", fecha(d.fin_prueba)) + par("Next billing date", fecha(d.proximo_cobro)) + par("Read-only", d.solo_lectura ? "Yes" : "No") +
    par("Users / limit", d.usuarios_usados + " / " + valor(d.usuarios)) + par("Active sign-ins / limit", d.dispositivos_usados + " / " + valor(d.dispositivos)) +
    par("Included modules", (d.modulos || []).join(", ")) + '</dl>'; }
  function vigente(el, actor) { return el.isConnected && actor === key(s()); }
  async function miPlan(el) {
    var actor = key(s());
    LP.ui.encabezado(t("title"), "Subscription and limits", '<a class="btn" href="#/cuenta">My account</a>');
    el.innerHTML = '<p role="status">' + esc(t("loading")) + '</p>';
    try {
      var d = await rpc("routero_mi_plan", { p_empresa: s().empresaId });
      if (!vigente(el, actor)) return;
      el.innerHTML = '<section class="tarjeta">' + limites(d) + (d.solo_lectura ? '<p role="status">' + esc(t("readonly")) + '</p>' : '') +
        '<p>' + esc(t("contact")) + '</p><p>' + esc(d.contacto || "routero.support@gmail.com") + '</p><button class="btn" id="plan-refresh">' + esc(t("refresh")) + '</button></section><div id="plan-admin"></div>';
      el.querySelector("#plan-refresh").onclick = function () { miPlan(el); };
      var op = await rpc("routero_soy_operador");
      if (op === true && vigente(el, actor)) el.querySelector("#plan-admin").innerHTML = '<a class="btn" href="#/operador">' + esc(t("admin")) + '</a>';
    } catch (e) { if (vigente(el, actor)) { el.innerHTML = '<p role="alert">' + esc(e.message || t("error")) + '</p><button class="btn" id="plan-retry">' + esc(t("refresh")) + '</button>'; el.querySelector("#plan-retry").onclick = function () { miPlan(el); }; } }
  }
  function campo(id, label, v, type) { return '<div class="campo"><label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" type="' + (type || "text") + '" value="' + esc(v === null || v === undefined ? "" : v) + '"></div>'; }
  function opciones(xs, selected) { return xs.map(function (x) { return '<option value="' + esc(x.id || x) + '"' + ((x.id || x) === selected ? ' selected' : '') + '>' + esc(x.nombre || x) + '</option>'; }).join(""); }
  function uid() { return LP.util.uuid ? LP.util.uuid() : crypto.randomUUID(); }
  function iso(v) { if (!v) return null; var d = new Date(v); if (isNaN(d.getTime())) throw new Error("Invalid date"); return d.toISOString(); }
  function decimal(v, optional) { if (optional && !v.trim()) return null; if (!/^\d+$/.test(v) || !Number.isSafeInteger(Number(v))) throw new Error("Enter a whole number of cents or a whole-number limit."); return Number(v); }
  function dialogo(titulo, html, enviar) {
    var busy = false;
    LP.ui.modal({ titulo: titulo, html: html + '<p id="sub-error" role="alert"></p>', botones: [{ texto: t("cancel") }, { texto: t("confirm"), accion: async function (_, m) {
      if (busy) return false;
      busy = true;
      try { await enviar(m.el); m.cerrar(); } catch (e) { m.el.querySelector("#sub-error").textContent = e.message || t("error"); } finally { busy = false; }
      return false;
    } }] });
  }
  function editar(d, planes, refrescar) {
    var actor = key(s()), op = uid();
    dialogo("Subscription: " + d.empresa,
      '<p>Changes take effect on the server. No charge will be made. Data is retained when suspended or cancelled.</p><div class="campo"><label for="sub-plan">Plan</label><select id="sub-plan">' + opciones(planes.filter(function (p) { return p.activo; }), d.plan_id) + '</select></div>' +
      '<div class="campo"><label for="sub-status">Status</label><select id="sub-status">' + opciones(["prueba", "activa", "vencida", "suspendida", "cancelada"], d.estado) + '</select></div>' +
      campo("sub-trial", "Trial ends (UTC)", d.fin_prueba ? d.fin_prueba.slice(0, 16) : "", "datetime-local") + campo("sub-next", "Next billing date (UTC)", d.proximo_cobro ? d.proximo_cobro.slice(0, 16) : "", "datetime-local") +
      campo("sub-notes", "Operator notes", d.notas || "") + campo("sub-reason", t("reason"), ""), async function (el) {
        if (actor !== key(s())) throw new Error("Session changed.");
        await rpc("routero_operador_cambiar", { p_empresa: d.empresa_id, p_version: d.version, p_op: op, p_motivo: el.querySelector("#sub-reason").value,
          p_cambios: { plan_id: el.querySelector("#sub-plan").value, estado: el.querySelector("#sub-status").value, fin_prueba: iso(el.querySelector("#sub-trial").value && el.querySelector("#sub-trial").value + "Z"), proximo_cobro: iso(el.querySelector("#sub-next").value && el.querySelector("#sub-next").value + "Z"), notas: el.querySelector("#sub-notes").value } });
        await refrescar(); await actualizar();
      });
  }
  function pago(d, refrescar) {
    var id = uid(), actor = key(s());
    dialogo("Record manual payment: " + d.empresa, '<p>This records a payment received outside Routero. It does not charge the customer or change the subscription status.</p>' + campo("pay-cents", "Amount (whole cents)", "", "number") + campo("pay-currency", "Currency", "USD") + campo("pay-date", "Received at (UTC)", new Date().toISOString().slice(0,16), "datetime-local") + campo("pay-ref", "External reference (no card or bank details)", ""), async function (el) {
      if (actor !== key(s())) throw new Error("Session changed.");
      await rpc("routero_operador_pago", { p_empresa: d.empresa_id, p_id: id, p_centavos: decimal(el.querySelector("#pay-cents").value), p_moneda: el.querySelector("#pay-currency").value, p_fecha: iso(el.querySelector("#pay-date").value + "Z"), p_referencia: el.querySelector("#pay-ref").value });
      await refrescar();
    });
  }
  function editarPlan(p, refrescar) {
    var actor = key(s()), nuevo = !p; p = p || { id: "", nombre: "", moneda: "USD", modulos: LP.pers.MODULOS.map(function (m) { return m[0]; }), gracia_dias: 0, contacto: "", activo: true };
    var html = '<p>Prices are editable draft data. Saving a price does not enable billing. Blank prices or limits remain unconfigured. Changes to a plan affect all companies on that plan.</p>' +
      campo("pl-id", "Plan ID", p.id) + campo("pl-name", "Name", p.nombre) + campo("pl-setup", "Setup price (cents)", p.alta_centavos, "number") + campo("pl-month", "Monthly price (cents)", p.mensual_centavos, "number") + campo("pl-currency", "Currency", p.moneda) + campo("pl-users", "User limit", p.usuarios, "number") + campo("pl-devices", "Active sign-in limit", p.dispositivos, "number") + campo("pl-grace", "Grace period (days)", p.gracia_dias, "number") + campo("pl-contact", "Support contact text", p.contacto) +
      campo("pl-modules", "Included module keys (comma separated)", p.modulos.join(",")) + '<label><input id="pl-active" type="checkbox"' + (p.activo ? ' checked' : '') + '> Available for assignment</label>';
    dialogo("Plan settings", html, async function (el) {
      if (actor !== key(s())) throw new Error("Session changed.");
      var id = el.querySelector("#pl-id").value;
      if (!nuevo && id !== p.id) throw new Error("An existing plan ID cannot change.");
      await rpc("routero_operador_guardar_plan", { p_version: nuevo ? 0 : p.version, p_plan: { id: id, nombre: el.querySelector("#pl-name").value,
        alta_centavos: decimal(el.querySelector("#pl-setup").value, true), mensual_centavos: decimal(el.querySelector("#pl-month").value, true), moneda: el.querySelector("#pl-currency").value,
        usuarios: decimal(el.querySelector("#pl-users").value, true), dispositivos: decimal(el.querySelector("#pl-devices").value, true), gracia_dias: decimal(el.querySelector("#pl-grace").value),
        contacto: el.querySelector("#pl-contact").value, modulos: el.querySelector("#pl-modules").value.split(",").map(function (x) { return x.trim(); }).filter(Boolean), activo: el.querySelector("#pl-active").checked } });
      await refrescar();
    });
  }
  async function operador(el) {
    var actor = key(s()), offset = 0, buscar = "", rev = 0;
    LP.ui.encabezado(t("admin"), "Operator access is checked on the server", '<a class="btn" href="#/plan">My plan</a>');
    el.innerHTML = '<form id="op-search"><div class="campo"><label for="op-query">Company name</label><input id="op-query" maxlength="100"></div><button class="btn" type="submit">Search</button></form><div id="op-status" role="status"></div><div id="op-results"></div><div id="op-plans"></div>';
    async function cargar() {
      var current = ++rev, status = el.querySelector("#op-status"), out = el.querySelector("#op-results"), ps = el.querySelector("#op-plans");
      status.textContent = t("loading"); out.innerHTML = ""; ps.innerHTML = "";
      try {
        var rs = await Promise.all([rpc("routero_operador_empresas", { p_buscar: buscar, p_offset: offset }), rpc("routero_operador_planes")]);
        if (!vigente(el, actor) || current !== rev) return;
        var empresas = rs[0], planes = rs[1];
        out.innerHTML = empresas.map(function (d, i) { return '<section class="tarjeta"><h2>' + esc(d.empresa) + '</h2>' + limites(d) + '<p>Last write: ' + esc(fecha(d.ultima_actividad)) + '</p>' +
          '<button class="btn" data-edit="' + i + '">Change subscription / extend trial</button> <button class="btn" data-payment="' + i + '">Record payment</button> <button class="btn" data-history="' + i + '">' + esc(t("history")) + '</button> <button class="btn" data-devices="' + i + '">' + esc(t("devices")) + '</button><div id="op-detail-' + i + '"></div></section>'; }).join("") +
          '<button class="btn" id="op-prev"' + (!offset ? ' disabled' : '') + '>Previous</button> <button class="btn" id="op-next"' + (empresas.length < 50 ? ' disabled' : '') + '>Next</button>';
        ps.innerHTML = '<h2>' + esc(t("plans")) + '</h2>' + planes.map(function (p, i) { return '<button class="btn" data-plan="' + i + '">' + esc(p.nombre) + '</button> '; }).join("") + '<button class="btn" id="op-new-plan">New plan</button>';
        status.textContent = empresas.length + " companies on this page. No payments are collected by this panel.";
        out.querySelector("#op-prev").onclick = function () { offset = Math.max(0, offset - 50); cargar(); };
        out.querySelector("#op-next").onclick = function () { offset += 50; cargar(); };
        out.querySelectorAll("[data-edit]").forEach(function (b) { b.onclick = function () { editar(empresas[Number(b.dataset.edit)], planes, cargar); }; });
        out.querySelectorAll("[data-payment]").forEach(function (b) { b.onclick = function () { pago(empresas[Number(b.dataset.payment)], cargar); }; });
        out.querySelectorAll("[data-history]").forEach(function (b) { b.onclick = async function () {
          var i = Number(b.dataset.history), target = out.querySelector("#op-detail-" + i); target.textContent = t("loading");
          try { var h = await rpc("routero_operador_historial", { p_empresa: empresas[i].empresa_id }); if (vigente(target, actor)) target.textContent = JSON.stringify(h, null, 2); } catch (e) { if (vigente(target, actor)) target.textContent = e.message; }
        }; });
        out.querySelectorAll("[data-devices]").forEach(function (b) { b.onclick = async function () {
          var i = Number(b.dataset.devices), target = out.querySelector("#op-detail-" + i);
          async function dispositivos() {
            try {
              var ds = await rpc("routero_operador_dispositivos", { p_empresa: empresas[i].empresa_id });
              if (!vigente(target, actor)) return;
              target.innerHTML = '<p>Device slots are Auth sign-ins, not physical hardware. Revocation blocks that sign-in from future writes.</p>' + ds.map(function (d, j) { return '<p>' + esc(fecha(d.ultima_actividad)) + ' · ' + (d.activo ? 'Active <button class="btn" data-revoke="' + j + '">Revoke</button>' : 'Revoked') + '</p>'; }).join("");
              target.querySelectorAll("[data-revoke]").forEach(function (bt) { bt.onclick = function () { var d = ds[Number(bt.dataset.revoke)]; dialogo("Revoke device slot", '<p>The user must sign in again to write. Existing data is retained.</p>', async function () { if (actor !== key(s())) throw new Error("Session changed."); await rpc("routero_operador_dispositivos", { p_empresa: empresas[i].empresa_id, p_revocar: d.sesion }); await dispositivos(); }); }; });
            } catch (e) { if (vigente(target, actor)) target.textContent = e.message; }
          }
          dispositivos();
        }; });
        ps.querySelectorAll("[data-plan]").forEach(function (b) { b.onclick = function () { editarPlan(planes[Number(b.dataset.plan)], cargar); }; });
        ps.querySelector("#op-new-plan").onclick = function () { editarPlan(null, cargar); };
      } catch (e) { if (vigente(el, actor) && current === rev) status.textContent = e.message || t("error"); }
    }
    el.querySelector("#op-search").onsubmit = function (ev) { ev.preventDefault(); offset = 0; buscar = el.querySelector("#op-query").value; cargar(); };
    await cargar();
  }
  LP.pantallas.plan = { menu: "config", render: miPlan };
  LP.pantallas.operador = { menu: "config", render: operador };
  // Protect local optimistic mutations too; reads, exports, auth and deletion do not use these methods.
  ["registrarVenta","anularVenta","guardarCliente","borrarCliente","guardarProducto","recibirMercancia","ajustarExistencia","devolucion","registrarPago","anularPago","aplicarAFavor","actualizarEntrega","moverParada","importarTodo","cargarCatalogoEjemplo","cargarDemo"].forEach(function (nombre) {
    var fn = LP.datos[nombre]; if (!fn) return;
    LP.datos[nombre] = function () { if (soloLectura()) throw new Error(t("readonly")); return fn.apply(LP.datos, arguments); };
  });
  if (typeof window !== "undefined") window.addEventListener("focus", actualizar);
  return { actualizar: actualizar, actual: actual, soloLectura: soloLectura, aviso: aviso, textos: EN, rpc: rpc, decimal: decimal };
})();
