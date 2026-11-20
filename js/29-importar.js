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
    ui.encabezado(def.titulo, def.sub, '<a class="btn btn-secundario" href="' + def.volver + '">' + IC.atras + "Volver</a>");
    var filas = null, cabecera = [], mapa = {};
    el.innerHTML = '<div style="max-width:1000px"><div class="tarjeta"><h3>1. Elegir el archivo CSV</h3><p class="sub mt-s">' + esc(def.ayuda) + "</p>" +
      '<label class="btn btn-primario mt" style="position:relative">' + IC.subir + 'Elegir archivo…<input type="file" id="im-archivo" accept=".csv,text/csv,.txt" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>' +
      '<span class="sub" id="im-nombre" style="margin-left:12px"></span></div><div id="im-paso2"></div><div id="im-paso3"></div></div>';
    el.querySelector("#im-archivo").addEventListener("change", function (ev) {
      var f = ev.target.files && ev.target.files[0]; if (!f) return;
      el.querySelector("#im-nombre").textContent = f.name;
      U.leerArchivo(f).then(function (txt) {
        var todas = U.leerCSV(txt);
        if (todas.length < 2) { ui.avisar("El archivo está vacío o solo tiene encabezados.", "Importar"); return; }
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
      el.querySelector("#im-paso2").innerHTML = '<div class="tarjeta"><h3>2. ¿Qué columna es cada dato?</h3><p class="sub mt-s">Ya se eligieron solas las que coinciden. Revise y corrija.</p><div class="rejilla r3 mt">' +
        def.campos.map(function (c) {
          return '<div class="campo"><label for="map-' + c.k + '"' + (c.oblig ? ' class="obligatorio"' : "") + ">" + esc(c.t) + '</label><select id="map-' + c.k + '" data-k="' + c.k + '">' +
            '<option value="-1">— No importar —</option>' + cabecera.map(function (h, i) { return '<option value="' + i + '"' + (mapa[c.k] === i ? " selected" : "") + ">" + esc(h || "Columna " + (i + 1)) + "</option>"; }).join("") + "</select></div>";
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
      if (faltan.length) { p3.innerHTML = '<div class="tarjeta"><div class="aviso-caja aviso">Elija la columna de: ' + esc(faltan.map(function (c) { return c.t; }).join(", ")) + "</div></div>"; return; }
      var lista = objetos();
      var nuevos = lista.filter(function (r) { return !r.error && !r.dup; }), dups = lista.filter(function (r) { return !r.error && r.dup; }), errs = lista.filter(function (r) { return r.error; });
      p3.innerHTML = '<div class="tarjeta"><h3>3. Vista previa</h3><div class="fila mt-s">' + ui.insignia(nuevos.length + " nuevos", "ok") + ui.insignia(dups.length + " duplicados (se saltan)", "aviso") + ui.insignia(errs.length + " con error (se saltan)", "peligro") + "</div>" +
        '<div class="tabla-env mt"><table class="tabla"><thead><tr><th>Fila</th><th>Dato</th><th>Resultado</th></tr></thead><tbody>' +
        lista.slice(0, 200).map(function (r) {
          return "<tr><td class=\"num\">" + r.n + "</td><td>" + esc(r.resumen || "") + "</td><td>" + (r.error ? ui.insignia(r.error, "peligro") : r.dup ? ui.insignia("Duplicado: " + r.dup, "aviso") : ui.insignia("Nuevo", "ok")) + "</td></tr>";
        }).join("") + "</tbody></table></div>" + (lista.length > 200 ? '<p class="sub mt-s">Se muestran 200 de ' + lista.length + " filas.</p>" : "") +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario btn-grande" id="im-importar"' + (nuevos.length ? "" : " disabled") + ">Importar " + nuevos.length + "</button></div></div>";
      p3.querySelector("#im-importar").onclick = function () {
        ui.confirmar("Se agregarán " + nuevos.length + " registros. Los duplicados y los que tienen error se saltan.", { titulo: "Importar", textoSi: "Importar" }).then(function (si) {
          if (!si) return;
          var res = def.importar(nuevos.map(function (r) { return r.obj; }), opciones());
          ui.toast(res, { ms: 5000 });
          ui.ir(def.volver.replace(/^#\//, ""));
        });
      };
    }
  }

  /* ---------------- Clientes ---------------- */
  var DIAS = { lunes: 1, lun: 1, martes: 2, mar: 2, miercoles: 3, mie: 3, jueves: 4, jue: 4, viernes: 5, vie: 5 };
  function clientes(el) {
    var cfg = D.config();
    importador(el, {
      titulo: "Importar " + LP.voc("cliente", { plural: true }), sub: "Desde la hoja de " + LP.voc("cliente", { plural: true }) + " de su empresa (CSV)", volver: "#/clientes",
      ayuda: "En Google Sheets: Archivo → Descargar → Valores separados por comas (.csv). Columnas esperadas: Nombre, Dirección, Teléfono, CP, Zona, Último pedido, Días sin pedir, Día fijo, Estado, Frecuencia, Hora para llamar, Forma de contacto.",
      campos: [
        { k: "nombre", t: "Nombre", alias: ["Cliente", "Negocio", "Compañía"], oblig: true }, { k: "direccion", t: "Dirección", alias: ["Direccion", "Address"] },
        { k: "telefono", t: "Teléfono", alias: ["Telefono", "Tel", "Phone"] }, { k: "cp", t: "CP", alias: ["Código postal", "Zip"] }, { k: "zona", t: "Zona", alias: ["Ruta"] },
        { k: "ultimo", t: "Último pedido", alias: ["Ultimo pedido"] }, { k: "diasSin", t: "Días sin pedir", alias: ["Dias sin pedir"] }, { k: "diaFijo", t: "Día fijo", alias: ["Dia fijo", "Días fijos"] },
        { k: "estado", t: "Estado" }, { k: "frecuencia", t: "Frecuencia" }, { k: "horaLlamar", t: "Hora para llamar" }, { k: "formaContacto", t: "Forma de contacto" },
        { k: "contacto", t: "Contacto", alias: ["Persona de contacto"] }, { k: "email", t: "Correo", alias: ["Email"] }, { k: "notas", t: "Notas" }
      ],
      preparar: function (o) {
        if (!o.nombre) return { error: "Sin nombre", resumen: o.direccion };
        var c = LP.clientesUI.clienteVacio();
        c.nombre = o.nombre; c.direccion = o.direccion; c.telefono = U.formatoTelefono(o.telefono);
        c.cp = /^\d{5}/.test(o.cp) ? o.cp.slice(0, 5) : "";
        var zona = cfg.zonas.filter(function (z) { return U.normalizar(z) === U.normalizar(o.zona); })[0];
        c.zona = zona || o.zona;
        c.diasFijos = U.normalizar(o.diaFijo).split(/[^a-z]+/).map(function (d) { return DIAS[d]; }).filter(Boolean);
        var est = ["Activo", "Nuevo", "En Pausa", "Inactivo"].filter(function (e) { return U.normalizar(e) === U.normalizar(o.estado); })[0];
        c.estadoCliente = est || "Activo";
        var fr = ["Semanal", "Dos veces por semana", "Cada dos semanas", "Cada tres semanas"].filter(function (e) { return U.normalizar(e) === U.normalizar(o.frecuencia); })[0];
        if (fr) c.frecuencia = fr;
        c.horaLlamar = o.horaLlamar;
        var fc = ["Llamada", "WhatsApp", "Mensaje"].filter(function (e) { return U.normalizar(o.formaContacto).indexOf(U.normalizar(e)) >= 0; })[0];
        if (fc) c.formaContacto = fc;
        c.contacto = o.contacto; c.email = o.email;
        c.notas = [o.notas, o.ultimo ? "Último pedido (hoja): " + o.ultimo : "", o.diasSin ? "Días sin pedir (hoja): " + o.diasSin : ""].filter(Boolean).join(" · ");
        if (!c.direccion && !c.telefono) return { error: "Sin dirección ni teléfono", resumen: c.nombre };
        return { obj: c, resumen: c.nombre + " · " + [c.direccion, c.zona, c.telefono].filter(Boolean).join(" · ") };
      },
      esDuplicado: function (c, anteriores) {
        var clave = U.normalizar(c.nombre) + "|" + U.normalizar(c.direccion);
        var ex = D.clientes().filter(function (x) { return U.normalizar(x.nombre) + "|" + U.normalizar(x.direccion) === clave; })[0];
        if (ex) return ex.nombre + " (" + ex.id + ")";
        if (anteriores.some(function (x) { return U.normalizar(x.nombre) + "|" + U.normalizar(x.direccion) === clave; })) return "repetido en el archivo";
        return "";
      },
      importar: function (lista) {
        lista.forEach(function (c) { D.guardarCliente(c); });
        return "Se importaron " + U.plural(lista.length, "cliente", "clientes") + ".";
      }
    });
  }

  /* ---------------- Productos ---------------- */
  function productos(el) {
    importador(el, {
      titulo: "Importar productos", sub: "Columnas: Categoría, Producto, Tamaño, Unidades, Precio, Notas (Sabor opcional)", volver: "#/catalogo",
      ayuda: "Una fila por presentación. Si el producto ya existe (mismo nombre y categoría) se le agrega la presentación. Precio por caja; vacío = “Precio por definir”. Notas “Desde” = precio desde.",
      opcionesHtml: '<label class="casilla mt"><input type="checkbox" data-opcion="actualizar"> Si la presentación ya existe, actualizar su precio</label>',
      campos: [
        { k: "categoria", t: "Categoría", alias: ["Categoria"], oblig: true }, { k: "producto", t: "Producto", alias: ["Nombre"], oblig: true },
        { k: "tamano", t: "Tamaño", alias: ["Tamano", "Size"] }, { k: "sabor", t: "Sabor", alias: ["Flavor"] }, { k: "unidades", t: "Unidades", alias: ["Unidades por caja", "Pack"] },
        { k: "precio", t: "Precio", alias: ["Precio por caja"] }, { k: "notas", t: "Notas" }
      ],
      preparar: function (o) {
        if (!o.producto) return { error: "Sin producto", resumen: o.categoria };
        if (!o.categoria) return { error: "Sin categoría", resumen: o.producto };
        var precio = o.precio ? U.aCentavos(o.precio) : 0;
        if (precio === null || precio < 0) return { error: "Precio no válido", resumen: o.producto };
        var u = o.unidades ? U.aEntero(o.unidades) : null;
        var oz = /(\d+(?:\.\d+)?)\s*oz/i.exec(o.tamano);
        return { obj: { categoria: o.categoria, producto: o.producto, tamano: o.tamano, sabor: o.sabor, unidades: u, precio: precio, desde: /desde/i.test(o.notas), notas: /desde/i.test(o.notas) ? "" : o.notas, oz: oz ? parseFloat(oz[1]) : null },
                 resumen: [o.categoria, o.producto, o.tamano, o.sabor, o.precio ? "$" + o.precio : "sin precio"].filter(Boolean).join(" · ") };
      },
      esDuplicado: function (x, anteriores, op) {
        var p = D.productos().filter(function (pp) { return U.normalizar(pp.nombre) === U.normalizar(x.producto) && pp.categoria === x.categoria; })[0];
        var v = p && p.variantes.filter(function (vv) { return U.normalizar(vv.tamano) === U.normalizar(x.tamano) && U.normalizar(vv.sabor) === U.normalizar(x.sabor); })[0];
        if (v && !op.actualizar) return "ya existe en el catálogo";
        if (anteriores.some(function (a) { return a.categoria === x.categoria && U.normalizar(a.producto) === U.normalizar(x.producto) && U.normalizar(a.tamano) === U.normalizar(x.tamano) && U.normalizar(a.sabor) === U.normalizar(x.sabor); })) return "repetido en el archivo";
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
            p = D.guardarProducto(p); nP++;
          }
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
        return "Importado: " + U.plural(nP, "producto nuevo", "productos nuevos") + ", " + U.plural(nV, "presentación nueva", "presentaciones nuevas") + (nA ? ", " + nA + " precios actualizados" : "") + ".";
      }
    });
  }

  LP.importar = { clientes: clientes, productos: productos };
})();
