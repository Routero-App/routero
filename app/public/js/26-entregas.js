/* =====================================================================
   26-entregas.js — Entregas por día y camión
   Rutas: #/entregas y #/entregas/chofer (fecha=YYYY-MM-DD opcional)
   Estados: pendiente → en_camino → entregado | no_entregado (reponer otro día)
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC;
  var fecha = null,
    zona = "",
    camionChofer = "";

  LP.pantallas.entregas = {
    render: function (el, args, q) {
      el.modoChofer = args[0] === "chofer";
      var fechaRuta = q.fecha && /^\d{4}-\d{2}-\d{2}$/.test(q.fecha) ? q.fecha : "";
      if (el.modoChofer) el.fechaChofer = fechaRuta || U.hoy();
      else if (fechaRuta) fecha = fechaRuta;
      if (!fecha) fecha = U.proximoDiaHabil(U.hoy());
      pintar(el);
    },
  };

  function pintar(el) {
    var cfg = D.config();
    if (el.modoChofer) {
      pintarChofer(el, cfg.camiones || []);
      enlazar(el);
      return;
    }
    var todas = D.ventas().filter(function (v) {
      return v.tipo === "venta" && v.estado !== "anulada" && v.entrega && v.entrega.fecha === fecha;
    });
    var entregadas = todas.filter(function (v) {
      return v.entrega.estado === "entregado";
    }).length;
    var zonasDia = cfg.zonas.filter(function (z) {
      return D.zonaSaleEseDia(z, fecha);
    });
    ui.encabezado(
      LP.t("perm.n"),
      U.fechaLarga(fecha) +
        " · " +
        U.plural(todas.length, LP.voc("pedido"), LP.voc("pedido", { plural: true })) +
        " · " +
        U.plural(entregadas, LP.t("pl.entregado"), LP.t("pl.entregados")) +
        (!U.esDiaReparto(fecha)
          ? " " + LP.t("ent.1")
          : " " + LP.t("ent.2") + " " + (zonasDia.join(", ") || LP.t("fx.ninguna")))
    );
    var hoy = U.hoy();
    var h =
      (LP.syncEntidad && LP.syncEntidad.avisoHistorial ? LP.syncEntidad.avisoHistorial(fecha) : "") +
      '<div class="fila mb">' +
      '<button type="button" class="btn" data-a="dia" data-d="-1" aria-label="' +
      esc(LP.t("ent.3")) +
      '">' +
      IC.atras +
      "</button>" +
      '<input type="date" class="entrada" id="en-fecha" value="' +
      esc(fecha) +
      '" style="width:auto" aria-label="' +
      esc(LP.t("ent.fec")) +
      '">' +
      '<button type="button" class="btn" data-a="dia" data-d="1" aria-label="' +
      esc(LP.t("ent.4")) +
      '" style="transform:scaleX(-1)">' +
      IC.atras +
      "</button>" +
      '<button type="button" class="btn' +
      (fecha === hoy ? " btn-azul" : "") +
      '" data-a="hoy">' +
      LP.t("panel.p") +
      "</button>" +
      '<button type="button" class="btn' +
      (fecha === U.proximoDiaHabil(hoy) ? " btn-azul" : "") +
      '" data-a="proximo">' +
      LP.t("ent.5") +
      "</button>" +
      '<select class="chip" id="en-zona" aria-label="' +
      esc(LP.t("imp.y")) +
      '">' +
      ui.opciones(cfg.zonas, zona, LP.t("ven.3")) +
      "</select>" +
      '<a class="btn" href="#/entregas/chofer">' +
      IC.camion +
      esc(modoChofer()) +
      "</a></div>";

    var grupos = (cfg.camiones || []).map(function (c) {
      return { id: c.id, nombre: c.nombre, capacidad: c.capacidad };
    });
    grupos.push({ id: "", nombre: LP.t("app.r"), capacidad: 0 });
    h +=
      '<div class="columnas-camiones">' +
      grupos
        .map(function (g) {
          var paradas = D.paradas(fecha, g.id);
          if (!g.id && !paradas.length) return "";
          var cajas = paradas.reduce(function (s, v) {
            return s + D.cajasVenta(v);
          }, 0);
          var cobrar = paradas.reduce(function (s, v) {
            return s + Math.max(0, D.saldoVenta(v));
          }, 0);
          var visibles = paradas.filter(function (v) {
            return !zona || v.cliente.zona === zona;
          });
          var pasado = g.capacidad && cajas > g.capacidad;
          return (
            '<div class="tarjeta" data-camion="' +
            esc(g.id) +
            '"><div class="tarjeta-cab"><h3>' +
            IC.camion +
            " " +
            esc(g.nombre) +
            "</h3>" +
            ui.insignia(U.plural(paradas.length, LP.t("pl.parada"), LP.t("pl.paradas")), "neutro") +
            "</div>" +
            (g.id
              ? '<div class="fila-entre sub"><span>' +
                LP.t("ent.7") +
                ' <b class="num' +
                (pasado ? " rojo" : "") +
                '">' +
                cajas +
                " / " +
                g.capacidad +
                "</b>" +
                (pasado
                  ? ' <span class="rojo negrita">' + LP.t("ent.8") + " " + (cajas - g.capacidad) + "</span>"
                  : "") +
                "</span><span>" +
                LP.t("ent.9") +
                ' <b class="num">' +
                U.dinero(cobrar) +
                "</b></span></div>" +
                '<div class="barra-progreso mt-s' +
                (pasado ? " pasado" : cajas > g.capacidad * 0.9 ? " casi" : "") +
                '"><div style="width:' +
                Math.min(100, g.capacidad ? (cajas * 100) / g.capacidad : 0) +
                '%"></div></div>' +
                '<div class="grupo-botones mt"><button type="button" class="btn btn-chico" data-a="ruta" data-c="' +
                esc(g.id) +
                '"' +
                (paradas.length ? "" : " disabled") +
                ">" +
                IC.imprimir +
                LP.t("imp.12") +
                "</button>" +
                '<button type="button" class="btn btn-chico" data-a="ruta-carta" data-c="' +
                esc(g.id) +
                '"' +
                (paradas.length ? "" : " disabled") +
                ">" +
                LP.t("ent.a") +
                "</button>" +
                '<button type="button" class="btn btn-chico" data-a="carga" data-c="' +
                esc(g.id) +
                '"' +
                (paradas.length ? "" : " disabled") +
                ">" +
                IC.inventario +
                LP.t("imp.16") +
                "</button>" +
                '<button type="button" class="btn btn-chico" data-a="carga-carta" data-c="' +
                esc(g.id) +
                '"' +
                (paradas.length ? "" : " disabled") +
                ">" +
                LP.t("ent.b") +
                "</button></div>"
              : '<p class="sub">' + LP.t("ent.c") + "</p>") +
            '<div class="mt">' +
            (visibles.length
              ? visibles
                  .map(function (v) {
                    return parada(v, paradas.indexOf(v), paradas.length);
                  })
                  .join("")
              : '<p class="sub">' + (paradas.length ? LP.t("ent.d") : LP.t("ent.e")) + "</p>") +
            "</div></div>"
          );
        })
        .join("") +
      "</div>";
    el.innerHTML = h;
    var barraEnt = el.querySelector(".fila.mb");
    if (barraEnt && LP.guia && LP.guia.botonPanel) {
      barraEnt.appendChild(LP.guia.botonPanel("entTablero", LP.t("perm.n")));
    }
    el.prepend(LP.comun.filaAyudas([["entEstados", LP.t("ayuda.entEstados.t")]]));
    if (!todas.length) {
      var tarjetaVacia = document.createElement("div");
      tarjetaVacia.className = "tarjeta mt";
      tarjetaVacia.append(
        LP.comun.vacio({
          icono: "camion",
          titulo: LP.t("vacio.ent.t"),
          texto: LP.t("vacio.ent.x"),
          accion: { texto: LP.t("ini.1"), href: "#/pos/nueva" },
        })
      );
      el.append(tarjetaVacia);
    }
    enlazar(el);
  }

  // Preferencias de presentación: no conceden permisos ni cambian el orden guardado.
  function modoChofer() {
    return LP.t("fx.modo", { x: LP.voc("chofer", { mayus: LP.i18n.idioma() !== "es" }) });
  }
  function vistaRuta() {
    return LP.pers.vistaRuta(); // personalización de la empresa; con config.vistas.ruta de antes como respaldo
  }
  function campoRuta(modoChofer, k) {
    return !modoChofer || vistaRuta().campos[k];
  }
  function listaChofer(paradas, vista) {
    if (vista.modo !== "zona") return paradas;
    var zonas = D.config().zonas || [];
    // El orden de zonas de la empresa manda; zonas desconocidas al final, sin alterar las paradas de cada zona.
    return paradas
      .map(function (v, i) {
        return { venta: v, orden: i, zona: String(v.cliente.zona || "") };
      })
      .sort(function (a, b) {
        var ai = zonas.indexOf(a.zona),
          bi = zonas.indexOf(b.zona);
        if (ai < 0) ai = zonas.length;
        if (bi < 0) bi = zonas.length;
        return ai - bi || a.zona.localeCompare(b.zona) || a.orden - b.orden;
      })
      .map(function (x) {
        return x.venta;
      });
  }
  function pintarChofer(el, camiones) {
    var fechaRuta = el.fechaChofer;
    if (
      !camiones.some(function (c) {
        return c.id === camionChofer;
      })
    )
      camionChofer = camiones.length ? camiones[0].id : "";
    var paradas = camionChofer ? D.paradas(fechaRuta, camionChofer) : [];
    var vista = vistaRuta(),
      cfg = D.config();
    var camionActual =
      camiones.filter(function (c) {
        return c.id === camionChofer;
      })[0] || null; // para las bases de salida y estacionamiento
    paradas = listaChofer(paradas, vista);
    var entregadas = paradas.filter(function (v) {
      return v.entrega.estado === "entregado";
    }).length;
    ui.encabezado(
      modoChofer(),
      U.fechaLarga(fechaRuta) + " · " + LP.t.plural("fx.paradasEntregadas", paradas.length, { done: entregadas })
    );
    el.innerHTML =
      '<div class="fila mb"><a class="btn" href="#/entregas">' +
      IC.atras +
      LP.t("perm.n") +
      "</a>" +
      '<input type="date" class="entrada" id="en-fecha" value="' +
      esc(fechaRuta) +
      '" style="width:auto" aria-label="' +
      esc(LP.t("ent.fec")) +
      '">' +
      '<a class="btn' +
      (fechaRuta === U.hoy() ? " btn-azul" : "") +
      '" href="#/entregas/chofer">' +
      LP.t("panel.p") +
      "</a>" +
      '<select class="chip" id="en-camion-chofer" aria-label="' +
      esc(LP.voc("vehiculo", { mayus: true })) +
      '"' +
      (camiones.length ? "" : " disabled") +
      ">" +
      ui.opciones(
        camiones.map(function (c) {
          return { v: c.id, t: c.nombre };
        }),
        camionChofer,
        camiones.length ? undefined : LP.t("app.7") + " " + LP.voc("vehiculo", { plural: true })
      ) +
      "</select></div>" +
      '<div class="tarjeta" data-ruta-vista="' +
      vista.modo +
      '">' +
      (paradas.length && LP.bases ? LP.bases.tarjetaRuta(cfg, camionActual, "salida") : "") +
      (paradas.length
        ? paradas
            .map(function (v, i) {
              var z = String(v.cliente.zona || ""),
                anterior = i ? String(paradas[i - 1].cliente.zona || "") : null;
              var cabecera =
                vista.modo === "zona" && z !== anterior
                  ? '<h3 class="mt" data-ruta-zona>' + esc(z || LP.t("ven.o")) + "</h3>"
                  : "";
              return cabecera + parada(v, i, paradas.length, true);
            })
            .join("") + (LP.bases ? LP.bases.tarjetaRuta(cfg, camionActual, "estacionamiento") : "")
        : "") +
      "</div>";
    el.prepend(LP.comun.filaAyudas([["entEstados", LP.t("ayuda.entEstados.t")]]));
    if (!paradas.length)
      el.querySelector("[data-ruta-vista]").append(
        LP.comun.vacio({
          icono: "camion",
          titulo: camiones.length ? LP.t("vacio.ruta.t") : LP.t("vacio.rutaNoTruck.t"),
          texto: camiones.length ? LP.t("vacio.ruta.x") : LP.t("vacio.rutaNoTruck.x"),
          accion: camiones.length ? null : { texto: LP.t("vacio.rutaNoTruck.a"), href: "#/config" },
        })
      );
  }

  function parada(v, i, n, modoChofer) {
    var c = D.cliente(v.clienteId) || {};
    var saldo = Math.max(0, D.saldoVenta(v));
    var e = v.entrega.estado;
    var avisos = [c.avisoChofer, c.horaRecibir ? LP.t("imp.1") + " " + c.horaRecibir : "", v.entrega.nota].filter(
      Boolean
    );
    var mapa =
      campoRuta(modoChofer, "direccion") && v.cliente.direccion
        ? '<a class="btn btn-chico" target="_blank" rel="noopener" href="' +
          esc(LP.comun.urlMapa(v.cliente)) +
          '">' +
          IC.mapa +
          LP.t("cli.1t") +
          "</a>"
        : "";
    var botones = "";
    if (e === "pendiente")
      botones +=
        '<button type="button" class="btn btn-chico btn-azul" data-a="estado" data-e="en_camino">' +
        LP.t("app.o") +
        "</button>";
    if (e === "pendiente" || e === "en_camino")
      botones +=
        '<button type="button" class="btn btn-chico btn-ok" data-a="entregado">' +
        IC.check +
        LP.t("app.p") +
        '</button><button type="button" class="btn btn-chico btn-peligro-borde" data-a="no-entregado">' +
        LP.t("app.q") +
        "</button>";
    if (e === "entregado")
      botones +=
        (modoChofer
          ? ""
          : '<button type="button" class="btn btn-chico" data-a="estado" data-e="pendiente">' +
            LP.t("ent.m") +
            "</button>") +
        (saldo > 0 && LP.permisos.puedeCobrar(v)
          ? '<button type="button" class="btn btn-chico btn-ok" data-a="cobrar">' +
            LP.t("imp.z") +
            " " +
            (campoRuta(modoChofer, "saldo") ? U.dinero(saldo) : "") +
            "</button>"
          : "");
    if (e === "entregado" && v.entrega.firma)
      botones +=
        '<button type="button" class="btn btn-chico" data-a="ver-firma">' + LP.t("ent.ver_firma") + "</button>";
    // moving a stop (truck, day, order) rewrites the route, which only ruta:editar may save: a driver who moved it saw "Moved to
    // Truck 1" and the stop came back after a reload (tester, Dec 20). Without it, only the map stays.
    var editaRuta = LP.permisos.puede("ruta:editar");
    if (!modoChofer && editaRuta && e === "no_entregado")
      botones += '<button type="button" class="btn btn-chico btn-azul" data-a="reponer">' + LP.t("ent.n") + "</button>";
    var nombre = "#" + esc(v.ticket) + ui.provisional(v.ticketProvisional) + " · " + esc(LP.t.val(v.cliente.nombre));
    return (
      '<div class="parada ' +
      esc(e) +
      '" data-v="' +
      esc(v.id) +
      '"><div class="fila" style="flex-wrap:nowrap;align-items:flex-start">' +
      '<span class="parada-num">' +
      (i + 1) +
      '</span><div style="flex:1;min-width:0"><div class="fila-entre">' +
      (modoChofer
        ? "<strong>" + nombre + "</strong>"
        : '<a class="nombre-fila" href="#/ventas/' + esc(v.id) + '">' + nombre + "</a>") +
      ui.insigniaEntrega(e) +
      "</div>" +
      '<div class="sub">' +
      [
        campoRuta(modoChofer, "direccion") ? v.cliente.direccion : "",
        v.cliente.zona,
        campoRuta(modoChofer, "telefono") ? v.cliente.telefono : "",
      ]
        .filter(Boolean)
        .map(esc)
        .join(" · ") +
      "</div>" +
      '<div class="fila mt-s"><span><b class="num">' +
      D.cajasVenta(v) +
      "</b> " +
      LP.t("pl.cajas") +
      "</span>" +
      (campoRuta(modoChofer, "saldo")
        ? "<span>" +
          LP.t("ent.o") +
          ' <b class="num' +
          (saldo > 0 ? " rojo" : " verde") +
          '">' +
          (saldo > 0 ? U.dinero(saldo) : LP.t.val("Pagado")) +
          "</b></span>"
        : "") +
      "</div>" +
      (modoChofer && campoRuta(true, "productos")
        ? '<ul class="sub mt-s" data-ruta-productos>' +
          (v.lineas || [])
            .map(function (l) {
              return (
                "<li>" +
                esc(l.descripcion || LP.t("pers.c")) +
                " · " +
                esc(U.plural(l.cajas, LP.t("pl.caja"), LP.t("pl.cajas"))) +
                "</li>"
              );
            })
            .join("") +
          "</ul>"
        : "") +
      (campoRuta(modoChofer, "notas") && avisos.length
        ? '<div class="aviso-caja aviso mt-s" style="padding:8px 10px">' +
          IC.alerta +
          "<span>" +
          esc(avisos.join(" · ")) +
          "</span></div>"
        : "") +
      (v.entrega.recibidoPor
        ? '<div class="sub mt-s">' +
          LP.t("ent.p") +
          " " +
          esc(v.entrega.recibidoPor) +
          (v.entrega.entregadoEn ? " · " + esc(U.hora(v.entrega.entregadoEn)) : "") +
          "</div>"
        : "") +
      "</div></div>" +
      '<div class="grupo-botones mt-s">' +
      (modoChofer || !editaRuta ? mapa : "") +
      botones +
      "</div>" +
      (modoChofer || !editaRuta
        ? ""
        : '<div class="fila mt-s"><button type="button" class="btn-icono" data-a="subir" aria-label="' +
          esc(LP.t("ent.q")) +
          '"' +
          (i === 0 ? " disabled" : "") +
          ">" +
          IC.arriba +
          "</button>" +
          '<button type="button" class="btn-icono" data-a="bajar" aria-label="' +
          esc(LP.t("ent.r")) +
          '"' +
          (i === n - 1 ? " disabled" : "") +
          ">" +
          IC.abajo +
          "</button>" +
          '<select class="chip" data-a-cambio="camion" aria-label="' +
          esc(LP.t("ent.mov", { x: LP.voc("vehiculo") })) +
          '" style="min-height:44px">' +
          ui.opciones(
            [{ v: "", t: LP.t("app.r") }].concat(
              (D.config().camiones || []).map(function (c) {
                return { v: c.id, t: c.nombre };
              })
            ),
            v.entrega.camionId || ""
          ) +
          "</select>" +
          '<button type="button" class="btn btn-chico" data-a="fecha">' +
          LP.t("ent.s") +
          "</button>" +
          mapa +
          "</div>") +
      "</div>"
    );
  }

  function enlazar(el) {
    el.querySelector("#en-fecha").addEventListener("change", function (ev) {
      if (!ev.target.value) return;
      if (el.modoChofer) ui.ir("entregas/chofer?fecha=" + encodeURIComponent(ev.target.value));
      else {
        fecha = ev.target.value;
        pintar(el);
      }
    });
    if (el.modoChofer) {
      el.querySelector("#en-camion-chofer").addEventListener("change", function (ev) {
        camionChofer = ev.target.value;
        pintar(el);
      });
    } else {
      el.querySelector("#en-zona").addEventListener("change", function (ev) {
        zona = ev.target.value;
        pintar(el);
      });
    }
    // Los oyentes delegados se ponen una sola vez por contenedor (pintar() se llama muchas veces).
    if (el._enlazado) return;
    el._enlazado = true;
    el.addEventListener("change", function (ev) {
      if (ev.target.getAttribute("data-a-cambio") !== "camion") return;
      var id = ev.target.closest("[data-v]").getAttribute("data-v");
      D.actualizarEntrega(id, { camionId: ev.target.value });
      ui.toast(LP.t("ent.t") + " " + ui.nombreCamion(ev.target.value));
      pintar(el);
    });
    ui.al(el, "click", "[data-a]", function (b) {
      var a = b.getAttribute("data-a");
      var cont = b.closest("[data-v]"),
        id = cont ? cont.getAttribute("data-v") : null;
      var v = id ? D.venta(id) : null;
      if (a === "dia") {
        var d = +b.getAttribute("data-d"),
          f = U.sumarDias(fecha, d);
        for (var g = 0; g < 8 && !U.esDiaReparto(f); g++) f = U.sumarDias(f, d);
        fecha = f;
        pintar(el);
      } else if (a === "hoy") {
        fecha = U.hoy();
        pintar(el);
      } else if (a === "proximo") {
        fecha = U.proximoDiaHabil(U.hoy());
        pintar(el);
      } else if (a === "ruta")
        LP.impresion.vistaPrevia({ tipo: "ruta", fecha: fecha, camionId: b.getAttribute("data-c") });
      else if (a === "carga")
        LP.impresion.vistaPrevia({ tipo: "carga", fecha: fecha, camionId: b.getAttribute("data-c") });
      else if (a === "ruta-carta") LP.impresion.rutaCarta(fecha, b.getAttribute("data-c"));
      else if (a === "carga-carta") LP.impresion.cargaCarta(fecha, b.getAttribute("data-c"));
      else if (a === "subir" || a === "bajar") {
        D.moverParada(id, a === "subir" ? -1 : 1);
        pintar(el);
      } else if (a === "estado") {
        D.actualizarEntrega(id, { estado: b.getAttribute("data-e") });
        ui.toast(ui.ESTADOS_ENTREGA[b.getAttribute("data-e")][0]);
        pintar(el);
      } else if (a === "entregado") marcarEntregado(el, v);
      else if (
        a === "ver-firma" &&
        v &&
        /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(v.entrega.firma || "")
      ) {
        ui.modal({
          titulo: LP.t("com.1e"),
          html:
            "<p>" +
            esc(v.entrega.firmaNombre || v.entrega.recibidoPor || "") +
            '</p><img alt="' +
            esc(LP.t("com.1e")) +
            '" style="max-width:100%" src="' +
            esc(v.entrega.firma) +
            '">',
          botones: [{ texto: LP.t("app.a") }],
        });
      } else if (a === "no-entregado") noEntregado(el, v);
      else if (a === "reponer" || a === "fecha") cambiarFecha(el, v, a === "reponer");
      else if (a === "cobrar")
        LP.pagosUI.registrar({
          clienteId: v.clienteId,
          ventaId: v.id,
          alTerminar: function () {
            pintar(el);
          },
        });
    });
  }

  function marcarEntregado(el, v) {
    var saldo = Math.max(0, D.saldoVenta(v));
    var firmaNueva = null,
      nombreFirma = "";
    function confirmarEntrega(modalEl, cobrar) {
      var quien = modalEl.querySelector("#me-quien").value.trim();
      var cambios = { estado: "entregado", recibidoPor: quien };
      if (firmaNueva) {
        cambios.firma = firmaNueva;
        cambios.firmaNombre = nombreFirma || quien;
      }
      try {
        D.actualizarEntrega(v.id, cambios); // en memoria; la operación sale al servidor en el momento
      } catch (err) {
        ui.toast(LP.t("ent.evidencia_error"), { tipo: "peligro" });
        return false;
      }
      ui.toast(LP.t("ent.entregadoToast", { ticket: v.ticket }));
      pintar(el);
      if (cobrar)
        setTimeout(function () {
          LP.pagosUI.registrar({
            clienteId: v.clienteId,
            ventaId: v.id,
            alTerminar: function () {
              pintar(el);
            },
          });
        }, 30);
      return true;
    }
    var botones = [
      { texto: LP.t("app.a") },
      {
        texto: LP.t("ent.u"),
        clase: saldo > 0 ? "" : "btn-ok",
        accion: function (m) {
          return confirmarEntrega(m, false);
        },
      },
    ];
    if (saldo > 0 && LP.permisos.puedeCobrar(v))
      botones.push({
        texto: LP.t("ent.v"),
        clase: "btn-ok",
        accion: function (m) {
          return confirmarEntrega(m, true);
        },
      });
    var md = ui.modal({
      titulo: LP.t("ent.w") + v.ticket,
      html:
        '<p class="negrita">' +
        esc(LP.t.val(v.cliente.nombre)) +
        '</p><p class="sub">' +
        (campoRuta(el.modoChofer, "direccion") ? esc(v.cliente.direccion) + " · " : "") +
        U.plural(D.cajasVenta(v), LP.t("pl.caja"), LP.t("pl.cajas")) +
        (campoRuta(el.modoChofer, "saldo")
          ? " · " + (saldo > 0 ? LP.t("ent.x") + " " + U.dinero(saldo) : LP.t.val("Pagado"))
          : "") +
        "</p>" +
        '<div class="campo mt"><label for="me-quien">' +
        LP.t("ent.y") +
        '</label><input id="me-quien" data-autofocus placeholder="' +
        esc(LP.t("cli.g")) +
        '"></div>' +
        '<div class="fila mt"><button type="button" class="btn" id="me-firma">' +
        IC.firma +
        LP.t("ent.z") +
        '</button><span class="sub" id="me-firma-ok">' +
        (v.entrega.firma ? LP.t("ent.10") : "") +
        "</span></div>",
      botones: botones,
    });
    md.el.querySelector("#me-firma").onclick = function () {
      LP.comun.firma({
        nombre: md.el.querySelector("#me-quien").value,
        alConfirmar: function (png, nombre) {
          firmaNueva = png;
          nombreFirma = nombre;
          md.el.querySelector("#me-firma-ok").textContent = LP.t("ent.11");
          if (nombre && !md.el.querySelector("#me-quien").value) md.el.querySelector("#me-quien").value = nombre;
        },
      });
    };
  }

  function noEntregado(el, v) {
    ui.modal({
      titulo: LP.t("ent.12") + v.ticket,
      html:
        '<div class="campo"><label for="ne-nota">' +
        LP.t("ent.13") +
        '</label><input id="ne-nota" data-autofocus placeholder="' +
        esc(LP.t("ent.14")) +
        '"></div>' +
        '<div class="campo mt"><label for="ne-fecha">' +
        LP.t("ent.15") +
        '</label><input type="date" id="ne-fecha" value="' +
        esc(D.proximoRepartoZona(v.cliente.zona, v.entrega.fecha)) +
        '"><span class="ayuda">' +
        LP.t("ent.16") +
        "</span></div>",
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("ent.17"),
          accion: function (m) {
            D.actualizarEntrega(v.id, { estado: "no_entregado", nota: m.querySelector("#ne-nota").value.trim() });
            ui.toast(LP.t("ent.18"));
            pintar(el);
          },
        },
        {
          texto: LP.t("ent.19"),
          clase: "btn-primario",
          accion: function (m) {
            var f = m.querySelector("#ne-fecha").value;
            if (!f) {
              ui.toast(LP.t("ent.1a"), { tipo: "aviso" });
              return false;
            }
            D.actualizarEntrega(v.id, {
              estado: "pendiente",
              fecha: f,
              nota:
                LP.t("ent.1b") +
                " " +
                U.fechaCorta(v.entrega.fecha) +
                (m.querySelector("#ne-nota").value.trim() ? ": " + m.querySelector("#ne-nota").value.trim() : ""),
            });
            ui.toast(LP.t("ent.1c") + " " + U.fechaLarga(f));
            pintar(el);
          },
        },
      ],
    });
  }

  function cambiarFecha(el, v, reponer) {
    ui.modal({
      titulo: (reponer ? LP.t("ent.1d") : LP.t("ent.1e")) + " " + LP.t("ven.1f") + v.ticket,
      html:
        '<div class="campo"><label for="cf-fecha">' +
        LP.t("ent.1f") +
        '</label><input type="date" id="cf-fecha" value="' +
        esc(reponer ? D.proximoRepartoZona(v.cliente.zona, v.entrega.fecha) : v.entrega.fecha) +
        '"></div><div id="cf-aviso"></div>',
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("ent.1g"),
          clase: "btn-primario",
          accion: function (m) {
            var f = m.querySelector("#cf-fecha").value;
            if (!f) return false;
            var cambios = { fecha: f };
            if (reponer) cambios.estado = "pendiente";
            D.actualizarEntrega(v.id, cambios);
            ui.toast(
              LP.t("ent.1h") +
                " " +
                U.fechaLarga(f) +
                (D.zonaSaleEseDia(v.cliente.zona, f) ? "" : " " + LP.t("ent.zona")),
              { tipo: D.zonaSaleEseDia(v.cliente.zona, f) ? "ok" : "aviso" }
            );
            pintar(el);
          },
        },
      ],
    });
  }
})();
