/* Subscription UI. All authority and limits are checked again by server RPCs. Texts: js/i18n/en.js and es.js ("subs.*"). */
var LP = (window.LP = window.LP || {});
LP.suscripciones = (function () {
  "use strict";
  var esc = LP.util.esc,
    acceso = null,
    revision = 0;
  function t(k) {
    return LP.t("subs." + k);
  }
  function s() {
    return LP.login && LP.login.sesion();
  }
  function key(x) {
    return x ? x.usuarioId + "/" + x.empresaId : "";
  }
  function actual() {
    var x = s(),
      scope = key(x);
    if (!x) return null;
    if (acceso && acceso.key === scope) return acceso.datos;
    return null;
  }
  // Companies created without a free trial (one per account; limited per network): a clear reason instead of the generic "expired".
  function sinPrueba(d) {
    return d && d.estado === "vencida" && (d.prueba_negada === "cuenta" || d.prueba_negada === "ip")
      ? t("notrial." + (d.prueba_negada === "ip" ? "network" : "account"))
      : "";
  }
  function soloLectura() {
    var d = actual();
    if (!d) return false;
    if (d.solo_lectura) return true;
    return !!(d.gracia_hasta && Date.now() >= Date.parse(d.gracia_hasta));
  }
  async function rpc(nombre, args) {
    var actor = key(s()),
      c = LP.login && LP.login.cliente();
    if (!c || !actor) throw new Error(LP.t("subs.signin"));
    var r = await c.rpc(nombre, args || {});
    if (key(s()) !== actor) throw new Error(LP.t("subs.sesion"));
    if (r.error) throw r.error;
    return r.data;
  }
  function aviso() {
    if (typeof document === "undefined") return;
    var el = document.getElementById("plan-aviso"),
      d = actual();
    if (!el) return;
    el.hidden = !d || (!soloLectura() && d.estado !== "vencida");
    el.textContent = !el.hidden ? sinPrueba(d) || t(soloLectura() ? "readonly" : "expired") : "";
  }
  async function actualizar() {
    var x = s();
    if (!x || !x.empresaId) {
      acceso = null;
      aviso();
      return null;
    }
    var actor = key(x),
      rev = ++revision;
    try {
      var d = await rpc("routero_acceso_plan", { p_empresa: x.empresaId });
      if (rev !== revision || actor !== key(s()) || !d || typeof d.solo_lectura !== "boolean") return actual();
      acceso = { key: actor, datos: d };
      aviso();
      return d;
    } catch (e) {
      aviso();
      return actual();
    } // Keep the last restriction on network failure. Server remains authoritative.
  }
  /** The plan state that came with a sync read (routero_cambios_desde "plan": the same JSON routero_acceso_plan returns), for the company and
      person the read was made for (ignored when the session is no longer theirs). */
  function recibir(d, empresaId, usuarioId) {
    var x = s();
    if (!x || !x.empresaId || !d || typeof d.solo_lectura !== "boolean") return;
    // the read was for (empresaId, usuarioId): if the session moved to another company meanwhile, that plan is not this session's
    if (empresaId !== undefined && (x.empresaId !== empresaId || x.usuarioId !== usuarioId)) return;
    revision++; // the newest answer wins over a routero_acceso_plan call still in flight
    acceso = { key: key(x), datos: d };
    aviso();
  }
  function fecha(v) {
    return v ? String(v).replace("T", " ").slice(0, 16) : "—";
  }
  function valor(v) {
    return v === null || v === undefined ? t("unpriced") : String(v);
  }
  function par(k, v) {
    return "<dt>" + esc(k) + "</dt><dd>" + esc(valor(v)) + "</dd>";
  }
  /** A paid plan in force (not the trial plan): no trial rows, no plan price text and no "Compare plans" (tester, Dec 10). */
  function pagado(d) {
    return !!d && d.estado === "activa" && !!d.plan_id && d.plan_id !== "prueba";
  }
  function limites(d) {
    return (
      '<dl class="ficha-datos">' +
      par(LP.t("subs.l.plan"), d.plan) +
      par(LP.t("subs.l.status"), d.estado ? LP.t.val(d.estado) : d.estado) +
      (pagado(d)
        ? ""
        : par(LP.t("subs.l.trialdays"), d.dias_prueba) + par(LP.t("subs.l.trialend"), fecha(d.fin_prueba))) +
      par(LP.t("subs.l.next"), fecha(d.proximo_cobro)) +
      par(LP.t("subs.l.ro"), d.solo_lectura ? LP.t("subs.yes") : LP.t("subs.no")) +
      par(LP.t("subs.l.users"), d.usuarios_usados + " / " + valor(d.usuarios)) +
      par(LP.t("subs.l.dev"), d.dispositivos_usados + " / " + valor(d.dispositivos)) +
      par(LP.t("subs.l.mods"), (d.modulos || []).map(moduloNombre).filter(Boolean).join(", ")) +
      "</dl>"
    );
  }
  /** Paid plan set to end (cancelled in Stripe's portal, it ends at the end of the paid period): when, as a status line. Built with
      DOM calls (AGENTS.md rule 9). null when the plan renews normally. */
  function avisoFin(d) {
    var t0 = d && d.estado === "activa" && typeof d.cancela_en === "string" ? Date.parse(d.cancela_en) : NaN;
    if (!isFinite(t0)) return null;
    var p = document.createElement("p");
    p.id = "plan-ends";
    p.setAttribute("role", "status");
    var b = document.createElement("strong");
    b.textContent = LP.t("subs.ends", {
      date: new Intl.DateTimeFormat(LP.i18n.idioma(), { dateStyle: "long", timeZone: "UTC" }).format(new Date(t0)),
    });
    p.append(b);
    return p;
  }
  function moduloNombre(k) {
    var m =
      LP.pers &&
      LP.pers.MODULOS.filter(function (x) {
        return x[0] === k;
      })[0];
    return m ? m[1] : LP.pers ? "" : k; // an option inside a module (bloquearSinExistencias) is not a module of its own
  }
  function vigente(el, actor) {
    return el.isConnected && actor === key(s());
  }
  async function miPlan(el) {
    var actor = key(s());
    LP.ui.encabezado(
      t("title"),
      LP.t("subs.sub"),
      '<a class="btn" href="#/cuenta">' + esc(LP.t("subs.myacc")) + "</a>"
    );
    el.innerHTML = '<p role="status">' + esc(t("loading")) + "</p>";
    try {
      var d = await rpc("routero_mi_plan", { p_empresa: s().empresaId });
      if (!vigente(el, actor)) return;
      el.innerHTML =
        '<section class="tarjeta">' +
        limites(d) +
        (sinPrueba(d) ? '<p role="status"><strong>' + esc(sinPrueba(d)) + "</strong></p>" : "") +
        (d.solo_lectura ? '<p role="status">' + esc(t("readonly")) + "</p>" : "") +
        "<p>" +
        esc(t("contact")) +
        "</p><p>" +
        // a paid plan's price text (extra person, assisted setup) is for choosing a plan: once paid only the support address is left
        esc((!pagado(d) && d.contacto) || "routero.support@gmail.com") +
        '</p><button class="btn" id="plan-refresh">' +
        esc(t("refresh")) +
        "</button>" +
        (!(LP.nativo && LP.nativo.activo) && !pagado(d)
          ? ' <a class="btn btn-primario" href="#/plan/billing">' + esc(LP.t("bill.compare")) + "</a>"
          : "") +
        // Paying through Stripe: card, invoices and cancellation in Stripe's portal (web only, like every billing link).
        (d.facturacion === true && !(LP.nativo && LP.nativo.activo)
          ? ' <button class="btn" id="plan-portal">' +
            esc(LP.t("bill.manage")) +
            '</button><p role="alert" class="fact-err" id="plan-portal-err"></p>'
          : "") +
        '</section><div id="plan-admin"></div>';
      el.querySelector("#plan-refresh").onclick = function () {
        miPlan(el);
      };
      var fin = avisoFin(d);
      if (fin) el.querySelector(".ficha-datos").after(fin);
      var portal = el.querySelector("#plan-portal");
      if (portal)
        portal.onclick = async function () {
          portal.disabled = true;
          portal.setAttribute("aria-busy", "true"); // opening Stripe takes a moment: the button shows it is working
          var ok =
            LP.facturacionUI &&
            (await LP.facturacionUI.abrirPortal(
              s().empresaId,
              function () {
                return vigente(el, actor);
              },
              el.querySelector("#plan-portal-err")
            ));
          if (!ok) portal.removeAttribute("aria-busy"); // on success the browser is already on its way to Stripe
          if (!ok && vigente(el, actor)) portal.disabled = false;
        };
      if (/[?&]pago=listo\b/.test(location.hash) && LP.ui && LP.ui.toast) {
        // vuelta de Stripe Checkout: el webhook activa el plan
        LP.ui.toast(LP.t("bill.paid"), { ms: 8000 });
        try {
          history.replaceState(null, "", "#/plan");
        } catch (e) {
          /* nada */
        }
        setTimeout(function () {
          if (vigente(el, actor)) miPlan(el);
        }, 5000);
      }
      var op = await rpc("routero_soy_operador");
      if (op === true && vigente(el, actor))
        el.querySelector("#plan-admin").innerHTML = '<a class="btn" href="#/operador">' + esc(t("admin")) + "</a>";
    } catch (e) {
      if (vigente(el, actor)) {
        el.innerHTML =
          '<p role="alert">' +
          esc(e.message || t("error")) +
          '</p><button class="btn" id="plan-retry">' +
          esc(t("refresh")) +
          "</button>";
        el.querySelector("#plan-retry").onclick = function () {
          miPlan(el);
        };
      }
    }
  }
  function campo(id, label, v, type) {
    return (
      '<div class="campo"><label for="' +
      id +
      '">' +
      esc(label) +
      '</label><input id="' +
      id +
      '" type="' +
      (type || "text") +
      '" value="' +
      esc(v === null || v === undefined ? "" : v) +
      '"></div>'
    );
  }
  function opciones(xs, selected) {
    return xs
      .map(function (x) {
        return (
          '<option value="' +
          esc(x.id || x) +
          '"' +
          ((x.id || x) === selected ? " selected" : "") +
          ">" +
          esc(x.nombre || x) +
          "</option>"
        );
      })
      .join("");
  }
  function uid() {
    return LP.util.uuid ? LP.util.uuid() : crypto.randomUUID();
  }
  function iso(v) {
    if (!v) return null;
    var d = new Date(v);
    if (isNaN(d.getTime())) throw new Error(LP.t("subs.baddate"));
    return d.toISOString();
  }
  function decimal(v, optional) {
    if (optional && !v.trim()) return null;
    if (!/^\d+$/.test(v) || !Number.isSafeInteger(Number(v))) throw new Error(LP.t("subs.badnum"));
    return Number(v);
  }
  function dialogo(titulo, html, enviar) {
    var busy = false;
    LP.ui.modal({
      titulo: titulo,
      html: html + '<p id="sub-error" role="alert"></p>',
      botones: [
        { texto: t("cancel") },
        {
          texto: t("confirm"),
          accion: async function (_, m) {
            if (busy) return false;
            busy = true;
            try {
              await enviar(m.el);
              m.cerrar();
            } catch (e) {
              m.el.querySelector("#sub-error").textContent = e.message || t("error");
            } finally {
              busy = false;
            }
            return false;
          },
        },
      ],
    });
  }
  function editar(d, planes, refrescar) {
    var actor = key(s()),
      op = uid();
    dialogo(
      LP.t("subs.edtitle", { x: d.empresa }),
      "<p>" +
        esc(LP.t("subs.edinfo")) +
        '</p><div class="campo"><label for="sub-plan">' +
        esc(LP.t("subs.l.plan")) +
        '</label><select id="sub-plan">' +
        opciones(
          planes.filter(function (p) {
            return p.activo;
          }),
          d.plan_id
        ) +
        "</select></div>" +
        '<div class="campo"><label for="sub-status">' +
        esc(LP.t("subs.l.status")) +
        '</label><select id="sub-status">' +
        opciones(
          ["prueba", "activa", "vencida", "suspendida", "cancelada"].map(function (e) {
            return { id: e, nombre: LP.t.val(e) };
          }),
          d.estado
        ) +
        "</select></div>" +
        campo("sub-trial", LP.t("subs.trialutc"), d.fin_prueba ? d.fin_prueba.slice(0, 16) : "", "datetime-local") +
        campo("sub-next", LP.t("subs.nextutc"), d.proximo_cobro ? d.proximo_cobro.slice(0, 16) : "", "datetime-local") +
        campo("sub-notes", LP.t("subs.notes"), d.notas || "") +
        campo("sub-reason", t("reason"), ""),
      async function (el) {
        if (actor !== key(s())) throw new Error(LP.t("subs.sesion2"));
        await rpc("routero_operador_cambiar", {
          p_empresa: d.empresa_id,
          p_version: d.version,
          p_op: op,
          p_motivo: el.querySelector("#sub-reason").value,
          p_cambios: {
            plan_id: el.querySelector("#sub-plan").value,
            estado: el.querySelector("#sub-status").value,
            fin_prueba: iso(el.querySelector("#sub-trial").value && el.querySelector("#sub-trial").value + "Z"),
            proximo_cobro: iso(el.querySelector("#sub-next").value && el.querySelector("#sub-next").value + "Z"),
            notas: el.querySelector("#sub-notes").value,
          },
        });
        await refrescar();
        await actualizar();
      }
    );
  }
  function pago(d, refrescar) {
    var id = uid(),
      actor = key(s());
    dialogo(
      LP.t("subs.paytitle", { x: d.empresa }),
      "<p>" +
        esc(LP.t("subs.payinfo")) +
        "</p>" +
        campo("pay-cents", LP.t("subs.paycents"), "", "number") +
        campo("pay-currency", LP.t("subs.currency"), "USD") +
        campo("pay-date", LP.t("subs.payat"), new Date().toISOString().slice(0, 16), "datetime-local") +
        campo("pay-ref", LP.t("subs.payref"), ""),
      async function (el) {
        if (actor !== key(s())) throw new Error(LP.t("subs.sesion2"));
        await rpc("routero_operador_pago", {
          p_empresa: d.empresa_id,
          p_id: id,
          p_centavos: decimal(el.querySelector("#pay-cents").value),
          p_moneda: el.querySelector("#pay-currency").value,
          p_fecha: iso(el.querySelector("#pay-date").value + "Z"),
          p_referencia: el.querySelector("#pay-ref").value,
        });
        await refrescar();
      }
    );
  }
  var STRIPE = ["stripe_mensual", "stripe_anual", "stripe_extra_mensual", "stripe_extra_anual", "stripe_asistencia"];
  function precioStripe(el, k) {
    var v = el.querySelector("#pl-" + k).value.trim();
    if (!v) return null;
    if (!/^price_[A-Za-z0-9]{1,200}$/.test(v)) throw new Error(LP.t("bill.op.bad"));
    return v;
  }
  function editarPlan(p, refrescar) {
    var actor = key(s()),
      nuevo = !p;
    p = p || {
      id: "",
      nombre: "",
      moneda: "USD",
      modulos: LP.pers.MODULOS.map(function (m) {
        return m[0];
      }),
      gracia_dias: 0,
      contacto: "",
      activo: true,
    };
    var html =
      "<p>" +
      esc(LP.t("subs.planinfo")) +
      "</p>" +
      campo("pl-id", LP.t("subs.planid"), p.id) +
      campo("pl-name", LP.t("subs.name"), p.nombre) +
      campo("pl-setup", LP.t("subs.setup"), p.alta_centavos, "number") +
      campo("pl-month", LP.t("subs.monthly"), p.mensual_centavos, "number") +
      campo("pl-currency", LP.t("subs.currency"), p.moneda) +
      campo("pl-users", LP.t("subs.ulimit"), p.usuarios, "number") +
      campo("pl-devices", LP.t("subs.dlimit"), p.dispositivos, "number") +
      campo("pl-grace", LP.t("subs.grace"), p.gracia_dias, "number") +
      campo("pl-contact", LP.t("subs.ctext"), p.contacto) +
      campo("pl-modules", LP.t("subs.modkeys"), p.modulos.join(",")) +
      '<label><input id="pl-active" type="checkbox"' +
      (p.activo ? " checked" : "") +
      "> " +
      esc(LP.t("subs.avail")) +
      "</label>";
    html +=
      campo("pl-assisted", LP.t("bill.operatorAssisted"), p.asistencia_centavos, "number") +
      '<label><input id="pl-visible" type="checkbox"' +
      (p.visible_en_web ? " checked" : "") +
      "> " +
      esc(LP.t("bill.operatorVisible")) +
      "</label>";
    // Cobro en línea: anual, persona adicional e ids de precio de Stripe (price_…). Vacío = no se ofrece en línea.
    html +=
      campo("pl-yearly", LP.t("bill.operatorYearly"), p.anual_centavos, "number") +
      campo("pl-extra", LP.t("bill.operatorExtra"), p.persona_extra_centavos, "number") +
      '<p class="sub">' +
      esc(LP.t("bill.operatorStripe")) +
      "</p>" +
      STRIPE.map(function (k) {
        return campo("pl-" + k, LP.t("bill.op." + k), p[k] || "");
      }).join("");
    dialogo(LP.t("subs.plansettings"), html, async function (el) {
      if (actor !== key(s())) throw new Error(LP.t("subs.sesion2"));
      var id = el.querySelector("#pl-id").value;
      if (!nuevo && id !== p.id) throw new Error(LP.t("subs.idfixed"));
      await rpc("routero_operador_guardar_plan", {
        p_version: nuevo ? 0 : p.version,
        p_plan: {
          id: id,
          nombre: el.querySelector("#pl-name").value,
          alta_centavos: decimal(el.querySelector("#pl-setup").value, true),
          mensual_centavos: decimal(el.querySelector("#pl-month").value, true),
          moneda: el.querySelector("#pl-currency").value,
          usuarios: decimal(el.querySelector("#pl-users").value, true),
          dispositivos: decimal(el.querySelector("#pl-devices").value, true),
          gracia_dias: decimal(el.querySelector("#pl-grace").value),
          contacto: el.querySelector("#pl-contact").value,
          modulos: el
            .querySelector("#pl-modules")
            .value.split(",")
            .map(function (x) {
              return x.trim();
            })
            .filter(Boolean),
          activo: el.querySelector("#pl-active").checked,
          visible_en_web: el.querySelector("#pl-visible").checked,
          asistencia_centavos: decimal(el.querySelector("#pl-assisted").value, true),
          anual_centavos: decimal(el.querySelector("#pl-yearly").value, true),
          persona_extra_centavos: decimal(el.querySelector("#pl-extra").value, true),
          stripe_mensual: precioStripe(el, "stripe_mensual"),
          stripe_anual: precioStripe(el, "stripe_anual"),
          stripe_extra_mensual: precioStripe(el, "stripe_extra_mensual"),
          stripe_extra_anual: precioStripe(el, "stripe_extra_anual"),
          stripe_asistencia: precioStripe(el, "stripe_asistencia"),
        },
      });
      await refrescar();
    });
  }
  async function pagosOperador(ps, actor) {
    var st = ps.querySelector("#op-pay-status"),
      bt = ps.querySelector("#op-pay-toggle");
    try {
      var r = await rpc("routero_operador_pagos", {});
      if (!vigente(ps, actor)) return;
      st.textContent = LP.t(r.habilitado ? "bill.op.on" : "bill.op.off");
      bt.textContent = LP.t(r.habilitado ? "bill.op.turnOff" : "bill.op.turnOn");
      bt.hidden = false;
      bt.onclick = function () {
        dialogo(
          LP.t(r.habilitado ? "bill.op.turnOff" : "bill.op.turnOn"),
          "<p>" + esc(LP.t(r.habilitado ? "bill.op.offInfo" : "bill.op.onInfo")) + "</p>",
          async function () {
            if (actor !== key(s())) throw new Error(LP.t("subs.sesion2"));
            await rpc("routero_operador_pagos", { p_habilitado: !r.habilitado });
            await pagosOperador(ps, actor);
          }
        );
      };
    } catch (e) {
      if (vigente(ps, actor)) st.textContent = e.message;
    }
  }
  // Operator exception: grants the 7-day trial to a company that was denied one (prueba_negada). Button and dialog use DOM calls only.
  async function conceder(d, el, refrescar) {
    var actor = key(s()),
      ok = await LP.ui.confirmar(LP.t("op.trial.confirm", { x: d.empresa }), {
        titulo: LP.t("op.trial.title"),
        textoSi: LP.t("op.trial.yes"),
      });
    if (!ok) return;
    try {
      if (actor !== key(s())) throw new Error(LP.t("subs.sesion2"));
      await rpc("routero_operador_conceder_prueba", { p_empresa: d.empresa_id });
      await refrescar();
      await actualizar();
    } catch (e) {
      if (vigente(el, actor)) el.querySelector("#op-status").textContent = e.message || t("error");
    }
  }
  function botonConceder(d, i, out, el, refrescar) {
    var detalle = out.querySelector("#op-detail-" + i),
      b = document.createElement("button");
    b.type = "button";
    b.className = "btn";
    b.dataset.grant = String(i);
    b.textContent = LP.t("op.trial.grant");
    b.onclick = function () {
      conceder(d, el, refrescar);
    };
    detalle.before(document.createTextNode(" "), b);
  }
  async function operador(el) {
    var actor = key(s()),
      offset = 0,
      buscar = "",
      rev = 0;
    LP.ui.encabezado(t("admin"), LP.t("subs.opcheck"), '<a class="btn" href="#/plan">' + esc(t("title")) + "</a>");
    el.innerHTML =
      '<form id="op-search"><div class="campo"><label for="op-query">' +
      esc(LP.t("subs.cname")) +
      '</label><input id="op-query" maxlength="100"></div><button class="btn" type="submit">' +
      esc(LP.t("subs.search")) +
      '</button></form><div id="op-status" role="status"></div><div id="op-results"></div><div id="op-plans"></div>';
    async function cargar() {
      var current = ++rev,
        status = el.querySelector("#op-status"),
        out = el.querySelector("#op-results"),
        ps = el.querySelector("#op-plans");
      status.textContent = t("loading");
      out.innerHTML = "";
      ps.innerHTML = "";
      try {
        var rs = await Promise.all([
          rpc("routero_operador_empresas", { p_buscar: buscar, p_offset: offset }),
          rpc("routero_operador_planes"),
        ]);
        if (!vigente(el, actor) || current !== rev) return;
        var empresas = rs[0],
          planes = rs[1];
        out.innerHTML =
          empresas
            .map(function (d, i) {
              return (
                '<section class="tarjeta"><h2>' +
                esc(d.empresa) +
                "</h2>" +
                limites(d) +
                "<p>" +
                esc(LP.t("subs.lastw")) +
                " " +
                esc(fecha(d.ultima_actividad)) +
                "</p>" +
                '<button class="btn" data-edit="' +
                i +
                '">' +
                esc(LP.t("subs.chg")) +
                '</button> <button class="btn" data-payment="' +
                i +
                '">' +
                esc(LP.t("subs.recpay")) +
                '</button> <button class="btn" data-history="' +
                i +
                '">' +
                esc(t("history")) +
                '</button> <button class="btn" data-devices="' +
                i +
                '">' +
                esc(t("devices")) +
                '</button><div id="op-detail-' +
                i +
                '"></div></section>'
              );
            })
            .join("") +
          '<button class="btn" id="op-prev"' +
          (!offset ? " disabled" : "") +
          ">" +
          esc(LP.t("subs.prev")) +
          '</button> <button class="btn" id="op-next"' +
          (empresas.length < 50 ? " disabled" : "") +
          ">" +
          esc(LP.t("subs.next")) +
          "</button>";
        ps.innerHTML =
          "<h2>" +
          esc(LP.t("bill.op.payments")) +
          '</h2><p id="op-pay-status" class="sub"></p><button class="btn" id="op-pay-toggle" hidden></button>' +
          "<h2>" +
          esc(t("plans")) +
          "</h2>" +
          planes
            .map(function (p, i) {
              return '<button class="btn" data-plan="' + i + '">' + esc(p.nombre) + "</button> ";
            })
            .join("") +
          '<button class="btn" id="op-new-plan">' +
          esc(LP.t("subs.newplan")) +
          "</button>";
        empresas.forEach(function (d, i) {
          if (d.prueba_negada === "cuenta" || d.prueba_negada === "ip") botonConceder(d, i, out, el, cargar);
        });
        status.textContent = LP.t.plural("subs.count", empresas.length);
        out.querySelector("#op-prev").onclick = function () {
          offset = Math.max(0, offset - 50);
          cargar();
        };
        out.querySelector("#op-next").onclick = function () {
          offset += 50;
          cargar();
        };
        out.querySelectorAll("[data-edit]").forEach(function (b) {
          b.onclick = function () {
            editar(empresas[Number(b.dataset.edit)], planes, cargar);
          };
        });
        out.querySelectorAll("[data-payment]").forEach(function (b) {
          b.onclick = function () {
            pago(empresas[Number(b.dataset.payment)], cargar);
          };
        });
        out.querySelectorAll("[data-history]").forEach(function (b) {
          b.onclick = async function () {
            var i = Number(b.dataset.history),
              target = out.querySelector("#op-detail-" + i);
            target.textContent = t("loading");
            try {
              var h = await rpc("routero_operador_historial", { p_empresa: empresas[i].empresa_id });
              if (vigente(target, actor)) target.textContent = JSON.stringify(h, null, 2);
            } catch (e) {
              if (vigente(target, actor)) target.textContent = e.message;
            }
          };
        });
        out.querySelectorAll("[data-devices]").forEach(function (b) {
          b.onclick = async function () {
            var i = Number(b.dataset.devices),
              target = out.querySelector("#op-detail-" + i);
            async function dispositivos() {
              try {
                var ds = await rpc("routero_operador_dispositivos", { p_empresa: empresas[i].empresa_id });
                if (!vigente(target, actor)) return;
                target.innerHTML =
                  "<p>" +
                  esc(LP.t("subs.devinfo")) +
                  "</p>" +
                  ds
                    .map(function (d, j) {
                      return (
                        "<p>" +
                        esc(fecha(d.ultima_actividad)) +
                        " · " +
                        (d.activo
                          ? esc(LP.t("subs.active")) +
                            ' <button class="btn" data-revoke="' +
                            j +
                            '">' +
                            esc(LP.t("subs.revoke")) +
                            "</button>"
                          : esc(LP.t("subs.revoked"))) +
                        "</p>"
                      );
                    })
                    .join("");
                target.querySelectorAll("[data-revoke]").forEach(function (bt) {
                  bt.onclick = function () {
                    var d = ds[Number(bt.dataset.revoke)];
                    dialogo(LP.t("subs.revtitle"), "<p>" + esc(LP.t("subs.revinfo")) + "</p>", async function () {
                      if (actor !== key(s())) throw new Error(LP.t("subs.sesion2"));
                      await rpc("routero_operador_dispositivos", {
                        p_empresa: empresas[i].empresa_id,
                        p_revocar: d.sesion,
                      });
                      await dispositivos();
                    });
                  };
                });
              } catch (e) {
                if (vigente(target, actor)) target.textContent = e.message;
              }
            }
            dispositivos();
          };
        });
        pagosOperador(ps, actor);
        ps.querySelectorAll("[data-plan]").forEach(function (b) {
          b.onclick = function () {
            editarPlan(planes[Number(b.dataset.plan)], cargar);
          };
        });
        ps.querySelector("#op-new-plan").onclick = function () {
          editarPlan(null, cargar);
        };
      } catch (e) {
        if (vigente(el, actor) && current === rev) status.textContent = e.message || t("error");
      }
    }
    el.querySelector("#op-search").onsubmit = function (ev) {
      ev.preventDefault();
      offset = 0;
      buscar = el.querySelector("#op-query").value;
      cargar();
    };
    await cargar();
  }
  LP.pantallas.plan = {
    menu: "config",
    render: function (el, args) {
      if (args && args[0] === "billing" && !(LP.nativo && LP.nativo.activo)) return LP.facturacionUI.pintar(el);
      return miPlan(el);
    },
  };
  LP.pantallas.operador = { menu: "config", render: operador };
  // Protect local optimistic mutations too; reads, exports, auth and deletion do not use these methods.
  [
    "registrarVenta",
    "anularVenta",
    "guardarCliente",
    "borrarCliente",
    "guardarProducto",
    "borrarProducto",
    "recibirMercancia",
    "ajustarExistencia",
    "devolucion",
    "registrarPago",
    "anularPago",
    "aplicarAFavor",
    "actualizarEntrega",
    "moverParada",
    "importarTodo",
    "cargarCatalogoEjemplo",
    "cargarDemo",
  ].forEach(function (nombre) {
    var fn = LP.datos[nombre];
    if (!fn) return;
    LP.datos[nombre] = function () {
      if (soloLectura()) throw new Error(t("readonly"));
      return fn.apply(LP.datos, arguments);
    };
  });
  // No focus listener: coming back to the app triggers a sync read (visibilitychange), which carries the plan.
  return {
    actualizar: actualizar,
    recibir: recibir,
    actual: actual,
    soloLectura: soloLectura,
    aviso: aviso,
    rpc: rpc,
    decimal: decimal,
  };
})();
