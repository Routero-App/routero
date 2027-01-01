/* Subscription UI. All authority and limits are checked again by server RPCs. Texts: js/i18n/en.js and es.js ("subs.*"). */
var LP = (window.LP = window.LP || {});
LP.suscripciones = (function () {
  "use strict";
  var access = null,
    review = 0;
  function t(k) {
    return LP.t("subs." + k);
  }
  function s() {
    return LP.login && LP.login.sesion();
  }
  function key(x) {
    return x ? x.usuarioId + "/" + x.empresaId : "";
  }
  function currentValue() {
    var x = s(),
      scope = key(x);
    if (!x) return null;
    if (access && access.key === scope) return access.datos;
    return null;
  }
  // Companies created without a free trial (one per account; limited per network): a clear reason instead of the generic "expired".
  function withoutTest(d) {
    return d && d.estado === "vencida" && (d.prueba_negada === "cuenta" || d.prueba_negada === "ip")
      ? t("notrial." + (d.prueba_negada === "ip" ? "network" : "account"))
      : "";
  }
  function readOnly() {
    var d = currentValue();
    if (!d) return false;
    if (d.solo_lectura) return true;
    return !!(d.gracia_hasta && Date.now() >= Date.parse(d.gracia_hasta));
  }
  async function rpc(name, args) {
    var actor = key(s()),
      c = LP.login && LP.login.cliente();
    if (!c || !actor) throw new Error(LP.t("subs.signin"));
    var r = await c.rpc(name, args || {});
    if (key(s()) !== actor) throw new Error(LP.t("subs.sesion"));
    if (r.error) throw r.error;
    return r.data;
  }
  function notice() {
    if (typeof document === "undefined") return;
    var el = document.getElementById("plan-aviso"),
      d = currentValue();
    if (!el) return;
    el.hidden = !d || (!readOnly() && d.estado !== "vencida");
    el.textContent = !el.hidden ? withoutTest(d) || t(readOnly() ? "readonly" : "expired") : "";
  }
  async function update() {
    var x = s();
    if (!x || !x.empresaId) {
      access = null;
      notice();
      return null;
    }
    var actor = key(x),
      rev = ++review;
    try {
      var d = await rpc("routero_acceso_plan", { p_empresa: x.empresaId });
      if (rev !== review || actor !== key(s()) || !d || typeof d.solo_lectura !== "boolean") return currentValue();
      access = { key: actor, datos: d };
      notice();
      return d;
    } catch (e) {
      notice();
      return currentValue();
    } // Keep the last restriction on network failure. Server remains authoritative.
  }
  /** The plan state that came with a sync read (routero_cambios_desde "plan": the same JSON routero_acceso_plan returns), for the company and
      person the read was made for (ignored when the session is no longer theirs). */
  function receive(d, companyId, userId) {
    var x = s();
    if (!x || !x.empresaId || !d || typeof d.solo_lectura !== "boolean") return;
    // the read was for (empresaId, usuarioId): if the session moved to another company meanwhile, that plan is not this session's
    if (companyId !== undefined && (x.empresaId !== companyId || x.usuarioId !== userId)) return;
    review++; // the newest answer wins over a routero_acceso_plan call still in flight
    access = { key: key(x), datos: d };
    notice();
  }
  function date(v) {
    return v ? String(v).replace("T", " ").slice(0, 16) : "—";
  }
  function value(v) {
    return v === null || v === undefined ? t("unpriced") : String(v);
  }
  function par(k, v) {
    return [dom("dt", null, k), dom("dd", null, value(v))];
  }
  /** A paid plan in force (not the trial plan): no trial rows, no plan price text and no "Compare plans" (tester, Dec 10). */
  function paid(d) {
    return !!d && d.estado === "activa" && !!d.plan_id && d.plan_id !== "prueba";
  }
  function limits(d) {
    return dom(
      "dl",
      { class: "ficha-datos" },
      par(LP.t("subs.l.plan"), d.plan),
      par(LP.t("subs.l.status"), d.estado ? LP.t.val(d.estado) : d.estado),
      paid(d) ? null : [par(LP.t("subs.l.trialdays"), d.dias_prueba), par(LP.t("subs.l.trialend"), date(d.fin_prueba))],
      par(LP.t("subs.l.next"), date(d.proximo_cobro)),
      par(LP.t("subs.l.ro"), d.solo_lectura ? LP.t("subs.yes") : LP.t("subs.no")),
      par(LP.t("subs.l.users"), d.usuarios_usados + " / " + value(d.usuarios)),
      par(LP.t("subs.l.dev"), d.dispositivos_usados + " / " + value(d.dispositivos)),
      par(LP.t("subs.l.mods"), (d.modulos || []).map(moduleName).filter(Boolean).join(", "))
    );
  }
  /** Paid plan set to end (cancelled in Stripe's portal, it ends at the end of the paid period): when, as a status line. Built with
      DOM calls (AGENTS.md rule 9). null when the plan renews normally. */
  function endNotice(d) {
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
  function moduleName(k) {
    var m =
      LP.pers &&
      LP.pers.MODULES.filter(function (x) {
        return x[0] === k;
      })[0];
    return m ? m[1] : LP.pers ? "" : k; // an option inside a module (bloquearSinExistencias) is not a module of its own
  }
  function vigente(el, actor) {
    return el.isConnected && actor === key(s());
  }
  async function myPlan(el) {
    var actor = key(s());
    LP.ui.encabezado(t("title"), LP.t("subs.sub"), dom("a", { class: "btn", href: "#/cuenta" }, LP.t("subs.myacc")));
    dom.fill(el, [dom("p", { role: "status" }, t("loading")), LP.ui.esqueletoFilas(2)]);
    try {
      var d = await rpc("routero_mi_plan", { p_empresa: s().empresaId });
      if (!vigente(el, actor)) return;
      dom.fill(el, [
        dom(
          "section",
          { class: "tarjeta" },
          limits(d),
          withoutTest(d) ? dom("p", { role: "status" }, dom("strong", null, withoutTest(d))) : null,
          d.solo_lectura ? dom("p", { role: "status" }, t("readonly")) : null,
          dom("p", null, t("contact")),
          dom("p", null, (!paid(d) && d.contacto) || "routero.support@gmail.com"),
          dom("button", { class: "btn", id: "plan-refresh" }, t("refresh")),
          !(LP.nativo && LP.nativo.activo) && !paid(d)
            ? [" ", dom("a", { class: "btn btn-primario", href: "#/plan/billing" }, LP.t("bill.compare"))]
            : null,
          d.facturacion === true && !(LP.nativo && LP.nativo.activo)
            ? [
                " ",
                dom("button", { type: "button", class: "btn", id: "plan-portal" }, LP.t("bill.manage")),
                d.estado !== "cancelada" && !d.cancela_en
                  ? [
                      " ",
                      dom("button", { type: "button", class: "btn", id: "plan-cancel" }, LP.t("subs.cancelPlan")),
                      dom("p", { class: "sub" }, LP.t("subs.cancelNote")),
                    ]
                  : null,
                dom("p", { role: "alert", class: "fact-err", id: "plan-portal-err" }),
              ]
            : null
        ),
        dom("div", { id: "plan-admin" }),
      ]);
      el.querySelector("#plan-refresh").onclick = function () {
        myPlan(el);
      };
      var end = endNotice(d);
      if (end) el.querySelector(".ficha-datos").after(end);
      [
        ["#plan-portal", null],
        ["#plan-cancel", "cancelar"],
      ].forEach(function (x) {
        var portal = el.querySelector(x[0]);
        if (!portal) return;
        portal.onclick = async function () {
          portal.disabled = true;
          portal.setAttribute("aria-busy", "true"); // opening Stripe takes a moment: the button shows it is working
          var ok =
            LP.billingUI &&
            (await LP.billingUI.openPortal(
              s().empresaId,
              x[1],
              function () {
                return vigente(el, actor);
              },
              el.querySelector("#plan-portal-err")
            ));
          if (!ok) portal.removeAttribute("aria-busy"); // on success the browser is already on its way to Stripe
          if (!ok && vigente(el, actor)) portal.disabled = false;
        };
      });
      if (/[?&]pago=listo\b/.test(location.hash) && LP.ui && LP.ui.toast) {
        // return from Stripe Checkout: the webhook activates the plan
        LP.ui.toast(LP.t("bill.paid"), { ms: 8000 });
        try {
          history.replaceState(null, "", "#/plan");
        } catch (e) {
          /* nada */
        }
        setTimeout(function () {
          if (vigente(el, actor)) myPlan(el);
        }, 5000);
      }
      var op = await rpc("routero_soy_operador");
      if (op === true && vigente(el, actor))
        dom.fill(el.querySelector("#plan-admin"), dom("a", { class: "btn", href: "#/operador" }, t("admin")));
    } catch (e) {
      if (vigente(el, actor)) {
        dom.fill(el, [
          dom("p", { role: "alert" }, e.message || t("error")),
          dom("button", { class: "btn", id: "plan-retry" }, t("refresh")),
        ]);
        el.querySelector("#plan-retry").onclick = function () {
          myPlan(el);
        };
      }
    }
  }
  function field(id, label, v, type) {
    return dom(
      "div",
      { class: "campo" },
      dom("label", { for: id }, label),
      dom("input", { id: id, type: type || "text", value: v === null || v === undefined ? "" : v })
    );
  }
  function options(xs, selected) {
    return xs.map(function (x) {
      return dom("option", { value: x.id || x, selected: (x.id || x) === selected }, x.nombre || x);
    });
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
  function dialog(title, content, send) {
    var busy = false;
    LP.ui.modal({
      titulo: title,
      contenido: [content, dom("p", { id: "sub-error", role: "alert" })],
      botones: [
        { texto: t("cancel") },
        {
          texto: t("confirm"),
          accion: async function (_, m) {
            if (busy) return false;
            busy = true;
            try {
              await send(m.el);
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
  function edit(d, plans, refresh) {
    var actor = key(s()),
      op = uid();
    dialog(
      LP.t("subs.edtitle", { x: d.empresa }),
      [
        dom("p", null, LP.t("subs.edinfo")),
        dom(
          "div",
          { class: "campo" },
          dom("label", { for: "sub-plan" }, LP.t("subs.l.plan")),
          dom(
            "select",
            { id: "sub-plan" },
            options(
              plans.filter(function (p) {
                return p.activo;
              }),
              d.plan_id
            )
          )
        ),
        dom(
          "div",
          { class: "campo" },
          dom("label", { for: "sub-status" }, LP.t("subs.l.status")),
          dom(
            "select",
            { id: "sub-status" },
            options(
              ["prueba", "activa", "vencida", "suspendida", "cancelada"].map(function (e) {
                return { id: e, nombre: LP.t.val(e) };
              }),
              d.estado
            )
          )
        ),
        field("sub-trial", LP.t("subs.trialutc"), d.fin_prueba ? d.fin_prueba.slice(0, 16) : "", "datetime-local"),
        field("sub-next", LP.t("subs.nextutc"), d.proximo_cobro ? d.proximo_cobro.slice(0, 16) : "", "datetime-local"),
        field("sub-notes", LP.t("subs.notes"), d.notas || ""),
        field("sub-reason", t("reason"), ""),
      ],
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
        await refresh();
        await update();
      }
    );
  }
  function payment(d, refresh) {
    var id = uid(),
      actor = key(s());
    dialog(
      LP.t("subs.paytitle", { x: d.empresa }),
      [
        dom("p", null, LP.t("subs.payinfo")),
        field("pay-cents", LP.t("subs.paycents"), "", "number"),
        field("pay-currency", LP.t("subs.currency"), "USD"),
        field("pay-date", LP.t("subs.payat"), new Date().toISOString().slice(0, 16), "datetime-local"),
        field("pay-ref", LP.t("subs.payref"), ""),
      ],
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
        await refresh();
      }
    );
  }
  var STRIPE = ["stripe_mensual", "stripe_anual", "stripe_extra_mensual", "stripe_extra_anual", "stripe_asistencia"];
  function stripePrice(el, k) {
    var v = el.querySelector("#pl-" + k).value.trim();
    if (!v) return null;
    if (!/^price_[A-Za-z0-9]{1,200}$/.test(v)) throw new Error(LP.t("bill.op.bad"));
    return v;
  }
  function editPlan(p, refresh) {
    var actor = key(s()),
      newOne = !p;
    p = p || {
      id: "",
      nombre: "",
      moneda: "USD",
      modulos: LP.pers.MODULES.map(function (m) {
        return m[0];
      }),
      gracia_dias: 0,
      contacto: "",
      activo: true,
    };
    var content = [
      dom("p", null, LP.t("subs.planinfo")),
      field("pl-id", LP.t("subs.planid"), p.id),
      field("pl-name", LP.t("subs.name"), p.nombre),
      field("pl-setup", LP.t("subs.setup"), p.alta_centavos, "number"),
      field("pl-month", LP.t("subs.monthly"), p.mensual_centavos, "number"),
      field("pl-currency", LP.t("subs.currency"), p.moneda),
      field("pl-users", LP.t("subs.ulimit"), p.usuarios, "number"),
      field("pl-devices", LP.t("subs.dlimit"), p.dispositivos, "number"),
      field("pl-grace", LP.t("subs.grace"), p.gracia_dias, "number"),
      field("pl-contact", LP.t("subs.ctext"), p.contacto),
      field("pl-modules", LP.t("subs.modkeys"), p.modulos.join(",")),
      dom(
        "label",
        null,
        dom("input", { id: "pl-active", type: "checkbox", checked: p.activo }),
        " " + LP.t("subs.avail")
      ),
    ];
    content.push(
      field("pl-assisted", LP.t("bill.operatorAssisted"), p.asistencia_centavos, "number"),
      dom(
        "label",
        null,
        dom("input", { id: "pl-visible", type: "checkbox", checked: p.visible_en_web }),
        " " + LP.t("bill.operatorVisible")
      )
    );
    // Online billing: annual, additional person and Stripe price ids (price_…). Empty = not offered online.
    content.push(
      field("pl-yearly", LP.t("bill.operatorYearly"), p.anual_centavos, "number"),
      field("pl-extra", LP.t("bill.operatorExtra"), p.persona_extra_centavos, "number"),
      dom("p", { class: "sub" }, LP.t("bill.operatorStripe")),
      STRIPE.map(function (k) {
        return field("pl-" + k, LP.t("bill.op." + k), p[k] || "");
      })
    );
    dialog(LP.t("subs.plansettings"), content, async function (el) {
      if (actor !== key(s())) throw new Error(LP.t("subs.sesion2"));
      var id = el.querySelector("#pl-id").value;
      if (!newOne && id !== p.id) throw new Error(LP.t("subs.idfixed"));
      await rpc("routero_operador_guardar_plan", {
        p_version: newOne ? 0 : p.version,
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
          stripe_mensual: stripePrice(el, "stripe_mensual"),
          stripe_anual: stripePrice(el, "stripe_anual"),
          stripe_extra_mensual: stripePrice(el, "stripe_extra_mensual"),
          stripe_extra_anual: stripePrice(el, "stripe_extra_anual"),
          stripe_asistencia: stripePrice(el, "stripe_asistencia"),
        },
      });
      await refresh();
    });
  }
  async function operatorPayments(ps, actor) {
    var st = ps.querySelector("#op-pay-status"),
      bt = ps.querySelector("#op-pay-toggle");
    try {
      var r = await rpc("routero_operador_pagos", {});
      if (!vigente(ps, actor)) return;
      st.textContent = LP.t(r.habilitado ? "bill.op.on" : "bill.op.off");
      bt.textContent = LP.t(r.habilitado ? "bill.op.turnOff" : "bill.op.turnOn");
      bt.hidden = false;
      bt.onclick = function () {
        dialog(
          LP.t(r.habilitado ? "bill.op.turnOff" : "bill.op.turnOn"),
          dom("p", null, LP.t(r.habilitado ? "bill.op.offInfo" : "bill.op.onInfo")),
          async function () {
            if (actor !== key(s())) throw new Error(LP.t("subs.sesion2"));
            await rpc("routero_operador_pagos", { p_habilitado: !r.habilitado });
            await operatorPayments(ps, actor);
          }
        );
      };
    } catch (e) {
      if (vigente(ps, actor)) st.textContent = e.message;
    }
  }
  // Operator exception: grants the 7-day trial to a company that was denied one (prueba_negada). Button and dialog use DOM calls only.
  async function grant(d, el, refresh) {
    var actor = key(s()),
      ok = await LP.ui.confirmar(LP.t("op.trial.confirm", { x: d.empresa }), {
        titulo: LP.t("op.trial.title"),
        textoSi: LP.t("op.trial.yes"),
      });
    if (!ok) return;
    try {
      if (actor !== key(s())) throw new Error(LP.t("subs.sesion2"));
      await rpc("routero_operador_conceder_prueba", { p_empresa: d.empresa_id });
      await refresh();
      await update();
    } catch (e) {
      if (vigente(el, actor)) el.querySelector("#op-status").textContent = e.message || t("error");
    }
  }
  function grantButton(d, i, out, el, refresh) {
    var detail = out.querySelector("#op-detail-" + i),
      b = document.createElement("button");
    b.type = "button";
    b.className = "btn";
    b.dataset.grant = String(i);
    b.textContent = LP.t("op.trial.grant");
    b.onclick = function () {
      grant(d, el, refresh);
    };
    detail.before(document.createTextNode(" "), b);
  }
  async function operator(el) {
    var actor = key(s()),
      offset = 0,
      search = "",
      rev = 0;
    LP.ui.encabezado(t("admin"), LP.t("subs.opcheck"), dom("a", { class: "btn", href: "#/plan" }, t("title")));
    dom.fill(el, [
      dom(
        "form",
        { id: "op-search" },
        dom(
          "div",
          { class: "campo" },
          dom("label", { for: "op-query" }, LP.t("subs.cname")),
          dom("input", { id: "op-query", maxlength: "100" })
        ),
        dom("button", { class: "btn", type: "submit" }, LP.t("subs.search"))
      ),
      dom("div", { id: "op-status", role: "status" }),
      dom("div", { id: "op-results" }),
      dom("div", { id: "op-plans" }),
    ]);
    async function load() {
      var current = ++rev,
        status = el.querySelector("#op-status"),
        out = el.querySelector("#op-results"),
        ps = el.querySelector("#op-plans");
      status.textContent = t("loading");
      dom.fill(out);
      dom.fill(ps);
      try {
        var rs = await Promise.all([
          rpc("routero_operador_empresas", { p_buscar: search, p_offset: offset }),
          rpc("routero_operador_planes"),
        ]);
        if (!vigente(el, actor) || current !== rev) return;
        var companies = rs[0],
          plans = rs[1];
        dom.fill(out, [
          companies.map(function (d, i) {
            return dom(
              "section",
              { class: "tarjeta" },
              dom("h2", null, d.empresa),
              limits(d),
              dom("p", null, LP.t("subs.lastw") + " ", date(d.ultima_actividad)),
              dom("button", { class: "btn", "data-edit": i }, LP.t("subs.chg")),
              " ",
              dom("button", { class: "btn", "data-payment": i }, LP.t("subs.recpay")),
              " ",
              dom("button", { class: "btn", "data-history": i }, t("history")),
              " ",
              dom("button", { class: "btn", "data-devices": i }, t("devices")),
              dom("div", { id: "op-detail-" + i })
            );
          }),
          dom("button", { class: "btn", id: "op-prev", disabled: !offset }, LP.t("subs.prev")),
          " ",
          dom("button", { class: "btn", id: "op-next", disabled: companies.length < 50 }, LP.t("subs.next")),
        ]);
        dom.fill(ps, [
          dom("h2", null, LP.t("bill.op.payments")),
          dom("p", { id: "op-pay-status", class: "sub" }),
          dom("button", { class: "btn", id: "op-pay-toggle", hidden: true }),
          dom("h2", null, t("plans")),
          plans.map(function (p, i) {
            return [dom("button", { class: "btn", "data-plan": i }, p.nombre), " "];
          }),
          dom("button", { class: "btn", id: "op-new-plan" }, LP.t("subs.newplan")),
        ]);
        companies.forEach(function (d, i) {
          if (d.prueba_negada === "cuenta" || d.prueba_negada === "ip") grantButton(d, i, out, el, load);
        });
        status.textContent = LP.t.plural("subs.count", companies.length);
        out.querySelector("#op-prev").onclick = function () {
          offset = Math.max(0, offset - 50);
          load();
        };
        out.querySelector("#op-next").onclick = function () {
          offset += 50;
          load();
        };
        out.querySelectorAll("[data-edit]").forEach(function (b) {
          b.onclick = function () {
            edit(companies[Number(b.dataset.edit)], plans, load);
          };
        });
        out.querySelectorAll("[data-payment]").forEach(function (b) {
          b.onclick = function () {
            payment(companies[Number(b.dataset.payment)], load);
          };
        });
        out.querySelectorAll("[data-history]").forEach(function (b) {
          b.onclick = async function () {
            var i = Number(b.dataset.history),
              target = out.querySelector("#op-detail-" + i);
            target.textContent = t("loading");
            try {
              var h = await rpc("routero_operador_historial", { p_empresa: companies[i].empresa_id });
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
            async function devices() {
              try {
                var ds = await rpc("routero_operador_dispositivos", { p_empresa: companies[i].empresa_id });
                if (!vigente(target, actor)) return;
                dom.fill(target, [
                  dom("p", null, LP.t("subs.devinfo")),
                  ds.map(function (d, j) {
                    return dom(
                      "p",
                      null,
                      date(d.ultima_actividad),
                      " · ",
                      d.activo
                        ? [
                            LP.t("subs.active") + " ",
                            dom("button", { class: "btn", "data-revoke": j }, LP.t("subs.revoke")),
                          ]
                        : LP.t("subs.revoked")
                    );
                  }),
                ]);
                target.querySelectorAll("[data-revoke]").forEach(function (bt) {
                  bt.onclick = function () {
                    var d = ds[Number(bt.dataset.revoke)];
                    dialog(LP.t("subs.revtitle"), dom("p", null, LP.t("subs.revinfo")), async function () {
                      if (actor !== key(s())) throw new Error(LP.t("subs.sesion2"));
                      await rpc("routero_operador_dispositivos", {
                        p_empresa: companies[i].empresa_id,
                        p_revocar: d.sesion,
                      });
                      await devices();
                    });
                  };
                });
              } catch (e) {
                if (vigente(target, actor)) target.textContent = e.message;
              }
            }
            devices();
          };
        });
        operatorPayments(ps, actor);
        ps.querySelectorAll("[data-plan]").forEach(function (b) {
          b.onclick = function () {
            editPlan(plans[Number(b.dataset.plan)], load);
          };
        });
        ps.querySelector("#op-new-plan").onclick = function () {
          editPlan(null, load);
        };
      } catch (e) {
        if (vigente(el, actor) && current === rev) status.textContent = e.message || t("error");
      }
    }
    el.querySelector("#op-search").onsubmit = function (ev) {
      ev.preventDefault();
      offset = 0;
      search = el.querySelector("#op-query").value;
      load();
    };
    await load();
  }
  LP.pantallas.plan = {
    menu: "config",
    render: function (el, args) {
      if (args && args[0] === "billing" && !(LP.nativo && LP.nativo.activo)) return LP.billingUI.pintar(el);
      return myPlan(el);
    },
  };
  LP.pantallas.operador = { menu: "config", render: operator };
  // Protect local optimistic mutations too; reads, exports, auth and deletion do not use these methods.
  // Test data (cargarDemo) stays allowed: it never leaves the device, and blocking it left its button doing nothing.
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
  ].forEach(function (name) {
    var fn = LP.datos[name];
    if (!fn) return;
    LP.datos[name] = function () {
      if (readOnly()) throw new Error(t("readonly"));
      return fn.apply(LP.datos, arguments);
    };
  });
  // No focus listener: coming back to the app triggers a sync read (visibilitychange), which carries the plan.
  return {
    actualizar: update,
    recibir: receive,
    actual: currentValue,
    soloLectura: readOnly,
    aviso: notice,
    rpc: rpc,
    decimal: decimal,
  };
})();
