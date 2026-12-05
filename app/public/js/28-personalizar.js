/* =====================================================================
   28-personalizar.js — Configuración → Personalizar (LP.personalizarUI)
   Editor de config.personalizacion (ver js/05-personalizar.js) con cinco apartados:
   Vocabulario · Módulos · Vistas · Recibo · Aspecto. Solo lo abre quien tiene el permiso config:empresa.
   Se edita un borrador; "Guardar" lo escribe en la configuración, lo vuelve a leer (LP.pers.refrescar) y, con
   inicio de sesión de Routero, lo sube a la empresa para que lo vean todos sus dispositivos (LP.login.subirPersonalizacion).
   El tema y la tipografía se ven al instante como vista previa; si sale sin guardar, vuelve lo guardado.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.personalizarUI = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = null,
    esc = U.esc;

  var APARTADOS = LP.i18n.vivo(function () {
    return [
      ["vocabulario", LP.t("pz.1")],
      ["modulos", LP.t("pz.2")],
      ["vistas", LP.t("pz.3")],
      ["recibo", LP.t("pag.14")],
      ["aspecto", LP.t("pz.4")],
    ];
  });
  var AYUDA_VOC = LP.i18n.vivo(function () {
    return {
      cliente: LP.t("pz.5"),
      vehiculo: LP.t("pz.6"),
      unidad: LP.t("pz.7"),
      pedido: LP.t("pz.8"),
      chofer: LP.t("pz.9"),
      vendedor: LP.t("pz.a"),
      producto: LP.t("pz.b"),
      ruta: LP.t("pz.c"),
    };
  });
  var ORDEN_TEXTOS = LP.i18n.vivo(function () {
    return {
      categoria: LP.t("lista.1"),
      az: LP.t("lista.2"),
      za: LP.t("lista.3"),
      precioAsc: LP.t("lista.4"),
      precioDesc: LP.t("lista.5"),
      vendidos: LP.t("lista.6"),
      existencias: LP.t("lista.7"),
      recientes: LP.t("lista.8"),
    };
  });

  function opciones(lista, actual) {
    return lista
      .map(function (x) {
        return (
          '<option value="' + esc(x[0]) + '"' + (x[0] === actual ? " selected" : "") + ">" + esc(x[1]) + "</option>"
        );
      })
      .join("");
  }

  /** Pinta el editor en `el` (la tarjeta #sec-personalizar de Configuración). */
  function pintar(el) {
    D = LP.datos;
    var cfg = D.config();
    if (!LP.permisos.puede("config:empresa")) {
      el.innerHTML =
        '<div class="tarjeta-cab"><div><h3>' +
        LP.t("cfg.2") +
        '</h3><p class="sub">' +
        LP.t("pz.d") +
        "</p></div></div>";
      return;
    }
    var P = LP.pers,
      b = P.normalizar(cfg.personalizacion),
      m = cfg.marca || {};
    if (!(cfg.personalizacion && cfg.personalizacion.vistas && cfg.personalizacion.vistas.ruta))
      b.vistas.ruta = P.vistaRuta(); // la de antes (config.vistas.ruta) se ve y se conserva al guardar
    var modoToque = P.modoToque(); // POS: what tapping a product does ("nuevo" | "tradicional"); lives in config.modoToquePos
    var logoRecibo = !!m.logoEnRecibo,
      hayLogo = !!(LP.fotosStorage && LP.fotosStorage.esReferenciaLogo(m.logo)),
      apartado = "vocabulario";
    // inicio: lista completa en orden (las ocultas al final, en su orden de fábrica) + cuáles se ven
    var visibles = b.vistas.inicio.slice(),
      todasTarjetas = visibles.concat(
        P.TARJETAS.map(function (t) {
          return t[0];
        }).filter(function (id) {
          return visibles.indexOf(id) < 0;
        })
      );
    var nombreTarjeta = {};
    P.TARJETAS.forEach(function (t) {
      nombreTarjeta[t[0]] = t[1];
    });

    function vocHtml() {
      return (
        '<p class="sub">' +
        LP.t("pz.e") +
        "</p>" +
        '<div class="pers-voc sub negrita" aria-hidden="true"><span>' +
        LP.t("pz.f") +
        "</span><span>" +
        LP.t("pz.g") +
        "</span><span>" +
        LP.t("pz.h") +
        "</span><span>" +
        LP.t("pz.i") +
        "</span></div>" +
        P.VOCABULARIO.map(function (x) {
          var k = x[0],
            e = b.vocabulario[k];
          return (
            '<div class="pers-voc"><span title="' +
            esc(AYUDA_VOC[k] || "") +
            '">' +
            esc(x[1]) +
            '<span class="sub" style="display:block">' +
            esc(AYUDA_VOC[k] || "") +
            "</span></span>" +
            '<div class="campo"><input id="pz-voc-' +
            k +
            '-s" data-voc="' +
            k +
            '" data-c="s" maxlength="' +
            P.MAX_PALABRA +
            '" value="' +
            esc(e.s) +
            '" aria-label="' +
            esc(x[1]) +
            " " +
            LP.t("pz.j") +
            "></div>" +
            '<div class="campo"><input id="pz-voc-' +
            k +
            '-p" data-voc="' +
            k +
            '" data-c="p" maxlength="' +
            P.MAX_PALABRA +
            '" value="' +
            esc(e.p) +
            '" aria-label="' +
            esc(x[1]) +
            " " +
            LP.t("pz.k") +
            "></div>" +
            '<div class="campo"><select id="pz-voc-' +
            k +
            '-g" data-voc="' +
            k +
            '" data-c="g" aria-label="' +
            esc(LP.t("pz.gen", { x: x[1] })) +
            '"><option value="m"' +
            (e.g === "m" ? " selected" : "") +
            ">" +
            LP.t("pz.l") +
            '</option><option value="f"' +
            (e.g === "f" ? " selected" : "") +
            ">" +
            LP.t("pz.m") +
            "</option></select></div></div>"
          );
        }).join("") +
        '<p class="sub pers-previa" id="pz-voc-previa"></p>'
      );
    }
    function modHtml() {
      return (
        '<p class="sub">' +
        LP.t("pz.n") +
        "</p>" +
        '<div class="lista-filas">' +
        P.MODULOS.map(function (x) {
          var k = x[0],
            dep = k === "camiones" && !b.modulos.entregas;
          var extra =
            k === "inventario"
              ? '<label class="casilla" style="margin-left:34px"><input type="checkbox" id="pz-mod-bloquearSinExistencias" data-mod="bloquearSinExistencias"' +
                (b.modulos.bloquearSinExistencias ? " checked" : "") +
                (!b.modulos.inventario ? " disabled" : "") +
                "> " +
                LP.t("pz.o") +
                "</label>"
              : "";
          return (
            '<div class="fila-lista" style="flex-direction:column;align-items:flex-start"><label class="casilla"><input type="checkbox" id="pz-mod-' +
            k +
            '" data-mod="' +
            k +
            '"' +
            (b.modulos[k] ? " checked" : "") +
            (dep ? " disabled" : "") +
            "> <b>" +
            esc(x[1]) +
            '</b></label><span class="sub" style="margin-left:34px">' +
            esc(x[2]) +
            "</span>" +
            extra +
            "</div>"
          );
        }).join("") +
        "</div>"
      );
    }
    function vistasHtml() {
      var v = b.vistas.pos;
      return (
        "<h4>" +
        LP.t("pz.p") +
        '</h4><div class="rejilla r2 mt-s"><div class="campo"><label for="pz-pos-vista">' +
        LP.t("pz.q") +
        '</label><select id="pz-pos-vista">' +
        opciones(P.VISTAS_POS, v.vista) +
        "</select></div>" +
        '<div class="campo"><label for="pz-pos-orden">' +
        LP.t("pz.r") +
        '</label><select id="pz-pos-orden">' +
        opciones(
          P.ORDENES_POS.map(function (o) {
            return [o, ORDEN_TEXTOS[o] || o];
          }),
          v.orden
        ) +
        "</select></div></div>" +
        '<fieldset class="pers-toque mt"><legend>' +
        LP.t("pz.toque") +
        "</legend>" +
        [
          ["nuevo", LP.t("pz.modonuevo"), LP.t("pz.modonuevod")],
          ["tradicional", LP.t("pz.modotrad"), LP.t("pz.modotradd")],
        ]
          .map(function (x) {
            return (
              '<label class="casilla pers-toque-op"><input type="radio" name="pz-pos-toque" id="pz-pos-toque-' +
              x[0] +
              '" data-toque="' +
              x[0] +
              '"' +
              (modoToque === x[0] ? " checked" : "") +
              "><span><b>" +
              esc(x[1]) +
              '</b><span class="sub">' +
              esc(x[2]) +
              "</span></span></label>"
            );
          })
          .join("") +
        "</fieldset>" +
        '<div class="pila mt-s">' +
        [
          ["foto", LP.t("pz.s")],
          ["existencias", LP.t("pz.t")],
          ["precio", LP.t("pz.u")],
          ["sku", LP.t("pz.v")],
        ]
          .map(function (x) {
            return (
              '<label class="casilla"><input type="checkbox" id="pz-pos-' +
              x[0] +
              '" data-pos="' +
              x[0] +
              '"' +
              (v[x[0]] ? " checked" : "") +
              "> " +
              x[1] +
              "</label>"
            );
          })
          .join("") +
        "</div>" +
        rutaHtml() +
        '<h4 class="mt">' +
        LP.t("app.1") +
        '</h4><p class="sub">' +
        LP.t("pz.w") +
        '</p><div class="lista-filas pers-tarjetas" id="pz-inicio">' +
        tarjetasHtml() +
        "</div>"
      );
    }
    function rutaHtml() {
      if (!b.modulos.entregas) return ""; // sin el módulo Entregas no hay vista del chofer
      var r = b.vistas.ruta;
      return (
        '<h4 class="mt">' +
        LP.t("sy.z") +
        " " +
        esc(LP.voc("chofer", { art: "del" })) +
        '</h4><p class="sub">' +
        LP.t("pz.x") +
        "</p>" +
        '<div class="rejilla r2 mt-s"><div class="campo"><label for="pz-ruta-modo">' +
        LP.t("pz.y") +
        '</label><select id="pz-ruta-modo">' +
        opciones(P.MODOS_RUTA, r.modo) +
        "</select></div></div>" +
        '<div class="pila mt-s">' +
        P.CAMPOS_RUTA.map(function (x) {
          return (
            '<label class="casilla"><input type="checkbox" id="pz-ruta-' +
            x[0] +
            '" data-ruta="' +
            x[0] +
            '"' +
            (r.campos[x[0]] ? " checked" : "") +
            "> " +
            esc(x[1]) +
            "</label>"
          );
        }).join("") +
        "</div>"
      );
    }
    function tarjetasHtml() {
      return todasTarjetas
        .map(function (id, i) {
          return (
            '<div class="fila-lista" data-t="' +
            esc(id) +
            '"><label class="casilla crece"><input type="checkbox" data-tv="' +
            esc(id) +
            '"' +
            (visibles.indexOf(id) >= 0 ? " checked" : "") +
            "> " +
            esc(nombreTarjeta[id]) +
            "</label>" +
            '<button type="button" class="btn-icono" data-sube="' +
            i +
            '" aria-label="' +
            esc(LP.t("pz.sub", { x: nombreTarjeta[id] })) +
            '"' +
            (i === 0 ? " disabled" : "") +
            ">" +
            ui.IC.arriba +
            "</button>" +
            '<button type="button" class="btn-icono" data-baja="' +
            i +
            '" aria-label="' +
            esc(LP.t("pz.baj", { x: nombreTarjeta[id] })) +
            '"' +
            (i === todasTarjetas.length - 1 ? " disabled" : "") +
            ">" +
            ui.IC.abajo +
            "</button></div>"
          );
        })
        .join("");
    }
    function recHtml() {
      return (
        '<p class="sub">' +
        LP.t("pz.z") +
        '</p><div class="pila mt-s">' +
        P.CAMPOS_RECIBO.map(function (x) {
          return (
            '<label class="casilla"><input type="checkbox" id="pz-rec-' +
            x[0] +
            '" data-rec="' +
            x[0] +
            '"' +
            (b.recibo[x[0]] ? " checked" : "") +
            "> " +
            esc(x[1]) +
            "</label>"
          );
        }).join("") +
        '<label class="casilla"><input type="checkbox" id="pz-rec-logo" data-logo' +
        (logoRecibo && hayLogo ? " checked" : "") +
        (hayLogo ? "" : " disabled") +
        "> " +
        LP.t("pz.10") +
        "</label></div>" +
        (hayLogo
          ? ""
          : '<p class="sub mt-s">' + LP.t("pz.11") + ' <a href="#/config/empresa">' + LP.t("cfg.1") + "</a>.</p>")
      );
    }
    function aspHtml() {
      return (
        '<div class="rejilla r2"><div class="campo"><label for="pz-tema">' +
        LP.t("pz.12") +
        '</label><select id="pz-tema">' +
        opciones(P.TEMAS, b.aspecto.tema) +
        "</select></div>" +
        '<div class="campo"><label for="pz-fuente">' +
        LP.t("pz.13") +
        '</label><select id="pz-fuente">' +
        opciones(P.FUENTES, b.aspecto.fuente) +
        "</select></div></div>" +
        '<p class="sub mt-s">' +
        LP.t("pz.14") +
        ' <a href="#/config/empresa">' +
        LP.t("cfg.1") +
        "</a>.</p>"
      );
    }

    el.innerHTML =
      '<div class="tarjeta-cab"><div><h3>' +
      LP.t("cfg.2") +
      '</h3><p class="sub">' +
      LP.t("pz.15") +
      "</p></div></div>" +
      '<div class="segmentado pz-apartados mb" role="tablist" aria-label="' +
      esc(LP.t("pz.16")) +
      '">' +
      APARTADOS.map(function (a) {
        return (
          '<button type="button" role="tab" data-pz-tab="' +
          a[0] +
          '" class="' +
          (a[0] === apartado ? "activo" : "") +
          '" aria-selected="' +
          (a[0] === apartado ? "true" : "false") +
          '">' +
          esc(a[1]) +
          "</button>"
        );
      }).join("") +
      "</div>" +
      '<div id="pz-cuerpo"></div>' +
      '<div class="fila mt" style="justify-content:space-between"><button type="button" class="btn btn-peligro-borde" id="pz-fabrica">' +
      LP.t("pz.17") +
      "</button>" +
      '<button type="button" class="btn btn-primario" id="pz-guardar">' +
      LP.t("cli.1o") +
      "</button></div>";
    var cuerpo = el.querySelector("#pz-cuerpo");

    function previaVoc() {
      var p = el.querySelector("#pz-voc-previa");
      if (!p) return;
      var c = b.vocabulario.cliente,
        u = b.vocabulario.unidad,
        pr = b.vocabulario.producto;
      p.textContent =
        LP.t("pz.18") + " " + c.s.toLowerCase() + "”, “12 " + u.p.toLowerCase() + "”, “" + pr.p + " " + LP.t("pz.19");
    }
    function mostrar() {
      cuerpo.innerHTML = {
        vocabulario: vocHtml,
        modulos: modHtml,
        vistas: vistasHtml,
        recibo: recHtml,
        aspecto: aspHtml,
      }[apartado]();
      el.querySelectorAll("[data-pz-tab]").forEach(function (t) {
        var a = t.getAttribute("data-pz-tab") === apartado;
        t.classList.toggle("activo", a);
        t.setAttribute("aria-selected", a ? "true" : "false");
      });
      if (apartado === "vocabulario") previaVoc();
    }
    mostrar();

    el.addEventListener("click", function (ev) {
      var t = ev.target.closest ? ev.target.closest("[data-pz-tab]") : null;
      if (t) {
        apartado = t.getAttribute("data-pz-tab");
        mostrar();
        return;
      }
      var s = ev.target.closest ? ev.target.closest("[data-sube],[data-baja]") : null;
      if (s) {
        var i = +(s.getAttribute("data-sube") || s.getAttribute("data-baja")),
          j = s.hasAttribute("data-sube") ? i - 1 : i + 1;
        if (j < 0 || j >= todasTarjetas.length) return;
        var x = todasTarjetas[i];
        todasTarjetas[i] = todasTarjetas[j];
        todasTarjetas[j] = x;
        el.querySelector("#pz-inicio").innerHTML = tarjetasHtml();
      }
    });
    el.addEventListener("change", function (ev) {
      var t = ev.target;
      if (t.hasAttribute("data-voc")) {
        var k = t.getAttribute("data-voc"),
          c = t.getAttribute("data-c"),
          e = b.vocabulario[k];
        if (c === "s") {
          var viejoPlural =
            e.p === P.pluralizar(e.s) || (e.p === P.FABRICA.vocabulario[k].p && e.s === P.FABRICA.vocabulario[k].s);
          e.s = t.value.trim().slice(0, P.MAX_PALABRA);
          if (viejoPlural && e.s) {
            e.p = P.pluralizar(e.s);
            el.querySelector("#pz-voc-" + k + "-p").value = e.p;
          } // el plural sigue al singular mientras no se haya escrito a mano
          if (e.s) {
            var gp = P.normalizar({
              vocabulario: (function () {
                var o = {};
                o[k] = { s: e.s };
                return o;
              })(),
            }).vocabulario[k].g;
            e.g = gp;
            el.querySelector("#pz-voc-" + k + "-g").value = gp;
          }
        } else if (c === "p") e.p = t.value.trim().slice(0, P.MAX_PALABRA);
        else e.g = t.value === "f" ? "f" : "m";
        previaVoc();
      } else if (t.hasAttribute("data-mod")) {
        b.modulos[t.getAttribute("data-mod")] = t.checked;
        if (t.getAttribute("data-mod") === "inventario" || t.getAttribute("data-mod") === "entregas") {
          var bl = el.querySelector("#pz-mod-bloquearSinExistencias"),
            ca = el.querySelector("#pz-mod-camiones");
          if (bl) {
            bl.disabled = !b.modulos.inventario;
            if (!b.modulos.inventario) {
              bl.checked = false;
              b.modulos.bloquearSinExistencias = false;
            }
          }
          if (ca) ca.disabled = !b.modulos.entregas;
        }
      } else if (t.id === "pz-pos-vista") b.vistas.pos.vista = t.value;
      else if (t.id === "pz-pos-orden") b.vistas.pos.orden = t.value;
      else if (t.id === "pz-ruta-modo") b.vistas.ruta.modo = t.value === "zona" ? "zona" : "lista";
      else if (t.hasAttribute("data-ruta")) b.vistas.ruta.campos[t.getAttribute("data-ruta")] = t.checked;
      else if (t.hasAttribute("data-toque"))
        modoToque = t.getAttribute("data-toque") === "tradicional" ? "tradicional" : "nuevo";
      else if (t.hasAttribute("data-pos")) b.vistas.pos[t.getAttribute("data-pos")] = t.checked;
      else if (t.hasAttribute("data-tv")) {
        var id = t.getAttribute("data-tv"),
          ix = visibles.indexOf(id);
        if (t.checked && ix < 0) visibles.push(id);
        else if (!t.checked && ix >= 0) visibles.splice(ix, 1);
      } else if (t.hasAttribute("data-rec")) b.recibo[t.getAttribute("data-rec")] = t.checked;
      else if (t.hasAttribute("data-logo")) logoRecibo = t.checked;
      else if (t.id === "pz-tema") {
        b.aspecto.tema = t.value;
        LP.pers.vistaPreviaAspecto(b.aspecto);
      } else if (t.id === "pz-fuente") {
        b.aspecto.fuente = t.value;
        LP.pers.vistaPreviaAspecto(b.aspecto);
      }
    });
    function alIr() {
      window.removeEventListener("hashchange", alIr);
      LP.pers.vistaPreviaAspecto(null);
    } // sin guardar: vuelve lo guardado
    window.addEventListener("hashchange", alIr);

    el.querySelector("#pz-fabrica").onclick = function () {
      ui.confirmar(LP.t("pz.1a"), { titulo: LP.t("pz.17"), textoSi: LP.t("pz.17"), peligro: true }).then(function (si) {
        if (!si) return;
        var camposGuardados = b.campos;
        b = P.defecto();
        b.campos = camposGuardados;
        modoToque = "nuevo"; // volver a lo de fábrica no borra los campos personalizados (tienen su propia sección)
        visibles = b.vistas.inicio.slice();
        todasTarjetas = visibles.slice();
        logoRecibo = !!m.logoEnRecibo;
        P.vistaPreviaAspecto(b.aspecto);
        mostrar();
        ui.toast(LP.t("pz.1b"), { tipo: "info" });
      });
    };
    el.querySelector("#pz-guardar").onclick = function () {
      if (!LP.permisos.puede("config:empresa")) {
        ui.toast(LP.t("pz.1c"), { tipo: "aviso" });
        return;
      }
      var vacio = P.VOCABULARIO.filter(function (x) {
        return !b.vocabulario[x[0]].s;
      });
      if (vacio.length) {
        ui.toast(
          LP.t("pz.1d") +
            " " +
            vacio
              .map(function (x) {
                return x[1];
              })
              .join(", ") +
            ".",
          { tipo: "aviso" }
        );
        apartado = "vocabulario";
        mostrar();
        return;
      }
      b.vistas.inicio = todasTarjetas.filter(function (id) {
        return visibles.indexOf(id) >= 0;
      });
      var c = D.config(),
        nuevo = P.normalizar(b);
      c.personalizacion = nuevo;
      if (modoToque === "tradicional") c.modoToquePos = "tradicional";
      else delete c.modoToquePos;
      if (hayLogo && (c.marca || {}).logoEnRecibo !== logoRecibo) {
        c.marca = c.marca || {};
        c.marca.logoEnRecibo = logoRecibo;
      }
      D.guardarConfig(c);
      P.refrescar();
      var subida =
        LP.login && LP.login.activo && LP.login.subirPersonalizacion
          ? LP.login.subirPersonalizacion(true)
          : Promise.resolve(true);
      if (LP.login && LP.login.activo && LP.login.subirMarca && hayLogo) LP.login.subirMarca();
      subida.then(function (ok) {
        if (ok !== false) ui.toast(LP.t("pz.1e"));
      });
      window.removeEventListener("hashchange", alIr);
      ui.refrescar();
    };
  }

  return { pintar: pintar };
})();
