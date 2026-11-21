/* =====================================================================
   28-config.js — Configuración
   Ruta: #/config/<seccion>  (empresa, impresora, numeracion, impuestos,
   vendedores, zonas, camiones, precio, respaldo, demo, borrar, acerca)
   Cada tarjeta guarda por separado con su botón "Guardar".
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util, ui = LP.ui, D = LP.datos, IC = LP.ui.IC, voc = LP.voc;
  var SECCIONES = [["plan", "My plan"], ["cuenta", "Mi cuenta"], ["empresa", "Empresa y recibo"], ["personalizar", "Personalizar"], ["accesibilidad", "Accessibility"], ["impresora", "Impresora"], ["numeracion", "Numeración"], ["impuestos", "Impuestos"], ["inventario", "Inventario"],
    ["vendedores", "Vendedores"], ["zonas", "Zonas y días"], ["camiones", "Camiones"], ["bases", "Bases"], ["precio", "Precio y mínimo"],
    ["equipo", "Equipo"], ["traer-piloto", "Traer datos del piloto"], ["respaldo", "Respaldo"], ["demo", "Material de prueba"], ["borrar", "Borrar todo"], ["acerca", "Acerca de"]];
  /** Nombre de la sección en el menú de Configuración: vendedores y camiones usan el vocabulario de la empresa. */
  function nombreSeccion(s) {
    if (s[0] === "vendedores") return LP.voc("vendedor", { plural: true, mayus: true });
    if (s[0] === "camiones") return LP.voc("vehiculo", { plural: true, mayus: true });
    if (s[0] === "bases") return LP.bases.t("bases.titulo");
    if (s[0] === "accesibilidad" && LP.a11y) return LP.a11y.t("a11y.title");
    return s[1];
  }
  /** Secciones que esta persona puede ver ("Equipo" solo existe con inicio de sesión). */
  function seccionesVisibles() {
    return SECCIONES.filter(function (s) { return ((s[0] !== "equipo" && s[0] !== "traer-piloto") || (LP.login && LP.login.activo && LP.permisos.actual())) && LP.permisos.puede("config:" + s[0]); });
  }

  LP.pantallas.config = {
    render: function (el, args) {
      var SEC = seccionesVisibles();
      if (args[0] === "traer-piloto" && LP.login && LP.login.activo) return LP.traerPiloto.pantalla(el);
      if (args[0] === "importar-clientes") return LP.importar.clientes(el);
      if (args[0] === "importar-productos") return LP.importar.productos(el);
      ui.encabezado("Configuración", "Datos del negocio, impresora, respaldo y más");
      el.innerHTML = '<div class="chips mb">' + SEC.map(function (s) { return '<a class="chip" href="#/config/' + s[0] + '">' + esc(nombreSeccion(s)) + "</a>"; }).join("") + "</div>" +
        '<div style="max-width:960px">' + SEC.map(function (s) { return '<section class="tarjeta" id="sec-' + s[0] + '"></section>'; }).join("") + "</div>";
      SEC.forEach(function (s) { pintarSeccion(el, s[0]); });
      if (args[0]) {
        var objetivo = el.querySelector("#sec-" + args[0]);
        if (objetivo) setTimeout(function () { objetivo.scrollIntoView({ block: "start" }); window.scrollBy(0, -90); }, 30);
      }
    }
  };

  function cab(titulo, sub) { return '<div class="tarjeta-cab"><div><h3>' + esc(titulo) + "</h3>" + (sub ? '<p class="sub">' + esc(sub) + "</p>" : "") + "</div></div>"; }
  function inp(id, etq, val, extra) {
    extra = extra || {};
    return '<div class="campo"><label for="' + id + '">' + esc(etq) + "</label>" + (extra.area ?
      '<textarea id="' + id + '" rows="' + (extra.area || 3) + '">' + esc(val) + "</textarea>" :
      '<input id="' + id + '" value="' + esc(val) + '"' + (extra.modo ? ' inputmode="' + extra.modo + '"' : "") + (extra.tipo ? ' type="' + extra.tipo + '"' : "") + ">") +
      (extra.ayuda ? '<span class="ayuda">' + esc(extra.ayuda) + "</span>" : "") + "</div>";
  }
  function guardarCfg(cfg, msg) { D.guardarConfig(cfg); ui.toast(msg || "Configuración guardada"); }

  function pintarSeccion(raiz, id) {
    var el = raiz.querySelector("#sec-" + id), cfg = D.config();
    var f = SECCIONES_FN[id];
    if (f) f(el, cfg);
  }

  var SECCIONES_FN = {
    plan: function (el) { el.innerHTML = '<h3>My plan</h3><a class="btn" href="#/plan">View subscription and limits</a>'; },
    cuenta: function (el) { LP.cuenta.pintar(el); },
    /* ---------------- Personalizar: vocabulario, módulos, vistas, recibo y aspecto (js/28-personalizar.js) ---------------- */
    personalizar: function (el) { LP.personalizarUI.pintar(el); },

    /* ---------------- Accesibilidad: de cada persona y dispositivo, no de la empresa (js/18-accesibilidad.js) ---------------- */
    accesibilidad: function (el) { LP.a11y.pintar(el); },

    /* ---------------- Traer datos del piloto (solo con inicio de sesión; js/29-traer-piloto.js) ---------------- */
    "traer-piloto": function (el) { LP.traerPiloto.tarjeta(el); },

    /* ---------------- Equipo (solo con inicio de sesión) ---------------- */
    equipo: function (el) { LP.login.pintarEquipo(el); },

    /* ---------------- Empresa ---------------- */
    empresa: function (el, cfg) {
      var e = cfg.empresa, m = cfg.marca || {}, logo = m.logo || "";
      el.innerHTML = cab("Empresa y recibo", "Nombre, logo y colores de su negocio, y los textos que salen en cada recibo. No se imprime dirección física.") +
        '<div class="rejilla r3">' + inp("ce-nombre", "Nombre", e.nombre) + inp("ce-tel", "Teléfono", e.telefono, { modo: "tel" }) + inp("ce-email", "Correo", e.email, { tipo: "email" }) + "</div>" +
        '<h4 class="mt">Marca</h4><div class="rejilla r3 mt-s">' + inp("ce-corto", "Nombre corto (barra lateral)", m.nombreCorto || "") + inp("ce-eslogan", "Eslogan (opcional)", m.eslogan || "") + inp("ce-web", "Sitio web (opcional)", m.sitioWeb || "") + "</div>" +
        '<div class="rejilla r3 mt-s">' + inp("ce-ciudad", "Ciudad (para clientes nuevos)", m.ciudad || "") + inp("ce-estado", "Estado", m.estado || "") + "</div>" +
        '<div class="rejilla r2 mt"><div class="campo"><label for="ce-c1">Color principal (barra)</label><div class="fila" style="flex-wrap:nowrap"><input type="color" id="ce-c1p" value="' + esc(m.colorPrincipal || "#12263F") + '" style="width:56px;min-height:44px;padding:2px" aria-label="Elegir color principal"><input id="ce-c1" value="' + esc(m.colorPrincipal || "#12263F") + '" maxlength="7" autocomplete="off"></div></div>' +
        '<div class="campo"><label for="ce-c2">Color de acento (botones)</label><div class="fila" style="flex-wrap:nowrap"><input type="color" id="ce-c2p" value="' + esc(m.colorAcento || "#F0761E") + '" style="width:56px;min-height:44px;padding:2px" aria-label="Elegir color de acento"><input id="ce-c2" value="' + esc(m.colorAcento || "#F0761E") + '" maxlength="7" autocomplete="off"></div></div></div>' +
        '<div id="ce-avisos"></div>' +
        '<div class="rejilla r2 mt"><div class="campo"><span class="etiqueta">Logo (PNG o JPEG)</span><div class="fila"><div id="ce-logo-vista"></div><label class="btn" for="ce-logo" style="cursor:pointer">Elegir imagen…</label><input type="file" id="ce-logo" accept="image/png,image/jpeg" class="oculto" aria-label="Elegir logo"><button type="button" class="btn btn-secundario" data-a="quitar-logo">Quitar logo</button></div><span class="ayuda">Se reduce solo a menos de 200 KB.</span></div>' +
        '<div class="campo"><span class="etiqueta">Recibo</span><label class="casilla"><input type="checkbox" id="ce-logo-recibo"' + (m.logoEnRecibo ? " checked" : "") + "> Mostrar el logo arriba en el recibo</label></div></div>" +
        '<h4 class="mt">Textos del recibo</h4><div class="pila mt-s">' + inp("ce-aviso", "Aviso legal (arriba del recibo)", e.avisoLegal, { area: 3 }) +
        '<div class="rejilla r3">' + inp("ce-soda", "Línea del impuesto a bebidas", e.lineaSoda) + inp("ce-pie1", "Pie 1", e.pie1) + inp("ce-pie2", "Pie 2", e.pie2) + "</div></div>" +
        '<div class="grupo-botones mt" style="justify-content:flex-end"><button type="button" class="btn" data-a="asistente">Abrir asistente de primera vez</button><button type="button" class="btn btn-primario" data-g>Guardar</button></div>';
      var primero = el.querySelector("#ce-c1"), segundo = el.querySelector("#ce-c2");
      function vista() {
        var av = LP.marca.avisos(primero.value, segundo.value), caja = el.querySelector("#ce-avisos");
        caja.innerHTML = av.map(function (a) {
          return '<div class="aviso-caja aviso mt-s">' + IC.alerta + '<span style="flex:1">' + esc(a.mensaje) + "</span>" +
            (a.sugerido ? '<button type="button" class="btn btn-chico" data-sug="' + a.campo + '" data-c="' + a.sugerido + '">Usar ' + a.sugerido + "</button>" : "") + "</div>";
        }).join("");
        if (LP.marca.hexValido(primero.value) && LP.marca.hexValido(segundo.value)) LP.marca.vistaPrevia({ colorPrincipal: primero.value, colorAcento: segundo.value, nombreCorto: el.querySelector("#ce-corto").value.trim() || undefined, eslogan: el.querySelector("#ce-eslogan").value.trim(), logo: logo });
      }
      function logoVista() {
        el.querySelector("#ce-logo-vista").innerHTML = logo ? '<img src="' + esc(logo) + '" alt="Logo" style="max-height:48px;max-width:160px;background:#eee;border-radius:6px">' : '<span class="sub">Sin logo</span>';
      }
      logoVista();
      [["#ce-c1", "#ce-c1p"], ["#ce-c2", "#ce-c2p"]].forEach(function (par) {
        var t = el.querySelector(par[0]), p = el.querySelector(par[1]);
        t.addEventListener("input", function () { if (LP.marca.hexValido(t.value)) p.value = t.value.toLowerCase(); vista(); });
        p.addEventListener("input", function () { t.value = p.value.toUpperCase(); vista(); });
      });
      ["#ce-corto", "#ce-eslogan"].forEach(function (id) { el.querySelector(id).addEventListener("input", vista); });
      function alIr() { window.removeEventListener("hashchange", alIr); LP.marca.vistaPrevia(null); }
      window.addEventListener("hashchange", alIr);
      el.querySelector("#ce-logo").addEventListener("change", function (ev) {
        var f = ev.target.files && ev.target.files[0]; if (!f) return;
        LP.marca.reducirLogo(f).then(function (d) { logo = d; logoVista(); vista(); ui.toast("Logo listo. Toque Guardar."); }, function (er) { ui.avisar(er.message, "Logo"); });
        ev.target.value = "";
      });
      ui.al(el, "click", "[data-sug]", function (b) {
        (b.getAttribute("data-sug") === "principal" ? primero : segundo).value = b.getAttribute("data-c");
        (b.getAttribute("data-sug") === "principal" ? el.querySelector("#ce-c1p") : el.querySelector("#ce-c2p")).value = b.getAttribute("data-c").toLowerCase();
        vista();
      });
      ui.al(el, "click", "[data-a]", function (b) {
        var a = b.getAttribute("data-a");
        if (a === "quitar-logo") { logo = ""; logoVista(); vista(); }
        else if (a === "asistente" && LP.asistente) LP.asistente.abrir(1);
      });
      el.querySelector("[data-g]").onclick = function () {
        if (!LP.marca.hexValido(primero.value) || !LP.marca.hexValido(segundo.value)) { ui.toast("Escriba los colores como #RRGGBB.", { tipo: "aviso" }); return; }
        var c = D.config();
        c.empresa.nombre = el.querySelector("#ce-nombre").value.trim() || c.empresa.nombre;
        c.empresa.telefono = el.querySelector("#ce-tel").value.trim();
        c.empresa.email = el.querySelector("#ce-email").value.trim();
        c.empresa.avisoLegal = el.querySelector("#ce-aviso").value.trim();
        c.empresa.lineaSoda = el.querySelector("#ce-soda").value.trim();
        c.empresa.pie1 = el.querySelector("#ce-pie1").value.trim();
        c.empresa.pie2 = el.querySelector("#ce-pie2").value.trim();
        c.marca = Object.assign(c.marca || {}, {
          nombre: c.empresa.nombre, nombreCorto: el.querySelector("#ce-corto").value.trim() || c.empresa.nombre, eslogan: el.querySelector("#ce-eslogan").value.trim(),
          sitioWeb: el.querySelector("#ce-web").value.trim(), ciudad: el.querySelector("#ce-ciudad").value.trim(), estado: el.querySelector("#ce-estado").value.trim(),
          telefono: c.empresa.telefono, email: c.empresa.email, colorPrincipal: primero.value.toUpperCase(), colorAcento: segundo.value.toUpperCase(),
          logo: logo, logoEnRecibo: !!logo && el.querySelector("#ce-logo-recibo").checked
        });
        guardarCfg(c);
        LP.marca.vistaPrevia(null);
        if (LP.login && LP.login.activo) LP.login.subirMarca();
      };
    },

    /* ---------------- Impresora ---------------- */
    impresora: function (el, cfg) {
      var im = cfg.impresion;
      el.innerHTML = cab("Impresora", "Star Micronics (SM-T300i 3″, SM-T400i 4″, mC-Print3, TSP…) con la app gratis Star PassPRNT, o cualquier impresora desde el navegador.") +
        '<div class="rejilla r2"><div class="campo"><span class="etiqueta">Cómo imprimir</span>' +
        '<label class="casilla"><input type="radio" name="ci-metodo" value="passprnt"' + (im.metodo !== "navegador" ? " checked" : "") + "> Star PassPRNT (recomendado en el iPad)</label>" +
        '<label class="casilla"><input type="radio" name="ci-metodo" value="navegador"' + (im.metodo === "navegador" ? " checked" : "") + "> Desde el navegador (AirPrint / computadora)</label></div>" +
        '<div class="campo"><span class="etiqueta">Papel</span><div class="segmentado" id="ci-papel"><button type="button" data-p="3" class="' + (im.papel !== "4" ? "activo" : "") + '">3 pulgadas (80 mm)</button><button type="button" data-p="4" class="' + (im.papel === "4" ? "activo" : "") + '">4 pulgadas (112 mm)</button></div></div></div>' +
        '<div class="rejilla r3 mt"><div class="campo"><label for="ci-copias">Copias</label><select id="ci-copias">' + ui.opciones([1, 2, 3, 4, 5], im.copias) + "</select></div>" +
        '<div class="campo"><label for="ci-corte">Corte del papel</label><select id="ci-corte">' + ui.opciones([{ v: "partial", t: "Parcial" }, { v: "full", t: "Completo" }, { v: "tearbar", t: "Barra para arrancar" }, { v: "nocut", t: "Sin corte" }], im.corte) + "</select></div>" +
        '<div class="campo"><span class="etiqueta">Firma</span><label class="casilla"><input type="checkbox" id="ci-firma"' + (im.mostrarFirma !== false ? " checked" : "") + "> Línea de firma en el recibo</label></div></div>" +
        '<details class="mt"><summary class="negrita" style="min-height:44px;display:flex;align-items:center;cursor:pointer">Opciones avanzadas (columnas y puntos)</summary><div class="rejilla r4 mt-s">' +
        inp("ci-c3", "Columnas 3″", im.columnas["3"], { modo: "numeric" }) + inp("ci-c4", "Columnas 4″", im.columnas["4"], { modo: "numeric" }) +
        inp("ci-p3", "Puntos 3″", im.puntos["3"], { modo: "numeric", ayuda: "120–832" }) + inp("ci-p4", "Puntos 4″", im.puntos["4"], { modo: "numeric", ayuda: "120–832" }) + "</div></details>" +
        '<div class="grupo-botones mt" style="justify-content:flex-end"><button type="button" class="btn" data-a="guia">Guía Star PassPRNT</button><button type="button" class="btn" data-a="prueba">' + IC.imprimir + 'Imprimir prueba</button><button type="button" class="btn btn-primario" data-a="guardar">Guardar</button></div>';
      var papel = im.papel || "3";
      ui.al(el, "click", "[data-p]", function (b) { papel = b.getAttribute("data-p"); el.querySelectorAll("[data-p]").forEach(function (x) { x.classList.toggle("activo", x === b); }); });
      function leer() {
        var c = D.config(), i = c.impresion;
        i.metodo = el.querySelector('input[name="ci-metodo"]:checked').value;
        i.papel = papel; i.copias = +el.querySelector("#ci-copias").value; i.corte = el.querySelector("#ci-corte").value;
        i.mostrarFirma = el.querySelector("#ci-firma").checked;
        var c3 = U.aEntero(el.querySelector("#ci-c3").value), c4 = U.aEntero(el.querySelector("#ci-c4").value);
        var p3 = U.aEntero(el.querySelector("#ci-p3").value), p4 = U.aEntero(el.querySelector("#ci-p4").value);
        if (!c3 || c3 < 20 || c3 > 80 || !c4 || c4 < 20 || c4 > 100) { ui.toast("Columnas fuera de rango (20–100).", { tipo: "aviso" }); return null; }
        if (!p3 || p3 < 120 || p3 > 832 || !p4 || p4 < 120 || p4 > 832) { ui.toast("Puntos fuera de rango (120–832).", { tipo: "aviso" }); return null; }
        i.columnas = { "3": c3, "4": c4 }; i.puntos = { "3": p3, "4": p4 };
        return c;
      }
      ui.al(el, "click", "[data-a]", function (b) {
        var a = b.getAttribute("data-a");
        if (a === "guardar") { var c = leer(); if (c) guardarCfg(c, "Impresora guardada"); }
        else if (a === "prueba") { var c2 = leer(); if (c2) { D.guardarConfig(c2); LP.impresion.vistaPrevia({ tipo: "prueba" }, { titulo: "Página de prueba" }); } }
        else if (a === "guia") guiaPassPRNT();
      });
    },

    /* ---------------- Numeración ---------------- */
    numeracion: function (el, cfg) {
      var n = cfg.numeracion, ut = D.ultimoTicket(), ur = D.ultimoRecibo();
      el.innerHTML = cab("Numeración", "El número se asigna al GUARDAR la venta. Nunca se repite ni se salta.") +
        '<div class="rejilla r2">' + inp("cn-ticket", "Próximo ticket", Math.max(n.proximoTicket, ut + 1), { modo: "numeric", ayuda: ut ? "Último usado: #" + ut : "Todavía no se ha usado ninguno." }) +
        inp("cn-recibo", "Próximo recibo de pago (REC-…)", Math.max(n.proximoRecibo, ur + 1), { modo: "numeric", ayuda: ur ? "Último usado: REC-" + U.ceros(ur, 5) : "Todavía no se ha usado ninguno." }) + "</div>" +
        '<p class="sub mt-s">Invoice = INV-año-ticket · Clientes: próximo CL-' + n.proximoCliente + " · Cotizaciones: próxima COT-" + U.ceros(n.proximaCotizacion, 4) + "</p>" +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>Guardar</button></div>';
      el.querySelector("[data-g]").onclick = function () {
        ui.limpiarErrores(el);
        var t = U.aEntero(el.querySelector("#cn-ticket").value), r = U.aEntero(el.querySelector("#cn-recibo").value);
        if (!t || t < 1 || t > 9999999) { ui.toast("Escriba un número de ticket válido.", { tipo: "aviso" }); return; }
        if (t <= ut) { ui.avisar("El próximo ticket no puede ser " + t + ": el último usado es #" + ut + ". Use " + (ut + 1) + " o más.", "Numeración"); return; }
        if (!r || r < 1 || r > 99999) { ui.toast("Escriba un número de recibo válido (1–99999).", { tipo: "aviso" }); return; }
        if (r <= ur) { ui.avisar("El próximo recibo no puede ser " + r + ": el último usado es " + ur + ".", "Numeración"); return; }
        var c = D.config(); c.numeracion.proximoTicket = t; c.numeracion.proximoRecibo = r; guardarCfg(c, "Numeración guardada");
      };
    },

    /* ---------------- Impuestos ---------------- */
    impuestos: function (el, cfg) {
      var t = cfg.impuestos;
      el.innerHTML = cab("Impuestos", "Ambos vienen apagados: encienda solo el que su negocio cobre en el ticket.") +
        '<div class="rejilla r2"><div class="pila"><label class="casilla"><input type="checkbox" id="cx-iva"' + (t.ivaActivo ? " checked" : "") + "> Cobrar IVA</label>" + inp("cx-ivap", "Porcentaje de IVA", t.ivaPct, { modo: "decimal" }) + "</div>" +
        '<div class="pila"><label class="casilla"><input type="checkbox" id="cx-soda"' + (t.sodaActivo ? " checked" : "") + "> Cobrar impuesto a bebidas por onza</label>" + inp("cx-sodan", "Nombre del impuesto (sale en el ticket y el recibo)", t.sodaNombre || "", { ayuda: "Si lo deja vacío se usa “Soda Tax (1.5¢/oz)”." }) + inp("cx-sodac", "Centavos por onza", t.sodaCentavosOz, { modo: "decimal", ayuda: "Por línea: onzas × unidades por caja × cajas × centavos. Solo productos marcados “Aplica Soda Tax”." }) + "</div></div>" +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>Guardar</button></div>';
      el.querySelector("[data-g]").onclick = function () {
        var p = parseFloat(el.querySelector("#cx-ivap").value), s = parseFloat(el.querySelector("#cx-sodac").value);
        if (!isFinite(p) || p < 0 || p > 30) { ui.toast("Porcentaje de IVA no válido.", { tipo: "aviso" }); return; }
        if (!isFinite(s) || s < 0 || s > 10) { ui.toast("Centavos por onza no válido.", { tipo: "aviso" }); return; }
        var c = D.config();
        c.impuestos = { ivaPct: p, ivaActivo: el.querySelector("#cx-iva").checked, sodaCentavosOz: s, sodaActivo: el.querySelector("#cx-soda").checked, sodaNombre: el.querySelector("#cx-sodan").value.trim() };
        guardarCfg(c, "Impuestos guardados");
      };
    },

    /* ---------------- Inventario ---------------- */
    inventario: function (el, cfg) {
      var on = cfg.controlarInventario !== false;
      el.innerHTML = cab("Inventario", "Encendido: cada venta descuenta cajas y la app avisa de faltantes. Apagado: solo se factura (no se descuenta ni se avisa).") +
        '<label class="casilla"><input type="checkbox" id="cinv-on"' + (on ? " checked" : "") + "> Controlar inventario</label>" +
        '<p class="sub mt-s">Las presentaciones a las que nunca se les cargó mercancía salen como “Sin inventario cargado” (no como agotadas).</p>' +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>Guardar</button></div>';
      el.querySelector("[data-g]").onclick = function () {
        var c = D.config(); c.controlarInventario = el.querySelector("#cinv-on").checked;
        guardarCfg(c, c.controlarInventario ? "Control de inventario encendido" : "Control de inventario apagado");
      };
    },

    /* ---------------- Vendedores ---------------- */
    vendedores: function (el, cfg) {
      el.innerHTML = cab("Vendedores", "Toque la × para quitar. El vendedor actual sale en cada ticket.") +
        '<div class="lista-filas">' + cfg.vendedores.map(function (v, i) {
          return '<div class="fila-lista"><span class="crece negrita">' + esc(v) + (v === cfg.vendedorActual ? " " + ui.insignia("Actual", "naranja") : "") + "</span>" +
            (v !== cfg.vendedorActual ? '<button type="button" class="btn btn-chico" data-actual="' + i + '">Hacer actual</button>' : "") +
            '<button type="button" class="btn-icono peligro" data-quitar="' + i + '" aria-label="Quitar ' + esc(v) + '">' + IC.cerrar + "</button></div>";
        }).join("") + "</div>" +
        '<div class="fila mt" style="flex-wrap:nowrap"><input class="entrada" id="cv-nuevo" placeholder="Nombre del vendedor nuevo"><button type="button" class="btn btn-primario" data-agregar>Agregar</button></div>';
      var raiz = el.closest(".contenido") || document;
      el.querySelector("[data-agregar]").onclick = function () {
        var n = el.querySelector("#cv-nuevo").value.trim(), c = D.config();
        if (!n) return;
        if (c.vendedores.indexOf(n) >= 0) { ui.toast("Ya existe.", { tipo: "aviso" }); return; }
        c.vendedores.push(n); guardarCfg(c, "Vendedor agregado"); pintarSeccion(raiz, "vendedores");
      };
      ui.al(el, "click", "[data-actual]", function (b) { var c = D.config(); c.vendedorActual = c.vendedores[+b.getAttribute("data-actual")]; guardarCfg(c, "Vendedor actual: " + c.vendedorActual); ui.refrescar(); });
      ui.al(el, "click", "[data-quitar]", function (b) {
        var c = D.config(), i = +b.getAttribute("data-quitar"), n = c.vendedores[i];
        if (c.vendedores.length === 1) { ui.toast("Debe quedar al menos un vendedor.", { tipo: "aviso" }); return; }
        ui.confirmar("Se quitará a " + n + " de la lista (sus ventas pasadas no cambian).", { titulo: "Quitar vendedor", textoSi: "Quitar", peligro: true }).then(function (si) {
          if (!si) return;
          c.vendedores.splice(i, 1);
          if (c.vendedorActual === n) c.vendedorActual = c.vendedores[0];
          guardarCfg(c, "Vendedor quitado"); ui.refrescar();
        });
      });
    },

    /* ---------------- Zonas y días ---------------- */
    zonas: function (el, cfg) {
      var general = U.normalizarDiasReparto(cfg.diasReparto), TODOS = [1, 2, 3, 4, 5, 6, 7];
      function oculta(d) { return general.indexOf(d) < 0 ? ' hidden style="display:none"' : ""; }
      el.innerHTML = cab("Zonas y días de reparto", "Elija los días en que su empresa reparte y, abajo, qué días sale cada zona.") +
        '<div class="tarjeta mb"><div class="tarjeta-cab"><h3>Días de reparto de la empresa</h3></div><div class="fila" id="cz-general" style="flex-wrap:wrap;gap:14px">' +
        TODOS.map(function (d) {
          return '<label class="casilla-celda" style="gap:8px;min-height:44px"><input type="checkbox" data-g-dia="' + d + '"' + (general.indexOf(d) >= 0 ? " checked" : "") + '> ' + U.nombreDia(d) + "</label>";
        }).join("") + '</div><p class="ayuda mt-s">Por defecto de lunes a sábado. El domingo es opcional.</p></div>' +
        '<div class="tabla-env"><table class="tabla"><thead><tr><th>Zona</th>' + TODOS.map(function (d) { return '<th class="centro" data-col="' + d + '"' + oculta(d) + ">" + U.nombreDiaCorto(d) + "</th>"; }).join("") + "<th></th></tr></thead><tbody>" +
        cfg.zonas.map(function (z, i) {
          var dias = cfg.diasPorZona[z] || [];
          return '<tr><td class="negrita">' + esc(z) + "</td>" + TODOS.map(function (d) {
            return '<td class="centro" data-col="' + d + '"' + oculta(d) + '><label class="casilla-celda"><input type="checkbox" data-z="' + i + '" data-d="' + d + '"' + (dias.indexOf(d) >= 0 ? " checked" : "") + ' aria-label="' + esc(z) + " " + U.nombreDia(d) + '"></label></td>';
          }).join("") + '<td><button type="button" class="btn-icono peligro" data-quitar="' + i + '" aria-label="Quitar zona ' + esc(z) + '">' + IC.cerrar + "</button></td></tr>";
        }).join("") + "</tbody></table></div>" +
        '<div class="fila mt" style="flex-wrap:nowrap"><input class="entrada" id="cz-nueva" placeholder="Zona nueva"><button type="button" class="btn" data-agregar>Agregar zona</button></div>' +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>Guardar días</button></div>';
      var raiz = el.closest(".contenido") || document;
      // Al marcar o quitar un día general, aparece o se esconde su columna en la tabla de zonas.
      ui.al(el, "change", "[data-g-dia]", function (x) {
        var d = x.getAttribute("data-g-dia"), ver = x.checked;
        el.querySelectorAll('[data-col="' + d + '"]').forEach(function (n) { if (ver) { n.removeAttribute("hidden"); n.style.display = ""; } else { n.setAttribute("hidden", ""); n.style.display = "none"; } });
      });
      el.querySelector("[data-g]").onclick = function () {
        var c = D.config(), nuevo = {}, dg = [];
        el.querySelectorAll("[data-g-dia]").forEach(function (x) { if (x.checked) dg.push(+x.getAttribute("data-g-dia")); });
        if (!dg.length) { ui.avisar("Marque al menos un día de reparto para la empresa."); return; }
        c.diasReparto = dg;
        c.zonas.forEach(function (z, i) {
          nuevo[z] = [];
          el.querySelectorAll('[data-z="' + i + '"]').forEach(function (x) { var d = +x.getAttribute("data-d"); if (x.checked && dg.indexOf(d) >= 0) nuevo[z].push(d); });
        });
        c.diasPorZona = nuevo; guardarCfg(c, "Días de reparto guardados");
      };
      el.querySelector("[data-agregar]").onclick = function () {
        var n = el.querySelector("#cv-nuevo").value.trim(), c = D.config();
        if (!n) return;
        if (c.vendedores.indexOf(n) >= 0) { ui.toast("Ya existe.", { tipo: "aviso" }); return; }
        c.vendedores.push(n); guardarCfg(c, "Vendedor agregado"); pintarSeccion(raiz, "vendedores");
      };
      ui.al(el, "click", "[data-actual]", function (b) { var c = D.config(); c.vendedorActual = c.vendedores[+b.getAttribute("data-actual")]; guardarCfg(c, "Vendedor actual: " + c.vendedorActual); ui.refrescar(); });
      ui.al(el, "click", "[data-quitar]", function (b) {
        var c = D.config(), i = +b.getAttribute("data-quitar"), n = c.vendedores[i];
        if (c.vendedores.length === 1) { ui.toast("Debe quedar al menos un vendedor.", { tipo: "aviso" }); return; }
        ui.confirmar("Se quitará a " + n + " de la lista (sus ventas pasadas no cambian).", { titulo: "Quitar vendedor", textoSi: "Quitar", peligro: true }).then(function (si) {
          if (!si) return;
          c.vendedores.splice(i, 1);
          if (c.vendedorActual === n) c.vendedorActual = c.vendedores[0];
          guardarCfg(c, "Vendedor quitado"); ui.refrescar();
        });
      });
    },

    /* ---------------- Zonas y días ---------------- */
    zonas: function (el, cfg) {
      el.innerHTML = cab("Zonas y días de reparto", "Marque qué días sale cada zona. No se reparte sábado ni domingo.") +
        '<div class="tabla-env"><table class="tabla"><thead><tr><th>Zona</th>' + [1, 2, 3, 4, 5].map(function (d) { return '<th class="centro">' + U.nombreDiaCorto(d) + "</th>"; }).join("") + "<th></th></tr></thead><tbody>" +
        cfg.zonas.map(function (z, i) {
          var dias = cfg.diasPorZona[z] || [];
          return '<tr><td class="negrita">' + esc(z) + "</td>" + [1, 2, 3, 4, 5].map(function (d) {
            return '<td class="centro"><label class="casilla-celda"><input type="checkbox" data-z="' + i + '" data-d="' + d + '"' + (dias.indexOf(d) >= 0 ? " checked" : "") + ' aria-label="' + esc(z) + " " + U.nombreDia(d) + '"></label></td>';
          }).join("") + '<td><button type="button" class="btn-icono peligro" data-quitar="' + i + '" aria-label="Quitar zona ' + esc(z) + '">' + IC.cerrar + "</button></td></tr>";
        }).join("") + "</tbody></table></div>" +
        '<div class="fila mt" style="flex-wrap:nowrap"><input class="entrada" id="cz-nueva" placeholder="Zona nueva"><button type="button" class="btn" data-agregar>Agregar zona</button></div>' +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>Guardar días</button></div>';
      var raiz = el.closest(".contenido") || document;
      el.querySelector("[data-g]").onclick = function () {
        var c = D.config(), nuevo = {};
        c.zonas.forEach(function (z, i) {
          nuevo[z] = [];
          el.querySelectorAll('[data-z="' + i + '"]').forEach(function (x) { if (x.checked) nuevo[z].push(+x.getAttribute("data-d")); });
        });
        c.diasPorZona = nuevo; guardarCfg(c, "Días de reparto guardados");
      };
      el.querySelector("[data-agregar]").onclick = function () {
        var n = el.querySelector("#cz-nueva").value.trim(), c = D.config();
        if (!n || c.zonas.indexOf(n) >= 0) return;
        c.zonas.push(n); c.diasPorZona[n] = U.normalizarDiasReparto(c.diasReparto); guardarCfg(c, "Zona agregada"); pintarSeccion(raiz, "zonas");
      };
      ui.al(el, "click", "[data-quitar]", function (b) {
        var c = D.config(), z = c.zonas[+b.getAttribute("data-quitar")];
        var usan = D.clientes().filter(function (x) { return x.zona === z; }).length;
        ui.confirmar("Se quitará la zona " + z + "." + (usan ? " " + U.plural(usan, "cliente la tiene:", "clientes la tienen:") + " quedarán con esa zona escrita hasta que los edite." : ""), { titulo: "Quitar zona", textoSi: "Quitar", peligro: true })
          .then(function (si) { if (si) { c.zonas = c.zonas.filter(function (x) { return x !== z; }); delete c.diasPorZona[z]; guardarCfg(c, "Zona quitada"); pintarSeccion(raiz, "zonas"); } });
      });
    },

    /* ---------------- Camiones ---------------- */
    camiones: function (el, cfg) {
      var rt = !!(LP.syncEntidad && LP.syncEntidad.activo());      // modo Routero: el camión tiene chofer y se guarda en el servidor
      var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      function opcionesChofer(lista, actual) {
        var hay = lista.some(function (x) { return x.usuario_id === actual; });
        return '<option value="">Sin chofer</option>' + lista.map(function (x) {
          return '<option value="' + esc(x.usuario_id) + '"' + (x.usuario_id === actual ? " selected" : "") + ">" + esc(x.correo || x.usuario_id) + "</option>";
        }).join("") + (actual && !hay ? '<option value="' + esc(actual) + '" selected>(chofer que ya no está activo)</option>' : "");
      }
      var opcionAsignacion = rt && LP.permisos.puede("config:camiones") ?
        '<div class="campo mb"><label for="cc-asig">¿Cómo se asigna el chofer?</label><select id="cc-asig">' +
        [["ruta_diaria", "Por ruta diaria: el chofer es el del camión de ese día (lo normal)"], ["fijo_por_cliente", "Fijo por cliente: cada cliente tiene su chofer preferido y sus ventas se sugieren en su camión"]].map(function (o) {
          return '<option value="' + o[0] + '"' + ((cfg.asignacionChofer || "ruta_diaria") === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>";
        }).join("") + "</select></div>" : "";
      el.innerHTML = cab("Camiones", rt ? "Nombre, capacidad en cajas y el chofer que lo maneja. El chofer ve en su teléfono las rutas y entregas de su camión." : "Nombre y capacidad en cajas.") +
        opcionAsignacion + '<div class="pila" id="cc-lista">' + (cfg.camiones || []).map(function (c, i) {
          var chofer = "";
          if (rt) chofer = UUID.test(c.id) ?
            '<select class="entrada" data-ch="' + i + '" aria-label="Chofer de ' + esc(c.nombre) + '" style="min-width:180px">' + opcionesChofer([], c.choferId || "") + "</select>" :
            '<button type="button" class="btn btn-chico" data-activar="' + i + '" title="Este camión es de antes de Routero: actívelo para asignarle un chofer y compartirlo con su equipo">Activar en Routero</button>';
          return '<div class="fila" style="flex-wrap:wrap"><input class="entrada" data-n="' + i + '" value="' + esc(c.nombre) + '" aria-label="Nombre del camión"><input class="entrada" data-c="' + i + '" value="' + c.capacidad + '" inputmode="numeric" style="width:120px" aria-label="Capacidad"><span class="sub">cajas</span>' + chofer + LP.bases.selectoresCamion(cfg, c, i) +
            '<button type="button" class="btn-icono peligro" data-quitar="' + i + '" aria-label="Quitar camión">' + IC.cerrar + "</button></div>";
        }).join("") + "</div>" +
        '<div class="grupo-botones mt" style="justify-content:flex-end"><button type="button" class="btn" data-agregar>' + IC.mas + 'Agregar camión</button><button type="button" class="btn btn-primario" data-g>Guardar camiones</button></div>';
      var raiz = el.closest(".contenido") || document;
      // la lista de choferes viene de Routero (dueño y despacho); sin conexión se usa la última que se conoció
      if (rt) LP.syncEntidad.choferes().then(function (lista) {
        (cfg.camiones || []).forEach(function (c, i) {
          var sel = el.querySelector('[data-ch="' + i + '"]');
          if (sel) sel.innerHTML = opcionesChofer(lista, sel.value || c.choferId || "");
        });
        if (!lista.length) { var cl = el.querySelector("#cc-lista"); if (cl && cfg.camiones && cfg.camiones.length) cl.insertAdjacentHTML("afterend", '<p class="sub mt">No hay choferes en su equipo todavía. Invítelos en Configuración → Equipo con el rol Chofer.</p>'); }
      });
      function leer() {
        var c = D.config();
        var ok = true;
        c.camiones.forEach(function (cam, i) {
          var n = el.querySelector('[data-n="' + i + '"]').value.trim(), cap = U.aEntero(el.querySelector('[data-c="' + i + '"]').value);
          if (!n || !cap || cap < 1) ok = false; else { cam.nombre = n; cam.capacidad = cap; }
          var sel = el.querySelector('[data-ch="' + i + '"]');
          if (sel) cam.choferId = sel.value;
          var bs = el.querySelector('[data-bsal="' + i + '"]'), bp = el.querySelector('[data-bpar="' + i + '"]');
          if (bs) cam.baseSalidaId = bs.value;
          if (bp) cam.baseEstacionamientoId = bp.value;
        });
        if (!ok) { ui.toast("Cada camión necesita nombre y capacidad.", { tipo: "aviso" }); return null; }
        var asig = el.querySelector("#cc-asig"); if (asig) c.asignacionChofer = asig.value;
        return c;
      }
      el.querySelector("[data-g]").onclick = function () { var c = leer(); if (c) guardarCfg(c, "Camiones guardados"); };
      el.querySelector("[data-agregar]").onclick = function () {
        var c = leer() || D.config();
        c.camiones.push({ id: D.nuevoId("CAM-"), nombre: "Camión " + (c.camiones.length + 1), capacidad: 450 });
        guardarCfg(c, "Camión agregado"); pintarSeccion(raiz, "camiones");
      };
      ui.al(el, "click", "[data-activar]", function (b) {
        var c = leer(); if (!c) return;
        var cam = c.camiones[+b.getAttribute("data-activar")];
        D.renombrarCamion(cam.id, D.nuevoId("CAM-"));
        ui.toast("Camión activado en Routero"); pintarSeccion(raiz, "camiones");
      });
      ui.al(el, "click", "[data-quitar]", function (b) {
        var c = D.config(), cam = c.camiones[+b.getAttribute("data-quitar")];
        var pend = D.ventas().filter(function (v) { return v.entrega && v.entrega.camionId === cam.id && v.estado !== "anulada" && v.entrega.estado !== "entregado"; }).length;
        ui.confirmar("Se quitará " + cam.nombre + "." + (pend ? " Tiene " + U.plural(pend, "entrega pendiente: pasará", "entregas pendientes: pasarán") + " a “Sin asignar”." : ""), { titulo: "Quitar camión", textoSi: "Quitar", peligro: true })
          .then(function (si) {
            if (!si) return;
            D.ventas().forEach(function (v) { if (v.entrega && v.entrega.camionId === cam.id && v.entrega.estado !== "entregado") D.actualizarEntrega(v.id, { camionId: "" }); });
            c.camiones = c.camiones.filter(function (x) { return x.id !== cam.id; });
            guardarCfg(c, "Camión quitado"); pintarSeccion(raiz, "camiones");
          });
      });
    },

    /* ---------------- Bases: de dónde salen y dónde se estacionan los camiones (js/27-bases.js) ---------------- */
    bases: function (el) { LP.bases.pintar(el, function () { var r = el.closest(".contenido") || document, c = r.querySelector("#sec-camiones"); if (c) pintarSeccion(r, "camiones"); }); },

    /* ---------------- Precio y pedido mínimo ---------------- */
    precio: function (el, cfg) {
      el.innerHTML = cab("Precio sugerido y pedido mínimo", "Precio sugerido = costo del proveedor + margen por " + voc("unidad") + ".") +
        '<div class="rejilla r2">' + inp("cp-margen", "Margen por " + voc("unidad") + " ($)", U.centavosATexto(cfg.margenPorCaja), { modo: "decimal" }) +
        (LP.pers.modulo("pedidoMinimo") ? inp("cp-min", voc("pedido", { mayus: true }) + " mínimo (" + voc("unidad", { plural: true }) + ")", cfg.pedidoMinimoCajas, { modo: "numeric", ayuda: "Solo avisa; no impide guardar." }) : "") + "</div>" +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>Guardar</button></div>';
      el.querySelector("[data-g]").onclick = function () {
        var m = U.aCentavos(el.querySelector("#cp-margen").value), campoMin = el.querySelector("#cp-min"), n = campoMin ? U.aEntero(campoMin.value) : cfg.pedidoMinimoCajas;
        if (m === null || m < 0) { ui.toast("Margen no válido.", { tipo: "aviso" }); return; }
        if (n === null || n < 0) { ui.toast("Pedido mínimo no válido.", { tipo: "aviso" }); return; }
        var c = D.config(); c.margenPorCaja = m; c.pedidoMinimoCajas = n; guardarCfg(c);
      };
    },

    /* ---------------- Respaldo ---------------- */
    respaldo: function (el) {
      var ult = D.meta("ultimoRespaldo");
      el.innerHTML = cab("Respaldo", "Los datos viven en este iPad. Descargue un respaldo cada semana y guárdelo en Archivos / iCloud / correo.") +
        '<div class="aviso-caja ' + (ult && U.diasDesde(ult) < 7 ? "ok" : "aviso") + ' mb">' + (ult ? "Último respaldo: " + esc(U.fechaHora(ult)) + " (hace " + U.diasDesde(ult) + " días)" : "Todavía no se ha hecho ningún respaldo.") + "</div>" +
        '<div class="grupo-botones"><button type="button" class="btn btn-primario" data-a="exportar">' + IC.descargar + 'Descargar respaldo completo (.json)</button>' +
        '<label class="btn" style="position:relative">' + IC.subir + 'Restaurar respaldo…<input type="file" id="cr-archivo" accept=".json,application/json" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label></div>' +
        (LP.pers.modulo("reportes") ? '<p class="seccion-titulo mt">Exportar a CSV (Excel / Google Sheets)</p><div class="grupo-botones">' +
        ["clientes", "productos", "ventas", "pagos"].map(function (k) { return '<button type="button" class="btn" data-csv="' + k + '">' + IC.descargar + esc(k.charAt(0).toUpperCase() + k.slice(1)) + "</button>"; }).join("") + "</div>" : "") +
        (LP.pers.modulo("importar") ? '<p class="seccion-titulo mt">Importar desde CSV</p><div class="grupo-botones"><a class="btn" href="#/config/importar-clientes">' + IC.subir + 'Importar ' + esc(voc("cliente", { plural: true })) + '</a><a class="btn" href="#/config/importar-productos">' + IC.subir + "Importar " + esc(voc("producto", { plural: true })) + "</a></div>" : "");
      ui.al(el, "click", "[data-a]", function () {
        var nombre = U.slug(LP.marca.nombreCorto(D.config())) + "-respaldo-" + U.hoy() + ".json";
        if (U.descargar(nombre, JSON.stringify(D.exportarTodo(), null, 1), "application/json")) {
          D.marcarRespaldo(); ui.toast("Respaldo descargado: " + nombre);
          var aviso = el.querySelector(".aviso-caja");
          if (aviso) { aviso.className = "aviso-caja ok mb"; aviso.textContent = "Último respaldo: " + U.fechaHora(new Date().toISOString()) + " (hoy)"; }
        } else ui.avisar("No se pudo descargar el archivo en este navegador.", "Respaldo");
      });
      ui.al(el, "click", "[data-csv]", function (b) { exportarCSV(b.getAttribute("data-csv")); });
      el.querySelector("#cr-archivo").addEventListener("change", function (ev) {
        var f = ev.target.files && ev.target.files[0]; if (!f) return;
        U.leerArchivo(f).then(function (txt) {
          var o;
          try { o = JSON.parse(txt); } catch (e) { ui.avisar("El archivo no es un respaldo válido (JSON).", "Restaurar"); return; }
          var err = D.validarRespaldo(o);
          if (err) { ui.avisar(err, "Restaurar"); return; }
          var d = o.datos;
          ui.modal({
            titulo: "Restaurar respaldo",
            html: '<p>Respaldo del <b>' + esc(U.fechaHora(o.exportado)) + "</b>: " + d.clientes.length + " clientes, " + d.productos.length + " productos, " + d.ventas.length + " ventas, " + (d.pagos || []).length + " pagos.</p>" +
              '<div class="lista-opciones mt"><label class="opcion-grande"><input type="radio" name="modo-imp" value="combinar" checked style="width:22px;height:22px"> <span>Combinar: agregar lo que no tengo (no borra nada)</span></label>' +
              '<label class="opcion-grande"><input type="radio" name="modo-imp" value="reemplazar" style="width:22px;height:22px"> <span>Reemplazar: dejar todo exactamente como en el respaldo</span></label></div>',
            botones: [{ texto: "Cancelar" }, { texto: "Restaurar", clase: "btn-primario", accion: function (m) {
              var modo = m.querySelector('input[name="modo-imp"]:checked').value;
              ui.confirmar(modo === "reemplazar" ? "Se BORRARÁN los datos actuales de este iPad y quedarán los del respaldo." : "Se agregarán los registros del respaldo que no existen aquí.",
                { titulo: "Confirmar", textoSi: modo === "reemplazar" ? "Sí, reemplazar" : "Sí, combinar", peligro: modo === "reemplazar" })
                .then(function (si) {
                  if (!si) return;
                  try {
                    var r = D.importarTodo(o, modo);
                    ui.toast("Restaurado: " + U.plural(r.clientes, "cliente", "clientes") + ", " + U.plural(r.productos, "producto", "productos") + ", " + U.plural(r.ventas, "venta", "ventas") + ", " + U.plural(r.pagos, "pago", "pagos"));
                    ui.refrescar();
                  } catch (e) { ui.avisar(e.message, "Restaurar"); }
                });
            } }]
          });
        });
        ev.target.value = "";
      });
    },

    /* ---------------- Demostración ---------------- */
    demo: function (el) {
      var hay = D.hayDemo(), routero = !!(D.empresaEspacio && D.empresaEspacio());
      el.innerHTML = cab("Material de prueba", routero
        ? "Para practicar sin riesgo: carga productos, clientes, ventas, cobros y entregas inventados, marcados “Prueba”. Viven solo en este dispositivo: no se envían a Routero, no usan sus números de ticket y no cuentan como ventas reales. Se borran con un toque."
        : "Para practicar: crea ventas, pagos, existencias y entregas de ejemplo, marcadas Prueba (tickets 90001+, no usan la numeración real).") +
        '<div class="grupo-botones"><button type="button" class="btn" data-a="cargar"' + (hay ? " disabled" : "") + ">Cargar material de prueba</button>" +
        '<button type="button" class="btn btn-peligro-borde" data-a="borrar"' + (hay ? "" : " disabled") + ">Borrar material de prueba</button></div>";
      ui.al(el, "click", "[data-a]", function (b) { LP.comun.accionPrueba(b.getAttribute("data-a")); });
    },

    /* ---------------- Borrar todo ---------------- */
    borrar: function (el) {
      el.innerHTML = cab("Borrar todo", "Deja la app como nueva: catálogo y clientes de fábrica, sin ventas ni pagos. Haga un respaldo antes.") +
        '<button type="button" class="btn btn-peligro" data-a="borrar">Borrar todos los datos de este dispositivo</button>';
      el.querySelector("[data-a]").onclick = function () {
        ui.confirmar("Se borrarán TODAS las ventas, pagos, clientes nuevos, cambios del catálogo e inventario de este iPad.", { titulo: "Borrar todo (1 de 2)", textoSi: "Continuar", peligro: true })
          .then(function (si) {
            if (!si) return;
            return ui.confirmar("Para confirmar, escriba BORRAR en el recuadro.", { titulo: "Borrar todo (2 de 2)", textoSi: "Borrar todo", peligro: true,
              extraHtml: '<div class="campo mt"><input id="bt-confirma" autocomplete="off" autocapitalize="characters" placeholder="BORRAR" aria-label="Escriba BORRAR"></div>',
              validar: function (m) {
                if (m.querySelector("#bt-confirma").value.trim().toUpperCase() !== "BORRAR") { ui.toast("Escriba BORRAR para confirmar.", { tipo: "aviso" }); return false; }
                return true;
              } }).then(function (ok) {
              if (!ok) return;
              if (D.borrarTodo() === false) { ui.avisar("Este iPad está vinculado. La base compartida sigue en uso.", "Borrar todo"); return; }
              ui.toast("Se borraron todos los datos.");
              ui.ir("inicio");
            });
          });
      };
    },

    /* ---------------- Acerca de ---------------- */
    acerca: function (el, cfg2) {
      var f = D.meta("ultimaFusion");
      var motor = { indexeddb: "IndexedDB (si falla, localStorage)", localstorage: "localStorage", memoria: "Solo memoria (¡no se guarda!)" }[D.motor()];
      el.innerHTML = cab("Acerca de", "") + '<dl class="ficha-datos"><dt>Aplicación</dt><dd>Routero</dd><dt>Versión</dt><dd>' + esc(LP.VERSION) + "</dd>" +
        "<dt>Dónde se guardan los datos</dt><dd>" + esc(motor) + " · en este dispositivo</dd>" +
        "<dt>Registros</dt><dd>" + U.plural(D.clientes().length, "cliente", "clientes") + " · " + U.plural(D.productos().length, "producto", "productos") + " · " + U.plural(D.ventas().length, "venta", "ventas") + " · " + U.plural(D.pagos().length, "pago", "pagos") + " · " + U.plural(D.movimientos().length, "movimiento", "movimientos") + "</dd>" +
        (f ? "<dt>Catálogo actualizado</dt><dd>" + esc(U.fechaHora(f.fecha)) + ": +" + U.plural(f.productos, "producto", "productos") + ", +" + U.plural(f.variantes, "presentación", "presentaciones") + ", +" + U.plural(f.clientes, "cliente", "clientes") + "</dd>" : "") +
        "<dt>Empresa</dt><dd>" + esc(cfg2.empresa.nombre) + "</dd></dl>" + (LP.legal ? LP.legal.enlacesHtml() : "");
    }
  };

  /* ---------------- Exportar CSV ---------------- */
  function exportarCSV(tipo) {
    var filas;
    if (tipo === "clientes") {
      filas = [["ID", "Nombre", "Contacto", "Cargo", "Teléfono", "Teléfono 2", "Correo", "Dirección", "Ciudad", "Estado", "CP", "Zona", "Tipo", "Estado cliente", "Vendedor", "Días fijos", "Frecuencia", "Hora para llamar", "Forma de contacto", "Forma de pago", "Hora para recibir", "Aviso chofer", "Notas", "Saldo"]]
        .concat(D.clientes().map(function (c) {
          return [c.id, c.nombre, c.contacto, c.cargoContacto, c.telefono, c.telefono2, c.email, c.direccion, c.ciudad, c.estado, c.cp, c.zona, c.tipo, c.estadoCliente, c.vendedor,
            (c.diasFijos || []).map(U.nombreDia).join(" "), c.frecuencia, c.horaLlamar, c.formaContacto, c.formaPago, c.horaRecibir, c.avisoChofer, c.notas, U.centavosATexto(D.saldoCliente(c.id))];
        }));
    } else if (tipo === "productos") {
      filas = [["Categoría", "Producto", "Tamaño", "Sabor", "Unidades", "Oz", "SKU", "Precio", "Desde", "Sin precio", "Sugerido", "Costo", "Existencias", "Mínimo", "Activo", "Soda Tax", "ID variante"]];
      D.productos().forEach(function (p) {
        p.variantes.forEach(function (v) {
          filas.push([p.categoria, p.nombre, v.tamano, v.sabor, v.unidades || "", v.oz || "", v.sku, v.sinPrecio ? "" : U.centavosATexto(v.precio), v.desde ? "Sí" : "", v.sinPrecio ? "Sí" : "",
            v.sugerido ? "Sí" : "", v.costo !== null && v.costo !== undefined ? U.centavosATexto(v.costo) : "", v.existencias || 0, v.minimo || 0, v.activo !== false && p.activo !== false ? "Sí" : "No", p.aplicaSodaTax ? "Sí" : "No", v.id]);
        });
      });
    } else if (tipo === "ventas") {
      filas = [["Tipo", "Ticket", "Invoice", "Fecha", "Cliente", "Dirección", "Zona", "Vendedor", "Cajas", "Subtotal", "Otros", "Descuento", "IVA", "Soda Tax", "Total", "Pagado", "Saldo", "Estado", "Entrega", "Camión", "Estado entrega"]]
        .concat(D.ventas().map(function (v) {
          return [v.tipo, v.ticket || v.cotizacion, v.invoice || "", U.fechaHora(v.fecha), v.cliente.nombre, v.cliente.direccion, v.cliente.zona, v.vendedor, D.cajasVenta(v),
            U.centavosATexto(v.subtotal), U.centavosATexto(v.otrosCargos), U.centavosATexto(v.descuento), U.centavosATexto(v.iva), U.centavosATexto(v.sodaTax), U.centavosATexto(v.total),
            U.centavosATexto(D.pagadoVenta(v.id)), U.centavosATexto(D.saldoVenta(v)), v.estado, v.entrega ? U.fechaCorta(v.entrega.fecha) : "", v.entrega ? ui.nombreCamion(v.entrega.camionId) : "", v.entrega ? v.entrega.estado : ""];
        }));
    } else {
      filas = [["Recibo", "Fecha", "Cliente", "Monto", "Método", "Referencia", "Tickets", "Nota", "Vendedor", "Anulado"]]
        .concat(D.pagos().map(function (p) {
          return [p.recibo, U.fechaHora(p.fecha), p.cliente.nombre, U.centavosATexto(p.monto), p.metodo, p.referencia, p.aplicaciones.map(function (a) { return a.ticket + ":" + U.centavosATexto(a.monto); }).join(" "), p.nota, p.vendedor, p.anulado ? "Sí" : ""];
        }));
    }
    U.descargar(U.slug(LP.marca.nombreCorto(D.config())) + "-" + tipo + "-" + U.hoy() + ".csv", U.escribirCSV(filas), "text/csv;charset=utf-8");
    ui.toast("Se descargó " + tipo + " (" + (filas.length - 1) + " filas)");
  }

  /* ---------------- Guía Star PassPRNT ---------------- */
  function guiaPassPRNT() {
    var pasos = [
      ["Instale la app", "En el iPad abra el App Store, busque “Star PassPRNT” (de Star Micronics) e instálela. Es gratis."],
      ["Empareje la impresora", "Encienda la impresora Star. En el iPad: Configuración → Bluetooth → toque la impresora (ej.: “Star Micronics”). Si pide código, suele ser 1234."],
      ["Elija la impresora en PassPRNT", "Abra Star PassPRNT → Printer → elija su impresora. Toque “Print test” para comprobar."],
      ["Ponga el papel", "En PassPRNT elija el ancho de papel igual al de aquí (3″ = 80 mm, 4″ = 112 mm). Aquí, en Configuración → Impresora, elija el mismo papel."],
      ["Pruebe desde esta app", "Toque “Imprimir prueba”. El iPad abre PassPRNT, imprime y vuelve solo a esta app mostrando “Impreso ✓” o el problema (sin papel, tapa abierta…)."],
      ["Si no imprime", "Revise que la impresora esté encendida, con papel y tapa cerrada. Si PassPRNT no abre, cambie aquí a “Desde el navegador” y use AirPrint."]
    ];
    ui.modal({
      titulo: "Cómo configurar Star PassPRNT", tam: "grande",
      html: '<ol style="padding-left:20px;margin:0">' + pasos.map(function (p) { return '<li style="margin-bottom:14px"><b>' + esc(p[0]) + '</b><div class="sub" style="font-size:0.9375rem">' + esc(p[1]) + "</div></li>"; }).join("") + "</ol>",
      botones: [{ texto: "Entendido", clase: "btn-primario" }]
    });
  }
})();

