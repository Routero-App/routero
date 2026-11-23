/* =====================================================================
   29-importar.js — Importar clientes y productos desde CSV
   Pasos: 1) elegir archivo  2) mapear columnas (se adivinan solas)
          3) vista previa con duplicados marcados  4) importar
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util, ui = LP.ui, D = LP.datos, IC = LP.ui.IC;

  /**
   * Pantalla genérica de importación.
   * def = { titulo, sub, campos:[{k, t, alias:[...], oblig}], preparar(filaObj) → {obj, error}, esDuplicado(obj, anteriores) → texto|"" ,
   *         importar(objs, opciones) → resumen texto, volver, opcionesHtml }
   */
  function importador(el, def) {
    ui.encabezado(def.titulo, def.sub, '<a class="btn btn-secundario" href="' + def.volver + '">' + IC.atras + LP.t("login.12") + "</a>");
    var filas = null, cabecera = [], mapa = {};
    el.innerHTML = '<div style="max-width:1000px"><div class="tarjeta"><h3>' + LP.t("imr.1") + '</h3><p class="sub mt-s">' + esc(def.ayuda) + "</p>" +
      '<label class="btn btn-primario mt" style="position:relative">' + IC.subir + LP.t("imr.2") + '<input type="file" id="im-archivo" accept=".csv,text/csv,.txt" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>' +
      '<span class="sub" id="im-nombre" style="margin-left:12px"></span></div><div id="im-paso2"></div><div id="im-paso3"></div></div>';
    el.querySelector("#im-archivo").addEventListener("change", function (ev) {
      var f = ev.target.files && ev.target.files[0]; if (!f) return;
      el.querySelector("#im-nombre").textContent = f.name;
      U.leerArchivo(f).then(function (txt) {
        var todas = U.leerCSV(txt);
        if (todas.length < 2) { ui.avisar(LP.t("imr.3"), LP.t("cfg.41")); return; }
        cabecera = todas[0].map(function (h) { return h.trim(); });
        filas = todas.slice(1);
        adivinar(); pintarMapa(); pintarVista();
      });
    });
    function adivinar() {
      mapa = {};
      def.campos.forEach(function (c) {
        var i = cabecera.findIndex(function (h) {
          var n = U.normalizar(h);
          return [c.t].concat(c.alias || []).some(function (a) { return U.normalizar(a) === n; });
        });
        mapa[c.k] = i;
      });
    }
    function pintarMapa() {
      el.querySelector("#im-paso2").innerHTML = '<div class="tarjeta"><h3>' + LP.t("imr.4") + '</h3><p class="sub mt-s">' + LP.t("imr.5") + '</p><div class="rejilla r3 mt">' +
        def.campos.map(function (c) {
          return '<div class="campo"><label for="map-' + c.k + '"' + (c.oblig ? ' class="obligatorio"' : "") + ">" + esc(c.t) + '</label><select id="map-' + c.k + '" data-k="' + c.k + '">' +
            '<option value="-1">' + LP.t("imr.6") + '</option>' + cabecera.map(function (h, i) { return '<option value="' + i + '"' + (mapa[c.k] === i ? " selected" : "") + ">" + esc(h || LP.t("imr.7") + " " + (i + 1)) + "</option>"; }).join("") + "</select></div>";
        }).join("") + "</div>" + (def.opcionesHtml || "") + "</div>";
      el.querySelector("#im-paso2").addEventListener("change", function (ev) {
        var k = ev.target.getAttribute("data-k"); if (k) { mapa[k] = +ev.target.value; }
        pintarVista();
      });
    }
    function objetos() {
      var anteriores = [];
      return filas.map(function (f, n) {
        var o = {};
        def.campos.forEach(function (c) { o[c.k] = mapa[c.k] >= 0 ? String(f[mapa[c.k]] || "").trim() : ""; });
        var r = def.preparar(o, opciones());
        r.n = n + 2;
        if (!r.error) {
          r.dup = def.esDuplicado(r.obj, anteriores, opciones());
          anteriores.push(r.obj);
        }
        return r;
      });
    }
    function opciones() {
      var o = {};
      el.querySelectorAll("[data-opcion]").forEach(function (x) { o[x.getAttribute("data-opcion")] = x.type === "checkbox" ? x.checked : x.value; });
      return o;
    }
    function pintarVista() {
      var faltan = def.campos.filter(function (c) { return c.oblig && !(mapa[c.k] >= 0); });
      var p3 = el.querySelector("#im-paso3");
      if (faltan.length) { p3.innerHTML = '<div class="tarjeta"><div class="aviso-caja aviso">' + LP.t("imr.8") + ' ' + esc(faltan.map(function (c) { return c.t; }).join(", ")) + "</div></div>"; return; }
      var lista = objetos();
      var nuevos = lista.filter(function (r) { return !r.error && !r.dup; }), dups = lista.filter(function (r) { return !r.error && r.dup; }), errs = lista.filter(function (r) { return r.error; });
      p3.innerHTML = '<div class="tarjeta"><h3>' + LP.t("imr.9") + '</h3><div class="fila mt-s">' + ui.insignia(nuevos.length + " " + LP.t("pl.nuevos"), "ok") + ui.insignia(dups.length + " " + LP.t("imr.a"), "aviso") + ui.insignia(errs.length + " " + LP.t("imr.b"), "peligro") + "</div>" +
        '<div class="tabla-env mt"><table class="tabla"><thead><tr><th>' + LP.t("imr.c") + '</th><th>' + LP.t("imr.d") + '</th><th>' + LP.t("imr.e") + '</th></tr></thead><tbody>' +
        lista.slice(0, 200).map(function (r) {
          return "<tr><td class=\"num\">" + r.n + "</td><td>" + esc(r.resumen || "") + "</td><td>" + (r.error ? ui.insignia(r.error, "peligro") : r.dup ? ui.insignia(LP.t("imr.f") + " " + r.dup, "aviso") : ui.insignia(LP.t.val("Nuevo"), "ok")) + "</td></tr>";
        }).join("") + "</tbody></table></div>" + (lista.length > 200 ? '<p class="sub mt-s">' + LP.t("imr.g") + ' ' + lista.length + " " + LP.t("imr.14") + "</p>" : "") +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario btn-grande" id="im-importar"' + (nuevos.length ? "" : " disabled") + ">" + LP.t("cfg.41") + " " + nuevos.length + "</button></div></div>";
      p3.querySelector("#im-importar").onclick = function () {
        ui.confirmar(LP.t("imr.h") + " " + nuevos.length + " " + LP.t("imr.i"), { titulo: LP.t("cfg.41"), textoSi: LP.t("cfg.41") }).then(function (si) {
          if (!si) return;
          var res = def.importar(nuevos.map(function (r) { return r.obj; }), opciones());
          ui.toast(res, { ms: 5000 });
          ui.ir(def.volver.replace(/^#\//, ""));
        });
      };
    }
  }

  /* ---------------- Clientes ---------------- */
  // un valor de datos en español ("Semanal") se reconoce escrito en cualquier idioma (val.<valor> en cada diccionario)
  function coincideValor(valor, texto, exacto) {
    var q = U.normalizar(texto);
    return [valor].concat(LP.i18n.variantes("val." + U.slug(valor).replace(/-/g, "_"))).some(function (x) { var n = U.normalizar(x); return exacto ? n === q : q.indexOf(n) >= 0; });
  }
  var DIAS = { lunes: 1, lun: 1, martes: 2, mar: 2, miercoles: 3, mie: 3, jueves: 4, jue: 4, viernes: 5, vie: 5, monday: 1, mon: 1, tuesday: 2, tue: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, friday: 5, fri: 5 };
  function clientes(el) {
    var cfg = D.config();
    importador(el, {
      titulo: LP.t("cfg.41") + " " + LP.voc("cliente", { plural: true }), sub: LP.t("imr.j") + " " + LP.voc("cliente", { plural: true }) + " " + LP.t("imr.k"), volver: "#/clientes",
      ayuda: LP.t("imr.l"),
      campos: [
        { k: "nombre", t: LP.t("cli.g"), alias: ["Cliente", "Negocio", "Compañía"], oblig: true }, { k: "direccion", t: LP.t("cli.p"), alias: ["Direccion", "Address"] },
        { k: "telefono", t: LP.t("pers.1k"), alias: ["Telefono", "Tel", "Phone"] }, { k: "cp", t: "CP", alias: ["Código postal", "Zip"] }, { k: "zona", t: LP.t("imp.y"), alias: ["Ruta"] },
        { k: "ultimo", t: LP.t("imr.m"), alias: ["Ultimo pedido"] }, { k: "diasSin", t: LP.t("imr.n"), alias: ["Dias sin pedir"] }, { k: "diaFijo", t: LP.t("imr.o"), alias: ["Dia fijo", "Días fijos"] },
        { k: "estado", t: LP.t("asis.f") }, { k: "frecuencia", t: LP.t("cli.23") }, { k: "horaLlamar", t: LP.t("cli.m") }, { k: "formaContacto", t: LP.t("cli.l") },
        { k: "contacto", t: LP.t("cli.e"), alias: ["Persona de contacto"] }, { k: "email", t: LP.t("login.s"), alias: ["Email"] }, { k: "notas", t: LP.t("pos.u") }
      ].concat(LP.campos.camposImportar("clientes")),       // campos personalizados: se mapean por el encabezado (su etiqueta)
      preparar: function (o) {
        if (!o.nombre) return { error: LP.t("imr.p"), resumen: o.direccion };
        var c = LP.clientesUI.clienteVacio();
        c.nombre = o.nombre; c.direccion = o.direccion; c.telefono = U.formatoTelefono(o.telefono);
        c.cp = /^\d{5}/.test(o.cp) ? o.cp.slice(0, 5) : "";
        var zona = cfg.zonas.filter(function (z) { return U.normalizar(z) === U.normalizar(o.zona); })[0];
        c.zona = zona || o.zona;
        c.diasFijos = U.normalizar(o.diaFijo).split(/[^a-z]+/).map(function (d) { return DIAS[d]; }).filter(Boolean);
        var est = ["Activo", "Nuevo", "En Pausa", "Inactivo"].filter(function (e) { return coincideValor(e, o.estado, true); })[0];
        c.estadoCliente = est || "Activo";
        var fr = ["Semanal", "Dos veces por semana", "Cada dos semanas", "Cada tres semanas"].filter(function (e) { return coincideValor(e, o.frecuencia, true); })[0];
        if (fr) c.frecuencia = fr;
        c.horaLlamar = o.horaLlamar;
        var fc = ["Llamada", "WhatsApp", "Mensaje"].filter(function (e) { return coincideValor(e, o.formaContacto, false); })[0];
        if (fc) c.formaContacto = fc;
        c.contacto = o.contacto; c.email = o.email;
        c.notas = [o.notas, o.ultimo ? LP.t("imr.q") + " " + o.ultimo : "", o.diasSin ? LP.t("imr.r") + " " + o.diasSin : ""].filter(Boolean).join(" · ");
        if (!c.direccion && !c.telefono) return { error: LP.t("imr.s"), resumen: c.nombre };
        var cp = LP.campos.desdeTexto("clientes", o);
        if (cp.error) return { error: LP.t("campos.err.import", { x: cp.error }), resumen: c.nombre };
        if (Object.keys(cp.valores).length) c.campos = cp.valores;
        return { obj: c, resumen: c.nombre + " · " + [c.direccion, c.zona, c.telefono].filter(Boolean).join(" · ") };
      },
      esDuplicado: function (c, anteriores) {
        var clave = U.normalizar(c.nombre) + "|" + U.normalizar(c.direccion);
        var ex = D.clientes().filter(function (x) { return U.normalizar(x.nombre) + "|" + U.normalizar(x.direccion) === clave; })[0];
        if (ex) return ex.nombre + " (" + ex.id + ")";
        if (anteriores.some(function (x) { return U.normalizar(x.nombre) + "|" + U.normalizar(x.direccion) === clave; })) return LP.t("imr.t");
        return "";
      },
      importar: function (lista) {
        lista.forEach(function (c) { D.guardarCliente(c); });
        return LP.t("imr.u") + " " + U.plural(lista.length, LP.t("pl.cliente"), LP.t("pl.clientes")) + ".";
      }
    });
  }

  /* ---------------- Productos ---------------- */
  function productos(el) {
    importador(el, {
      titulo: LP.t("imr.v"), sub: LP.t("imr.w"), volver: "#/catalogo",
      ayuda: LP.t("imr.x"),
      opcionesHtml: '<label class="casilla mt"><input type="checkbox" data-opcion="actualizar"> ' + LP.t("imr.y") + '</label>',
      campos: [
        { k: "categoria", t: LP.t("com.l"), alias: ["Categoria"], oblig: true }, { k: "producto", t: LP.t("pers.c"), alias: ["Nombre"], oblig: true },
        { k: "tamano", t: LP.t("lista.l"), alias: ["Tamano", "Size"] }, { k: "sabor", t: LP.t("cat.14"), alias: ["Flavor"] }, { k: "unidades", t: LP.t("cfg.51"), alias: ["Unidades por caja", "Pack"] },
        { k: "precio", t: LP.t("ven.9"), alias: ["Precio por caja"] }, { k: "notas", t: LP.t("pos.u") }
      ].concat(LP.campos.camposImportar("productos")),      // campos personalizados: se mapean por el encabezado (su etiqueta)
      preparar: function (o) {
        if (!o.producto) return { error: LP.t("imr.z"), resumen: o.categoria };
        if (!o.categoria) return { error: LP.t("lista.s"), resumen: o.producto };
        var precio = o.precio ? U.aCentavos(o.precio) : 0;
        if (precio === null || precio < 0) return { error: LP.t("imr.10"), resumen: o.producto };
        var u = o.unidades ? U.aEntero(o.unidades) : null;
        var oz = /(\d+(?:\.\d+)?)\s*oz/i.exec(o.tamano);
        var cp = LP.campos.desdeTexto("productos", o);
        if (cp.error) return { error: LP.t("campos.err.import", { x: cp.error }), resumen: o.producto };
        return { obj: { campos: cp.valores,  categoria: o.categoria, producto: o.producto, tamano: o.tamano, sabor: o.sabor, unidades: u, precio: precio, desde: /desde/i.test(o.notas), notas: /desde/i.test(o.notas) ? "" : o.notas, oz: oz ? parseFloat(oz[1]) : null },
                 resumen: [o.categoria, o.producto, o.tamano, o.sabor, o.precio ? "$" + o.precio : LP.t("cat.1")].filter(Boolean).join(" · ") };
      },
      esDuplicado: function (x, anteriores, op) {
        var p = D.productos().filter(function (pp) { return U.normalizar(pp.nombre) === U.normalizar(x.producto) && pp.categoria === x.categoria; })[0];
        var v = p && p.variantes.filter(function (vv) { return U.normalizar(vv.tamano) === U.normalizar(x.tamano) && U.normalizar(vv.sabor) === U.normalizar(x.sabor); })[0];
        if (v && !op.actualizar) return LP.t("imr.11");
        if (anteriores.some(function (a) { return a.categoria === x.categoria && U.normalizar(a.producto) === U.normalizar(x.producto) && U.normalizar(a.tamano) === U.normalizar(x.tamano) && U.normalizar(a.sabor) === U.normalizar(x.sabor); })) return LP.t("imr.t");
        return "";
      },
      importar: function (lista, op) {
        var nP = 0, nV = 0, nA = 0;
        var tocados = {};
        lista.forEach(function (x) {
          var p = D.productos().filter(function (pp) { return U.normalizar(pp.nombre) === U.normalizar(x.producto) && pp.categoria === x.categoria; })[0];
          if (!p) {
            p = { id: "", nombre: x.producto, categoria: x.categoria, aplicaSodaTax: ["Sodas", "Jugos y tés", "Energéticas y deportivas", "Maltas", "Lácteos y café"].indexOf(x.categoria) >= 0,
                  notas: x.notas || "", activo: true, variantes: [] };
            if (Object.keys(x.campos || {}).length) p.campos = x.campos;
            p = D.guardarProducto(p); nP++;
          } else if (op.actualizar && Object.keys(x.campos || {}).length) p.campos = Object.assign({}, p.campos, x.campos);
          var v = p.variantes.filter(function (vv) { return U.normalizar(vv.tamano) === U.normalizar(x.tamano) && U.normalizar(vv.sabor) === U.normalizar(x.sabor); })[0];
          if (v) { if (op.actualizar) { v.precio = x.precio; v.sinPrecio = !x.precio; v.desde = x.desde; nA++; } }
          else {
            p.variantes.push({ id: U.id("V-"), sabor: x.sabor, tamano: x.tamano, unidades: x.unidades, oz: x.oz, sku: "", precio: x.precio, desde: x.desde, sinPrecio: !x.precio,
                               costo: null, existencias: 0, minimo: 0, activo: true });
            nV++;
          }
          tocados[p.id] = p;
        });
        Object.keys(tocados).forEach(function (k) { D.guardarProducto(tocados[k]); });
        return LP.t("imr.12") + " " + U.plural(nP, LP.t("pl.producto_nuevo"), LP.t("pl.productos_nuevos")) + ", " + U.plural(nV, LP.t("imr.13"), LP.t("imr.pnuevas")) + (nA ? ", " + LP.t("imr.pact", { n: nA }) : "") + ".";
      }
    });
  }

  LP.importar = { clientes: clientes, productos: productos };
})();
