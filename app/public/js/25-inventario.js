/* =====================================================================
   25-inventario.js — Inventario y gestión de recursos
   Rutas: #/inventario (existencias) · /movimientos · /faltantes · /recursos
   Toda entrada/salida queda como "movimiento" (LP.datos.movimientos()).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC,
    C = LP.comun;
  var POR_PAGINA = 50;
  var PESTANAS = LP.i18n.vivo(function () {
    return [
      ["existencias", LP.t("cat.1b")],
      ["movimientos", LP.t("inv.1")],
      ["faltantes", LP.t("inv.2")],
      ["recursos", LP.t("inv.3")],
    ];
  });
  var TIPOS = LP.i18n.vivo(function () {
    return {
      entrada: [LP.t("inv.4"), "ok"],
      venta: [LP.t("sy.w"), "info"],
      ajuste: [LP.t("inv.5"), "aviso"],
      devolucion: [LP.t("inv.6"), "naranja"],
      anulacion: [LP.t("sy.y"), "neutro"],
      saldo: [LP.t("inv.saldo"), "neutro"],
    };
  });
  var fx = { q: "", cat: "", solo: "" },
    pagX = 0;
  var fm = { q: "", tipo: "", desde: "", hasta: "" },
    pagM = 0;

  LP.pantallas.inventario = {
    render: function (el, args) {
      var tab = args[0] || "existencias";
      ui.encabezado(
        LP.t("sy.12"),
        LP.t("inv.7") + " " + LP.voc("unidad", { plural: true }) + " " + LP.t("inv.8"),
        '<button type="button" class="btn btn-primario" data-a="recibir">' +
          IC.descargar +
          LP.t("inv.9") +
          "</button>" +
          '<button type="button" class="btn" data-a="ajuste">' +
          LP.t("inv.a") +
          '</button><button type="button" class="btn" data-a="devolucion">' +
          LP.t("inv.6") +
          "</button>",
        function (b, a) {
          if (a === "recibir") recibir();
          else if (a === "ajuste") ajuste();
          else if (a === "devolucion") devolucion();
        }
      );
      el.innerHTML =
        '<div class="pestanas" role="tablist">' +
        PESTANAS.map(function (p) {
          return (
            '<button type="button" role="tab" class="' +
            (p[0] === tab ? "activo" : "") +
            '" data-tab="' +
            p[0] +
            '">' +
            esc(p[1]) +
            "</button>"
          );
        }).join("") +
        '</div><div id="inv-cuerpo"></div>';
      ui.al(el, "click", "[data-tab]", function (b) {
        ui.ir("inventario/" + b.getAttribute("data-tab"));
      });
      var cuerpo = el.querySelector("#inv-cuerpo");
      if (tab === "movimientos") movimientos(cuerpo);
      else if (tab === "faltantes") faltantes(cuerpo);
      else if (tab === "recursos") recursos(cuerpo);
      else existencias(cuerpo);
    },
  };

  /* ---------------- Existencias ---------------- */
  function existencias(el) {
    var cfg = D.config();
    var valorTotal = 0,
      cajasTotal = 0;
    D.productos().forEach(function (p) {
      p.variantes.forEach(function (v) {
        var e = v.existencias || 0;
        if (e > 0) {
          cajasTotal += e;
          if (v.costo) valorTotal += e * v.costo;
        }
      });
    });
    el.innerHTML =
      (D.controlInventario() ? "" : '<div class="aviso-caja info mb">' + LP.t("inv.b") + "</div>") +
      '<div class="rejilla r3 mb"><div class="tarjeta indicador"><span class="etq">' +
      LP.t("inv.c") +
      '</span><span class="valor">' +
      cajasTotal +
      "</span></div>" +
      '<div class="tarjeta indicador col-costo"><span class="etq">' +
      LP.t("inv.d") +
      '</span><span class="valor">' +
      U.dinero(valorTotal) +
      '</span><span class="det">' +
      LP.t("inv.e") +
      "</span></div>" +
      '<a class="tarjeta indicador" href="#/inventario/faltantes"><span class="etq">' +
      LP.t("inv.f") +
      '</span><span class="valor' +
      (D.faltantes().length ? " ambar" : "") +
      '">' +
      D.faltantes().length +
      "</span></a></div>" +
      '<div class="fila" style="flex-wrap:nowrap"><div class="buscador" style="flex:1">' +
      IC.buscar +
      '<input type="search" id="ix-q" placeholder="' +
      esc(LP.t("inv.g")) +
      '" value="' +
      esc(fx.q) +
      '"></div></div>' +
      '<div class="chips mt-s" id="ix-f"><select class="chip" data-f="cat" aria-label="' +
      esc(LP.t("com.l")) +
      '">' +
      ui.opciones(cfg.categorias, fx.cat, LP.t("inv.h")) +
      "</select>" +
      '<select class="chip" data-f="solo" aria-label="' +
      esc(LP.t("login.n")) +
      '">' +
      ui.opciones(
        [
          { v: "con", t: LP.t("lista.n") },
          { v: "bajo", t: LP.t("inv.i") },
          { v: "neg", t: LP.t("inv.j") },
        ],
        fx.solo,
        LP.t("inv.k")
      ) +
      "</select></div>" +
      '<div class="tarjeta mt" id="ix-tabla"></div>';
    el.prepend(
      C.filaAyudas([
        ["invExistencias", LP.t("ayuda.invExistencias.t")],
        ["invMinimo", LP.t("ayuda.invMinimo.t")],
        ["invMovimientos", LP.t("ayuda.invMovimientos.t")],
      ])
    );
    function pintar() {
      var r = [];
      D.productos().forEach(function (p) {
        if (fx.cat && p.categoria !== fx.cat) return;
        p.variantes.forEach(function (v) {
          if (v.activo === false || p.activo === false) return;
          var e = v.existencias || 0;
          if (fx.solo === "con" && e <= 0) return;
          var st = D.estadoStock(v);
          if (fx.solo === "bajo" && st !== "agotado" && st !== "bajo" && st !== "negativo") return;
          if (fx.solo === "neg" && e >= 0) return;
          if (fx.q && !U.coincide(p.nombre + " " + v.tamano + " " + v.sabor + " " + v.sku, fx.q)) return;
          r.push({ p: p, v: v });
        });
      });
      var trozo = r.slice(pagX * POR_PAGINA, (pagX + 1) * POR_PAGINA);
      el.querySelector("#ix-tabla").innerHTML = r.length
        ? '<p class="sub mb">' +
          U.plural(r.length, LP.t("lista.p"), LP.t("pl.presentaciones")) +
          '</p><div class="tabla-env"><table class="tabla"><thead><tr><th>' +
          LP.t("pers.c") +
          '</th><th class="num">' +
          LP.t("cat.1b") +
          '</th><th class="num ocultar-movil">' +
          LP.t("ini.p") +
          '</th><th class="num ocultar-movil col-costo">' +
          LP.t("inv.l") +
          '</th><th class="num ocultar-movil col-costo">' +
          LP.t("inv.m") +
          "</th><th>" +
          LP.t("asis.f") +
          "</th><th></th></tr></thead><tbody>" +
          trozo
            .map(function (x) {
              var e = x.v.existencias || 0;
              var est = C.insigniaStock(x.v);
              return (
                '<tr><td><div class="nombre-fila">' +
                esc(x.p.nombre) +
                '</div><div class="sub">' +
                esc(C.etiquetaVariante(x.v)) +
                "</div></td>" +
                '<td class="num negrita' +
                (e < 0 ? " rojo" : "") +
                '">' +
                e +
                '</td><td class="num ocultar-movil">' +
                (x.v.minimo || 0) +
                '</td><td class="num ocultar-movil">' +
                (x.v.costo ? U.dinero(x.v.costo) : "—") +
                "</td>" +
                '<td class="num ocultar-movil">' +
                (x.v.costo && e > 0 ? U.dinero(x.v.costo * e) : "—") +
                "</td><td>" +
                est +
                "</td>" +
                '<td><button type="button" class="btn btn-chico" data-ajustar="' +
                esc(x.v.id) +
                '">' +
                LP.t("inv.n") +
                "</button></td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div>" +
          C.paginador(pagX, r.length, POR_PAGINA)
        : "";
      if (!r.length)
        el.querySelector("#ix-tabla").replaceChildren(
          C.vacioListado(
            !!(fx.q || fx.cat || fx.solo),
            { icono: "caja", titulo: LP.t("vacio.inv.t"), texto: LP.t("vacio.inv.x") },
            function () {
              fx.q = fx.cat = fx.solo = "";
              el.querySelector("#ix-q").value = "";
              el.querySelectorAll("#ix-f select").forEach(function (s) {
                s.value = "";
              });
              pagX = 0;
              pintar();
            }
          )
        );
    }
    el.querySelector("#ix-q").addEventListener(
      "input",
      U.debounce(function (ev) {
        fx.q = ev.target.value;
        pagX = 0;
        pintar();
      }, 150)
    );
    el.querySelector("#ix-f").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f");
      if (f) {
        fx[f] = ev.target.value;
        pagX = 0;
        pintar();
      }
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      pagX = +b.getAttribute("data-pagina");
      pintar();
    });
    ui.al(el, "click", "[data-ajustar]", function (b) {
      ajuste(D.variante(b.getAttribute("data-ajustar")));
    });
    pintar();
  }

  /* ---------------- Recibir mercancía (varias líneas) ---------------- */
  function recibir() {
    var lineas = [];
    var m = ui.modal({
      titulo: LP.t("inv.9"),
      tam: "grande",
      html:
        '<div class="campo"><label for="rm-nota">' +
        LP.t("inv.r") +
        '</label><input id="rm-nota" placeholder="' +
        esc(LP.t("inv.s")) +
        '" value=""></div>' +
        '<div class="fila-entre mt"><p class="seccion-titulo" style="margin:0">' +
        LP.t("inv.t") +
        '</p><button type="button" class="btn btn-azul" id="rm-agregar">' +
        IC.mas +
        LP.t("inv.u") +
        "</button></div>" +
        '<div id="rm-lineas" class="mt-s"></div>',
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("inv.v"),
          clase: "btn-primario",
          id: "rm-guardar",
          accion: function (el) {
            var validas = lineas.filter(function (l) {
              return l.cajas > 0;
            });
            if (!validas.length) {
              ui.toast(LP.t("inv.w"), { tipo: "aviso" });
              return false;
            }
            D.recibirMercancia(validas, el.querySelector("#rm-nota").value.trim());
            ui.toast(
              LP.t("inv.x") +
                " " +
                U.plural(
                  validas.reduce(function (s, l) {
                    return s + l.cajas;
                  }, 0),
                  LP.t("pl.caja"),
                  LP.t("pl.cajas")
                )
            );
            ui.refrescar();
          },
        },
      ],
    });
    function pintar() {
      var c = m.el.querySelector("#rm-lineas");
      c.innerHTML = lineas.length
        ? '<div class="tabla-env"><table class="tabla tabla-variantes"><thead><tr><th>' +
          LP.t("pers.c") +
          "</th><th>" +
          LP.t("pers.5") +
          '</th><th class="col-costo">' +
          LP.t("inv.y") +
          "</th><th></th></tr></thead><tbody>" +
          lineas
            .map(function (l, i) {
              var x = D.variante(l.varianteId);
              return (
                '<tr><td><div class="nombre-fila">' +
                esc(x.producto.nombre) +
                '</div><div class="sub">' +
                esc(C.etiquetaVariante(x.variante)) +
                " " +
                LP.t("inv.z") +
                " " +
                (x.variante.existencias || 0) +
                "</div></td>" +
                '<td class="c-num"><input data-i="' +
                i +
                '" data-k="cajas" inputmode="numeric" value="' +
                (l.cajas || "") +
                '" aria-label="' +
                esc(LP.t("inv.caj")) +
                '"></td>' +
                '<td class="c-dinero col-costo"><input data-i="' +
                i +
                '" data-k="costo" inputmode="decimal" value="' +
                (l.costo !== null && l.costo !== undefined ? U.centavosATexto(l.costo) : "") +
                '" aria-label="' +
                esc(LP.t("inv.cost")) +
                '"></td>' +
                '<td><button type="button" class="btn-icono peligro" data-q="' +
                i +
                '" aria-label="' +
                esc(LP.t("inv.quit")) +
                '">' +
                IC.basura +
                "</button></td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div>"
        : '<p class="sub">' + LP.t("inv.10") + "</p>";
    }
    m.el.querySelector("#rm-lineas").addEventListener("input", function (ev) {
      var i = ev.target.getAttribute("data-i");
      if (i === null) return;
      var l = lineas[+i];
      if (ev.target.getAttribute("data-k") === "cajas") l.cajas = Math.max(0, U.aEntero(ev.target.value) || 0);
      else {
        var c = U.aCentavos(ev.target.value);
        l.costo = c === null ? null : c;
      }
    });
    ui.al(m.el, "click", "[data-q]", function (b) {
      lineas.splice(+b.getAttribute("data-q"), 1);
      pintar();
    });
    m.el.querySelector("#rm-agregar").onclick = function () {
      C.elegirVariante({
        titulo: LP.t("inv.11"),
        filtro: function (p, v) {
          return v.activo !== false;
        },
        alElegir: function (x) {
          var ya = lineas.filter(function (l) {
            return l.varianteId === x.variante.id;
          })[0];
          if (!ya)
            lineas.push({
              varianteId: x.variante.id,
              cajas: 1,
              costo: x.variante.costo !== undefined ? x.variante.costo : null,
            });
          pintar();
          var ins = m.el.querySelectorAll('[data-k="cajas"]');
          var foco = ins[ya ? lineas.indexOf(ya) : ins.length - 1];
          if (foco) {
            foco.focus();
            foco.select();
          }
        },
      });
    };
    pintar();
  }

  /* ---------------- Ajuste por conteo físico ---------------- */
  function ajuste(xInicial) {
    function abrir(x) {
      ui.modal({
        titulo: LP.t("inv.12"),
        html:
          '<p class="negrita">' +
          esc(D.descripcion(x.producto, x.variante)) +
          '</p><p class="sub">' +
          LP.t("inv.13") +
          " <b>" +
          (x.variante.existencias || 0) +
          "</b> " +
          LP.t("inv.25") +
          "</p>" +
          '<div class="campo mt"><label for="aj-conteo">' +
          LP.t("inv.14") +
          '</label><input id="aj-conteo" inputmode="numeric" data-autofocus></div>' +
          '<div class="campo mt"><label for="aj-nota">' +
          LP.t("inv.15") +
          '</label><input id="aj-nota" placeholder="' +
          esc(LP.t("inv.16")) +
          '"></div>',
        botones: [
          { texto: LP.t("app.a") },
          {
            texto: LP.t("inv.17"),
            clase: "btn-primario",
            accion: function (el) {
              var n = U.aEntero(el.querySelector("#aj-conteo").value);
              if (n === null || n < 0) {
                ui.toast(LP.t("inv.18"), { tipo: "aviso" });
                return false;
              }
              var mv = D.ajustarExistencia(x.variante.id, n, el.querySelector("#aj-nota").value.trim());
              ui.toast(
                LP.t("inv.19") + " " + n + " " + LP.t("fx.diferencia", { d: (mv.cajas > 0 ? "+" : "") + mv.cajas })
              );
              ui.refrescar();
            },
          },
        ],
      });
    }
    if (xInicial) abrir(xInicial);
    else C.elegirVariante({ titulo: LP.t("inv.1a"), alElegir: abrir });
  }

  /* ---------------- Devolución ---------------- */
  function devolucion() {
    C.elegirVariante({
      titulo: LP.t("inv.1b"),
      alElegir: function (x) {
        ui.modal({
          titulo: LP.t("inv.1c"),
          html:
            '<p class="negrita">' +
            esc(D.descripcion(x.producto, x.variante)) +
            "</p>" +
            '<div class="campo mt"><label for="dv-cajas">' +
            LP.t("inv.1d") +
            '</label><input id="dv-cajas" inputmode="numeric" data-autofocus></div>' +
            '<div class="campo mt"><label for="dv-nota">' +
            LP.t("inv.1e") +
            '</label><input id="dv-nota" placeholder="' +
            esc(LP.t("inv.1f")) +
            '"></div>',
          botones: [
            { texto: LP.t("app.a") },
            {
              texto: LP.t("inv.1g"),
              clase: "btn-primario",
              accion: function (el) {
                var n = U.aEntero(el.querySelector("#dv-cajas").value);
                if (!n || n < 1) {
                  ui.toast(LP.t("inv.1h"), { tipo: "aviso" });
                  return false;
                }
                D.devolucion(x.variante.id, n, el.querySelector("#dv-nota").value.trim());
                ui.toast(LP.t("inv.1i") + U.plural(n, LP.t("pl.caja"), LP.t("pl.cajas")));
                ui.refrescar();
              },
            },
          ],
        });
      },
    });
  }

  /* ---------------- Movimientos ---------------- */
  function movimientos(el) {
    el.innerHTML =
      (LP.syncEntidad && LP.syncEntidad.avisoHistorial ? LP.syncEntidad.avisoHistorial(fm.desde) : "") +
      '<div class="buscador">' +
      IC.buscar +
      '<input type="search" id="im-q" placeholder="' +
      esc(LP.t("inv.1j")) +
      '" value="' +
      esc(fm.q) +
      '"></div>' +
      '<div class="chips mt-s" id="im-f"><select class="chip" data-f="tipo" aria-label="' +
      esc(LP.t("ven.7")) +
      '">' +
      ui.opciones(
        Object.keys(TIPOS).map(function (k) {
          return { v: k, t: TIPOS[k][0] };
        }),
        fm.tipo,
        LP.t("ven.8")
      ) +
      "</select>" +
      '<label class="chip">' +
      LP.t("com.4") +
      ' <input type="date" data-f="desde" value="' +
      esc(fm.desde) +
      '" style="border:0;background:transparent;min-height:40px"></label>' +
      '<label class="chip">' +
      LP.t("ven.2") +
      ' <input type="date" data-f="hasta" value="' +
      esc(fm.hasta) +
      '" style="border:0;background:transparent;min-height:40px"></label></div>' +
      '<div class="tarjeta mt" id="im-tabla"></div>';
    el.prepend(C.filaAyudas([["invMovimientos", LP.t("ayuda.invMovimientos.t")]]));
    function pintar() {
      var r = D.movimientos()
        .filter(function (m) {
          var d = U.fechaClave(m.fecha);
          if (fm.tipo && m.tipo !== fm.tipo) return false;
          if (fm.desde && d < fm.desde) return false;
          if (fm.hasta && d > fm.hasta) return false;
          if (fm.q) {
            var x = D.variante(m.varianteId);
            if (!U.coincide((x ? D.descripcion(x.producto, x.variante) : "") + " " + m.nota, fm.q)) return false;
          }
          return true;
        })
        .slice()
        .reverse();
      var trozo = r.slice(pagM * POR_PAGINA, (pagM + 1) * POR_PAGINA);
      el.querySelector("#im-tabla").innerHTML = r.length
        ? '<div class="tabla-env"><table class="tabla"><thead><tr><th>' +
          LP.t("pos.q") +
          "</th><th>" +
          LP.t("pers.c") +
          "</th><th>" +
          LP.t("ven.7") +
          '</th><th class="num">' +
          LP.t("pers.5") +
          '</th><th class="ocultar-movil">' +
          LP.t("inv.15") +
          "</th></tr></thead><tbody>" +
          trozo
            .map(function (m) {
              var x = D.variante(m.varianteId),
                t = TIPOS[m.tipo] || [m.tipo, "neutro"];
              return (
                "<tr><td>" +
                esc(U.fechaCorta(m.fecha)) +
                '<div class="sub">' +
                esc(U.hora(m.fecha)) +
                "</div></td><td>" +
                esc(x ? D.descripcion(x.producto, x.variante) : LP.t("inv.pb")) +
                '<div class="sub solo-movil">' +
                esc(m.nota) +
                "</div></td>" +
                "<td>" +
                ui.insignia(t[0], t[1]) +
                '</td><td class="num negrita ' +
                (m.cajas < 0 ? "rojo" : "verde") +
                '">' +
                (m.cajas > 0 ? "+" : "") +
                m.cajas +
                '</td><td class="ocultar-movil sub">' +
                esc(m.nota) +
                "</td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div>" +
          C.paginador(pagM, r.length, POR_PAGINA)
        : "";
      if (!r.length)
        el.querySelector("#im-tabla").replaceChildren(
          C.vacioListado(
            !!(fm.q || fm.tipo || fm.desde || fm.hasta),
            { icono: "caja", titulo: LP.t("vacio.mov.t"), texto: LP.t("vacio.mov.x") },
            function () {
              fm.q = fm.tipo = fm.desde = fm.hasta = "";
              el.querySelector("#im-q").value = "";
              el.querySelectorAll("#im-f select, #im-f input").forEach(function (s) {
                s.value = "";
              });
              pagM = 0;
              pintar();
            }
          )
        );
    }
    el.querySelector("#im-q").addEventListener(
      "input",
      U.debounce(function (ev) {
        fm.q = ev.target.value;
        pagM = 0;
        pintar();
      }, 150)
    );
    el.querySelector("#im-f").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f");
      if (f) {
        fm[f] = ev.target.value;
        pagM = 0;
        pintar();
      }
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      pagM = +b.getAttribute("data-pagina");
      pintar();
    });
    pintar();
  }

  /* ---------------- Faltantes ---------------- */
  function faltantes(el) {
    var r = D.faltantes();
    el.innerHTML =
      '<div class="grupo-botones mb"><button type="button" class="btn" data-a="csv"' +
      (r.length ? "" : " disabled") +
      ">" +
      IC.descargar +
      LP.t("inv.1m") +
      '</button><button type="button" class="btn" data-a="imprimir"' +
      (r.length ? "" : " disabled") +
      ">" +
      IC.imprimir +
      LP.t("inv.1n") +
      "</button></div>" +
      '<div class="tarjeta">' +
      (r.length
        ? '<div class="tabla-env"><table class="tabla"><thead><tr><th>' +
          LP.t("pers.c") +
          '</th><th class="num">' +
          LP.t("inv.1o") +
          '</th><th class="num">' +
          LP.t("ini.p") +
          '</th><th class="num">' +
          LP.t("inv.1p") +
          '</th><th class="num ocultar-movil">' +
          LP.t("inv.l") +
          "</th></tr></thead><tbody>" +
          r
            .map(function (x) {
              var e = x.variante.existencias || 0;
              return (
                '<tr><td><div class="nombre-fila">' +
                esc(x.producto.nombre) +
                '</div><div class="sub">' +
                esc(C.etiquetaVariante(x.variante)) +
                '</div></td><td class="num negrita' +
                (e < 0 ? " rojo" : "") +
                '">' +
                e +
                '</td><td class="num">' +
                (x.variante.minimo || 0) +
                '</td><td class="num negrita">' +
                Math.max(x.falta, e < 0 ? -e : 0) +
                '</td><td class="num ocultar-movil">' +
                (x.variante.costo ? U.dinero(x.variante.costo) : "—") +
                "</td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div>"
        : "") +
      "</div>";
    if (!r.length)
      el.querySelector(".tarjeta").append(
        C.vacio({ icono: "caja", titulo: LP.t("vacio.falt.t"), texto: LP.t("vacio.falt.x") })
      );
    function filas() {
      return r.map(function (x) {
        var e = x.variante.existencias || 0;
        return [
          x.producto.categoria,
          x.producto.nombre,
          C.etiquetaVariante(x.variante),
          e,
          x.variante.minimo || 0,
          Math.max(x.falta, e < 0 ? -e : 0),
          x.variante.costo ? U.centavosATexto(x.variante.costo) : "",
        ];
      });
    }
    ui.al(el, "click", "[data-a]", function (b) {
      if (b.getAttribute("data-a") === "csv") {
        U.descargar(
          "faltantes-" + U.hoy() + ".csv",
          U.escribirCSV(
            [
              [
                LP.t("com.l"),
                LP.t("pers.c"),
                LP.t("sy.11"),
                LP.t("inv.1o"),
                LP.t("ini.p"),
                LP.t("inv.1p"),
                LP.t("inv.l"),
              ],
            ].concat(filas())
          ),
          "text/csv;charset=utf-8"
        );
        ui.toast(LP.t("inv.1s"));
      } else {
        LP.impresion.hojaCarta(
          LP.t("inv.2"),
          "<table><tr><th>" +
            LP.t("com.l") +
            "</th><th>" +
            LP.t("pers.c") +
            "</th><th>" +
            LP.t("sy.11") +
            "</th><th class=n>" +
            LP.t("inv.1o") +
            "</th><th class=n>" +
            LP.t("ini.p") +
            "</th><th class=n>" +
            LP.t("inv.1p") +
            "</th><th>✓</th></tr>" +
            filas()
              .map(function (f) {
                return (
                  "<tr><td>" +
                  esc(f[0]) +
                  "</td><td>" +
                  esc(f[1]) +
                  "</td><td>" +
                  esc(f[2]) +
                  "</td><td class=n>" +
                  f[3] +
                  "</td><td class=n>" +
                  f[4] +
                  "</td><td class=n><b>" +
                  f[5] +
                  "</b></td><td style='width:40px'></td></tr>"
                );
              })
              .join("") +
            "</table>"
        );
      }
    });
  }

  /* ---------------- Recursos: camiones y vendedores ---------------- */
  function recursos(el) {
    var cfg = D.config();
    var dias = [],
      f = U.hoy();
    if (!U.esDiaReparto(f)) f = U.proximoDiaHabil(f);
    for (var i = 0, nd = Math.max(5, U.diasReparto().length); i < nd; i++) {
      dias.push(f);
      f = U.proximoDiaHabil(f);
    }
    var h =
      '<div class="tarjeta"><div class="tarjeta-cab"><h3>' +
      LP.t("inv.1t") +
      '</h3><a class="btn btn-chico" href="#/config/camiones">' +
      LP.t("inv.1u") +
      "</a></div>" +
      ((cfg.camiones || []).length
        ? '<div class="tabla-env"><table class="tabla"><thead><tr><th>' +
          LP.t("sy.o") +
          "</th>" +
          dias
            .map(function (d) {
              return "<th>" + esc(U.nombreDiaCorto(U.diaSemana(d)) + " " + U.fechaCorta(d).slice(0, 5)) + "</th>";
            })
            .join("") +
          "</tr></thead><tbody>" +
          cfg.camiones
            .map(function (c) {
              return (
                '<tr><td class="nombre-fila">' +
                esc(c.nombre) +
                '<div class="sub">' +
                LP.t("inv.1v") +
                " " +
                c.capacidad +
                "</div></td>" +
                dias
                  .map(function (d) {
                    var n = D.cajasCamion(c.id, d);
                    var pct = c.capacidad ? (n * 100) / c.capacidad : 0;
                    return (
                      '<td style="min-width:110px"><a href="#/entregas?fecha=' +
                      d +
                      '" style="color:inherit;text-decoration:none"><div class="num negrita' +
                      (n > c.capacidad ? " rojo" : "") +
                      '">' +
                      n +
                      " / " +
                      c.capacidad +
                      (n > c.capacidad ? " " + LP.t("inv.1w") : "") +
                      "</div>" +
                      '<div class="barra-progreso' +
                      (n > c.capacidad ? " pasado" : pct > 90 ? " casi" : "") +
                      '"><div style="width:' +
                      Math.min(100, pct) +
                      '%"></div></div></a></td>'
                    );
                  })
                  .join("") +
                "</tr>"
              );
            })
            .join("") +
          "</tbody></table></div>"
        : '<p class="sub">' + LP.t("inv.1x") + "</p>") +
      "</div>";
    var hoy = U.hoy(),
      lunes = U.sumarDias(hoy, -(U.diaSemana(hoy) - 1));
    h +=
      '<div class="tarjeta"><div class="tarjeta-cab"><h3>' +
      LP.t("inv.1y") +
      '</h3><a class="btn btn-chico" href="#/config/vendedores">' +
      LP.t("inv.1z") +
      "</a></div>" +
      '<div class="tabla-env"><table class="tabla"><thead><tr><th>' +
      LP.t("pers.a") +
      '</th><th class="num">' +
      LP.t("panel.p") +
      '</th><th class="num">' +
      LP.t("inv.20") +
      '</th><th class="num">' +
      LP.t("inv.21") +
      '</th><th class="num">' +
      LP.t("inv.22") +
      '</th><th class="num">' +
      LP.t("inv.23") +
      "</th></tr></thead><tbody>" +
      cfg.vendedores
        .map(function (vn) {
          var vs = D.ventas().filter(function (v) {
            return v.tipo === "venta" && v.estado !== "anulada" && v.vendedor === vn && U.fechaClave(v.fecha) >= lunes;
          });
          var vh = vs.filter(function (v) {
            return U.fechaClave(v.fecha) === hoy;
          });
          return (
            '<tr><td class="nombre-fila">' +
            esc(vn) +
            (vn === cfg.vendedorActual ? " " + ui.insignia(LP.t("inv.24"), "naranja") : "") +
            '</td><td class="num negrita">' +
            U.dinero(
              vh.reduce(function (s, v) {
                return s + v.total;
              }, 0)
            ) +
            '</td><td class="num">' +
            vh.length +
            '</td><td class="num negrita">' +
            U.dinero(
              vs.reduce(function (s, v) {
                return s + v.total;
              }, 0)
            ) +
            '</td><td class="num">' +
            vs.length +
            '</td><td class="num">' +
            vs.reduce(function (s, v) {
              return s + D.cajasVenta(v);
            }, 0) +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div></div>";
    el.innerHTML = h;
  }

  LP.inventarioUI = { recibir: recibir, ajuste: ajuste, devolucion: devolucion };
})();
