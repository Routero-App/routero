/* =====================================================================
   20-inicio.js — Pantalla de Inicio (resumen del día)
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos;

  LP.pantallas.inicio = {
    render: function (el) {
      var cfg = D.config(),
        hoy = U.hoy();
      var manana = U.proximoDiaHabil(hoy);
      ui.encabezado(
        LP.t("app.1"),
        U.nombreDia(U.diaSemana(hoy)) +
          " " +
          U.fechaCorta(hoy) +
          " · " +
          LP.voc("vendedor", { mayus: true }) +
          ": " +
          (cfg.vendedorActual || "—"),
        '<a class="btn btn-primario btn-grande" href="#/pos/nueva">' +
          ui.IC.mas +
          LP.t("ini.1") +
          "</a>" +
          (LP.permisos.puede("ver:panel") ? '<a class="btn" href="#/panel">' + LP.t("ini.2") + "</a>" : "") +
          (LP.permisos.puede("ver:reportes")
            ? '<a class="btn" href="#/reportes" id="ini-reportes">' + LP.t("rep.titulo") + "</a>"
            : "") +
          (LP.sync && LP.sync.activo && D.estadoSync()
            ? '<a class="btn" href="#/pedidos-hoja">' +
              esc(LP.voc("pedido", { plural: true, mayus: true })) +
              " " +
              LP.t("ini.3") +
              "</a>"
            : "")
      );

      var ventasHoy = LP.permisos.ventas().filter(function (v) {
        return v.tipo === "venta" && v.estado !== "anulada" && U.fechaClave(v.fecha) === hoy;
      });
      var totalHoy = ventasHoy.reduce(function (s, v) {
        return s + v.total;
      }, 0);
      var cajasHoy = ventasHoy.reduce(function (s, v) {
        return s + D.cajasVenta(v);
      }, 0);
      var cartera = 0,
        deudores = [];
      D.clientes().forEach(function (c) {
        var s = D.saldoCliente(c.id);
        if (s > 0) {
          cartera += s;
          var d = D.antiguedadCliente(c.id);
          if (d > 7) deudores.push({ c: c, s: s, d: d });
        }
      });
      deudores.sort(function (a, b) {
        return b.d - a.d;
      });
      var bajos = D.faltantes();

      function resumenEntregas(fecha) {
        var ventas = LP.permisos.ventas().filter(function (v) {
          return v.tipo === "venta" && v.estado !== "anulada" && v.entrega && v.entrega.fecha === fecha;
        });
        var entregadas = ventas.filter(function (v) {
          return v.entrega.estado === "entregado";
        }).length;
        var cams = (!LP.pers.modulo("camiones") ? [] : cfg.camiones || [])
          .map(function (c) {
            var n = D.cajasCamion(c.id, fecha);
            return (
              '<div class="mt-s"><div class="fila-entre sub"><span>' +
              esc(c.nombre) +
              '</span><span class="num">' +
              n +
              " / " +
              c.capacidad +
              " " +
              esc(LP.voc("unidad", { plural: true })) +
              "</span></div>" +
              '<div class="barra-progreso' +
              (n > c.capacidad ? " pasado" : n > c.capacidad * 0.9 ? " casi" : "") +
              '"><div style="width:' +
              Math.min(100, c.capacidad ? (n * 100) / c.capacidad : 0) +
              '%"></div></div></div>'
            );
          })
          .join("");
        return { total: ventas.length, entregadas: entregadas, pendientes: ventas.length - entregadas, cams: cams };
      }
      var eHoy = resumenEntregas(hoy),
        eMan = resumenEntregas(manana);
      function pedidos(n) {
        return U.plural(n, LP.voc("pedido"), LP.voc("pedido", { plural: true }));
      }
      var ult = LP.permisos
        .ventas()
        .slice()
        .sort(function (a, b) {
          return a.fecha < b.fecha ? 1 : -1;
        })
        .slice(0, 8);

      var h = "";
      var ultimo = D.meta("ultimoRespaldo");
      var hayDatos = LP.permisos.ventas().length || D.pagos().length;
      // Only for a device whose data lives here alone: a synced company keeps its data on the server.
      var enServidor = !!((LP.sync && LP.sync.activo) || (LP.syncEntidad && LP.syncEntidad.activo()));
      if (hayDatos && !enServidor && (!ultimo || U.diasDesde(ultimo) >= 7)) {
        h +=
          '<div class="aviso-caja aviso mb">' +
          ui.IC.alerta +
          '<span style="flex:1">' +
          (ultimo ? LP.t("ini.4") + " " + U.diasDesde(ultimo) + " " + LP.t("ini.5") : LP.t("ini.6")) +
          " " +
          LP.t("ini.7") +
          '</span><a class="btn btn-chico" href="#/config/respaldo">' +
          LP.t("ini.8") +
          "</a></div>";
      }

      // Tarjetas: cada una se arma aparte; Personalizar → Vistas decide cuáles salen y en qué orden, y los módulos apagados las quitan.
      var voc = LP.voc,
        cli = function (n) {
          return n === 1 ? voc("cliente") : voc("cliente", { plural: true });
        },
        uni = voc("unidad", { plural: true });
      var pl = function (n, uno, varios) {
        return U.plural(n, uno, varios);
      };
      var T = {
        ventasHoy: [
          "ind",
          '<a class="tarjeta indicador" href="#/ventas?desde=' +
            hoy +
            "&hasta=" +
            hoy +
            '"><span class="etq">' +
            LP.t("pers.15") +
            '</span><span class="valor">' +
            U.dinero(totalHoy) +
            '</span><span class="det">' +
            U.plural(ventasHoy.length, LP.t("fx.ticket"), LP.t("fx.tickets")) +
            "</span></a>",
        ],
        cajasHoy: [
          "ind",
          '<div class="tarjeta indicador"><span class="etq">' +
            esc(
              LP.t("ini.vend", {
                u: voc("unidad", { plural: true, mayus: true }),
                g: LP.pers.genero("unidad") === "f" ? "as" : "os",
              })
            ) +
            '</span><span class="valor">' +
            cajasHoy +
            '</span><span class="det">' +
            (LP.pers.modulo("pedidoMinimo")
              ? esc(voc("pedido", { mayus: true })) + " " + LP.t("ini.9") + " " + cfg.pedidoMinimoCajas + " " + esc(uni)
              : "") +
            "</span></div>",
        ],
        cartera: [
          "ind",
          '<a class="tarjeta indicador" href="#/pagos"><span class="etq">' +
            LP.t("pers.17") +
            '</span><span class="valor' +
            (cartera > 0 ? " rojo" : "") +
            '">' +
            U.dinero(cartera) +
            '</span><span class="det">' +
            deudores.length +
            " " +
            esc(
              LP.t.plural("ini.debe", deudores.length, {
                x: deudores.length === 1 ? voc("cliente") : voc("cliente", { plural: true }),
              })
            ) +
            " " +
            LP.t("ini.a") +
            "</span></a>",
        ],
        stockBajo: [
          "ind",
          '<a class="tarjeta indicador" href="#/inventario/faltantes"><span class="etq">' +
            LP.t("pers.18") +
            '</span><span class="valor' +
            (bajos.length ? " ambar" : "") +
            '">' +
            bajos.length +
            '</span><span class="det">' +
            esc(voc("producto", { plural: true, mayus: true })) +
            " " +
            LP.t("ini.b") +
            "</span></a>",
        ],
        entregasHoy: [
          "dos",
          '<a class="tarjeta" href="#/entregas?fecha=' +
            hoy +
            '" style="text-decoration:none;color:inherit"><div class="tarjeta-cab"><h3>' +
            LP.t("pers.19") +
            "</h3>" +
            ui.insignia(
              U.plural(eHoy.pendientes, LP.t("pl.pendiente"), LP.t("pl.pendientes")),
              eHoy.pendientes ? "aviso" : "neutro"
            ) +
            "</div>" +
            '<div class="sub">' +
            pedidos(eHoy.total) +
            " · " +
            U.plural(eHoy.entregadas, LP.t("pl.entregado"), LP.t("pl.entregados")) +
            "</div>" +
            eHoy.cams +
            "</a>",
        ],
        entregasManana: [
          "dos",
          '<a class="tarjeta" href="#/entregas?fecha=' +
            manana +
            '" style="text-decoration:none;color:inherit"><div class="tarjeta-cab"><h3>' +
            LP.t("ini.c") +
            " " +
            esc(
              LP.i18n.idioma() === "es"
                ? U.nombreDia(U.diaSemana(manana)).toLowerCase()
                : U.nombreDia(U.diaSemana(manana))
            ) +
            "</h3>" +
            ui.insignia(pedidos(eMan.total), "info") +
            "</div>" +
            '<div class="sub">' +
            U.fechaCorta(manana) +
            " · " +
            U.plural(eMan.pendientes, LP.t("pl.pendiente"), LP.t("pl.pendientes")) +
            "</div>" +
            eMan.cams +
            "</a>",
        ],
        ultimosTickets: [
          "dos",
          '<div class="tarjeta"><div class="tarjeta-cab"><h3>' +
            LP.t("pers.1b") +
            '</h3><a class="btn btn-chico" href="#/ventas">' +
            LP.t("ini.d") +
            "</a></div>" +
            (ult.length
              ? '<div class="lista-filas">' +
                ult
                  .map(function (v) {
                    var saldo = D.saldoVenta(v);
                    return (
                      '<a class="fila-lista" href="#/ventas/' +
                      esc(v.id) +
                      '"><div class="crece"><div class="nombre-fila">' +
                      (v.tipo === "cotizacion"
                        ? esc(v.cotizacion || LP.t("imp.3"))
                        : "#" + v.ticket + ui.provisional(v.ticketProvisional)) +
                      " · " +
                      esc(LP.t.val(v.cliente.nombre)) +
                      '</div><div class="sub">' +
                      esc(U.fechaHora(v.fecha)) +
                      (v.demo ? ' <span class="marca-demo">' + esc(LP.t("ini.e")) + "</span>" : "") +
                      '</div></div><div class="derecha"><div class="negrita num">' +
                      U.dinero(v.total) +
                      "</div>" +
                      (v.estado === "anulada"
                        ? ui.insignia(LP.t.val("Anulada"), "neutro")
                        : v.tipo === "cotizacion"
                          ? ui.insignia(LP.t("imp.3"), "info")
                          : saldo > 0
                            ? '<div class="rojo sub num">' + LP.t("ini.f") + " " + U.dinero(saldo) + "</div>"
                            : ui.insignia(LP.t.val("Pagado"), "ok")) +
                      "</div></a>"
                    );
                  })
                  .join("") +
                "</div>"
              : ui.vacio(
                  LP.t("ini.g"),
                  LP.t("ini.h"),
                  '<a class="btn btn-primario" href="#/pos/nueva">' + LP.t("ini.1") + "</a>"
                )) +
            "</div>",
        ],
        deudores: [
          "dos",
          '<div class="tarjeta"><div class="tarjeta-cab"><h3>' +
            esc(voc("cliente", { plural: true, mayus: true })) +
            " " +
            LP.t("ini.i") +
            '</h3><a class="btn btn-chico" href="#/pagos">' +
            LP.t("perm.l") +
            "</a></div>" +
            (deudores.length
              ? '<div class="lista-filas">' +
                deudores
                  .slice(0, 8)
                  .map(function (x) {
                    return (
                      '<a class="fila-lista" href="#/clientes/' +
                      esc(x.c.id) +
                      '"><div class="crece"><div class="nombre-fila">' +
                      esc(LP.t.val(x.c.nombre)) +
                      '</div><div class="sub">' +
                      esc(x.c.direccion) +
                      "</div></div>" +
                      '<div class="derecha"><div class="rojo negrita num">' +
                      U.dinero(x.s) +
                      '</div><div class="semaforo ' +
                      (x.d > 30 ? "rojo" : "ambar") +
                      '">' +
                      x.d +
                      " " +
                      LP.t("ini.j") +
                      "</div></div></a>"
                    );
                  })
                  .join("") +
                "</div>"
              : ui.vacio(LP.t("ini.k"), LP.t("ini.l") + " " + voc("cliente", { plural: true }) + " " + LP.t("ini.m"))) +
            "</div>",
        ],
        productosBajos: [
          "ancho",
          bajos.length
            ? '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>' +
              esc(voc("producto", { plural: true, mayus: true })) +
              " " +
              LP.t("ini.n") +
              '</h3><a class="btn btn-chico" href="#/inventario/faltantes">' +
              LP.t("ini.o") +
              '</a></div><div class="lista-filas">' +
              bajos
                .slice(0, 6)
                .map(function (x) {
                  return (
                    '<div class="fila-lista"><div class="crece"><div class="nombre-fila">' +
                    esc(x.producto.nombre) +
                    '</div><div class="sub">' +
                    esc(LP.comun.etiquetaVariante(x.variante)) +
                    "</div></div>" +
                    '<div class="derecha">' +
                    LP.comun.textoExistencias(x.variante) +
                    '<div class="sub">' +
                    LP.t("ini.p") +
                    " " +
                    x.variante.minimo +
                    "</div></div></div>"
                  );
                })
                .join("") +
              "</div></div>"
            : "",
        ],
      };
      var MODULO = {
        cartera: "cobros",
        deudores: "cobros",
        stockBajo: "inventario",
        productosBajos: "inventario",
        entregasHoy: "entregas",
        entregasManana: "entregas",
      };
      var orden = LP.pers.tarjetasInicio().filter(function (id) {
        return T[id] && (!MODULO[id] || LP.pers.modulo(MODULO[id]));
      });
      var grupos = []; // tarjetas seguidas del mismo tipo comparten fila: 4 indicadores · de 2 en 2 las medianas · una a todo lo ancho
      orden.forEach(function (id) {
        var tipo = T[id][0],
          g = grupos[grupos.length - 1];
        if (
          !g ||
          g.tipo !== tipo ||
          tipo === "ancho" ||
          (tipo === "dos" && g.items.length >= 2) ||
          (tipo === "ind" && g.items.length >= 4)
        )
          grupos.push((g = { tipo: tipo, items: [] }));
        g.items.push(T[id][1]);
      });
      h += LP.comun.bloquePrueba(); // empresa vacía / material de prueba cargado (solo empresas de Routero)
      grupos.forEach(function (g, i) {
        var cuerpo = g.items.join("");
        if (g.tipo === "ancho") h += cuerpo;
        else if (g.tipo === "ind") h += '<div class="rejilla r4' + (i ? " mt" : "") + '">' + cuerpo + "</div>";
        else h += '<div class="rejilla r2 mt">' + cuerpo + "</div>";
      });
      if (!orden.length) h += ui.vacio(LP.t("ini.q"), LP.t("ini.r"));
      el.innerHTML = h;
      LP.comun.enlazarPrueba(el);
    },
  };
})();
