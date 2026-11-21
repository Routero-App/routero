/* =====================================================================
   20-inicio.js — Pantalla de Inicio (resumen del día)
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util, ui = LP.ui, D = LP.datos;

  LP.pantallas.inicio = {
    render: function (el) {
      var cfg = D.config(), hoy = U.hoy();
      var manana = U.proximoDiaHabil(hoy);
      ui.encabezado("Inicio", U.nombreDia(U.diaSemana(hoy)) + " " + U.fechaCorta(hoy) + " · " + LP.voc("vendedor", { mayus: true }) + ": " + (cfg.vendedorActual || "—"),
        '<a class="btn btn-primario btn-grande" href="#/pos/nueva">' + ui.IC.mas + "Nueva venta</a>" +
        (LP.permisos.puede("ver:panel") ? '<a class="btn" href="#/panel">Panel</a>' : "") +
        (LP.sync && LP.sync.activo && D.estadoSync() ? '<a class="btn" href="#/pedidos-hoja">' + esc(LP.voc("pedido", { plural: true, mayus: true })) + " de la hoja</a>" : ""));

      var ventasHoy = LP.permisos.ventas().filter(function (v) { return v.tipo === "venta" && v.estado !== "anulada" && U.fechaClave(v.fecha) === hoy; });
      var totalHoy = ventasHoy.reduce(function (s, v) { return s + v.total; }, 0);
      var cajasHoy = ventasHoy.reduce(function (s, v) { return s + D.cajasVenta(v); }, 0);
      var cartera = 0, deudores = [];
      D.clientes().forEach(function (c) {
        var s = D.saldoCliente(c.id);
        if (s > 0) { cartera += s; var d = D.antiguedadCliente(c.id); if (d > 7) deudores.push({ c: c, s: s, d: d }); }
      });
      deudores.sort(function (a, b) { return b.d - a.d; });
      var bajos = D.faltantes();

      function resumenEntregas(fecha) {
        var ventas = LP.permisos.ventas().filter(function (v) { return v.tipo === "venta" && v.estado !== "anulada" && v.entrega && v.entrega.fecha === fecha; });
        var entregadas = ventas.filter(function (v) { return v.entrega.estado === "entregado"; }).length;
        var cams = (!LP.pers.modulo("camiones") ? [] : cfg.camiones || []).map(function (c) {
          var n = D.cajasCamion(c.id, fecha);
          return '<div class="mt-s"><div class="fila-entre sub"><span>' + esc(c.nombre) + "</span><span class=\"num\">" + n + " / " + c.capacidad + " " + esc(LP.voc("unidad", { plural: true })) + "</span></div>" +
            '<div class="barra-progreso' + (n > c.capacidad ? " pasado" : n > c.capacidad * 0.9 ? " casi" : "") + '"><div style="width:' + Math.min(100, c.capacidad ? n * 100 / c.capacidad : 0) + '%"></div></div></div>';
        }).join("");
        return { total: ventas.length, entregadas: entregadas, pendientes: ventas.length - entregadas, cams: cams };
      }
      var eHoy = resumenEntregas(hoy), eMan = resumenEntregas(manana);
      function pedidos(n) { return U.plural(n, LP.voc("pedido"), LP.voc("pedido", { plural: true })); }
      var ult = LP.permisos.ventas().slice().sort(function (a, b) { return a.fecha < b.fecha ? 1 : -1; }).slice(0, 8);

      var h = "";
      var ultimo = D.meta("ultimoRespaldo");
      var hayDatos = LP.permisos.ventas().length || D.pagos().length;
      if (hayDatos && (!ultimo || U.diasDesde(ultimo) >= 7)) {
        h += '<div class="aviso-caja aviso mb">' + ui.IC.alerta + '<span style="flex:1">' +
          (ultimo ? "El último respaldo fue hace " + U.diasDesde(ultimo) + " días." : "Todavía no ha hecho un respaldo de los datos.") +
          ' Los datos viven solo en este iPad: haga un respaldo cada semana.</span><a class="btn btn-chico" href="#/config/respaldo">Hacer respaldo</a></div>';
      }

      // Tarjetas: cada una se arma aparte; Personalizar → Vistas decide cuáles salen y en qué orden, y los módulos apagados las quitan.
      var voc = LP.voc, cli = function (n) { return n === 1 ? voc("cliente") : voc("cliente", { plural: true }); }, uni = voc("unidad", { plural: true });
      var pl = function (n, uno, varios) { return U.plural(n, uno, varios); };
      var T = {
        ventasHoy: ["ind", '<a class="tarjeta indicador" href="#/ventas?desde=' + hoy + '&hasta=' + hoy + '"><span class="etq">Ventas de hoy</span><span class="valor">' + U.dinero(totalHoy) + '</span><span class="det">' + U.plural(ventasHoy.length, "ticket", "tickets") + "</span></a>"],
        cajasHoy: ["ind", '<div class="tarjeta indicador"><span class="etq">' + esc(voc("unidad", { plural: true, mayus: true })) + " vendid" + (LP.pers.genero("unidad") === "f" ? "as" : "os") + ' hoy</span><span class="valor">' + cajasHoy + '</span><span class="det">' +
          (LP.pers.modulo("pedidoMinimo") ? esc(voc("pedido", { mayus: true })) + " mínimo: " + cfg.pedidoMinimoCajas + " " + esc(uni) : "") + "</span></div>"],
        cartera: ["ind", '<a class="tarjeta indicador" href="#/pagos"><span class="etq">Por cobrar (cartera)</span><span class="valor' + (cartera > 0 ? " rojo" : "") + '">' + U.dinero(cartera) + '</span><span class="det">' + deudores.length + " " + esc(deudores.length === 1 ? voc("cliente") + " debe" : voc("cliente", { plural: true }) + " deben") + " hace más de 7 días</span></a>"],
        stockBajo: ["ind", '<a class="tarjeta indicador" href="#/inventario/faltantes"><span class="etq">Stock bajo o agotado</span><span class="valor' + (bajos.length ? " ambar" : "") + '">' + bajos.length + '</span><span class="det">' + esc(voc("producto", { plural: true, mayus: true })) + " bajo el mínimo</span></a>"],
        entregasHoy: ["dos", '<a class="tarjeta" href="#/entregas?fecha=' + hoy + '" style="text-decoration:none;color:inherit"><div class="tarjeta-cab"><h3>Entregas de hoy</h3>' + ui.insignia(U.plural(eHoy.pendientes, "pendiente", "pendientes"), eHoy.pendientes ? "aviso" : "neutro") + "</div>" +
          '<div class="sub">' + pedidos(eHoy.total) + " · " + U.plural(eHoy.entregadas, "entregado", "entregados") + "</div>" + eHoy.cams + "</a>"],
        entregasManana: ["dos", '<a class="tarjeta" href="#/entregas?fecha=' + manana + '" style="text-decoration:none;color:inherit"><div class="tarjeta-cab"><h3>Entregas del ' + esc(U.nombreDia(U.diaSemana(manana)).toLowerCase()) + "</h3>" + ui.insignia(pedidos(eMan.total), "info") + "</div>" +
          '<div class="sub">' + U.fechaCorta(manana) + " · " + U.plural(eMan.pendientes, "pendiente", "pendientes") + "</div>" + eMan.cams + "</a>"],
        ultimosTickets: ["dos", '<div class="tarjeta"><div class="tarjeta-cab"><h3>Últimos tickets</h3><a class="btn btn-chico" href="#/ventas">Ver todas</a></div>' +
          (ult.length ? '<div class="lista-filas">' + ult.map(function (v) {
            var saldo = D.saldoVenta(v);
            return '<a class="fila-lista" href="#/ventas/' + esc(v.id) + '"><div class="crece"><div class="nombre-fila">' +
              (v.tipo === "cotizacion" ? esc(v.cotizacion || "Cotización") : "#" + v.ticket + ui.provisional(v.ticketProvisional)) + " · " + esc(v.cliente.nombre) + '</div><div class="sub">' +
              esc(U.fechaHora(v.fecha)) + (v.demo ? " · Prueba" : "") + '</div></div><div class="derecha"><div class="negrita num">' + U.dinero(v.total) + "</div>" +
              (v.estado === "anulada" ? ui.insignia("Anulada", "neutro") : v.tipo === "cotizacion" ? ui.insignia("Cotización", "info") :
                saldo > 0 ? '<div class="rojo sub num">Saldo ' + U.dinero(saldo) + "</div>" : ui.insignia("Pagado", "ok")) + "</div></a>";
          }).join("") + "</div>" : ui.vacio("Todavía no hay ventas", "Toque “Nueva venta” para hacer el primer ticket.", '<a class="btn btn-primario" href="#/pos/nueva">Nueva venta</a>')) +
          "</div>"],
        deudores: ["dos", '<div class="tarjeta"><div class="tarjeta-cab"><h3>' + esc(voc("cliente", { plural: true, mayus: true })) + ' que deben más de 7 días</h3><a class="btn btn-chico" href="#/pagos">Cobros</a></div>' +
          (deudores.length ? '<div class="lista-filas">' + deudores.slice(0, 8).map(function (x) {
            return '<a class="fila-lista" href="#/clientes/' + esc(x.c.id) + '"><div class="crece"><div class="nombre-fila">' + esc(x.c.nombre) + '</div><div class="sub">' + esc(x.c.direccion) + "</div></div>" +
              '<div class="derecha"><div class="rojo negrita num">' + U.dinero(x.s) + '</div><div class="semaforo ' + (x.d > 30 ? "rojo" : "ambar") + '">' + x.d + " días</div></div></a>";
          }).join("") + "</div>" : ui.vacio("Nadie debe más de 7 días", "Aquí saldrán los " + voc("cliente", { plural: true }) + " con saldo viejo.")) +
          "</div>"],
        productosBajos: ["ancho", bajos.length ? '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>' + esc(voc("producto", { plural: true, mayus: true })) + ' con stock bajo</h3><a class="btn btn-chico" href="#/inventario/faltantes">Lista de faltantes</a></div><div class="lista-filas">' +
          bajos.slice(0, 6).map(function (x) {
            return '<div class="fila-lista"><div class="crece"><div class="nombre-fila">' + esc(x.producto.nombre) + '</div><div class="sub">' + esc(LP.comun.etiquetaVariante(x.variante)) + "</div></div>" +
              '<div class="derecha">' + LP.comun.textoExistencias(x.variante) + '<div class="sub">Mínimo ' + x.variante.minimo + "</div></div></div>";
          }).join("") + "</div></div>" : ""]
      };
      var MODULO = { cartera: "cobros", deudores: "cobros", stockBajo: "inventario", productosBajos: "inventario", entregasHoy: "entregas", entregasManana: "entregas" };
      var orden = LP.pers.tarjetasInicio().filter(function (id) { return T[id] && (!MODULO[id] || LP.pers.modulo(MODULO[id])); });
      var grupos = [];       // tarjetas seguidas del mismo tipo comparten fila: 4 indicadores · de 2 en 2 las medianas · una a todo lo ancho
      orden.forEach(function (id) {
        var tipo = T[id][0], g = grupos[grupos.length - 1];
        if (!g || g.tipo !== tipo || tipo === "ancho" || (tipo === "dos" && g.items.length >= 2) || (tipo === "ind" && g.items.length >= 4)) grupos.push(g = { tipo: tipo, items: [] });
        g.items.push(T[id][1]);
      });
      h += LP.comun.bloquePrueba();      // empresa vacía / material de prueba cargado (solo empresas de Routero)
      grupos.forEach(function (g, i) {
        var cuerpo = g.items.join("");
        if (g.tipo === "ancho") h += cuerpo;
        else if (g.tipo === "ind") h += '<div class="rejilla r4' + (i ? " mt" : "") + '">' + cuerpo + "</div>";
        else h += '<div class="rejilla r2 mt">' + cuerpo + "</div>";
      });
      if (!orden.length) h += ui.vacio("Inicio sin tarjetas", "Puede elegir qué tarjetas mostrar en Configuración → Personalizar → Vistas.");
      el.innerHTML = h;
      LP.comun.enlazarPrueba(el);
    }
  };
})();
