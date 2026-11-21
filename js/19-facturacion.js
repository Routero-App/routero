/* Membership comparison and non-transactional checkout preview. No payment SDK or write RPC. */
var LP = window.LP = window.LP || {};
LP.facturacionUI = (function () {
  "use strict";
  var activo = null, esc = LP.util.esc, soporte = "routero.support@gmail.com";
  function t(k, p) { return LP.t("bill." + k, p); }
  function sesion() { return LP.login && LP.login.sesion(); }
  function identidad(s) { return s ? s.usuarioId + "/" + s.empresaId : ""; }
  function nativo() { return !!(LP.nativo && LP.nativo.activo); }
  function centavos(n) { return Number.isSafeInteger(n) && n >= 0 && n <= 100000000; }
  function catalogo(d) {
    if (!d || !Array.isArray(d.planes) || d.planes.length > 50 || !d.actual) throw new Error(t("unavailable"));
    var ids = {};
    return d.planes.map(function (p) {
      if (!p || typeof p.id !== "string" || !/^[a-z][a-z0-9_-]{0,39}$/.test(p.id) || ids[p.id] ||
          typeof p.nombre !== "string" || p.nombre.length > 80 || !/^[A-Z]{3}$/.test(p.moneda) ||
          !centavos(p.mensual_centavos) || !centavos(p.alta_centavos) ||
          (p.asistencia_centavos !== null && !centavos(p.asistencia_centavos)) ||
          (p.usuarios !== null && (!Number.isSafeInteger(p.usuarios) || p.usuarios < 1)) || !Array.isArray(p.modulos)) throw new Error(t("unavailable"));
      ids[p.id] = true;
      return { id:p.id, nombre:p.nombre, moneda:p.moneda, mensual_centavos:p.mensual_centavos,
        alta_centavos:p.alta_centavos, asistencia_centavos:p.asistencia_centavos, usuarios:p.usuarios,
        modulos:p.modulos.filter(function (m) { return typeof m === "string"; }), version:p.version };
    });
  }
  function totales(p, asistencia) {
    if (!p || !centavos(p.mensual_centavos) || !centavos(p.alta_centavos) ||
      (asistencia && !centavos(p.asistencia_centavos))) throw new Error(t("unavailable"));
    return { mensual:p.mensual_centavos, alta:p.alta_centavos, asistencia:asistencia ? p.asistencia_centavos : 0,
      antesImpuestos:p.mensual_centavos+p.alta_centavos+(asistencia ? p.asistencia_centavos : 0) };
  }
  function dinero(n, moneda) { return new Intl.NumberFormat(LP.i18n.idioma(),{style:"currency",currency:moneda}).format(n/100); }
  function nombre(p) { return LP.t.tiene("bill.plan."+p.id) ? LP.t("bill.plan."+p.id) : p.nombre; }
  function misma(a) { return activo===a && a.el.isConnected && identidad(sesion())===a.actor && LP.permisos.puede("ver:plan") && !nativo(); }
  function cerrar() {
    var a=activo; activo=null; if(!a)return;
    a.revision++; if(a.auth)a.auth.unsubscribe(); a.el.innerHTML="";
  }
  function campo(id,clave,placeholder,extra) {
    return '<div class="campo'+(extra?' fact-wide':'')+'"><label for="'+id+'">'+esc(t(clave))+'</label>'+
      '<input disabled id="'+id+'" placeholder="'+esc(placeholder)+'" autocomplete="off"></div>';
  }
  function funciones(p) {
    var claves=["core"];
    [["inventario","stock"],["cobros","collections"],["entregas","deliveries"],["impresion","receipts"]].forEach(function(m){if(p.modulos.indexOf(m[0])>=0)claves.push(m[1]);});
    return claves.map(function(k){return '<li>'+esc(t("feature."+k))+'</li>';}).join("");
  }
  function tarjeta(p,a) {
    return '<label class="fact-plan" data-fact-card="'+esc(p.id)+'"><input type="radio" name="fact-plan" value="'+esc(p.id)+'"'+(a.plan===p.id?' checked':'')+'>'+
      (p.id==="distribucion"?'<span class="fact-tag">'+esc(t("recommended"))+'</span>':'')+
      '<strong>'+esc(nombre(p))+'</strong><span class="fact-price"><b>'+esc(dinero(p.mensual_centavos,p.moneda))+'</b><small>'+esc(t("perMonth"))+'</small></span>'+
      '<span class="sub">'+esc(p.usuarios===null?t("teamCustom"):t("team",{n:p.usuarios}))+'</span>'+
      (p.id===a.actual.plan_id?'<span class="fact-current sub">'+esc(t("current"))+'</span>':'')+'<ul>'+funciones(p)+'</ul></label>';
  }
  function linea(k,v) { return '<div class="fact-line"><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>'; }
  function elegido(a) { return a.planes.filter(function(p){return p.id===a.plan;})[0]; }
  function resumen(a) {
    if(!misma(a))return;
    var p=elegido(a),total=totales(p,a.asistencia),m=p.moneda;
    a.el.querySelectorAll("[data-fact-card]").forEach(function(el){el.classList.toggle("fact-selected",el.getAttribute("data-fact-card")===a.plan);});
    a.el.querySelector("#fact-summary").innerHTML='<h2>'+esc(t("summary"))+'</h2><p><strong>'+esc(nombre(p))+'</strong></p><dl>'+
      linea(t("monthly"),dinero(total.mensual,m))+(total.alta?linea(t("activation"),dinero(total.alta,m)):'')+
      linea(t("assisted"),a.asistencia?dinero(total.asistencia,m):t("notSelected"))+
      linea(t("beforeTax"),dinero(total.antesImpuestos,m))+linea(t("tax"),t("taxLater"))+'</dl>'+
      '<div class="fact-repeat"><span>'+esc(t("recurring"))+'</span><strong>'+esc(dinero(total.mensual,m))+'</strong> '+esc(t("perMonth"))+'</div>'+
      '<p class="sub">'+esc(t("finalTotal"))+'</p><div class="fact-terms"><p class="sub">'+esc(t("consentPreview"))+'</p>'+
      '<label><input type="checkbox" disabled><span>'+esc(t("termsPrefix"))+' <a href="legal/terminos.html" target="_blank" rel="noopener">'+esc(t("terms"))+'</a></span></label>'+
      '<label><input type="checkbox" disabled><span>'+esc(t("privacyPrefix"))+' <a href="legal/privacidad.html" target="_blank" rel="noopener">'+esc(t("privacy"))+'</a></span></label>'+
      '<label><input type="checkbox" disabled><span>'+esc(t("recurringConsent"))+'</span></label></div>'+
      '<button type="button" class="btn btn-primario" id="fact-review">'+esc(t("review"))+'</button><p class="sub mt-s">'+esc(t("noCharge"))+'</p>';
    a.el.querySelector("#fact-review").onclick=function(){revisar(a);};
  }
  function revisar(a) {
    if(!misma(a))return cerrar();
    var p=elegido(a),total=totales(p,a.asistencia);
    LP.ui.modal({titulo:t("reviewTitle"),html:'<p>'+esc(t("reviewIntro"))+'</p><dl>'+
      linea(t("selectedPlan"),nombre(p))+linea(t("beforeTax"),dinero(total.antesImpuestos,p.moneda))+
      linea(t("recurring"),dinero(total.mensual,p.moneda)+' '+t("perMonth"))+'</dl><p class="sub">'+esc(t("unchanged"))+'</p>',
      botones:[{texto:t("backPreview")}]});
  }
  function pintarDatos(a) {
    if(!misma(a))return;
    var p=elegido(a),disponible=p.asistencia_centavos!==null;
    if(!disponible)a.asistencia=false;
    a.el.innerHTML='<div class="facturacion"><div class="fact-aviso" role="status">'+LP.ui.IC.alerta+'<span>'+esc(t("preview"))+'</span></div>'+
      '<div class="fact-intro"><h2>'+esc(t("intro"))+'</h2><p class="sub">'+esc(t("introSub"))+'</p></div>'+
      '<div class="fact-layout"><div class="fact-main"><fieldset class="fact-section"><legend>'+esc(t("choose"))+'</legend><div class="fact-plans">'+
      a.planes.map(function(p){return tarjeta(p,a);}).join("")+'</div><div class="fact-setup"><input id="fact-assisted" type="checkbox"'+(a.asistencia?' checked':'')+(!disponible?' disabled':'')+'>'+
      '<label for="fact-assisted"><strong>'+esc(disponible?t("assistedPrice",{amount:dinero(p.asistencia_centavos,p.moneda)}):t("assistedUnavailable"))+
      '</strong><span class="sub">'+esc(t("assistedInfo"))+'</span></label></div></fieldset>'+
      '<section class="fact-section" aria-labelledby="fact-details-title"><h2 id="fact-details-title">'+esc(t("details"))+'</h2><p class="sub mb">'+esc(t("detailsPreview"))+'</p>'+
      '<div class="fact-fields">'+campo("fact-business","business",t("sampleBusiness"),true)+campo("fact-email","email","billing@example.com",true)+
      campo("fact-country","country",t("sampleCountry"),false)+campo("fact-zip","zip",t("zip"),false)+'</div>'+
      '<div class="fact-method mt">'+LP.ui.IC.pagos+'<span>'+esc(t("card"))+'</span></div><div class="fact-fields">'+
      campo("fact-card","cardNumber","•••• •••• •••• ••••",true)+campo("fact-expiry","expiry",t("expiryHint"),false)+campo("fact-cvc","cvc","•••",false)+'</div></section></div>'+
      '<aside class="fact-summary"><section class="fact-section" id="fact-summary" aria-live="polite"></section>'+
      '<section class="fact-section"><h2>'+esc(t("help"))+'</h2><p class="sub">'+esc(t("helpInfo"))+'</p><a href="mailto:'+esc(soporte)+'">'+esc(soporte)+'</a></section></aside></div></div>';
    a.el.querySelectorAll('[name="fact-plan"]').forEach(function(b){b.onchange=function(){
      a.plan=b.value;pintarDatos(a);a.el.querySelector('[name="fact-plan"][value="'+a.plan+'"]').focus();
    };});
    a.el.querySelector("#fact-assisted").onchange=function(ev){a.asistencia=ev.target.checked;resumen(a);};
    resumen(a);
  }
  async function cargar(a) {
    var revision=++a.revision;
    a.el.innerHTML='<p role="status">'+esc(t("loading"))+'</p>';
    try {
      var d=await LP.suscripciones.rpc("routero_catalogo_planes",{p_empresa:a.empresa});
      if(!misma(a)||revision!==a.revision)return;
      a.planes=catalogo(d);a.actual=d.actual;
      if(!a.planes.length){a.el.innerHTML='<section class="tarjeta fact-error"><h2>'+esc(t("emptyTitle"))+'</h2><p>'+esc(t("empty"))+'</p><a href="mailto:'+esc(soporte)+'">'+esc(soporte)+'</a></section>';return;}
      if(!elegido(a))a.plan=a.planes.some(function(p){return p.id===d.actual.plan_id;})?d.actual.plan_id:a.planes.some(function(p){return p.id==="distribucion";})?"distribucion":a.planes[0].id;
      pintarDatos(a);
    } catch(e) {
      if(!misma(a)||revision!==a.revision)return;
      a.el.innerHTML='<section class="tarjeta fact-error"><p role="alert">'+esc(t("unavailable"))+'</p><button type="button" class="btn" id="fact-retry">'+esc(t("retry"))+'</button> <a href="#/plan">'+esc(t("backPlan"))+'</a></section>';
      a.el.querySelector("#fact-retry").onclick=function(){cargar(a);};
    }
  }
  function pintar(el) {
    cerrar();
    LP.ui.encabezado(t("title"),t("subtitle"),'<a class="btn" href="#/plan">'+esc(t("backPlan"))+'</a>');
    var s=sesion();
    if(nativo()||!s||!LP.permisos.puede("ver:plan")){el.innerHTML='<p role="status">'+esc(t(nativo()?"native":"denied"))+'</p>';return;}
    var a=activo={el:el,actor:identidad(s),empresa:s.empresaId,revision:0,plan:null,asistencia:false,planes:[]};
    var sb=LP.login.cliente();
    if(sb.auth&&sb.auth.onAuthStateChange){
      var listener=sb.auth.onAuthStateChange(function(ev,auth){if(ev==="SIGNED_OUT"||(auth&&auth.user&&auth.user.id!==s.usuarioId))cerrar();});
      a.auth=listener&&listener.data&&listener.data.subscription;
    }
    cargar(a);
  }
  if(typeof window!=="undefined"){
    window.addEventListener("hashchange",function(){if(activo&&location.hash.split("?")[0]!=="#/plan/billing")cerrar();});
    window.addEventListener("focus",function(){if(activo&&misma(activo))cargar(activo);});
  }
  return {pintar:pintar,catalogo:catalogo,totales:totales,cerrar:cerrar};
})();
