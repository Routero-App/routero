/* =====================================================================
   22-ventas.js — Ventas: lista de tickets y detalle
   Rutas: #/ventas (?desde=&hasta=&cliente=)   #/ventas/ID (?recibo=1 abre la vista previa)
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC,
    esc = LP.util.esc;
  var POR_PAGINA = 50;
  var filtros = { q: "", desde: "", hasta: "", zona: "", vendedor: "", pago: "", tipo: "", precio: "" };
  var pagina = 0;

  LP.pantallas.ventas = {
    render: function (el, args, q) {
      if (args[0]) return detalle(el, args[0], q);
      if (q.desde !== undefined || q.cliente !== undefined) {
        filtros = {
          q: q.cliente || "",
          desde: q.desde || "",
          hasta: q.hasta || "",
          zona: "",
          vendedor: "",
          pago: "",
          tipo: "",
          precio: "",
        };
        pagina = 0;
        // the filter came in the link (Home's "Period sales", a customer): it is applied once and dropped from the address, so
        // "Clear filters" clears it and a refresh does not bring it back
        history.replaceState(null, "", "#/ventas");
      }
      lista(el);
    },
  };
  function hayFiltro() {
    return Object.keys(filtros).some(function (k) {
      return !!filtros[k];
    });
  }

  /* ------------------------------------------------------------------
     Lista
     ------------------------------------------------------------------ */
  function filtrar() {
    return LP.permisos
      .ventas()
      .filter(function (v) {
        var dia = U.fechaClave(v.fecha);
        if (filtros.desde && dia < filtros.desde) return false;
        if (filtros.hasta && dia > filtros.hasta) return false;
        if (filtros.zona && v.cliente.zona !== filtros.zona) return false;
        if (filtros.vendedor && v.vendedor !== filtros.vendedor) return false;
        if (filtros.tipo && v.tipo !== filtros.tipo) return false;
        if (filtros.precio === "bajo" && !v.bajoLista) return false;
        if (filtros.precio === "alerta" && !v.precioSinLista) return false;
        if (filtros.pago) {
          if (filtros.pago === "Anulada") {
            if (v.estado !== "anulada") return false;
          } else if (D.estadoPago(v) !== filtros.pago) return false;
        }
        if (
          filtros.q &&
          !U.coincide(
            [v.ticket, v.invoice, v.cotizacion, v.cliente.nombre, v.cliente.direccion, v.clienteId, v.notas].join(" "),
            filtros.q
          )
        )
          return false;
        return true;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : (b.ticket || 0) - (a.ticket || 0);
      });
  }

  function lista(el) {
    var cfg = D.config();
    var todas = LP.permisos.ventas().filter(function (v) {
      return v.tipo === "venta" && v.estado !== "anulada";
    });
    ui.encabezado(
      LP.t("perm.h"),
      U.plural(todas.length, LP.t("fx.ticket"), LP.t("fx.tickets")) +
        (LP.pers.modulo("cotizaciones")
          ? " · " +
            U.plural(
              LP.permisos.ventas().filter(function (v) {
                return v.tipo === "cotizacion";
              }).length,
              LP.t("ven.1"),
              LP.t("fx.cotizaciones")
            )
          : ""),
      '<a class="btn btn-primario" href="#/pos/nueva">' + IC.mas + LP.t("ini.1") + "</a>"
    );
    el.innerHTML =
      (LP.syncEntidad && LP.syncEntidad.avisoHistorial ? LP.syncEntidad.avisoHistorial(filtros.desde) : "") +
      '<div class="buscador">' +
      IC.buscar +
      '<input type="search" id="v-q" placeholder="' +
      esc(LP.t("ven.bus", { x: LP.voc("cliente") })) +
      '" value="' +
      esc(filtros.q) +
      '"></div>' +
      '<div class="chips mt-s" id="v-filtros">' +
      '<label class="chip">' +
      LP.t("com.4") +
      ' <input type="date" data-f="desde" value="' +
      esc(filtros.desde) +
      '" style="border:0;background:transparent;min-height:40px"></label>' +
      '<label class="chip">' +
      LP.t("ven.2") +
      ' <input type="date" data-f="hasta" value="' +
      esc(filtros.hasta) +
      '" style="border:0;background:transparent;min-height:40px"></label>' +
      (LP.pers.modulo("zonas")
        ? '<select class="chip" data-f="zona" aria-label="' +
          esc(LP.t("imp.y")) +
          '">' +
          ui.opciones(cfg.zonas, filtros.zona, LP.t("ven.3")) +
          "</select>"
        : "") +
      '<select class="chip" data-f="vendedor" aria-label="' +
      esc(LP.voc("vendedor", { mayus: true })) +
      '">' +
      ui.opciones(cfg.vendedores, filtros.vendedor, LP.voc("vendedor", { mayus: true }) + LP.t("ven.4")) +
      "</select>" +
      '<select class="chip" data-f="pago" aria-label="' +
      esc(LP.t("ven.5")) +
      '">' +
      ui.opciones(
        ["Pendiente", "Parcial", "Pagado", "Anulada"].map(function (e) {
          return { v: e, t: LP.t.val(e) };
        }),
        filtros.pago,
        LP.t("ven.6")
      ) +
      "</select>" +
      (LP.pers.modulo("cotizaciones")
        ? '<select class="chip" data-f="tipo" aria-label="' +
          esc(LP.t("ven.7")) +
          '">' +
          ui.opciones(
            [
              { v: "venta", t: LP.t("perm.h") },
              { v: "cotizacion", t: LP.t("pers.q") },
            ],
            filtros.tipo,
            LP.t("ven.8")
          ) +
          "</select>"
        : "") +
      (LP.permisos.puede("ventas:todas")
        ? '<select class="chip" data-f="precio" aria-label="' +
          esc(LP.t("ven.9")) +
          '">' +
          ui.opciones(
            [
              { v: "bajo", t: LP.t("ven.a") },
              { v: "alerta", t: LP.t("psl.insignia") },
            ],
            filtros.precio,
            LP.t("ven.b")
          ) +
          "</select>"
        : "") +
      '<button type="button" class="chip" id="v-limpiar">' +
      LP.t("ven.c") +
      "</button></div>" +
      '<details class="tarjeta mt' +
      (LP.pers.modulo("reportes") ? "" : " oculto") +
      '" id="v-reporte"><summary>' +
      LP.t("ven.d") +
      '</summary><div id="v-totales"></div>' +
      '<h3 class="mt">' +
      esc(LP.voc("cliente", { plural: true, mayus: true })) +
      " " +
      LP.t("ven.e") +
      '</h3><p class="sub">' +
      esc(LP.voc("cliente", { plural: true, mayus: true })) +
      " " +
      LP.t("ven.f") +
      " " +
      esc(LP.voc("pedido", { plural: true })) +
      " " +
      LP.t("ven.g") +
      '</p><div id="v-inactivos"></div></details>' +
      '<div class="tarjeta mt" id="v-tabla"></div>';
    function pintar() {
      el.querySelector("#v-limpiar").classList.toggle("activo", hayFiltro()); // stands out while a filter is on
      var r = filtrar();
      if (el.querySelector("#v-reporte").open) pintarReporte(el, r);
      var trozo = r.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);
      var suma = r
        .filter(function (v) {
          return v.tipo === "venta" && v.estado !== "anulada";
        })
        .reduce(function (s, v) {
          return s + v.total;
        }, 0);
      el.querySelector("#v-tabla").innerHTML = r.length
        ? '<div class="fila-entre mb"><span class="sub">' +
          U.plural(r.length, LP.t("pl.resultado"), LP.t("pl.resultados")) +
          '</span><span class="sub">' +
          LP.t("ven.h") +
          ' <b class="num">' +
          U.dinero(suma) +
          "</b></span></div>" +
          '<div class="tabla-env"><table class="tabla"><thead><tr><th class="ocultar-movil">' +
          LP.t("imp.w") +
          "</th><th>" +
          LP.t("pers.1") +
          '</th><th class="ocultar-movil">' +
          LP.t("imp.y") +
          '</th><th class="ocultar-movil">' +
          LP.t("pos.q") +
          '</th><th class="num">' +
          LP.t("imp.15") +
          '</th><th class="num">' +
          LP.t("ini.f") +
          "</th></tr></thead><tbody>" +
          trozo
            .map(function (v) {
              var saldo = D.saldoVenta(v);
              var estado =
                v.estado === "anulada"
                  ? ui.insignia(LP.t.val("Anulada"), "neutro")
                  : v.tipo === "cotizacion"
                    ? ui.insignia(v.convertidaA ? LP.t("ven.i") : LP.t("imp.3"), "info")
                    : saldo > 0
                      ? '<span class="rojo negrita">' + U.dinero(saldo) + "</span>"
                      : '<span class="insignia ok">' + LP.t.val("Pagado") + "</span>";
              var num =
                (v.tipo === "cotizacion" ? esc(v.cotizacion) : "#" + v.ticket + ui.provisional(v.ticketProvisional)) +
                LP.comun.insigniaPrueba(v) +
                (v.bajoLista
                  ? ' <span class="insignia aviso" title="' + esc(LP.t("ven.j")) + '">' + LP.t("panel.8") + "</span>"
                  : "") +
                (v.precioSinLista
                  ? ' <span class="insignia aviso" data-alerta-precio title="' +
                    esc(LP.t("psl.titulo")) +
                    '">' +
                    LP.t("psl.insignia") +
                    "</span>"
                  : "");
              return (
                '<tr class="clic" data-id="' +
                esc(v.id) +
                '"><td class="negrita tabular ocultar-movil">' +
                num +
                "</td>" +
                '<td><div class="negrita solo-movil">' +
                num +
                '</div><div class="nombre-fila">' +
                esc(LP.t.val(v.cliente.nombre)) +
                '</div><div class="sub">' +
                esc(v.cliente.direccion) +
                '</div><div class="sub solo-movil">' +
                esc(U.fechaHora(v.fecha)) +
                "</div></td>" +
                '<td class="ocultar-movil">' +
                esc(v.cliente.zona) +
                '</td><td class="ocultar-movil">' +
                esc(U.fechaCorta(v.fecha)) +
                '<div class="sub">' +
                esc(U.hora(v.fecha)) +
                "</div></td>" +
                '<td class="num negrita"' +
                (v.estado === "anulada" ? ' style="text-decoration:line-through"' : "") +
                ">" +
                U.dinero(v.total) +
                '</td><td class="num">' +
                estado +
                "</td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div>" +
          LP.comun.paginador(pagina, r.length, POR_PAGINA)
        : "";
      if (!r.length) el.querySelector("#v-tabla").replaceChildren(vacioVentas());
    }
    /** "Nothing yet" on first use; "no results" with Clear filters when a filter or search is on. */
    function vacioVentas() {
      if (hayFiltro())
        return LP.comun.vacio({
          icono: "buscar",
          titulo: LP.t("vacio.sinResultados.t"),
          texto: LP.t("vacio.sinResultados.x"),
          secundaria: {
            texto: LP.t("vacio.limpiar"),
            al: function () {
              el.querySelector("#v-limpiar").onclick();
            },
          },
        });
      return LP.comun.vacio({
        icono: "recibo",
        titulo: LP.t("vacio.ven.t"),
        texto: LP.t("vacio.ven.x"),
        accion: { texto: LP.t("ini.1"), href: "#/pos/nueva" },
      });
    }
    el.querySelector("#v-q").addEventListener(
      "input",
      U.debounce(function (ev) {
        filtros.q = ev.target.value;
        pagina = 0;
        pintar();
      }, 150)
    );
    el.querySelector("#v-filtros").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f");
      if (!f) return;
      filtros[f] = ev.target.value;
      pagina = 0;
      pintar();
    });
    el.querySelector("#v-limpiar").onclick = function () {
      filtros = { q: "", desde: "", hasta: "", zona: "", vendedor: "", pago: "", tipo: "", precio: "" };
      pagina = 0;
      ui.refrescar();
    };
    el.querySelector("#v-reporte").addEventListener("toggle", function (ev) {
      if (ev.target.open) {
        pintarReporte(el, filtrar());
        pintarClientesSinPedido(el);
      }
    });
    ui.al(el, "click", "tr[data-id]", function (tr) {
      ui.ir("ventas/" + tr.getAttribute("data-id"));
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      pagina = +b.getAttribute("data-pagina");
      pintar();
      window.scrollTo(0, 0);
    });
    pintar();
  }

  function pintarReporte(el, resultado) {
    var ventas = resultado.filter(function (v) {
      return v.tipo === "venta" && v.estado !== "anulada" && !v.demo;
    });
    var dias = new Map(),
      vendedores = new Map(),
      zonas = new Map(),
      productos = new Map();
    function sumar(grupo, clave, nombre, total, cajas) {
      var fila = grupo.get(clave) || { nombre: nombre, total: 0, cajas: 0 };
      fila.total += total;
      fila.cajas += cajas;
      grupo.set(clave, fila);
    }
    ventas.forEach(function (v) {
      var dia = U.fechaClave(v.fecha),
        vendedor = v.vendedor || LP.t("ven.n"),
        zona = v.cliente.zona || LP.t("ven.o");
      sumar(dias, dia, dia, v.total, 0);
      sumar(vendedores, vendedor, vendedor, v.total, 0);
      sumar(zonas, zona, zona, v.total, 0);
      v.lineas.forEach(function (l) {
        var p = l.productoId && D.producto(l.productoId);
        sumar(productos, l.productoId || l.descripcion, p ? p.nombre : l.descripcion, l.precio * l.cajas, l.cajas);
      });
    });
    function tabla(titulo, grupo, ordenar, esProducto) {
      var filas = Array.from(grupo.values()).sort(ordenar);
      return (
        '<section class="mt"><h3>' +
        titulo +
        '</h3><div class="tabla-env"><table class="tabla"><thead><tr><th>' +
        LP.t("ven.p") +
        "</th>" +
        (esProducto
          ? '<th class="num">' + LP.t("pers.5") + '</th><th class="num">' + LP.t("ven.q") + "</th>"
          : '<th class="num">' + LP.t("imp.15") + "</th>") +
        "</tr></thead><tbody>" +
        filas
          .map(function (f) {
            return (
              "<tr><td>" +
              esc(f.nombre) +
              "</td>" +
              (esProducto ? '<td class="num">' + f.cajas + "</td>" : "") +
              '<td class="num">' +
              U.dinero(f.total) +
              "</td></tr>"
            );
          })
          .join("") +
        "</tbody></table></div></section>"
      );
    }
    function porTotal(a, b) {
      return b.total - a.total || a.nombre.localeCompare(b.nombre);
    }
    el.querySelector("#v-totales").innerHTML = ventas.length
      ? tabla(LP.t("ven.r"), dias, function (a, b) {
          return b.nombre.localeCompare(a.nombre);
        }) +
        tabla(LP.t("ven.s"), vendedores, porTotal) +
        tabla(LP.t("pers.1i"), zonas, porTotal) +
        tabla(
          LP.t("ven.t"),
          productos,
          function (a, b) {
            return b.cajas - a.cajas || porTotal(a, b);
          },
          true
        )
      : '<p class="sub mt">' + LP.t("ven.u") + "</p>";
  }

  function pintarClientesSinPedido(el) {
    var ultimoPedido = new Map();
    LP.permisos.ventas().forEach(function (v) {
      if (v.tipo !== "venta" || v.estado === "anulada" || v.demo || !v.clienteId || v.clienteId === "CL-0000") return;
      var dia = U.fechaClave(v.fecha);
      if (dia > (ultimoPedido.get(v.clienteId) || "")) ultimoPedido.set(v.clienteId, dia);
    });
    var limite = U.sumarDias(U.hoy(), -30);
    var clientes = D.clientes()
      .filter(function (c) {
        var dia = ultimoPedido.get(c.id);
        return dia && dia <= limite;
      })
      .sort(function (a, b) {
        return ultimoPedido.get(a.id).localeCompare(ultimoPedido.get(b.id));
      });
    var contInactivos = el.querySelector("#v-inactivos");
    if (clientes.length) {
      var lista = document.createElement("div");
      lista.className = "lista-filas";
      clientes.forEach(function (c) {
        var a = document.createElement("a");
        a.className = "fila-lista";
        a.href = "#/clientes/" + encodeURIComponent(c.id);
        var nom = document.createElement("span");
        nom.classList.add("nombre-fila", "crece");
        nom.textContent = LP.t.val(c.nombre);
        var fch = document.createElement("span");
        fch.classList.add("sub", "num");
        fch.textContent = U.fechaCorta(ultimoPedido.get(c.id));
        a.appendChild(nom);
        a.appendChild(fch);
        lista.appendChild(a);
      });
      contInactivos.replaceChildren(lista);
    } else {
      var vacio = document.createElement("p");
      vacio.className = "sub";
      vacio.textContent = LP.t("ven.v");
      contInactivos.replaceChildren(vacio);
    }
  }

  /* ------------------------------------------------------------------
     Detalle
     ------------------------------------------------------------------ */
  function detalle(el, id, q) {
    var v = D.venta(id);
    if (!v) {
      ui.encabezado(LP.t("sy.w"), "");
      el.innerHTML =
        '<div class="tarjeta">' +
        ui.vacio(LP.t("ven.w"), LP.t("ven.x"), '<a class="btn" href="#/ventas">' + LP.t("ven.y") + "</a>") +
        "</div>";
      return;
    }
    var esCot = v.tipo === "cotizacion";
    var saldo = D.saldoVenta(v),
      pagado = D.pagadoVenta(v.id);
    var titulo = esCot ? LP.t("imp.3") + " " + (v.cotizacion || "") : LP.t("alm.n") + v.ticket;
    ui.encabezado(
      titulo,
      (esCot ? "" : (v.invoice || "") + " · ") +
        U.fechaHora(v.fecha) +
        " · " +
        (v.vendedor || "") +
        (v.demo ? " " + LP.t("ini.e") : ""),
      '<a class="btn btn-secundario" href="#/ventas">' + IC.atras + LP.t("perm.h") + "</a>"
    );
    var acc = [];
    acc.push(
      '<button type="button" class="btn btn-primario" data-a="recibo">' +
        IC.imprimir +
        (esCot ? LP.t("ven.z") : LP.t("ven.10")) +
        "</button>"
    );
    if (!esCot && v.estado !== "anulada" && saldo > 0 && LP.permisos.puedeCobrar(v))
      acc.push('<button type="button" class="btn btn-ok" data-a="pago">' + IC.pagos + LP.t("ven.11") + "</button>");
    if (v.estado !== "anulada")
      acc.push(
        '<button type="button" class="btn" data-a="firma">' +
          IC.firma +
          (v.firma ? LP.t("ven.12") : LP.t("ven.13")) +
          "</button>"
      );
    if (!esCot && D.sePuedeEditar(v))
      acc.push('<a class="btn" href="#/pos/editar/' + esc(v.id) + '">' + IC.lapiz + LP.t("perf.6") + "</a>");
    if (esCot && v.estado !== "anulada")
      acc.push('<a class="btn btn-azul" href="#/pos/convertir/' + esc(v.id) + '">' + LP.t("ven.14") + "</a>");
    acc.push('<a class="btn" href="#/pos/duplicar/' + esc(v.id) + '">' + LP.t("ven.15") + "</a>");
    if (v.estado !== "anulada" && LP.permisos.puedeAnular())
      acc.push(
        '<button type="button" class="btn btn-peligro-borde" data-a="anular">' +
          IC.basura +
          LP.t("ven.16") +
          "</button>"
      );

    var c = D.cliente(v.clienteId);
    var pagos = D.pagosDeVenta(v.id);
    var h = "";
    if (v.bajoLista)
      h +=
        '<div class="aviso-caja aviso mb" data-bajo-lista>' +
        IC.alerta +
        "<span>" +
        LP.t("ven.17") +
        " " +
        (v.precioEspecialAplicado ? LP.t("ven.18") + " " : "") +
        (v.cambioManualPrecio ? LP.t("ven.19") + " " : "") +
        (!v.precioEspecialAplicado && !v.cambioManualPrecio ? LP.t("ven.1a") : "") +
        "</span></div>";
    if (v.precioSinLista)
      h +=
        '<div class="aviso-caja aviso mb" data-alerta-precio>' +
        IC.alerta +
        "<span>" +
        LP.t("psl.detalle") +
        "</span></div>";
    if (v.estado === "anulada")
      h +=
        '<div class="aviso-caja peligro mb">' +
        IC.alerta +
        "<span>" +
        LP.t("ven.1b") +
        " " +
        esc(U.fechaHora(v.anuladaEn)) +
        (v.motivoAnulacion ? " " + LP.t("ven.1c") + " " + esc(v.motivoAnulacion) : "") +
        LP.t("ven.1d") +
        "</span></div>";
    if (esCot && v.convertidaA) {
      var cv = D.venta(v.convertidaA);
      h +=
        '<div class="aviso-caja info mb">' +
        LP.t("ven.1e") +
        " " +
        (cv ? '<a href="#/ventas/' + esc(cv.id) + '">' + LP.t("ven.1f") + cv.ticket + "</a>" : "venta") +
        ".</div>";
    }
    if (v.ticketProvisional && !esCot)
      h += '<div class="aviso-caja aviso mb">' + IC.alerta + "<span>" + LP.t("ven.1g") + "</span></div>";
    h += '<div class="grupo-botones mb">' + acc.join("") + "</div>";
    h +=
      '<div class="rejilla r3">' +
      '<div class="tarjeta indicador"><span class="etq">' +
      LP.t("imp.15") +
      '</span><span class="valor">' +
      U.dinero(v.total) +
      '</span><span class="det">' +
      D.cajasVenta(v) +
      " " +
      LP.t("pl.cajas") +
      "</span></div>" +
      (esCot
        ? '<div class="tarjeta indicador"><span class="etq">' +
          LP.t("ven.7") +
          '</span><span class="valor" style="font-size:1.5rem">' +
          LP.t("imp.3") +
          '</span><span class="det">' +
          LP.t("ven.1h") +
          "</span></div>"
        : '<div class="tarjeta indicador"><span class="etq">' +
          LP.t.val("Pagado") +
          '</span><span class="valor verde">' +
          U.dinero(pagado) +
          '</span><span class="det">' +
          (pagos.length === 0 ? LP.t("ven.1i") : U.plural(pagos.length, LP.t("fx.pago"), LP.t("fx.pagos"))) +
          "</span></div>" +
          '<div class="tarjeta indicador"><span class="etq">' +
          LP.t("ini.f") +
          '</span><span class="valor' +
          (saldo > 0 ? " rojo" : " verde") +
          '">' +
          (saldo > 0 ? U.dinero(saldo) : v.estado === "anulada" ? "—" : LP.t.val("Pagado")) +
          '</span><span class="det">' +
          esc(LP.t.val(D.estadoPago(v))) +
          "</span></div>") +
      (esCot
        ? '<div class="tarjeta indicador"><span class="etq">' +
          LP.t("ven.1j") +
          '</span><span class="valor" style="font-size:1.5rem">' +
          esc(v.cotizacion) +
          "</span></div>"
        : "") +
      "</div>";

    h +=
      '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>' +
      LP.t("pers.1") +
      "</h3>" +
      (c ? '<a class="btn btn-chico" href="#/clientes/' + esc(c.id) + '">' + LP.t("ven.1k") + "</a>" : "") +
      "</div>" +
      '<div class="nombre-fila">' +
      esc(LP.t.val(v.cliente.nombre)) +
      '</div><div class="sub">' +
      esc([v.cliente.direccion, v.cliente.ciudad, v.cliente.cp].filter(Boolean).join(", ")) +
      "</div>" +
      '<div class="sub">' +
      esc([v.cliente.zona && LP.t("imp.y") + " " + v.cliente.zona, v.cliente.telefono].filter(Boolean).join(" · ")) +
      "</div>" +
      (v.notas ? '<p class="mt-s"><b>' + LP.t("ven.1l") + "</b> " + esc(v.notas) + "</p>" : "") +
      "</div>";
    if (!esCot && v.entrega) {
      h +=
        '<div class="tarjeta"><div class="tarjeta-cab"><h3>' +
        LP.t("pos.p") +
        '</h3><a class="btn btn-chico" href="#/entregas?fecha=' +
        esc(v.entrega.fecha) +
        '">' +
        LP.t("ven.1m") +
        "</a></div>" +
        '<div class="fila">' +
        ui.insigniaEntrega(v.entrega.estado) +
        "<b>" +
        esc(U.fechaLarga(v.entrega.fecha)) +
        "</b></div>" +
        '<div class="sub mt-s">' +
        esc(ui.nombreCamion(v.entrega.camionId)) +
        " " +
        LP.t("ven.1n") +
        " " +
        (v.entrega.orden || "—") +
        "</div>" +
        (v.entrega.entregadoEn
          ? '<div class="sub">' +
            LP.t("app.p") +
            " " +
            esc(U.fechaHora(v.entrega.entregadoEn)) +
            (v.entrega.recibidoPor ? " " + LP.t("ven.1o") + " " + esc(v.entrega.recibidoPor) : "") +
            "</div>"
          : "") +
        (v.entrega.nota ? '<div class="sub">' + LP.t("ven.1p") + " " + esc(v.entrega.nota) + "</div>" : "") +
        "</div>";
    } else
      h +=
        '<div class="tarjeta"><h3>' +
        LP.t("ven.13") +
        "</h3>" +
        (v.firma
          ? '<img class="firma-img mt-s" alt="' + esc(LP.t("ven.13")) + '" src="' + esc(v.firma) + '">'
          : '<p class="sub mt-s">' + LP.t("ven.1q") + "</p>") +
        "</div>";
    h += "</div>";

    h +=
      '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>' +
      LP.t("pers.d") +
      '</h3></div><div class="tabla-env"><table class="tabla"><thead><tr><th>' +
      LP.t("pers.c") +
      '</th><th class="num">' +
      LP.t("pers.5") +
      '</th><th class="num">' +
      LP.t("ven.9") +
      '</th><th class="num">' +
      LP.t("com.17") +
      "</th></tr></thead><tbody>" +
      v.lineas
        .map(function (l) {
          return (
            "<tr><td>" +
            esc(l.descripcion) +
            (l.especial ? ' <span class="insignia info">' + LP.t("pos.1j") + "</span>" : "") +
            (l.origenPrecio === "sin_lista"
              ? ' <span class="insignia aviso" data-alerta-precio>' + LP.t("psl.insignia") + "</span>"
              : "") +
            '</td><td class="num">' +
            l.cajas +
            '</td><td class="num">' +
            U.dinero(l.precio) +
            '</td><td class="num negrita azul">' +
            U.dinero(l.cajas * l.precio) +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>" +
      '<div class="totales mt" style="max-width:360px;margin-left:auto">' +
      '<div class="t-fila"><span>' +
      LP.t("com.17") +
      '</span><span class="monto">' +
      U.dinero(v.subtotal) +
      "</span></div>" +
      (v.otrosCargos
        ? '<div class="t-fila"><span>' +
          LP.t("pos.k") +
          '</span><span class="monto">' +
          U.dinero(v.otrosCargos) +
          "</span></div>"
        : "") +
      (v.descuento
        ? '<div class="t-fila"><span>' +
          LP.t("pos.l") +
          '</span><span class="monto">-' +
          U.dinero(v.descuento) +
          "</span></div>"
        : "") +
      '<div class="t-fila"><span>' +
      LP.t("ven.2b") +
      '</span><span class="monto">' +
      U.dinero(v.iva) +
      "</span></div>" +
      '<div class="t-fila"><span>' +
      LP.t("lista.d") +
      '</span><span class="monto">' +
      U.dinero(v.sodaTax) +
      "</span></div>" +
      '<div class="t-total"><span class="etq">' +
      LP.t("pos.34") +
      '</span><span class="monto" style="font-size:1.75rem">' +
      U.dinero(v.total) +
      "</span></div></div></div>";

    if (!esCot) {
      h +=
        '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>' +
        LP.t("ven.1r") +
        "</h3></div>" +
        (pagos.length
          ? '<div class="lista-filas">' +
            pagos
              .map(function (p) {
                var a = p.aplicaciones.filter(function (x) {
                  return x.ventaId === v.id;
                })[0];
                return (
                  '<a class="fila-lista" href="#/pagos/recibo/' +
                  esc(p.id) +
                  '"><div class="crece"><div class="nombre-fila">' +
                  esc(p.recibo) +
                  " · " +
                  esc(LP.t.val(p.metodo)) +
                  '</div><div class="sub">' +
                  esc(U.fechaHora(p.fecha)) +
                  (p.referencia ? " " + LP.t("ven.1s") + " " + esc(p.referencia) : "") +
                  "</div></div>" +
                  '<span class="verde negrita num">' +
                  U.dinero(a ? a.monto : 0) +
                  "</span></a>"
                );
              })
              .join("") +
            "</div>"
          : '<p class="sub">' + LP.t("ven.1t") + "</p>") +
        "</div>" +
        '<div class="tarjeta"><h3>' +
        LP.t("ven.13") +
        "</h3>" +
        (v.firma
          ? '<img class="firma-img mt-s" alt="' +
            esc(LP.t("ven.13")) +
            '" src="' +
            esc(v.firma) +
            '"><div class="sub">' +
            esc(v.firmaNombre || "") +
            "</div>"
          : '<p class="sub mt-s">' + LP.t("ven.1u") + "</p>") +
        "</div></div>";
    }
    el.innerHTML = h;

    function verRecibo(despuesDeVender) {
      var extra = [];
      if (v.estado !== "anulada")
        extra.push({
          texto: LP.t("ven.13"),
          accion: function () {
            pedirFirma(true);
          },
        });
      if (despuesDeVender)
        extra.push({
          texto: LP.t("ini.1"),
          clase: "btn-azul",
          accion: function () {
            ui.ir("pos/nueva");
          },
        });
      LP.impresion.vistaPrevia({ tipo: "venta", id: v.id }, { botones: extra });
    }
    function pedirFirma(volverAlRecibo) {
      LP.comun.firma({
        nombre: v.firmaNombre || LP.t.val(v.cliente.nombre),
        alConfirmar: function (png, nombre) {
          v.firma = png;
          v.firmaNombre = nombre;
          D.guardarVenta(v);
          ui.toast(LP.t("ven.1v"));
          ui.refrescar();
          if (volverAlRecibo)
            setTimeout(function () {
              verRecibo(false);
            }, 50);
        },
      });
    }
    ui.al(el, "click", "[data-a]", function (b) {
      var a = b.getAttribute("data-a");
      if (a === "recibo") verRecibo(false);
      else if (a === "firma") pedirFirma(false);
      else if (a === "pago") LP.pagosUI.registrar({ clienteId: v.clienteId, ventaId: v.id });
      else if (a === "anular") anular(v);
    });
    if (q.recibo === "1") {
      history.replaceState(null, "", "#/ventas/" + v.id);
      setTimeout(function () {
        verRecibo(true);
      }, 30);
    }
  }

  function anular(v) {
    var motivo = "";
    var conPagos = D.pagadoVenta(v.id) > 0;
    var exigeMotivo = !!(v.enRoutero && LP.syncEntidad && LP.syncEntidad.activo()); // Routero guarda el motivo en la auditoría
    ui.confirmar(
      (v.tipo === "venta"
        ? LP.t("ven.1w") +
          v.ticket +
          " " +
          LP.t("ven.1x") +
          " " +
          U.plural(D.cajasVenta(v), LP.t("pl.caja"), LP.t("pl.cajas")) +
          " " +
          LP.t("ven.1y")
        : LP.t("ven.1z") + " " + v.cotizacion + ".") +
        (conPagos
          ? exigeMotivo
            ? " " + LP.t("ven.20") + U.dinero(D.pagadoVenta(v.id)) + LP.t("ven.21")
            : " " + LP.t("ven.22") + U.dinero(D.pagadoVenta(v.id)) + LP.t("ven.23")
          : "") +
        " " +
        LP.t("ven.24"),
      {
        titulo: LP.t("ven.16"),
        textoSi: LP.t("ven.25"),
        peligro: true,
        validar: function (el) {
          motivo = el.querySelector("#anular-motivo").value;
          if (exigeMotivo && motivo.trim().length < 5) {
            el.querySelector("#anular-motivo").focus();
            LP.ui.toast(LP.t("ven.26"), { tipo: "aviso" });
            return false;
          }
          return true;
        },
        extraHtml:
          '<div class="campo mt"><label for="anular-motivo">' +
          LP.t("ven.27") +
          (exigeMotivo ? LP.t("ven.28") : "opcional") +
          ')</label><input id="anular-motivo" type="text" placeholder="' +
          esc(LP.t("ven.29")) +
          '"></div>',
      }
    ).then(function (si) {
      if (!si) return;
      D.anularVenta(v.id, motivo);
      ui.toast(LP.t("ven.2a"));
      ui.refrescar();
    });
  }
})();
