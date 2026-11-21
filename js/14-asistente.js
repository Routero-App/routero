/* =====================================================================
   14-asistente.js — Asistente de primera vez (LP.asistente)
   Solo aparece en una instalación nueva y vacía (ver sembrarNueva en
   01-almacen.js). Cuatro pasos: tipo de negocio, marca, módulos y productos.
   Se puede volver a abrir desde Configuración → Empresa y recibo.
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
    if (abierto || (LP.login && LP.login.activo && !LP.permisos.puede("config:empresa"))) return;
    var cfg = datos().config(), m = cfg.marca || {}, borrador = datos().meta("asistentePlantilla") || {};
    var tipo = borrador.tipo || (cfg.personalizacion || {}).plantilla || "generica";
    if (!LP.plantillas.buscar(tipo)) tipo = "generica";
    var est = {
      tipo: tipo, modulos: borrador.modulos || ((cfg.personalizacion || {}).plantilla ? LP.pers.normalizar(cfg.personalizacion).modulos : LP.plantillas.preferencias(tipo).modulos),
      paso: Math.max(1, Math.min(4, paso || 1)), nombre: cfg.empresa.nombre === "Mi empresa" ? "" : cfg.empresa.nombre, logo: m.logo || "",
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
      return '<div class="as-pasos" aria-label="Paso ' + est.paso + ' de 4">' + [1, 2, 3, 4].map(function (n) {
        return '<span class="as-paso' + (n === est.paso ? " activo" : n < est.paso ? " hecho" : "") + '">' + n + "</span>";
      }).join("") + '<span class="sub">Paso ' + est.paso + " de 4</span></div>";
    }
    function pie(textoSig, extra) {
      return '<div class="as-pie">' + '<button type="button" class="btn btn-secundario" id="as-omitir">Omitir por ahora</button>' +
        '<span class="crece"></span>' + (est.paso > 1 ? '<button type="button" class="btn" id="as-atras">Atrás</button>' : "") + (extra || "") +
        '<button type="button" class="btn btn-primario btn-grande" id="as-sig">' + esc(textoSig) + "</button></div>";
    }

    function paso2() {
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
        est.paso = 3; irPaso();
      };
      vista();
    }

    function paso1() {
      cuerpo.innerHTML = puntos() + '<h3>Tipo de negocio</h3><p class="sub mb">Elija un punto de partida. Después puede cambiar todos los nombres, módulos y vistas en Configuración → Personalizar.</p>' +
        '<div class="opciones-variante as-opciones">' + LP.plantillas.lista().map(function (p) {
          return '<button type="button" class="opcion-var' + (est.tipo === p.id ? ' activo' : '') + '" data-tipo="' + esc(p.id) + '" id="as-tipo-' + esc(p.id) + '" aria-pressed="' + (est.tipo === p.id) + '"><span class="ov-nombre">' + esc(p.nombre) + '</span><span class="ov-det">' + esc(p.categorias.join(' · ')) + '</span></button>';
        }).join('') + '</div>' + pie('Siguiente');
      ui.al(cuerpo, 'click', '[data-tipo]', function (b) {
        var id = b.getAttribute('data-tipo');
        if (id !== est.tipo) { est.tipo = id; est.modulos = LP.plantillas.preferencias(id).modulos; }
        irPaso();
      });
      cuerpo.querySelector('#as-sig').onclick = function () { est.paso = 2; irPaso(); };
    }
    function paso3() {
      var plantilla = LP.plantillas.buscar(est.tipo);
      cuerpo.innerHTML = puntos() + '<h3>Módulos de su negocio</h3><p class="sub mb">La plantilla propone estas opciones. Activarlas no concede permisos a su equipo.</p>' +
        LP.pers.MODULOS.map(function (m) {
          return '<label class="casilla"><input type="checkbox" data-modulo="' + esc(m[0]) + '"' + (est.modulos[m[0]] ? ' checked' : '') + '> <span>' + esc(m[1]) + '</span></label>';
        }).join('') + '<p class="sub mt">Perfiles sugeridos: ' + esc(plantilla.perfilesSugeridos.join(', ')) + '. Puede crearlos y ajustar sus permisos en Configuración → Equipo.</p>' + pie('Siguiente');
      cuerpo.querySelector('#as-sig').onclick = function () {
        cuerpo.querySelectorAll('[data-modulo]').forEach(function (i) { est.modulos[i.getAttribute('data-modulo')] = i.checked; });
        if (!est.modulos.entregas) est.modulos.camiones = false;
        if (!est.modulos.inventario) est.modulos.bloquearSinExistencias = false;
        est.paso = 4; irPaso();
      };
    }
    function paso4() {
      var ops = [['vacio', 'Empezar vacío', 'Agregue sus productos en Catálogo. No se crean productos ni clientes.'],
        ['csv', 'Importar mi lista (CSV)', 'Use su archivo de Excel o Google Sheets exportado a CSV.'],
        ['ejemplo', 'Cargar material de prueba', 'Productos y clientes genéricos marcados Prueba, solo en este dispositivo.']];
      cuerpo.innerHTML = puntos() + '<h3>Sus productos</h3><p class="sub mb">¿Cómo quiere empezar?</p><div class="opciones-variante as-opciones">' + ops.map(function (o) {
        return '<button type="button" class="opcion-var' + (est.catalogo === o[0] ? ' activo' : '') + '" data-op="' + o[0] + '" id="as-op-' + o[0] + '"><span class="ov-nombre">' + esc(o[1]) + '</span><span class="ov-det">' + esc(o[2]) + '</span></button>';
      }).join('') + '</div>' + pie('Terminar');
      ui.al(cuerpo, 'click', '[data-op]', function (b) {
        est.catalogo = b.getAttribute('data-op');
        cuerpo.querySelectorAll('[data-op]').forEach(function (x) { x.classList.toggle('activo', x === b); });
      });
      cuerpo.querySelector('#as-sig').onclick = async function () {
        var boton = cuerpo.querySelector('#as-sig'), actor = LP.login && LP.login.activo && LP.login.sesion(); boton.disabled = true;
        try {
          if (est.catalogo === 'csv') {
            // Solo se habilita el módulo; el permiso real del perfil continúa siendo obligatorio.
            if (LP.login && LP.login.activo && !LP.permisos.perfil().permisos.includes('config:importar')) throw new Error('Su perfil no puede importar productos.');
            est.modulos.importar = true;
          }
          if (est.catalogo === 'ejemplo' && LP.login && LP.login.activo && !LP.permisos.puede('config:demo')) throw new Error('Su perfil no puede cargar material de prueba.');
          await LP.plantillas.aplicar(est.tipo, est.modulos);
          var actual = LP.login && LP.login.activo && LP.login.sesion();
          if (actor && (!actual || actual.usuarioId !== actor.usuarioId || actual.empresaId !== actor.empresaId)) throw new Error("La sesión cambió. Vuelva a abrir el asistente.");
          if (est.catalogo === 'ejemplo' && !datos().hayDemo()) datos().cargarDemo();
          datos().guardarMeta('asistentePlantilla', null);
          datos().terminarAsistente(); await datos().guardarAhora();
          if (datos().estado() !== 'guardado') throw new Error('No se guardó la configuración en este dispositivo. Intente otra vez.');
          terminando = true; m_.cerrar(); LP.marca.aplicar();
          ui.toast('Configuración guardada. Puede cambiarla después en Personalizar.');
          ui.ir(est.catalogo === 'csv' ? 'config/importar-productos' : 'inicio');
        } catch (e) { ui.toast(e.message, { tipo: 'aviso' }); boton.disabled = false; }
      };
    }

    function irPaso() {
      datos().guardarMeta("asistentePaso", est.paso);
      datos().guardarMeta('asistentePlantilla', { tipo: est.tipo, modulos: est.modulos });
      [null, paso1, paso2, paso3, paso4][est.paso]();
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
    var s = LP.login && LP.login.activo && LP.login.sesion(), c = datos().config();
    // El espacio nuevo de Routero nace vacío sin el indicador del asistente local antiguo.
    if (!window.LP_SIN_ASISTENTE && s && LP.permisos.puede("config:empresa") &&
        !(c.personalizacion || {}).plantilla && !((c.personalizacionMeta || {}).version > 0) &&
        !datos().meta("plantillasIniciado") && !datos().productos().length && !datos().ventas().length) {
      datos().guardarMeta("plantillasIniciado", true);
      datos().guardarMeta("asistentePendiente", true);
    }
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
