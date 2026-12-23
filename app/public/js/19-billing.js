/* Membership comparison and checkout. While the server says pagos_habilitados=false it is only a preview (no write, no payment).
   When it is true, "Continue to secure payment" asks the crear-checkout Edge Function for a Stripe Checkout page and goes there:
   card details are typed on Stripe's page, never here. The server decides plan, price and extra people (routero_checkout_datos). */
var LP = (window.LP = window.LP || {});
LP.billingUI = (function () {
  "use strict";
  var active = null,
    esc = LP.util.esc,
    support = "routero.support@gmail.com";
  function t(k, p) {
    return LP.t("bill." + k, p);
  }
  function session() {
    return LP.login && LP.login.sesion();
  }
  function identity(s) {
    return s ? s.usuarioId + "/" + s.empresaId : "";
  }
  function native() {
    return !!(LP.nativo && LP.nativo.activo);
  }
  function cents(n) {
    return Number.isSafeInteger(n) && n >= 0 && n <= 100000000;
  }
  function catalog(d) {
    if (!d || !Array.isArray(d.planes) || d.planes.length > 50 || !d.actual) throw new Error(t("unavailable"));
    var ids = {};
    return d.planes.map(function (p) {
      if (
        !p ||
        typeof p.id !== "string" ||
        !/^[a-z][a-z0-9_-]{0,39}$/.test(p.id) ||
        ids[p.id] ||
        typeof p.nombre !== "string" ||
        p.nombre.length > 80 ||
        !/^[A-Z]{3}$/.test(p.moneda) ||
        !cents(p.mensual_centavos) ||
        !cents(p.alta_centavos) ||
        (p.asistencia_centavos !== null && !cents(p.asistencia_centavos)) ||
        (p.usuarios !== null && (!Number.isSafeInteger(p.usuarios) || p.usuarios < 1)) ||
        !Array.isArray(p.modulos) ||
        (p.anual_centavos != null && !cents(p.anual_centavos)) ||
        (p.persona_extra_centavos != null && !cents(p.persona_extra_centavos))
      )
        throw new Error(t("unavailable"));
      ids[p.id] = true;
      return {
        id: p.id,
        nombre: p.nombre,
        moneda: p.moneda,
        mensual_centavos: p.mensual_centavos,
        alta_centavos: p.alta_centavos,
        asistencia_centavos: p.asistencia_centavos,
        usuarios: p.usuarios,
        modulos: p.modulos.filter(function (m) {
          return typeof m === "string";
        }),
        version: p.version,
        anual_centavos: p.anual_centavos == null ? null : p.anual_centavos,
        persona_extra_centavos: p.persona_extra_centavos == null ? null : p.persona_extra_centavos,
        propio: p.propio === true,
        en_linea: p.en_linea === true,
        en_linea_anual: p.en_linea_anual === true && p.anual_centavos != null,
      };
    });
  }
  function totals(p, assistance) {
    if (!p || !cents(p.mensual_centavos) || !cents(p.alta_centavos) || (assistance && !cents(p.asistencia_centavos)))
      throw new Error(t("unavailable"));
    return {
      mensual: p.mensual_centavos,
      alta: p.alta_centavos,
      asistencia: assistance ? p.asistencia_centavos : 0,
      antesImpuestos: p.mensual_centavos + p.alta_centavos + (assistance ? p.asistencia_centavos : 0),
    };
  }
  /** Live checkout: recurring price for the chosen cycle (yearly only when the plan has it). */
  function cycleTotals(p, assistance, cycle) {
    var yearly = cycle === "anual" && cents(p.anual_centavos),
      base = totals(p, assistance),
      rec = yearly ? p.anual_centavos : p.mensual_centavos;
    return {
      recurrente: rec,
      anual: yearly,
      alta: base.alta,
      asistencia: base.asistencia,
      antesImpuestos: rec + base.alta + base.asistencia,
    };
  }
  /** Whole amounts without cents ($99, $1,190), others with them ($15.50). */
  function money(n, currency) {
    var d = n % 100 === 0 ? 0 : 2;
    return new Intl.NumberFormat(LP.i18n.idioma(), {
      style: "currency",
      currency: currency,
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    }).format(n / 100);
  }
  function name(p) {
    return LP.t.tiene("bill.plan." + p.id) ? LP.t("bill.plan." + p.id) : p.nombre;
  }
  function same(a) {
    return (
      active === a && a.el.isConnected && identity(session()) === a.actor && LP.permisos.puede("ver:plan") && !native()
    );
  }
  function close() {
    var a = active;
    active = null;
    if (!a) return;
    a.revision++;
    if (a.auth) a.auth.unsubscribe();
    a.el.innerHTML = "";
  }
  function field(id, key, placeholder, extra) {
    return (
      '<div class="campo' +
      (extra ? " fact-wide" : "") +
      '"><label for="' +
      id +
      '">' +
      esc(t(key)) +
      "</label>" +
      '<input disabled id="' +
      id +
      '" placeholder="' +
      esc(placeholder) +
      '" autocomplete="off"></div>'
    );
  }
  function fns(p) {
    var keys = ["core"];
    [
      ["inventario", "stock"],
      ["cobros", "collections"],
      ["entregas", "deliveries"],
      ["impresion", "receipts"],
    ].forEach(function (m) {
      if (p.modulos.indexOf(m[0]) >= 0) keys.push(m[1]);
    });
    return keys
      .map(function (k) {
        return "<li>" + esc(t("feature." + k)) + "</li>";
      })
      .join("");
  }
  function card(p, a) {
    return (
      '<label class="fact-plan" data-fact-card="' +
      esc(p.id) +
      '"><input type="radio" name="fact-plan" value="' +
      esc(p.id) +
      '"' +
      (a.plan === p.id ? " checked" : "") +
      ">" +
      (p.id === "distribucion" ? '<span class="fact-tag">' + esc(t("recommended")) + "</span>" : "") +
      "<strong>" +
      esc(name(p)) +
      "</strong>" +
      (p.propio ? '<span class="fact-tag">' + esc(t("yourPrice")) + "</span>" : "") +
      (a.pagos && a.ciclo === "anual" && cents(p.anual_centavos)
        ? '<span class="fact-price"><b>' +
          esc(money(p.anual_centavos, p.moneda)) +
          "</b><small>" +
          esc(t("perYear")) +
          "</small></span>"
        : '<span class="fact-price"><b>' +
          esc(money(p.mensual_centavos, p.moneda)) +
          "</b><small>" +
          esc(t("perMonth")) +
          "</small></span>") +
      '<span class="sub">' +
      esc(p.usuarios === null ? t("teamCustom") : t("team", { n: p.usuarios })) +
      "</span>" +
      (p.id === a.actual.plan_id ? '<span class="fact-current sub">' + esc(t("current")) + "</span>" : "") +
      "<ul>" +
      fns(p) +
      "</ul></label>"
    );
  }
  function line(k, v) {
    return '<div class="fact-line"><dt>' + esc(k) + "</dt><dd>" + esc(v) + "</dd></div>";
  }
  function chosen(a) {
    return a.planes.filter(function (p) {
      return p.id === a.plan;
    })[0];
  }
  function summary(a) {
    if (!same(a)) return;
    var p = chosen(a),
      total = totals(p, a.asistencia),
      m = p.moneda;
    a.el.querySelectorAll("[data-fact-card]").forEach(function (el) {
      el.classList.toggle("fact-selected", el.getAttribute("data-fact-card") === a.plan);
    });
    a.el.querySelector("#fact-summary").innerHTML =
      "<h2>" +
      esc(t("summary")) +
      "</h2><p><strong>" +
      esc(name(p)) +
      "</strong></p><dl>" +
      line(t("monthly"), money(total.mensual, m)) +
      (total.alta ? line(t("activation"), money(total.alta, m)) : "") +
      line(t("assisted"), a.asistencia ? money(total.asistencia, m) : t("notSelected")) +
      line(t("beforeTax"), money(total.antesImpuestos, m)) +
      line(t("tax"), t("taxLater")) +
      "</dl>" +
      '<div class="fact-repeat"><span>' +
      esc(t("recurring")) +
      "</span><strong>" +
      esc(money(total.mensual, m)) +
      "</strong> " +
      esc(t("perMonth")) +
      "</div>" +
      '<p class="sub">' +
      esc(t("finalTotal")) +
      '</p><div class="fact-terms"><p class="sub">' +
      esc(t("consentPreview")) +
      "</p>" +
      '<label><input type="checkbox" disabled><span>' +
      esc(t("termsPrefix")) +
      ' <a href="legal/terminos.html" target="_blank" rel="noopener">' +
      esc(t("terms")) +
      "</a></span></label>" +
      '<label><input type="checkbox" disabled><span>' +
      esc(t("privacyPrefix")) +
      ' <a href="legal/privacidad.html" target="_blank" rel="noopener">' +
      esc(t("privacy")) +
      "</a></span></label>" +
      '<label><input type="checkbox" disabled><span>' +
      esc(t("recurringConsent")) +
      "</span></label></div>" +
      '<button type="button" class="btn btn-primario" id="fact-review">' +
      esc(t("review")) +
      '</button><p class="sub mt-s">' +
      esc(t("noCharge")) +
      "</p>";
    a.el.querySelector("#fact-review").onclick = function () {
      review(a);
    };
  }
  function review(a) {
    if (!same(a)) return close();
    var p = chosen(a),
      total = totals(p, a.asistencia);
    LP.ui.modal({
      titulo: t("reviewTitle"),
      html:
        "<p>" +
        esc(t("reviewIntro")) +
        "</p><dl>" +
        line(t("selectedPlan"), name(p)) +
        line(t("beforeTax"), money(total.antesImpuestos, p.moneda)) +
        line(t("recurring"), money(total.mensual, p.moneda) + " " + t("perMonth")) +
        '</dl><p class="sub">' +
        esc(t("unchanged")) +
        "</p>",
      botones: [{ texto: t("backPreview") }],
    });
  }
  function consents(a) {
    var link = function (href, k) {
      return ' <a href="' + href + '" target="_blank" rel="noopener">' + esc(t(k)) + "</a>";
    };
    return [
      ["terminos", esc(t("termsPrefix")) + link("legal/terminos.html", "terms")],
      ["privacidad", esc(t("privacyPrefix")) + link("legal/privacidad.html", "privacy")],
      ["recurrente", esc(t(a.ciclo === "anual" ? "recurringConsentYear" : "recurringConsentLive"))],
    ]
      .map(function (c) {
        return (
          '<label><input type="checkbox" data-fact-consent="' +
          c[0] +
          '"' +
          (a.cons[c[0]] ? " checked" : "") +
          "><span>" +
          c[1] +
          "</span></label>"
        );
      })
      .join("");
  }
  function ready(a) {
    var p = chosen(a);
    return (
      !!p &&
      (a.ciclo === "anual" ? p.en_linea_anual : p.en_linea) &&
      a.cons.terminos &&
      a.cons.privacidad &&
      a.cons.recurrente &&
      !a.enviando
    );
  }
  /** The server-checked new-customer offer applies only to its plan on the monthly cycle and when that plan can be paid online. */
  function offerApplies(a) {
    var o = a.oferta,
      p = chosen(a);
    return !!(o && p && p.id === o.plan_id && a.ciclo === "mensual" && p.en_linea);
  }
  function offerHtml(a, p) {
    var o = a.oferta,
      v = {
        total: money(o.monto_centavos, p.moneda),
        perMonth: money(Math.round(o.monto_centavos / (o.meses || 1)), p.moneda),
        months: o.meses,
        monthly: money(p.mensual_centavos, p.moneda),
      };
    return (
      '<div class="fact-offer"><label><input type="checkbox" id="fact-offer"' +
      (a.usarOferta ? " checked" : "") +
      "><span><strong>" +
      esc(t("offerLabel", v)) +
      '</strong></span></label><p class="sub">' +
      esc(t("offerNote", v)) +
      "</p></div>"
    );
  }
  function purchaseSummary(a) {
    if (!same(a)) return;
    var p = chosen(a),
      total = cycleTotals(p, a.asistencia, a.ciclo),
      m = p.moneda,
      online = a.ciclo === "anual" ? p.en_linea_anual : p.en_linea;
    var offer = offerApplies(a),
      withOffer = offer && a.usarOferta;
    a.el.querySelectorAll("[data-fact-card]").forEach(function (el) {
      el.classList.toggle("fact-selected", el.getAttribute("data-fact-card") === a.plan);
    });
    var box = a.el.querySelector("#fact-summary");
    box.innerHTML =
      "<h2>" +
      esc(t("summary")) +
      "</h2><p><strong>" +
      esc(name(p)) +
      "</strong></p>" +
      (offer ? offerHtml(a, p) : "") +
      "<dl>" +
      line(t(total.anual ? "yearly" : "monthly"), money(total.recurrente, m)) +
      (total.alta ? line(t("activation"), money(total.alta, m)) : "") +
      line(t("assisted"), a.asistencia ? money(total.asistencia, m) : t("notSelected")) +
      (withOffer
        ? line(t("offerToday"), money(a.oferta.monto_centavos + total.alta + total.asistencia, m))
        : line(t("beforeTax"), money(total.antesImpuestos, m))) +
      line(t("tax"), t("taxStripe")) +
      "</dl>" +
      (p.persona_extra_centavos !== null && p.usuarios !== null
        ? '<p class="sub">' +
          esc(t("extraInfo", { n: p.usuarios, amount: money(p.persona_extra_centavos, m) })) +
          "</p>"
        : "") +
      '<div class="fact-terms">' +
      consents(a) +
      "</div>" +
      (online
        ? '<button type="button" class="btn btn-primario" id="fact-pay"' +
          (a.enviando ? " disabled" : "") +
          (a.enviando ? ' aria-busy="true"' : "") +
          ">" +
          esc(t(a.enviando ? "redirecting" : "pay")) +
          '</button><p class="sub mt-s">' +
          esc(t("stripeNote")) +
          "</p>"
        : '<p role="status">' +
          esc(t("notOnline")) +
          ' <a href="mailto:' +
          esc(support) +
          '">' +
          esc(support) +
          "</a></p>") +
      '<p role="alert" class="fact-err" id="fact-err"></p>';
    var of = box.querySelector("#fact-offer");
    if (of)
      of.onchange = function () {
        a.usarOferta = of.checked;
        purchaseSummary(a);
        var x = a.el.querySelector("#fact-offer");
        if (x) x.focus();
      };
    box.querySelectorAll("[data-fact-consent]").forEach(function (c) {
      c.onchange = function () {
        a.cons[c.getAttribute("data-fact-consent")] = c.checked;
        c.removeAttribute("aria-invalid");
        if (ready(a)) box.querySelector("#fact-err").textContent = "";
      };
    });
    var b = box.querySelector("#fact-pay");
    if (b)
      b.onclick = function () {
        pay(a);
      };
  }
  /** Asks an Edge Function for the URL; returns the URL only if it's Stripe's (otherwise throws the server's error). */
  async function urlStripe(fn, body, prefix, next) {
    var sb = LP.login.cliente();
    var ses = await sb.auth.getSession(),
      token = ses && ses.data && ses.data.session && ses.data.session.access_token;
    if (!token) throw new Error(t("payError"));
    var r = await sb.functions.invoke(fn, { body: body, headers: { Authorization: "Bearer " + token } });
    if (!next()) return null;
    var url = r && r.data && r.data.url;
    var allowedHost = "";
    try {
      allowedHost = new URL(prefix).hostname;
    } catch (e0) {
      allowedHost = "";
    }
    if (r.error || typeof url !== "string" || !allowedHost || !LP.util.urlHttpsPermitida(url, [allowedHost])) {
      var msg = null;
      try {
        if (r.error && r.error.context && r.error.context.json) {
          var j = await r.error.context.json();
          msg = j && typeof j.error === "string" ? j.error.slice(0, 200) : null;
        }
      } catch (e2) {
        /* no body */
      }
      throw new Error(msg || t("payError"));
    }
    return url;
  }
  /** Navigates to Stripe only if the screen is still the same; errors go to errEl. */
  async function goToStripe(fn, body, prefix, next, errEl) {
    try {
      var url = await urlStripe(fn, body, prefix, next);
      if (!url) return false;
      location.assign(url);
      return true;
    } catch (e) {
      if (next() && errEl) {
        errEl.textContent = e.message || t("payError");
      }
      return false;
    }
  }
  async function openStripe(a, fn, body, prefix) {
    return goToStripe(
      fn,
      body,
      prefix,
      function () {
        return same(a);
      },
      a.el.querySelector("#fact-err")
    );
  }
  /** Stripe billing portal from another screen (My plan). */
  function openPortal(company, next, errEl) {
    return goToStripe("portal-facturacion", { empresa_id: company }, "https://billing.stripe.com/", next, errEl);
  }
  async function pay(a) {
    if (!same(a)) return;
    var unchecked = Array.from(a.el.querySelectorAll("[data-fact-consent]:not(:checked)"));
    if (unchecked.length) {
      unchecked.forEach(function (c) {
        c.setAttribute("aria-invalid", "true");
        c.setAttribute("aria-describedby", "fact-err");
      });
      a.el.querySelector("#fact-err").textContent = t("consentMissing");
      unchecked[0].focus();
      return;
    }
    if (!ready(a)) return;
    a.enviando = true;
    purchaseSummary(a);
    var p = chosen(a);
    var body = {
      empresa_id: a.empresa,
      plan_id: p.id,
      ciclo: a.ciclo,
      asistencia: !!a.asistencia,
      consentimiento: { terminos: !!a.cons.terminos, privacidad: !!a.cons.privacidad, recurrente: !!a.cons.recurrente },
    };
    if (offerApplies(a) && a.usarOferta) body.oferta = a.oferta.oferta_id;
    var ok = await openStripe(a, "crear-checkout", body, "https://checkout.stripe.com/");
    if (!ok && same(a)) {
      var m = a.el.querySelector("#fact-err").textContent;
      a.enviando = false;
      purchaseSummary(a);
      a.el.querySelector("#fact-err").textContent = m;
    }
  }
  function paintPurchase(a) {
    var p = chosen(a),
      available = p.asistencia_centavos !== null,
      yearlyPossible = cents(p.anual_centavos);
    if (!available) a.asistencia = false;
    if (a.ciclo === "anual" && !yearlyPossible) a.ciclo = "mensual";
    var sub = document.getElementById("subtitulo");
    if (sub && sub.textContent === t("subtitle")) sub.textContent = t("subtitleLive");
    a.el.innerHTML =
      '<div class="facturacion">' +
      (a.facturacion
        ? '<div class="fact-aviso" role="status">' +
          LP.ui.IC.pagos +
          "<span>" +
          esc(t("manageInfo")) +
          '</span> <button type="button" class="btn" id="fact-portal">' +
          esc(t("manage")) +
          "</button></div>"
        : "") +
      '<div class="fact-intro"><h2>' +
      esc(t("intro")) +
      '</h2><p class="sub">' +
      esc(t("introLive")) +
      "</p></div>" +
      '<div class="fact-layout"><div class="fact-main"><fieldset class="fact-section"><legend>' +
      esc(t("choose")) +
      "</legend>" +
      '<div class="fact-cycle" role="radiogroup" aria-label="' +
      esc(t("cycle")) +
      '">' +
      '<label><input type="radio" name="fact-ciclo" value="mensual"' +
      (a.ciclo !== "anual" ? " checked" : "") +
      "> " +
      esc(t("cycleMonthly")) +
      "</label>" +
      '<label><input type="radio" name="fact-ciclo" value="anual"' +
      (a.ciclo === "anual" ? " checked" : "") +
      (yearlyPossible ? "" : " disabled") +
      "> " +
      esc(t("cycleYearly")) +
      "</label></div>" +
      '<div class="fact-plans">' +
      a.planes
        .map(function (x) {
          return card(x, a);
        })
        .join("") +
      '</div><div class="fact-setup"><input id="fact-assisted" type="checkbox"' +
      (a.asistencia ? " checked" : "") +
      (!available ? " disabled" : "") +
      ">" +
      '<label for="fact-assisted"><strong>' +
      esc(
        available ? t("assistedPrice", { amount: money(p.asistencia_centavos, p.moneda) }) : t("assistedUnavailable")
      ) +
      '</strong><span class="sub">' +
      esc(t("assistedInfo")) +
      "</span></label></div></fieldset>" +
      '<section class="fact-section"><h2>' +
      esc(t("howPay")) +
      '</h2><div class="fact-method">' +
      LP.ui.IC.pagos +
      "<span>" +
      esc(t("stripeInfo")) +
      "</span></div></section></div>" +
      '<aside class="fact-summary"><section class="fact-section" id="fact-summary" aria-live="polite"></section>' +
      '<section class="fact-section"><h2>' +
      esc(t("help")) +
      '</h2><p class="sub">' +
      esc(t("helpInfo")) +
      '</p><a href="mailto:' +
      esc(support) +
      '">' +
      esc(support) +
      "</a></section></aside></div></div>";
    a.el.querySelectorAll('[name="fact-plan"]').forEach(function (b) {
      b.onchange = function () {
        a.plan = b.value;
        paintData(a);
        a.el.querySelector('[name="fact-plan"][value="' + a.plan + '"]').focus();
      };
    });
    a.el.querySelectorAll('[name="fact-ciclo"]').forEach(function (b) {
      b.onchange = function () {
        a.ciclo = b.value;
        paintData(a);
        a.el.querySelector('[name="fact-ciclo"][value="' + a.ciclo + '"]').focus();
      };
    });
    a.el.querySelector("#fact-assisted").onchange = function (ev) {
      a.asistencia = ev.target.checked;
      purchaseSummary(a);
    };
    var portal = a.el.querySelector("#fact-portal");
    if (portal)
      portal.onclick = async function () {
        portal.disabled = true;
        portal.setAttribute("aria-busy", "true"); // opening Stripe takes a moment: the button shows it is working
        var open = await openStripe(a, "portal-facturacion", { empresa_id: a.empresa }, "https://billing.stripe.com/");
        if (open) return; // the browser is already on its way to Stripe: the button stays busy
        portal.removeAttribute("aria-busy");
        if (same(a)) portal.disabled = false;
      };
    purchaseSummary(a);
  }
  function paintData(a) {
    if (!same(a)) return;
    if (a.pagos) return paintPurchase(a);
    var p = chosen(a),
      available = p.asistencia_centavos !== null;
    if (!available) a.asistencia = false;
    a.el.innerHTML =
      '<div class="facturacion"><div class="fact-aviso" role="status">' +
      LP.ui.IC.alerta +
      "<span>" +
      esc(t("preview")) +
      "</span></div>" +
      '<div class="fact-intro"><h2>' +
      esc(t("intro")) +
      '</h2><p class="sub">' +
      esc(t("introSub")) +
      "</p></div>" +
      '<div class="fact-layout"><div class="fact-main"><fieldset class="fact-section"><legend>' +
      esc(t("choose")) +
      '</legend><div class="fact-plans">' +
      a.planes
        .map(function (p) {
          return card(p, a);
        })
        .join("") +
      '</div><div class="fact-setup"><input id="fact-assisted" type="checkbox"' +
      (a.asistencia ? " checked" : "") +
      (!available ? " disabled" : "") +
      ">" +
      '<label for="fact-assisted"><strong>' +
      esc(
        available ? t("assistedPrice", { amount: money(p.asistencia_centavos, p.moneda) }) : t("assistedUnavailable")
      ) +
      '</strong><span class="sub">' +
      esc(t("assistedInfo")) +
      "</span></label></div></fieldset>" +
      '<section class="fact-section" aria-labelledby="fact-details-title"><h2 id="fact-details-title">' +
      esc(t("details")) +
      '</h2><p class="sub mb">' +
      esc(t("detailsPreview")) +
      "</p>" +
      '<div class="fact-fields">' +
      field("fact-business", "business", t("sampleBusiness"), true) +
      field("fact-email", "email", "billing@example.com", true) +
      field("fact-country", "country", t("sampleCountry"), false) +
      field("fact-zip", "zip", t("zip"), false) +
      "</div>" +
      '<div class="fact-method mt">' +
      LP.ui.IC.pagos +
      "<span>" +
      esc(t("card")) +
      '</span></div><div class="fact-fields">' +
      field("fact-card", "cardNumber", "•••• •••• •••• ••••", true) +
      field("fact-expiry", "expiry", t("expiryHint"), false) +
      field("fact-cvc", "cvc", "•••", false) +
      "</div></section></div>" +
      '<aside class="fact-summary"><section class="fact-section" id="fact-summary" aria-live="polite"></section>' +
      '<section class="fact-section"><h2>' +
      esc(t("help")) +
      '</h2><p class="sub">' +
      esc(t("helpInfo")) +
      '</p><a href="mailto:' +
      esc(support) +
      '">' +
      esc(support) +
      "</a></section></aside></div></div>";
    a.el.querySelectorAll('[name="fact-plan"]').forEach(function (b) {
      b.onchange = function () {
        a.plan = b.value;
        paintData(a);
        a.el.querySelector('[name="fact-plan"][value="' + a.plan + '"]').focus();
      };
    });
    a.el.querySelector("#fact-assisted").onchange = function (ev) {
      a.asistencia = ev.target.checked;
      summary(a);
    };
    summary(a);
  }
  /** Offer availability comes from the server (eligibility is decided there); any failure just means no offer is shown. */
  function validOffer(d) {
    return (
      d &&
      d.disponible === true &&
      typeof d.oferta_id === "string" &&
      /^[a-z0-9-]{1,60}$/.test(d.oferta_id) &&
      typeof d.plan_id === "string" &&
      cents(d.monto_centavos) &&
      d.monto_centavos > 0 &&
      Number.isSafeInteger(d.meses) &&
      d.meses >= 1 &&
      d.meses <= 12
    );
  }
  async function loadOffer(a) {
    if (!a.pagos) return null;
    try {
      var d = await LP.suscripciones.rpc("routero_oferta_disponible", { p_empresa: a.empresa });
      return validOffer(d)
        ? { oferta_id: d.oferta_id, plan_id: d.plan_id, monto_centavos: d.monto_centavos, meses: d.meses }
        : null;
    } catch (e) {
      return null;
    }
  }
  async function load(a) {
    var revision = ++a.revision;
    a.el.innerHTML = '<p role="status">' + esc(t("loading")) + "</p>";
    try {
      var d = await LP.suscripciones.rpc("routero_catalogo_planes", { p_empresa: a.empresa });
      if (!same(a) || revision !== a.revision) return;
      a.planes = catalog(d);
      a.actual = d.actual;
      a.pagos = d.pagos_habilitados === true;
      a.facturacion = d.facturacion === true;
      var before = a.oferta;
      a.oferta = await loadOffer(a);
      if (!same(a) || revision !== a.revision) return;
      if (a.oferta && !before) a.usarOferta = true;
      if (!a.planes.length) {
        a.el.innerHTML =
          '<section class="tarjeta fact-error"><h2>' +
          esc(t("emptyTitle")) +
          "</h2><p>" +
          esc(t("empty")) +
          '</p><a href="mailto:' +
          esc(support) +
          '">' +
          esc(support) +
          "</a></section>";
        return;
      }
      if (!chosen(a))
        a.plan = a.planes.some(function (p) {
          return p.id === d.actual.plan_id;
        })
          ? d.actual.plan_id
          : a.planes.some(function (p) {
                return p.id === "distribucion";
              })
            ? "distribucion"
            : a.planes[0].id;
      paintData(a);
    } catch (e) {
      if (!same(a) || revision !== a.revision) return;
      a.el.innerHTML =
        '<section class="tarjeta fact-error"><p role="alert">' +
        esc(t("unavailable")) +
        '</p><button type="button" class="btn" id="fact-retry">' +
        esc(t("retry")) +
        '</button> <a href="#/plan">' +
        esc(t("backPlan")) +
        "</a></section>";
      a.el.querySelector("#fact-retry").onclick = function () {
        load(a);
      };
    }
  }
  function paint(el) {
    close();
    LP.ui.encabezado(t("title"), t("subtitle"), '<a class="btn" href="#/plan">' + esc(t("backPlan")) + "</a>");
    var s = session();
    if (native() || !s || !LP.permisos.puede("ver:plan")) {
      el.innerHTML = '<p role="status">' + esc(t(native() ? "native" : "denied")) + "</p>";
      return;
    }
    var a = (active = {
      el: el,
      actor: identity(s),
      empresa: s.empresaId,
      revision: 0,
      plan: null,
      asistencia: false,
      planes: [],
      pagos: false,
      facturacion: false,
      oferta: null,
      usarOferta: true,
      ciclo: "mensual",
      cons: { terminos: false, privacidad: false, recurrente: false },
      enviando: false,
    });
    var sb = LP.login.cliente();
    if (sb.auth && sb.auth.onAuthStateChange) {
      var listener = sb.auth.onAuthStateChange(function (ev, auth) {
        if (ev === "SIGNED_OUT" || (auth && auth.user && auth.user.id !== s.usuarioId)) close();
      });
      a.auth = listener && listener.data && listener.data.subscription;
    }
    load(a);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("hashchange", function () {
      if (active && location.hash.split("?")[0] !== "#/plan/billing") close();
    });
    window.addEventListener("focus", function () {
      if (active && same(active)) load(active);
    });
  }
  return {
    pintar: paint,
    catalogo: catalog,
    totales: totals,
    cycleTotals: cycleTotals,
    cerrar: close,
    openPortal: openPortal,
  };
})();
