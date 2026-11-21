/* =====================================================================
   14-asistente.js — Asistente de primera vez (LP.asistente)
   Solo aparece en una instalación nueva y vacía (ver sembrarNueva en
   01-almacen.js). Tres pasos: 1) empresa (nombre, logo, colores, teléfono,
   ciudad) · 2) catálogo (vacío, CSV o de ejemplo) · 3) zonas, camiones y
   vendedores. Se puede volver a abrir desde Configuración → Empresa y recibo.
   ===================================================================== */
var LP = window.LP = window.LP || {};

LP.asistente = (function () {
  "use strict";
  var U = LP.util, ui = LP.ui, IC = LP.ui.IC, esc = U.esc, D = null;
  var abierto = null, enlazado = false;

  function datos() { return D || (D = LP.datos); }

  function lineas(t) {
    return String(t || "").split(/\n/).map(function (x) { return x.trim(); }).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  }

  function abrir(paso) {
    if (abierto) return;
    var cfg = datos().config(), m = cfg.marca || {};
    var est = {
      paso: paso || 1, nombre: cfg.empresa.nombre === "Mi empresa" ? "" : cfg.empresa.nombre, logo: m.logo || "",
      c1: m.colorPrincipal || "#12263F", c2: m.colorAcento || "#F0761E", tel: cfg.empresa.telefono || "", ciudad: m.ciudad || "", estado: m.estado || "",
      catalogo: "vacio",
      vendedores: (cfg.vendedores && cfg.vendedores.length ? cfg.vendedores : ["Vendedor 1"]).join("\n"),
      zonas: (cfg.zonas && cfg.zonas.length ? cfg.zonas : ["Zona Norte", "Zona Sur"]).join("\n"),
      camiones: (cfg.camiones && cfg.camiones.length ? cfg.camiones.map(function (c) { return c.nombre; }) : ["Camión 1"]).join("\n")
    };
    var terminando = false;
    var m_ = ui.modal({
      titulo: "Configuración inicial", tam: "completo", fijo: true,
      html: '<div id="as-cuerpo" class="asistente"></div>',
      alCerrar: function () {
        abierto = null;
        if (!terminando) LP.marca.vistaPrevia(null);
      }
    });
    abierto = m_;
    var cuerpo = m_.el.querySelector("#as-cuerpo");

    function puntos() {
      return '<div class="as-pasos" aria-label="Paso ' + est.paso + ' de 3">' + [1, 2, 3].map(function (n) {
        return '<span class="as-paso' + (n === est.paso ? " activo" : n < est.paso ? " hecho" : "") + '">' + n + "</span>";
      }).join("") + '<span class="sub">Paso ' + est.paso + " de 3</span></div>";
    }
    function pie(textoSig, extra) {
      return '<div class="as-pie">' + '<button type="button" class="btn btn-secundario" id="as-omitir">Omitir por ahora</button>' +
        '<span class="crece"></span>' + (est.paso > 1 ? '<button type="button" class="btn" id="as-atras">Atrás</button>' : "") + (extra || "") +
        '<button type="button" class="btn btn-primario btn-grande" id="as-sig">' + esc(textoSig) + "</button></div>";
    }

    function paso1() {
      cuerpo.innerHTML = puntos() + "<h3>Su empresa</h3><p class='sub mb'>Así se verá la aplicación y los recibos. Todo se puede cambiar después en Configuración.</p>" +
        '<div class="rejilla r2">' +
        '<div class="campo"><label for="as-nombre" class="obligatorio">Nombre de su empresa</label><input id="as-nombre" value="' + esc(est.nombre) + '" placeholder="Ej.: Distribuidora Sol" autocomplete="off" data-autofocus></div>' +
        '<div class="campo"><label for="as-tel">Teléfono</label><input id="as-tel" inputmode="tel" value="' + esc(est.tel) + '"></div>' +
        '<div class="campo"><label for="as-ciudad">Ciudad</label><input id="as-ciudad" value="' + esc(est.ciudad) + '"></div>' +
        '<div class="campo"><label for="as-estado">Estado</label><input id="as-estado" value="' + esc(est.estado) + '" maxlength="30"></div></div>' +
        '<div class="rejilla r2 mt"><div class="campo"><label for="as-c1">Color principal (barra)</label><div class="fila" style="flex-wrap:nowrap"><input type="color" id="as-c1p" value="' + esc(est.c1.toLowerCase()) + '" style="width:56px;min-height:44px;padding:2px" aria-label="Elegir color principal"><input id="as-c1" value="' + esc(est.c1) + '" maxlength="7"></div></div>' +
        '<div class="campo"><label for="as-c2">Color de acento (botones)</label><div class="fila" style="flex-wrap:nowrap"><input type="color" id="as-c2p" value="' + esc(est.c2.toLowerCase()) + '" style="width:56px;min-height:44px;padding:2px" aria-label="Elegir color de acento"><input id="as-c2" value="' + esc(est.c2) + '" maxlength="7"></div></div></div>' +
        '<div id="as-avisos"></div>' +
        '<div class="campo mt"><span class="etiqueta">Logo (opcional, PNG o JPEG)</span><div class="fila"><div id="as-logo-vista"></div><label class="btn" for="as-logo" style="cursor:pointer">Elegir imagen…</label><input type="file" id="as-logo" accept="image/png,image/jpeg" class="oculto" aria-label="Elegir logo"><button type="button" class="btn btn-secundario" id="as-sin-logo">Quitar</button></div></div>' +
        '<p class="sub mt">Mire la barra de la izquierda: ya cambia con lo que escribe.</p>' + pie("Siguiente");
      function leer() {
        est.nombre = cuerpo.querySelector("#as-nombre").value.trim(); est.tel = cuerpo.querySelector("#as-tel").value.trim();
        est.ciudad = cuerpo.querySelector("#as-ciudad").value.trim(); est.estado = cuerpo.querySelector("#as-estado").value.trim();
        est.c1 = cuerpo.querySelector("#as-c1").value.trim(); est.c2 = cuerpo.querySelector("#as-c2").value.trim();
      }
      function vista() {
        leer();
        var av = LP.marca.avisos(est.c1, est.c2);
        cuerpo.querySelector("#as-avisos").innerHTML = av.map(function (a) {
          return '<div class="aviso-caja aviso mt-s">' + IC.alerta + '<span style="flex:1">' + esc(a.mensaje) + "</span>" +
            (a.sugerido ? '<button type="button" class="btn btn-chico" data-sug="' + a.campo + '" data-c="' + a.sugerido + '">Usar ' + a.sugerido + "</button>" : "") + "</div>";
        }).join("");
        cuerpo.querySelector("#as-logo-vista").innerHTML = est.logo ? '<img src="' + esc(est.logo) + '" alt="Logo" style="max-height:48px;max-width:160px;background:#eee;border-radius:6px">' : '<span class="sub">Sin logo</span>';
        if (LP.marca.hexValido(est.c1) && LP.marca.hexValido(est.c2)) {
          LP.marca.vistaPrevia({ nombre: est.nombre || "Mi empresa", nombreCorto: est.nombre || "Mi empresa", eslogan: "", colorPrincipal: est.c1, colorAcento: est.c2, logo: est.logo });
        }
      }
      [["#as-c1", "#as-c1p"], ["#as-c2", "#as-c2p"]].forEach(function (par) {
        var t = cuerpo.querySelector(par[0]), p = cuerpo.querySelector(par[1]);
        t.addEventListener("input", function () { if (LP.marca.hexValido(t.value)) p.value = t.value.toLowerCase(); vista(); });
        p.addEventListener("input", function () { t.value = p.value.toUpperCase(); vista(); });
      });
      cuerpo.querySelector("#as-nombre").addEventListener("input", vista);
      cuerpo.querySelector("#as-logo").addEventListener("change", function (ev) {
        var f = ev.target.files && ev.target.files[0]; if (!f) return;
        LP.marca.reducirLogo(f).then(function (d) { est.logo = d; vista(); }, function (er) { ui.avisar(er.message, "Logo"); });
        ev.target.value = "";
      });
      cuerpo.querySelector("#as-sin-logo").onclick = function () { est.logo = ""; vista(); };
      ui.al(cuerpo, "click", "[data-sug]", function (b) {
        var cual = b.getAttribute("data-sug") === "principal" ? "#as-c1" : "#as-c2";
        cuerpo.querySelector(cual).value = b.getAttribute("data-c"); cuerpo.querySelector(cual + "p").value = b.getAttribute("data-c").toLowerCase(); vista();
      });
      cuerpo.querySelector("#as-sig").onclick = function () {
        leer();
        if (!est.nombre) { ui.toast("Escriba el nombre de su empresa.", { tipo: "aviso" }); cuerpo.querySelector("#as-nombre").focus(); return; }
        if (!LP.marca.hexValido(est.c1) || !LP.marca.hexValido(est.c2)) { ui.toast("Escriba los colores como #RRGGBB.", { tipo: "aviso" }); return; }
        var c = datos().config();
        c.empresa.nombre = est.nombre; c.empresa.telefono = est.tel;
        c.marca = Object.assign(c.marca || {}, { nombre: est.nombre, nombreCorto: est.nombre, telefono: est.tel, ciudad: est.ciudad, estado: est.estado,
          colorPrincipal: est.c1.toUpperCase(), colorAcento: est.c2.toUpperCase(), logo: est.logo, logoEnRecibo: !!est.logo });
        datos().guardarConfig(c); LP.marca.vistaPrevia(null);
        if (LP.login && LP.login.activo) LP.login.subirMarca();
        est.paso = 2; irPaso();
      };
      vista();
    }

    function paso2() {
      var ops = [["vacio", "Empezar vacío", "Agrego mis productos uno por uno en Catálogo."],
                 ["csv", "Importar mi lista (CSV)", "Tengo una hoja de Excel o Google Sheets con mis productos."],
                 ["ejemplo", "Usar catálogo de ejemplo", "Para probar la aplicación con productos ya cargados (bebidas y snacks)."]];
      if (datos().empresaEspacio && datos().empresaEspacio()) ops.pop();   // Routero: el catálogo de La Popular no se ofrece; para practicar, Configuración → "Cargar material de prueba"
      cuerpo.innerHTML = puntos() + "<h3>Su catálogo de productos</h3><p class='sub mb'>¿Cómo quiere empezar?</p>" +
        '<div class="opciones-variante as-opciones">' + ops.map(function (o) {
          return '<button type="button" class="opcion-var' + (est.catalogo === o[0] ? " activo" : "") + '" data-op="' + o[0] + '" id="as-op-' + o[0] + '"><span class="ov-nombre">' + esc(o[1]) + '</span><span class="ov-det">' + esc(o[2]) + "</span></button>";
        }).join("") + "</div>" + pie("Siguiente");
      ui.al(cuerpo, "click", "[data-op]", function (b) {
        est.catalogo = b.getAttribute("data-op");
        cuerpo.querySelectorAll("[data-op]").forEach(function (x) { x.classList.toggle("activo", x === b); });
      });
      cuerpo.querySelector("#as-sig").onclick = function () {
        if (est.catalogo === "ejemplo") { var n = datos().cargarCatalogoEjemplo(); ui.toast("Catálogo de ejemplo cargado: " + U.plural(n, "producto", "productos") + "."); }
        if (est.catalogo === "csv") {
          datos().guardarMeta("asistentePaso", 3);
          terminando = true; m_.cerrar();
          ui.toast("Importe su lista. Al terminar, vuelva a Inicio para seguir con la configuración.", { tipo: "aviso" });
          ui.ir("config/importar-productos");
          return;
        }
        est.paso = 3; irPaso();
      };
    }

    function paso3() {
      cuerpo.innerHTML = puntos() + "<h3>Zonas, camiones y vendedores</h3><p class='sub mb'>Un nombre por renglón. Son solo ejemplos: cámbielos o bórrelos. Puede saltar este paso.</p>" +
        '<div class="rejilla r3"><div class="campo"><label for="as-vend">Vendedores</label><textarea id="as-vend" rows="5">' + esc(est.vendedores) + "</textarea></div>" +
        '<div class="campo"><label for="as-zonas">Zonas de reparto</label><textarea id="as-zonas" rows="5">' + esc(est.zonas) + "</textarea></div>" +
        '<div class="campo"><label for="as-cams">Camiones</label><textarea id="as-cams" rows="5">' + esc(est.camiones) + "</textarea></div></div>" +
        pie("Terminar", '<button type="button" class="btn" id="as-saltar3">Saltar este paso</button>');
      function fin(guardar) {
        var c = datos().config();
        if (guardar) {
          var v = lineas(cuerpo.querySelector("#as-vend").value), z = lineas(cuerpo.querySelector("#as-zonas").value), k = lineas(cuerpo.querySelector("#as-cams").value);
          c.vendedores = v; c.vendedorActual = v[0] || "";
          c.zonas = z; c.diasPorZona = {}; z.forEach(function (n) { c.diasPorZona[n] = (c.diasReparto && c.diasReparto.length ? c.diasReparto.slice() : [1, 2, 3, 4, 5, 6]); });
          c.camiones = k.map(function (n, i) { return { id: "CAM-" + (i + 1), nombre: n, capacidad: 400 }; });
          datos().guardarConfig(c);
        }
        terminando = true; datos().terminarAsistente(); m_.cerrar(); LP.marca.aplicar();
        ui.toast("¡Listo! Ya puede empezar a vender.");
        ui.ir("inicio");
      }
      cuerpo.querySelector("#as-sig").onclick = function () { fin(true); };
      cuerpo.querySelector("#as-saltar3").onclick = function () { fin(false); };
    }

    function irPaso() {
      datos().guardarMeta("asistentePaso", est.paso);
      (est.paso === 1 ? paso1 : est.paso === 2 ? paso2 : paso3)();
      var at = cuerpo.querySelector("#as-atras"); if (at) at.onclick = function () { est.paso--; irPaso(); };
      cuerpo.querySelector("#as-omitir").onclick = function () {
        terminando = true; datos().terminarAsistente(); m_.cerrar(); LP.marca.vistaPrevia(null);
        ui.toast("Puede abrir el asistente cuando quiera en Configuración → Empresa y recibo.");
      };
    }
    irPaso();
  }

  /** Al arrancar: abre el asistente si la instalación es nueva y quedó pendiente. */
  function iniciar() {
    if (!enlazado) {
      enlazado = true;
      window.addEventListener("hashchange", function () {
        if (datos().asistentePendiente() && !abierto && /^#\/?(inicio)?$/.test(location.hash)) abrir(datos().meta("asistentePaso") || 1);
      });
    }
    if (datos().asistentePendiente()) abrir(datos().meta("asistentePaso") || 1);
  }

  return { iniciar: iniciar, abrir: abrir };
})();
