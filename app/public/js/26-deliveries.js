/* =====================================================================
   26-deliveries.js — Deliveries by day and truck
   Routes: #/entregas and #/entregas/chofer (optional fecha=YYYY-MM-DD)
   Statuses: pendiente → en_camino → entregado | no_entregado (restock another day)
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC;
  var date = null,
    zone = "",
    driverTruck = "";

  LP.pantallas.entregas = {
    render: function (el, args, q) {
      el.modoChofer = args[0] === "chofer";
      var routeDate = q.fecha && /^\d{4}-\d{2}-\d{2}$/.test(q.fecha) ? q.fecha : "";
      if (el.modoChofer) el.fechaChofer = routeDate || U.hoy();
      else if (routeDate) date = routeDate;
      if (!date) date = U.proximoDiaHabil(U.hoy());
      paint(el);
    },
  };

  function paint(el) {
    var cfg = D.config();
    if (el.modoChofer) {
      paintDriver(el, cfg.camiones || []);
      bind(el);
      return;
    }
    var all = D.ventas().filter(function (v) {
      return v.tipo === "venta" && v.estado !== "anulada" && v.entrega && v.entrega.fecha === date;
    });
    var delivered = all.filter(function (v) {
      return v.entrega.estado === "entregado";
    }).length;
    var dayZones = cfg.zonas.filter(function (z) {
      return D.zoneLeavesThatDay(z, date);
    });
    ui.encabezado(
      LP.t("perm.n"),
      U.longDate(date) +
        " · " +
        U.plural(all.length, LP.voc("pedido"), LP.voc("pedido", { plural: true })) +
        " · " +
        U.plural(delivered, LP.t("pl.entregado"), LP.t("pl.entregados")) +
        (!U.isDeliveryDay(date)
          ? " " + LP.t("ent.1")
          : " " + LP.t("ent.2") + " " + (dayZones.join(", ") || LP.t("fx.ninguna")))
    );
    var today = U.hoy();
    var h = [
      LP.syncEntidad && LP.syncEntidad.historyNotice ? LP.syncEntidad.historyNotice(date) : null,
      dom(
        "div",
        { class: "fila mb" },
        dom(
          "button",
          { type: "button", class: "btn", "data-a": "dia", "data-d": "-1", "aria-label": LP.t("ent.3") },
          IC.atras
        ),
        dom("input", {
          type: "date",
          class: "entrada",
          id: "en-fecha",
          value: date,
          style: "width:auto",
          "aria-label": LP.t("ent.fec"),
        }),
        dom(
          "button",
          {
            type: "button",
            class: "btn",
            "data-a": "dia",
            "data-d": "1",
            "aria-label": LP.t("ent.4"),
            style: "transform:scaleX(-1)",
          },
          IC.atras
        ),
        dom(
          "button",
          { type: "button", class: "btn" + (date === today ? " btn-azul" : ""), "data-a": "hoy" },
          LP.t("panel.p")
        ),
        dom(
          "button",
          {
            type: "button",
            class: "btn" + (date === U.proximoDiaHabil(today) ? " btn-azul" : ""),
            "data-a": "proximo",
          },
          LP.t("ent.5")
        ),
        dom(
          "select",
          { class: "chip", id: "en-zona", "aria-label": LP.t("imp.y") },
          ui.opciones(cfg.zonas, zone, LP.t("ven.3"))
        ),
        dom("a", { class: "btn", href: "#/entregas/chofer" }, IC.camion, driverMode())
      ),
    ];

    var groups = (cfg.camiones || []).map(function (c) {
      return { id: c.id, nombre: c.nombre, capacidad: c.capacidad };
    });
    groups.push({ id: "", nombre: LP.t("app.r"), capacidad: 0 });
    h.push(
      dom(
        "div",
        { class: "columnas-camiones" },
        groups.map(function (g) {
          var stops = D.paradas(date, g.id);
          if (!g.id && !stops.length) return null;
          var boxes = stops.reduce(function (s, v) {
            return s + D.cajasVenta(v);
          }, 0);
          var collect = stops.reduce(function (s, v) {
            return s + Math.max(0, D.saldoVenta(v));
          }, 0);
          var visible = stops.filter(function (v) {
            return !zone || v.cliente.zona === zone;
          });
          var past = g.capacidad && boxes > g.capacidad;
          return dom(
            "div",
            { class: "tarjeta", "data-camion": g.id },
            dom(
              "div",
              { class: "tarjeta-cab" },
              dom("h3", null, IC.camion, " ", g.nombre),
              ui.insignia(U.plural(stops.length, LP.t("pl.parada"), LP.t("pl.paradas")), "neutro")
            ),
            g.id
              ? [
                  dom(
                    "div",
                    { class: "fila-entre sub" },
                    dom(
                      "span",
                      null,
                      LP.t("ent.7") + " ",
                      dom("b", { class: "num" + (past ? " rojo" : "") }, boxes, " / ", g.capacidad),
                      past
                        ? [" ", dom("span", { class: "rojo negrita" }, LP.t("ent.8") + " " + (boxes - g.capacidad))]
                        : null
                    ),
                    dom("span", null, LP.t("ent.9") + " ", dom("b", { class: "num" }, U.dinero(collect)))
                  ),
                  dom(
                    "div",
                    { class: "barra-progreso mt-s" + (past ? " pasado" : boxes > g.capacidad * 0.9 ? " casi" : "") },
                    dom("div", { style: "width:" + Math.min(100, g.capacidad ? (boxes * 100) / g.capacidad : 0) + "%" })
                  ),
                  dom(
                    "div",
                    { class: "grupo-botones mt" },
                    dom(
                      "button",
                      {
                        type: "button",
                        class: "btn btn-chico",
                        "data-a": "ruta",
                        "data-c": g.id,
                        disabled: !stops.length,
                      },
                      IC.imprimir,
                      LP.t("imp.12")
                    ),
                    dom(
                      "button",
                      {
                        type: "button",
                        class: "btn btn-chico",
                        "data-a": "ruta-carta",
                        "data-c": g.id,
                        disabled: !stops.length,
                      },
                      LP.t("ent.a")
                    ),
                    dom(
                      "button",
                      {
                        type: "button",
                        class: "btn btn-chico",
                        "data-a": "carga",
                        "data-c": g.id,
                        disabled: !stops.length,
                      },
                      IC.inventario,
                      LP.t("imp.16")
                    ),
                    dom(
                      "button",
                      {
                        type: "button",
                        class: "btn btn-chico",
                        "data-a": "carga-carta",
                        "data-c": g.id,
                        disabled: !stops.length,
                      },
                      LP.t("ent.b")
                    )
                  ),
                ]
              : dom("p", { class: "sub" }, LP.t("ent.c")),
            dom(
              "div",
              { class: "mt" },
              visible.length
                ? visible.map(function (v) {
                    return stop(v, stops.indexOf(v), stops.length);
                  })
                : dom("p", { class: "sub" }, stops.length ? LP.t("ent.d") : LP.t("ent.e"))
            )
          );
        })
      )
    );
    dom.fill(el, h);
    var barEnt = el.querySelector(".fila.mb");
    if (barEnt && LP.guia && LP.guia.panelButton) {
      barEnt.appendChild(LP.guia.panelButton("entTablero", LP.t("perm.n")));
    }
    el.prepend(LP.comun.filaAyudas([["entEstados", LP.t("ayuda.entEstados.t")]]));
    if (!all.length) {
      var emptyCard = document.createElement("div");
      emptyCard.className = "tarjeta mt";
      emptyCard.append(
        LP.comun.vacio({
          icono: "camion",
          titulo: LP.t("vacio.ent.t"),
          texto: LP.t("vacio.ent.x"),
          accion: { texto: LP.t("ini.1"), href: "#/pos/nueva" },
        })
      );
      el.append(emptyCard);
    }
    bind(el);
  }

  // Display preferences: they grant no permissions and don't change the saved order.
  function driverMode() {
    return LP.t("fx.modo", { x: LP.voc("chofer", { mayus: LP.i18n.idioma() !== "es" }) });
  }
  function routeView() {
    return LP.pers.routeView(); // the company's customization; with the old config.vistas.ruta as backup
  }
  function routeField(modoChofer, k) {
    return !modoChofer || routeView().campos[k];
  }
  function driverList(stops, view) {
    if (view.modo !== "zona") return stops;
    var zones = D.config().zonas || [];
    // The company's zone order wins; unknown zones last, without altering each zone's stops.
    return stops
      .map(function (v, i) {
        return { venta: v, orden: i, zona: String(v.cliente.zona || "") };
      })
      .sort(function (a, b) {
        var ai = zones.indexOf(a.zona),
          bi = zones.indexOf(b.zona);
        if (ai < 0) ai = zones.length;
        if (bi < 0) bi = zones.length;
        return ai - bi || a.zona.localeCompare(b.zona) || a.orden - b.orden;
      })
      .map(function (x) {
        return x.venta;
      });
  }
  function paintDriver(el, trucks) {
    var routeDate = el.fechaChofer;
    if (
      !trucks.some(function (c) {
        return c.id === driverTruck;
      })
    )
      driverTruck = trucks.length ? trucks[0].id : "";
    var stops = driverTruck ? D.paradas(routeDate, driverTruck) : [];
    var view = routeView(),
      cfg = D.config();
    var currentTruck =
      trucks.filter(function (c) {
        return c.id === driverTruck;
      })[0] || null; // for the departure and parking bases
    stops = driverList(stops, view);
    var delivered = stops.filter(function (v) {
      return v.entrega.estado === "entregado";
    }).length;
    ui.encabezado(
      driverMode(),
      U.longDate(routeDate) + " · " + LP.t.plural("fx.paradasEntregadas", stops.length, { done: delivered })
    );
    dom.fill(el, [
      dom(
        "div",
        { class: "fila mb" },
        dom("a", { class: "btn", href: "#/entregas" }, IC.atras, LP.t("perm.n")),
        dom("input", {
          type: "date",
          class: "entrada",
          id: "en-fecha",
          value: routeDate,
          style: "width:auto",
          "aria-label": LP.t("ent.fec"),
        }),
        dom(
          "a",
          { class: "btn" + (routeDate === U.hoy() ? " btn-azul" : ""), href: "#/entregas/chofer" },
          LP.t("panel.p")
        ),
        dom(
          "select",
          {
            class: "chip",
            id: "en-camion-chofer",
            "aria-label": LP.voc("vehiculo", { mayus: true }),
            disabled: !trucks.length,
          },
          ui.opciones(
            trucks.map(function (c) {
              return { v: c.id, t: c.nombre };
            }),
            driverTruck,
            trucks.length ? undefined : LP.t("app.7") + " " + LP.voc("vehiculo", { plural: true })
          )
        )
      ),
      dom(
        "div",
        { class: "tarjeta", "data-ruta-vista": view.modo },
        stops.length && LP.bases ? LP.bases.routeCard(cfg, currentTruck, "salida") : null,
        stops.length
          ? [
              stops.map(function (v, i) {
                var z = String(v.cliente.zona || ""),
                  previous = i ? String(stops[i - 1].cliente.zona || "") : null;
                var header =
                  view.modo === "zona" && z !== previous
                    ? dom("h3", { class: "mt", "data-ruta-zona": "" }, z || LP.t("ven.o"))
                    : null;
                return [header, stop(v, i, stops.length, true)];
              }),
              LP.bases ? LP.bases.routeCard(cfg, currentTruck, "estacionamiento") : null,
            ]
          : null
      ),
    ]);
    el.prepend(LP.comun.filaAyudas([["entEstados", LP.t("ayuda.entEstados.t")]]));
    if (!stops.length)
      el.querySelector("[data-ruta-vista]").append(
        LP.comun.vacio({
          icono: "camion",
          titulo: trucks.length ? LP.t("vacio.ruta.t") : LP.t("vacio.rutaNoTruck.t"),
          texto: trucks.length ? LP.t("vacio.ruta.x") : LP.t("vacio.rutaNoTruck.x"),
          accion:
            trucks.length || !ui.opens("#/config") ? null : { texto: LP.t("vacio.rutaNoTruck.a"), href: "#/config" },
        })
      );
  }

  function stop(v, i, n, modoChofer) {
    var c = D.cliente(v.clienteId) || {};
    var balance = Math.max(0, D.saldoVenta(v));
    var e = v.entrega.estado;
    var notices = [c.avisoChofer, c.horaRecibir ? LP.t("imp.1") + " " + c.horaRecibir : "", v.entrega.nota].filter(
      Boolean
    );
    var map =
      routeField(modoChofer, "direccion") && v.cliente.direccion
        ? dom(
            "a",
            { class: "btn btn-chico", target: "_blank", rel: "noopener", href: LP.comun.urlMapa(v.cliente) },
            IC.mapa,
            LP.t("cli.1t")
          )
        : null;
    var buttons = [];
    if (e === "pendiente")
      buttons.push(
        dom(
          "button",
          { type: "button", class: "btn btn-chico btn-azul", "data-a": "estado", "data-e": "en_camino" },
          LP.t("app.o")
        )
      );
    if (e === "pendiente" || e === "en_camino")
      buttons.push(
        dom(
          "button",
          { type: "button", class: "btn btn-chico btn-ok", "data-a": "entregado" },
          IC.check,
          LP.t("app.p")
        ),
        dom(
          "button",
          { type: "button", class: "btn btn-chico btn-peligro-borde", "data-a": "no-entregado" },
          LP.t("app.q")
        )
      );
    if (e === "entregado")
      buttons.push(
        modoChofer
          ? null
          : dom(
              "button",
              { type: "button", class: "btn btn-chico", "data-a": "estado", "data-e": "pendiente" },
              LP.t("ent.m")
            ),
        balance > 0 && LP.permisos.puedeCobrar(v)
          ? dom(
              "button",
              { type: "button", class: "btn btn-chico btn-ok", "data-a": "cobrar" },
              LP.t("imp.z") + " " + (routeField(modoChofer, "saldo") ? U.dinero(balance) : "")
            )
          : null
      );
    if (e === "entregado" && v.entrega.firma)
      buttons.push(
        dom("button", { type: "button", class: "btn btn-chico", "data-a": "ver-firma" }, LP.t("ent.ver_firma"))
      );
    // moving a stop (truck, day, order) rewrites the route, which only ruta:editar may save: a driver who moved it saw "Moved to
    // Truck 1" and the stop came back after a reload (tester, Dec 20). Without it, only the map stays.
    var editsRoute = LP.permisos.puede("ruta:editar");
    if (!modoChofer && editsRoute && e === "no_entregado")
      buttons.push(
        dom("button", { type: "button", class: "btn btn-chico btn-azul", "data-a": "reponer" }, LP.t("ent.n"))
      );
    var name = ["#", v.ticket, ui.provisional(v.ticketProvisional), " · " + LP.t.val(v.cliente.nombre)];
    return dom(
      "div",
      { class: "parada " + (e || ""), "data-v": v.id },
      dom(
        "div",
        { class: "fila", style: "flex-wrap:nowrap;align-items:flex-start" },
        dom("span", { class: "parada-num" }, i + 1),
        dom(
          "div",
          { style: "flex:1;min-width:0" },
          dom(
            "div",
            { class: "fila-entre" },
            modoChofer || !ui.opens("#/ventas/" + v.id)
              ? dom("strong", null, name)
              : dom("a", { class: "nombre-fila", href: "#/ventas/" + (v.id || "") }, name),
            ui.insigniaEntrega(e)
          ),
          dom(
            "div",
            { class: "sub" },
            [
              routeField(modoChofer, "direccion") ? v.cliente.direccion : "",
              v.cliente.zona,
              routeField(modoChofer, "telefono") ? v.cliente.telefono : "",
            ]
              .filter(Boolean)
              .join(" · ")
          ),
          dom(
            "div",
            { class: "fila mt-s" },
            dom("span", null, dom("b", { class: "num" }, D.cajasVenta(v)), " " + LP.t("pl.cajas")),
            routeField(modoChofer, "saldo")
              ? dom(
                  "span",
                  null,
                  LP.t("ent.o") + " ",
                  dom(
                    "b",
                    { class: "num" + (balance > 0 ? " rojo" : " verde") },
                    balance > 0 ? U.dinero(balance) : LP.t.val("Pagado")
                  )
                )
              : null
          ),
          modoChofer || !editsRoute
            ? dom(
                "ul",
                { class: "sub mt-s", "data-ruta-productos": "" },
                (v.lineas || []).map(function (l) {
                  return dom(
                    "li",
                    null,
                    (l.descripcion || LP.t("pers.c")) + " · " + U.plural(l.cajas, LP.t("pl.caja"), LP.t("pl.cajas"))
                  );
                })
              )
            : null,
          routeField(modoChofer, "notas") && notices.length
            ? dom(
                "div",
                { class: "aviso-caja aviso mt-s", style: "padding:8px 10px" },
                IC.alerta,
                dom("span", null, notices.join(" · "))
              )
            : null,
          v.entrega.recibidoPor
            ? dom(
                "div",
                { class: "sub mt-s" },
                LP.t("ent.p") + " ",
                v.entrega.recibidoPor,
                v.entrega.entregadoEn ? " · " + (U.hora(v.entrega.entregadoEn) || "") : ""
              )
            : null
        )
      ),
      dom("div", { class: "grupo-botones mt-s" }, modoChofer || !editsRoute ? map : null, buttons),
      modoChofer || !editsRoute
        ? null
        : dom(
            "div",
            { class: "fila mt-s" },
            dom(
              "button",
              { type: "button", class: "btn-icono", "data-a": "subir", "aria-label": LP.t("ent.q"), disabled: i === 0 },
              IC.arriba
            ),
            dom(
              "button",
              {
                type: "button",
                class: "btn-icono",
                "data-a": "bajar",
                "aria-label": LP.t("ent.r"),
                disabled: i === n - 1,
              },
              IC.abajo
            ),
            dom(
              "select",
              {
                class: "chip",
                "data-a-cambio": "camion",
                "aria-label": LP.t("ent.mov", { x: LP.voc("vehiculo") }),
                style: "min-height:44px",
              },
              ui.opciones(
                [{ v: "", t: LP.t("app.r") }].concat(
                  (D.config().camiones || []).map(function (c) {
                    return { v: c.id, t: c.nombre };
                  })
                ),
                v.entrega.camionId || ""
              )
            ),
            dom("button", { type: "button", class: "btn btn-chico", "data-a": "fecha" }, LP.t("ent.s")),
            map
          )
    );
  }

  function bind(el) {
    el.querySelector("#en-fecha").addEventListener("change", function (ev) {
      if (!ev.target.value) return;
      if (el.modoChofer) ui.ir("entregas/chofer?fecha=" + encodeURIComponent(ev.target.value));
      else {
        date = ev.target.value;
        paint(el);
      }
    });
    if (el.modoChofer) {
      el.querySelector("#en-camion-chofer").addEventListener("change", function (ev) {
        driverTruck = ev.target.value;
        paint(el);
      });
    } else {
      el.querySelector("#en-zona").addEventListener("change", function (ev) {
        zone = ev.target.value;
        paint(el);
      });
    }
    // Delegated listeners are set once per container (pintar() is called many times).
    if (el._enlazado) return;
    el._enlazado = true;
    el.addEventListener("change", function (ev) {
      if (ev.target.getAttribute("data-a-cambio") !== "camion") return;
      var id = ev.target.closest("[data-v]").getAttribute("data-v");
      D.actualizarEntrega(id, { camionId: ev.target.value });
      ui.toast(LP.t("ent.t") + " " + ui.truckName(ev.target.value));
      paint(el);
    });
    ui.al(el, "click", "[data-a]", function (b) {
      var a = b.getAttribute("data-a");
      var cont = b.closest("[data-v]"),
        id = cont ? cont.getAttribute("data-v") : null;
      var v = id ? D.venta(id) : null;
      if (a === "dia") {
        var d = +b.getAttribute("data-d"),
          f = U.addDays(date, d);
        for (var g = 0; g < 8 && !U.isDeliveryDay(f); g++) f = U.addDays(f, d);
        date = f;
        paint(el);
      } else if (a === "hoy") {
        date = U.hoy();
        paint(el);
      } else if (a === "proximo") {
        date = U.proximoDiaHabil(U.hoy());
        paint(el);
      } else if (a === "ruta")
        LP.impresion.vistaPrevia({ tipo: "ruta", fecha: date, camionId: b.getAttribute("data-c") });
      else if (a === "carga")
        LP.impresion.vistaPrevia({ tipo: "carga", fecha: date, camionId: b.getAttribute("data-c") });
      else if (a === "ruta-carta") LP.impresion.letterPath(date, b.getAttribute("data-c"));
      else if (a === "carga-carta") LP.impresion.loadLetter(date, b.getAttribute("data-c"));
      else if (a === "subir" || a === "bajar") {
        D.moverParada(id, a === "subir" ? -1 : 1);
        ui.settle(
          el,
          ".parada",
          function () {
            paint(el);
          },
          id
        );
      } else if (a === "estado") {
        D.actualizarEntrega(id, { estado: b.getAttribute("data-e") });
        ui.toast(ui.DELIVERY_STATES[b.getAttribute("data-e")][0]);
        paint(el);
      } else if (a === "entregado") markDelivered(el, v);
      else if (
        a === "ver-firma" &&
        v &&
        /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(v.entrega.firma || "")
      ) {
        ui.modal({
          titulo: LP.t("com.1e"),
          contenido: [
            dom("p", null, v.entrega.firmaNombre || v.entrega.recibidoPor || ""),
            dom("img", { alt: LP.t("com.1e"), style: "max-width:100%", src: v.entrega.firma }),
          ],
          botones: [{ texto: LP.t("app.a") }],
        });
      } else if (a === "no-entregado") undelivered(el, v);
      else if (a === "reponer" || a === "fecha") changeDate(el, v, a === "reponer");
      else if (a === "cobrar")
        LP.pagosUI.registrar({
          clienteId: v.clienteId,
          ventaId: v.id,
          alTerminar: function () {
            paint(el);
          },
        });
    });
  }

  function markDelivered(el, v) {
    var balance = Math.max(0, D.saldoVenta(v));
    var newSignature = null,
      signatureName = "";
    function confirmDelivery(modalEl, collect) {
      var who = modalEl.querySelector("#me-quien").value.trim();
      var changes = { estado: "entregado", recibidoPor: who };
      if (newSignature) {
        changes.firma = newSignature;
        changes.firmaNombre = signatureName || who;
      }
      try {
        D.actualizarEntrega(v.id, changes); // in memory; the operation goes out to the server right away
      } catch (err) {
        ui.toast(LP.t("ent.evidencia_error"), { tipo: "peligro" });
        return false;
      }
      ui.toast(LP.t("ent.entregadoToast", { ticket: v.ticket }), { done: true });
      paint(el);
      if (collect)
        setTimeout(function () {
          LP.pagosUI.registrar({
            clienteId: v.clienteId,
            ventaId: v.id,
            alTerminar: function () {
              paint(el);
            },
          });
        }, 30);
      return true;
    }
    var buttons = [
      { texto: LP.t("app.a") },
      {
        texto: LP.t("ent.u"),
        clase: balance > 0 ? "" : "btn-ok",
        accion: function (m) {
          return confirmDelivery(m, false);
        },
      },
    ];
    if (balance > 0 && LP.permisos.puedeCobrar(v))
      buttons.push({
        texto: LP.t("ent.v"),
        clase: "btn-ok",
        accion: function (m) {
          return confirmDelivery(m, true);
        },
      });
    var md = ui.modal({
      titulo: LP.t("ent.w") + v.ticket,
      contenido: [
        dom("p", { class: "negrita" }, LP.t.val(v.cliente.nombre)),
        dom(
          "p",
          { class: "sub" },
          (routeField(el.modoChofer, "direccion") ? (v.cliente.direccion || "") + " · " : "") +
            U.plural(D.cajasVenta(v), LP.t("pl.caja"), LP.t("pl.cajas")) +
            (routeField(el.modoChofer, "saldo")
              ? " · " + (balance > 0 ? LP.t("ent.x") + " " + U.dinero(balance) : LP.t.val("Pagado"))
              : "")
        ),
        dom(
          "div",
          { class: "campo mt" },
          dom("label", { for: "me-quien" }, LP.t("ent.y")),
          dom("input", { id: "me-quien", "data-autofocus": "", placeholder: LP.t("cli.g") })
        ),
        dom(
          "div",
          { class: "fila mt" },
          dom("button", { type: "button", class: "btn", id: "me-firma" }, IC.firma, LP.t("ent.z")),
          dom("span", { class: "sub", id: "me-firma-ok" }, v.entrega.firma ? LP.t("ent.10") : "")
        ),
      ],
      botones: buttons,
    });
    md.el.querySelector("#me-firma").onclick = function () {
      LP.comun.firma({
        nombre: md.el.querySelector("#me-quien").value,
        alConfirmar: function (png, name) {
          newSignature = png;
          signatureName = name;
          md.el.querySelector("#me-firma-ok").textContent = LP.t("ent.11");
          if (name && !md.el.querySelector("#me-quien").value) md.el.querySelector("#me-quien").value = name;
        },
      });
    };
  }

  function undelivered(el, v) {
    ui.modal({
      titulo: LP.t("ent.12") + v.ticket,
      contenido: [
        dom(
          "div",
          { class: "campo" },
          dom("label", { for: "ne-nota" }, LP.t("ent.13")),
          dom("input", { id: "ne-nota", "data-autofocus": "", placeholder: LP.t("ent.14") })
        ),
        dom(
          "div",
          { class: "campo mt" },
          dom("label", { for: "ne-fecha" }, LP.t("ent.15")),
          dom("input", { type: "date", id: "ne-fecha", value: D.nextZoneDelivery(v.cliente.zona, v.entrega.fecha) }),
          dom("span", { class: "ayuda" }, LP.t("ent.16"))
        ),
      ],
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("ent.17"),
          accion: function (m) {
            D.actualizarEntrega(v.id, { estado: "no_entregado", nota: m.querySelector("#ne-nota").value.trim() });
            ui.toast(LP.t("ent.18"));
            paint(el);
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
                U.shortDate(v.entrega.fecha) +
                (m.querySelector("#ne-nota").value.trim() ? ": " + m.querySelector("#ne-nota").value.trim() : ""),
            });
            ui.toast(LP.t("ent.1c") + " " + U.longDate(f));
            paint(el);
          },
        },
      ],
    });
  }

  function changeDate(el, v, restock) {
    ui.modal({
      titulo: (restock ? LP.t("ent.1d") : LP.t("ent.1e")) + " " + LP.t("ven.1f") + v.ticket,
      contenido: [
        dom(
          "div",
          { class: "campo" },
          dom("label", { for: "cf-fecha" }, LP.t("ent.1f")),
          dom("input", {
            type: "date",
            id: "cf-fecha",
            value: restock ? D.nextZoneDelivery(v.cliente.zona, v.entrega.fecha) : v.entrega.fecha,
          })
        ),
        dom("div", { id: "cf-aviso" }),
      ],
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("ent.1g"),
          clase: "btn-primario",
          accion: function (m) {
            var f = m.querySelector("#cf-fecha").value;
            if (!f) return false;
            var changes = { fecha: f };
            if (restock) changes.estado = "pendiente";
            D.actualizarEntrega(v.id, changes);
            ui.toast(
              LP.t("ent.1h") +
                " " +
                U.longDate(f) +
                (D.zoneLeavesThatDay(v.cliente.zona, f) ? "" : " " + LP.t("ent.zona")),
              { tipo: D.zoneLeavesThatDay(v.cliente.zona, f) ? "ok" : "aviso" }
            );
            paint(el);
          },
        },
      ],
    });
  }
})();
