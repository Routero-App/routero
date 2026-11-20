/* =====================================================================
   25-inventario.js — Inventario y gestión de recursos
   Rutas: #/inventario (existencias) · /movimientos · /faltantes · /recursos
   Toda entrada/salida queda como "movimiento" (LP.datos.movimientos()).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util, ui = LP.ui, D = LP.datos, IC = LP.ui.IC, C = LP.comun;
  var POR_PAGINA = 50;
  var PESTANAS = [["existencias", "Existencias"], ["movimientos", "Movimientos"], ["faltantes", "Faltantes para comprar"], ["recursos", "Camiones y vendedores"]];
  var TIPOS = { entrada: ["Entrada", "ok"], venta: ["Venta", "info"], ajuste: ["Ajuste", "aviso"], devolucion: ["Devolución", "naranja"], anulacion: ["Anulación", "neutro"] };
  var fx = { q: "", cat: "", solo: "" }, pagX = 0;
  var fm = { q: "", tipo: "", desde: "", hasta: "" }, pagM = 0;

  LP.pantallas.inventario = {
    render: function (el, args) {
      var tab = args[0] || "existencias";
      ui.encabezado("Inventario", "Existencias en " + LP.voc("unidad", { plural: true }) + " · entradas, ajustes, devoluciones, faltantes y recursos",
        '<button type="button" class="btn btn-primario" data-a="recibir">' + IC.descargar + "Recibir mercancía</button>" +
        '<button type="button" class="btn" data-a="ajuste">Ajuste (conteo)</button><button type="button" class="btn" data-a="devolucion">Devolución</button>',
        function (b, a) { if (a === "recibir") recibir(); else if (a === "ajuste") ajuste(); else if (a === "devolucion") devolucion(); });
      el.innerHTML = '<div class="pestanas" role="tablist">' + PESTANAS.map(function (p) {
        return '<button type="button" role="tab" class="' + (p[0] === tab ? "activo" : "") + '" data-tab="' + p[0] + '">' + esc(p[1]) + "</button>";
      }).join("") + '</div><div id="inv-cuerpo"></div>';
      ui.al(el, "click", "[data-tab]", function (b) { ui.ir("inventario/" + b.getAttribute("data-tab")); });
      var cuerpo = el.querySelector("#inv-cuerpo");
      if (tab === "movimientos") movimientos(cuerpo);
      else if (tab === "faltantes") faltantes(cuerpo);
      else if (tab === "recursos") recursos(cuerpo);
      else existencias(cuerpo);
    }
  };

  /* ---------------- Existencias ---------------- */
  function existencias(el) {
    var cfg = D.config();
    var valorTotal = 0, cajasTotal = 0;
    D.productos().forEach(function (p) { p.variantes.forEach(function (v) { var e = v.existencias || 0; if (e > 0) { cajasTotal += e; if (v.costo) valorTotal += e * v.costo; } }); });
    el.innerHTML = (D.controlInventario() ? "" : '<div class="aviso-caja info mb">El control de inventario está apagado (Configuración › Inventario): las ventas no descuentan existencias.</div>') + '<div class="rejilla r3 mb"><div class="tarjeta indicador"><span class="etq">Cajas en bodega</span><span class="valor">' + cajasTotal + "</span></div>" +
      '<div class="tarjeta indicador col-costo"><span class="etq">Valor al costo</span><span class="valor">' + U.dinero(valorTotal) + '</span><span class="det">Solo presentaciones con costo</span></div>' +
      '<a class="tarjeta indicador" href="#/inventario/faltantes"><span class="etq">Bajo mínimo o negativas</span><span class="valor' + (D.faltantes().length ? " ambar" : "") + '">' + D.faltantes().length + "</span></a></div>" +
      '<div class="fila" style="flex-wrap:nowrap"><div class="buscador" style="flex:1">' + IC.buscar + '<input type="search" id="ix-q" placeholder="Buscar producto, tamaño o sabor…" value="' + esc(fx.q) + '"></div></div>' +
      '<div class="chips mt-s" id="ix-f"><select class="chip" data-f="cat" aria-label="Categoría">' + ui.opciones(cfg.categorias, fx.cat, "Categoría: todas") + "</select>" +
      '<select class="chip" data-f="solo" aria-label="Mostrar">' + ui.opciones([{ v: "con", t: "Con existencias" }, { v: "bajo", t: "Bajo mínimo / agotado" }, { v: "neg", t: "Negativas" }], fx.solo, "Mostrar: todas") + "</select></div>" +
      '<div class="tarjeta mt" id="ix-tabla"></div>';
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
      el.querySelector("#ix-tabla").innerHTML = r.length ? '<p class="sub mb">' + U.plural(r.length, "presentación", "presentaciones") + '</p><div class="tabla-env"><table class="tabla"><thead><tr><th>Producto</th><th class="num">Existencias</th><th class="num ocultar-movil">Mínimo</th><th class="num ocultar-movil col-costo">Costo</th><th class="num ocultar-movil col-costo">Valor</th><th>Estado</th><th></th></tr></thead><tbody>' +
        trozo.map(function (x) {
          var e = x.v.existencias || 0;
          var est = C.insigniaStock(x.v);
          return "<tr><td><div class=\"nombre-fila\">" + esc(x.p.nombre) + '</div><div class="sub">' + esc(C.etiquetaVariante(x.v)) + "</div></td>" +
            '<td class="num negrita' + (e < 0 ? " rojo" : "") + '">' + e + '</td><td class="num ocultar-movil">' + (x.v.minimo || 0) + '</td><td class="num ocultar-movil">' + (x.v.costo ? U.dinero(x.v.costo) : "—") + "</td>" +
            '<td class="num ocultar-movil">' + (x.v.costo && e > 0 ? U.dinero(x.v.costo * e) : "—") + "</td><td>" + est + "</td>" +
            '<td><button type="button" class="btn btn-chico" data-ajustar="' + esc(x.v.id) + '">Ajustar</button></td></tr>';
        }).join("") + "</tbody></table></div>" + C.paginador(pagX, r.length, POR_PAGINA)
        : ui.vacio("Nada que mostrar", fx.solo === "con" ? "Todavía no hay existencias: toque “Recibir mercancía” para cargar lo que llega del proveedor." : "Cambie los filtros.");
    }
    el.querySelector("#ix-q").addEventListener("input", U.debounce(function (ev) { fx.q = ev.target.value; pagX = 0; pintar(); }, 150));
    el.querySelector("#ix-f").addEventListener("change", function (ev) { var f = ev.target.getAttribute("data-f"); if (f) { fx[f] = ev.target.value; pagX = 0; pintar(); } });
    ui.al(el, "click", "[data-pagina]", function (b) { pagX = +b.getAttribute("data-pagina"); pintar(); });
    ui.al(el, "click", "[data-ajustar]", function (b) { ajuste(D.variante(b.getAttribute("data-ajustar"))); });
    pintar();
  }

  /* ---------------- Recibir mercancía (varias líneas) ---------------- */
  function recibir() {
    var lineas = [];
    var m = ui.modal({
      titulo: "Recibir mercancía", tam: "grande",
      html: '<div class="campo"><label for="rm-nota">Nota / proveedor</label><input id="rm-nota" placeholder="Proveedor, carrito #…" value=""></div>' +
        '<div class="fila-entre mt"><p class="seccion-titulo" style="margin:0">Productos recibidos</p><button type="button" class="btn btn-azul" id="rm-agregar">' + IC.mas + "Agregar producto</button></div>" +
        '<div id="rm-lineas" class="mt-s"></div>',
      botones: [{ texto: "Cancelar" }, { texto: "Guardar entrada", clase: "btn-primario", id: "rm-guardar", accion: function (el) {
        var validas = lineas.filter(function (l) { return l.cajas > 0; });
        if (!validas.length) { ui.toast("Agregue al menos un producto con cajas.", { tipo: "aviso" }); return false; }
        D.recibirMercancia(validas, el.querySelector("#rm-nota").value.trim());
        ui.toast("Entrada guardada: " + U.plural(validas.reduce(function (s, l) { return s + l.cajas; }, 0), "caja", "cajas"));
        ui.refrescar();
      } }]
    });
    function pintar() {
      var c = m.el.querySelector("#rm-lineas");
      c.innerHTML = lineas.length ? '<div class="tabla-env"><table class="tabla tabla-variantes"><thead><tr><th>Producto</th><th>Cajas</th><th class="col-costo">Costo/caja (opcional)</th><th></th></tr></thead><tbody>' +
        lineas.map(function (l, i) {
          var x = D.variante(l.varianteId);
          return '<tr><td><div class="nombre-fila">' + esc(x.producto.nombre) + '</div><div class="sub">' + esc(C.etiquetaVariante(x.variante)) + " · hay " + (x.variante.existencias || 0) + "</div></td>" +
            '<td class="c-num"><input data-i="' + i + '" data-k="cajas" inputmode="numeric" value="' + (l.cajas || "") + '" aria-label="Cajas"></td>' +
            '<td class="c-dinero col-costo"><input data-i="' + i + '" data-k="costo" inputmode="decimal" value="' + (l.costo !== null && l.costo !== undefined ? U.centavosATexto(l.costo) : "") + '" aria-label="Costo"></td>' +
            '<td><button type="button" class="btn-icono peligro" data-q="' + i + '" aria-label="Quitar">' + IC.basura + "</button></td></tr>";
        }).join("") + "</tbody></table></div>" : '<p class="sub">Toque “Agregar producto” por cada producto que llegó.</p>';
    }
    m.el.querySelector("#rm-lineas").addEventListener("input", function (ev) {
      var i = ev.target.getAttribute("data-i"); if (i === null) return;
      var l = lineas[+i];
      if (ev.target.getAttribute("data-k") === "cajas") l.cajas = Math.max(0, U.aEntero(ev.target.value) || 0);
      else { var c = U.aCentavos(ev.target.value); l.costo = c === null ? null : c; }
    });
    ui.al(m.el, "click", "[data-q]", function (b) { lineas.splice(+b.getAttribute("data-q"), 1); pintar(); });
    m.el.querySelector("#rm-agregar").onclick = function () {
      C.elegirVariante({ titulo: "¿Qué producto llegó?", filtro: function (p, v) { return v.activo !== false; }, alElegir: function (x) {
        var ya = lineas.filter(function (l) { return l.varianteId === x.variante.id; })[0];
        if (!ya) lineas.push({ varianteId: x.variante.id, cajas: 1, costo: x.variante.costo !== undefined ? x.variante.costo : null });
        pintar();
        var ins = m.el.querySelectorAll('[data-k="cajas"]');
        var foco = ins[ya ? lineas.indexOf(ya) : ins.length - 1];
        if (foco) { foco.focus(); foco.select(); }
      } });
    };
    pintar();
  }

  /* ---------------- Ajuste por conteo físico ---------------- */
  function ajuste(xInicial) {
    function abrir(x) {
      ui.modal({
        titulo: "Ajuste por conteo físico",
        html: '<p class="negrita">' + esc(D.descripcion(x.producto, x.variante)) + '</p><p class="sub">El sistema dice que hay <b>' + (x.variante.existencias || 0) + "</b> cajas.</p>" +
          '<div class="campo mt"><label for="aj-conteo">¿Cuántas cajas contó?</label><input id="aj-conteo" inputmode="numeric" data-autofocus></div>' +
          '<div class="campo mt"><label for="aj-nota">Nota</label><input id="aj-nota" placeholder="Ej.: conteo del viernes"></div>',
        botones: [{ texto: "Cancelar" }, { texto: "Guardar ajuste", clase: "btn-primario", accion: function (el) {
          var n = U.aEntero(el.querySelector("#aj-conteo").value);
          if (n === null || n < 0) { ui.toast("Escriba el número de cajas contadas.", { tipo: "aviso" }); return false; }
          var mv = D.ajustarExistencia(x.variante.id, n, el.querySelector("#aj-nota").value.trim());
          ui.toast("Existencia fijada en " + n + " (diferencia " + (mv.cajas > 0 ? "+" : "") + mv.cajas + ")");
          ui.refrescar();
        } }]
      });
    }
    if (xInicial) abrir(xInicial); else C.elegirVariante({ titulo: "Ajuste: elegir producto", alElegir: abrir });
  }

  /* ---------------- Devolución ---------------- */
  function devolucion() {
    C.elegirVariante({ titulo: "Devolución: elegir producto", alElegir: function (x) {
      ui.modal({
        titulo: "Devolución de mercancía",
        html: '<p class="negrita">' + esc(D.descripcion(x.producto, x.variante)) + "</p>" +
          '<div class="campo mt"><label for="dv-cajas">Cajas que regresan al inventario</label><input id="dv-cajas" inputmode="numeric" data-autofocus></div>' +
          '<div class="campo mt"><label for="dv-nota">Motivo / cliente / ticket</label><input id="dv-nota" placeholder="Ej.: Pizzaria Olney, ticket #25371, lata golpeada"></div>',
        botones: [{ texto: "Cancelar" }, { texto: "Guardar devolución", clase: "btn-primario", accion: function (el) {
          var n = U.aEntero(el.querySelector("#dv-cajas").value);
          if (!n || n < 1) { ui.toast("Escriba cuántas cajas.", { tipo: "aviso" }); return false; }
          D.devolucion(x.variante.id, n, el.querySelector("#dv-nota").value.trim());
          ui.toast("Devolución guardada: +" + U.plural(n, "caja", "cajas")); ui.refrescar();
        } }]
      });
    } });
  }

  /* ---------------- Movimientos ---------------- */
  function movimientos(el) {
    el.innerHTML = '<div class="buscador">' + IC.buscar + '<input type="search" id="im-q" placeholder="Buscar producto o nota…" value="' + esc(fm.q) + '"></div>' +
      '<div class="chips mt-s" id="im-f"><select class="chip" data-f="tipo" aria-label="Tipo">' + ui.opciones(Object.keys(TIPOS).map(function (k) { return { v: k, t: TIPOS[k][0] }; }), fm.tipo, "Tipo: todos") + "</select>" +
      '<label class="chip">Desde <input type="date" data-f="desde" value="' + esc(fm.desde) + '" style="border:0;background:transparent;min-height:40px"></label>' +
      '<label class="chip">Hasta <input type="date" data-f="hasta" value="' + esc(fm.hasta) + '" style="border:0;background:transparent;min-height:40px"></label></div>' +
      '<div class="tarjeta mt" id="im-tabla"></div>';
    function pintar() {
      var r = D.movimientos().filter(function (m) {
        var d = U.fechaClave(m.fecha);
        if (fm.tipo && m.tipo !== fm.tipo) return false;
        if (fm.desde && d < fm.desde) return false;
        if (fm.hasta && d > fm.hasta) return false;
        if (fm.q) { var x = D.variante(m.varianteId); if (!U.coincide((x ? D.descripcion(x.producto, x.variante) : "") + " " + m.nota, fm.q)) return false; }
        return true;
      }).slice().reverse();
      var trozo = r.slice(pagM * POR_PAGINA, (pagM + 1) * POR_PAGINA);
      el.querySelector("#im-tabla").innerHTML = r.length ? '<div class="tabla-env"><table class="tabla"><thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th class="num">Cajas</th><th class="ocultar-movil">Nota</th></tr></thead><tbody>' +
        trozo.map(function (m) {
          var x = D.variante(m.varianteId), t = TIPOS[m.tipo] || [m.tipo, "neutro"];
          return "<tr><td>" + esc(U.fechaCorta(m.fecha)) + '<div class="sub">' + esc(U.hora(m.fecha)) + "</div></td><td>" + esc(x ? D.descripcion(x.producto, x.variante) : "(producto borrado)") + '<div class="sub solo-movil">' + esc(m.nota) + "</div></td>" +
            "<td>" + ui.insignia(t[0], t[1]) + '</td><td class="num negrita ' + (m.cajas < 0 ? "rojo" : "verde") + '">' + (m.cajas > 0 ? "+" : "") + m.cajas + '</td><td class="ocultar-movil sub">' + esc(m.nota) + "</td></tr>";
        }).join("") + "</tbody></table></div>" + C.paginador(pagM, r.length, POR_PAGINA)
        : ui.vacio("Sin movimientos", "Aquí se ven las entradas, ventas, ajustes y devoluciones.");
    }
    el.querySelector("#im-q").addEventListener("input", U.debounce(function (ev) { fm.q = ev.target.value; pagM = 0; pintar(); }, 150));
    el.querySelector("#im-f").addEventListener("change", function (ev) { var f = ev.target.getAttribute("data-f"); if (f) { fm[f] = ev.target.value; pagM = 0; pintar(); } });
    ui.al(el, "click", "[data-pagina]", function (b) { pagM = +b.getAttribute("data-pagina"); pintar(); });
    pintar();
  }

  /* ---------------- Faltantes ---------------- */
  function faltantes(el) {
    var r = D.faltantes();
    el.innerHTML = '<div class="grupo-botones mb"><button type="button" class="btn" data-a="csv"' + (r.length ? "" : " disabled") + ">" + IC.descargar + 'Exportar CSV</button><button type="button" class="btn" data-a="imprimir"' + (r.length ? "" : " disabled") + ">" + IC.imprimir + "Imprimir (hoja carta)</button></div>" +
      '<div class="tarjeta">' + (r.length ? '<div class="tabla-env"><table class="tabla"><thead><tr><th>Producto</th><th class="num">Hay</th><th class="num">Mínimo</th><th class="num">Comprar</th><th class="num ocultar-movil">Costo</th></tr></thead><tbody>' +
        r.map(function (x) {
          var e = x.variante.existencias || 0;
          return "<tr><td><div class=\"nombre-fila\">" + esc(x.producto.nombre) + '</div><div class="sub">' + esc(C.etiquetaVariante(x.variante)) + '</div></td><td class="num negrita' + (e < 0 ? " rojo" : "") + '">' + e +
            '</td><td class="num">' + (x.variante.minimo || 0) + '</td><td class="num negrita">' + Math.max(x.falta, e < 0 ? -e : 0) + '</td><td class="num ocultar-movil">' + (x.variante.costo ? U.dinero(x.variante.costo) : "—") + "</td></tr>";
        }).join("") + "</tbody></table></div>"
        : ui.vacio("No falta nada", "Aquí aparecen las presentaciones con existencia negativa o por debajo del mínimo. Ponga el mínimo de cada presentación en Catálogo.")) + "</div>";
    function filas() {
      return r.map(function (x) {
        var e = x.variante.existencias || 0;
        return [x.producto.categoria, x.producto.nombre, C.etiquetaVariante(x.variante), e, x.variante.minimo || 0, Math.max(x.falta, e < 0 ? -e : 0), x.variante.costo ? U.centavosATexto(x.variante.costo) : ""];
      });
    }
    ui.al(el, "click", "[data-a]", function (b) {
      if (b.getAttribute("data-a") === "csv") {
        U.descargar("faltantes-" + U.hoy() + ".csv", U.escribirCSV([["Categoría", "Producto", "Presentación", "Hay", "Mínimo", "Comprar", "Costo"]].concat(filas())), "text/csv;charset=utf-8");
        ui.toast("Se descargó la lista de faltantes.");
      } else {
        LP.impresion.hojaCarta("Faltantes para comprar", "<table><tr><th>Categoría</th><th>Producto</th><th>Presentación</th><th class=n>Hay</th><th class=n>Mínimo</th><th class=n>Comprar</th><th>✓</th></tr>" +
          filas().map(function (f) { return "<tr><td>" + esc(f[0]) + "</td><td>" + esc(f[1]) + "</td><td>" + esc(f[2]) + "</td><td class=n>" + f[3] + "</td><td class=n>" + f[4] + "</td><td class=n><b>" + f[5] + "</b></td><td style='width:40px'></td></tr>"; }).join("") + "</table>");
      }
    });
  }

  /* ---------------- Recursos: camiones y vendedores ---------------- */
  function recursos(el) {
    var cfg = D.config();
    var dias = [], f = U.hoy();
    if (!U.esDiaReparto(f)) f = U.proximoDiaHabil(f);
    for (var i = 0, nd = Math.max(5, U.diasReparto().length); i < nd; i++) { dias.push(f); f = U.proximoDiaHabil(f); }
    var h = '<div class="tarjeta"><div class="tarjeta-cab"><h3>Camiones: cajas asignadas vs capacidad</h3><a class="btn btn-chico" href="#/config/camiones">Editar camiones</a></div>' +
      ((cfg.camiones || []).length ? '<div class="tabla-env"><table class="tabla"><thead><tr><th>Camión</th>' + dias.map(function (d) { return "<th>" + esc(U.nombreDiaCorto(U.diaSemana(d)) + " " + U.fechaCorta(d).slice(0, 5)) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        cfg.camiones.map(function (c) {
          return '<tr><td class="nombre-fila">' + esc(c.nombre) + '<div class="sub">Capacidad ' + c.capacidad + "</div></td>" + dias.map(function (d) {
            var n = D.cajasCamion(c.id, d);
            var pct = c.capacidad ? n * 100 / c.capacidad : 0;
            return '<td style="min-width:110px"><a href="#/entregas?fecha=' + d + '" style="color:inherit;text-decoration:none"><div class="num negrita' + (n > c.capacidad ? " rojo" : "") + '">' + n + " / " + c.capacidad + (n > c.capacidad ? " · se pasa" : "") + "</div>" +
              '<div class="barra-progreso' + (n > c.capacidad ? " pasado" : pct > 90 ? " casi" : "") + '"><div style="width:' + Math.min(100, pct) + '%"></div></div></a></td>';
          }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>" : '<p class="sub">No hay camiones. Agréguelos en Configuración.</p>') + "</div>";
    var hoy = U.hoy(), lunes = U.sumarDias(hoy, -(U.diaSemana(hoy) - 1));
    h += '<div class="tarjeta"><div class="tarjeta-cab"><h3>Vendedores: ventas del día y de la semana</h3><a class="btn btn-chico" href="#/config/vendedores">Editar vendedores</a></div>' +
      '<div class="tabla-env"><table class="tabla"><thead><tr><th>Vendedor</th><th class="num">Hoy</th><th class="num">Tickets hoy</th><th class="num">Semana (desde el lunes)</th><th class="num">Tickets semana</th><th class="num">Cajas semana</th></tr></thead><tbody>' +
      cfg.vendedores.map(function (vn) {
        var vs = D.ventas().filter(function (v) { return v.tipo === "venta" && v.estado !== "anulada" && v.vendedor === vn && U.fechaClave(v.fecha) >= lunes; });
        var vh = vs.filter(function (v) { return U.fechaClave(v.fecha) === hoy; });
        return '<tr><td class="nombre-fila">' + esc(vn) + (vn === cfg.vendedorActual ? " " + ui.insignia("Actual", "naranja") : "") + '</td><td class="num negrita">' + U.dinero(vh.reduce(function (s, v) { return s + v.total; }, 0)) + '</td><td class="num">' + vh.length +
          '</td><td class="num negrita">' + U.dinero(vs.reduce(function (s, v) { return s + v.total; }, 0)) + '</td><td class="num">' + vs.length + '</td><td class="num">' + vs.reduce(function (s, v) { return s + D.cajasVenta(v); }, 0) + "</td></tr>";
      }).join("") + "</tbody></table></div></div>";
    el.innerHTML = h;
  }

  LP.inventarioUI = { recibir: recibir, ajuste: ajuste, devolucion: devolucion };
})();
