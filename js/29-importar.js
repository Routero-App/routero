/* =====================================================================
   29-importar.js — Importar clientes y productos desde CSV (pantallas + definiciones)
   Pasos: 0) bajar la plantilla (opcional)  1) elegir archivo  2) mapear columnas (se adivinan solas, en inglés o español; se puede ignorar una)
          3) vista previa con errores por fila y duplicados  4) importar por lotes con progreso  5) deshacer la última importación
   El motor (lotes, duplicados, foto para deshacer) está en js/29-importar-nucleo.js (LP.impCSV).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util, ui = LP.ui, D = LP.datos, IC = LP.ui.IC, N = LP.impCSV;
  var MAX_BYTES = 15 * 1024 * 1024;

  /**
   * Pantalla genérica de importación. def: ver el encabezado de js/29-importar-nucleo.js, más
   *   titulo, sub, ayuda, volver (ruta "#/…"), opcionesHtml? (controles extra con data-opcion="…"), sinActualizar? (sin la opción «actualizar»).
   */
  function importador(el, def) {
    ui.encabezado(def.titulo, def.sub, '<a class="btn btn-secundario" href="' + def.volver + '">' + IC.atras + LP.t("login.12") + "</a>");
    var cab = [], filas = null, mapa = {}, lista = null, corrida = 0, ocupado = false;
    el.innerHTML = '<div style="max-width:1000px"><div class="tarjeta" id="im-ultima" hidden></div>' +
      '<div class="tarjeta"><h3>' + LP.t("imr.1") + '</h3><p class="sub mt-s">' + esc(def.ayuda) + "</p>" +
      '<div class="fila mt"><button type="button" class="btn" id="im-plantilla">' + IC.descargar + LP.t("imx.plantilla") + "</button>" +
      '<label class="btn btn-primario" style="position:relative">' + IC.subir + LP.t("imr.2") + '<input type="file" id="im-archivo" accept=".csv,text/csv,.txt" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>' +
      '<span class="sub" id="im-nombre" style="margin-left:4px"></span></div></div><div id="im-paso2"></div><div id="im-paso3" aria-live="polite"></div></div>';
    var p2 = el.querySelector("#im-paso2"), p3 = el.querySelector("#im-paso3");

    function num(n) { return Number(n).toLocaleString(LP.i18n && LP.i18n.locale ? LP.i18n.locale() : undefined); }
    function progresoHtml(titulo) {
      return '<div class="tarjeta"><h3>' + esc(titulo) + '</h3><progress id="im-barra" max="100" value="0" style="width:100%;height:18px" aria-label="' + esc(titulo) + '"></progress>' +
        '<p class="sub mt-s" id="im-prog-txt" role="status"></p></div>';
    }
    function actualizador() {
      return function (hecho, total) {
        var b = el.querySelector("#im-barra"), x = el.querySelector("#im-prog-txt");
        if (b) b.value = total ? Math.round(hecho * 100 / total) : 100;
        if (x) x.textContent = LP.t("imx.progreso", { hecho: num(hecho), total: num(total) });
      };
    }
    function opciones() {
      var o = {};
      el.querySelectorAll("[data-opcion]").forEach(function (x) { o[x.getAttribute("data-opcion")] = x.type === "checkbox" ? x.checked : x.value; });
      return o;
    }
    function modo() { return opciones().modo === "actualizar" && !def.sinActualizar ? "actualizar" : "omitir"; }
    function bajar(nombre, texto) { U.descargar(nombre, texto, "text/csv;charset=utf-8"); }

    /* ---- última importación (deshacer) ---- */
    function pintarUltima() {
      var caja = el.querySelector("#im-ultima"), foto = N.leerFoto(def.tipo);
      if (!foto) { caja.hidden = true; caja.innerHTML = ""; return; }
      caja.hidden = false;
      caja.innerHTML = '<div class="fila-entre"><div><h3>' + LP.t("imx.ultima") + '</h3><p class="sub mt-s" id="im-ultima-txt">' +
        esc(U.fechaHora ? U.fechaHora(foto.fecha) : foto.fecha) + " · " + LP.t("imx.creados", { n: num(foto.creados.length) }) + " · " + LP.t("imx.actualizados", { n: num(foto.actualizados.length) }) +
        '</p></div><button type="button" class="btn btn-peligro" id="im-deshacer">' + LP.t("imx.deshacer") + "</button></div>";
      caja.querySelector("#im-deshacer").onclick = deshacerUltima;
    }
    function deshacerUltima() {
      if (ocupado) return;
      ui.confirmar(LP.t("imx.confirmaDeshacer"), { titulo: LP.t("imx.deshacer"), textoSi: LP.t("imx.deshacer"), peligro: true }).then(function (si) {
        if (!si) return;
        ocupado = true; corrida++;
        p2.innerHTML = ""; p3.innerHTML = progresoHtml(LP.t("imx.deshaciendo"));
        var prog = actualizador();
        N.deshacer(def, { alProgreso: prog }).then(function (r) {
          ocupado = false;
          var txt = LP.t("imx.deshecho", { quitados: num(r.quitados), restaurados: num(r.restaurados), conservados: num(r.conservados) });
          p3.innerHTML = '<div class="tarjeta"><h3>' + LP.t("imx.deshacer") + '</h3><p class="mt-s" id="im-resultado">' + esc(txt) + "</p></div>";
          ui.toast(txt, { ms: 5000 }); pintarUltima();
        }).catch(function (e) { ocupado = false; ui.avisar(String(e && e.message || e)); });
      });
    }

    /* ---- archivo ---- */
    el.querySelector("#im-plantilla").onclick = function () { bajar("routero-" + def.tipo + "-template.csv", N.plantillaCSV(def)); };
    el.querySelector("#im-archivo").addEventListener("change", function (ev) {
      var f = ev.target.files && ev.target.files[0]; if (!f) return;
      el.querySelector("#im-nombre").textContent = f.name;
      ev.target.value = "";                                  // permite elegir otra vez el mismo archivo ya corregido
      if (f.size > MAX_BYTES) { ui.avisar(LP.t("imx.grande"), LP.t("cfg.41")); return; }
      U.leerArchivo(f).then(function (txt) {
        return txt.indexOf("�") >= 0 ? U.leerArchivo(f, "windows-1252") : txt;      // CSV de Excel sin UTF-8
      }).then(function (txt) {
        var todas = U.leerCSV(txt);
        if (todas.length < 2) { ui.avisar(LP.t("imr.3"), LP.t("cfg.41")); return; }
        if (todas.length - 1 > N.MAX_FILAS) { ui.avisar(LP.t("imx.demasiadas", { max: num(N.MAX_FILAS) }), LP.t("cfg.41")); return; }
        cab = todas[0].map(function (h) { return String(h).trim(); });
        filas = todas.slice(1);
        mapa = N.adivinar(cab, def.campos);
        pintarMapa(); calcular();
      }).catch(function () { ui.avisar(LP.t("imx.noLeido"), LP.t("cfg.41")); });
    });

    /* ---- mapeo de columnas ---- */
    function ejemplo(i) { for (var n = 0; n < filas.length && n < 20; n++) if (filas[n][i] && String(filas[n][i]).trim()) return String(filas[n][i]).trim(); return ""; }
    function pintarMapa() {
      p2.innerHTML = '<div class="tarjeta"><h3>' + LP.t("imr.4") + '</h3><p class="sub mt-s">' + LP.t("imr.5") + '</p><div class="rejilla r3 mt" id="im-mapa">' +
        def.campos.map(function (c) {
          return '<div class="campo"><label for="map-' + esc(c.k) + '"' + (c.oblig ? ' class="obligatorio"' : "") + ">" + esc(c.t) + '</label><select id="map-' + esc(c.k) + '" data-k="' + esc(c.k) + '">' +
            '<option value="-1">' + LP.t("imr.6") + '</option>' + cab.map(function (h, i) { return '<option value="' + i + '"' + (mapa[c.k] === i ? " selected" : "") + ">" + esc(h || LP.t("imr.7") + " " + (i + 1)) + "</option>"; }).join("") +
            '</select><span class="sub" data-ej="' + esc(c.k) + '"></span></div>';
        }).join("") + '</div><p class="sub mt-s" id="im-ignoradas"></p>' +
        (def.sinActualizar ? "" : '<div class="campo mt"><label for="im-modo">' + LP.t("imx.modo") + '</label><select id="im-modo" data-opcion="modo"><option value="omitir">' + LP.t("imx.modoOmitir") + '</option><option value="actualizar">' + LP.t("imx.modoActualizar") + "</option></select></div>") +
        (def.opcionesHtml || "") + "</div>";
      pintarEjemplos();
    }
    function pintarEjemplos() {
      def.campos.forEach(function (c) {
        var s = p2.querySelector('[data-ej="' + c.k + '"]'); if (!s) return;
        s.textContent = mapa[c.k] >= 0 ? LP.t("imx.ej") + " " + ejemplo(mapa[c.k]) : "";    // textContent: nada del archivo se interpreta como HTML
      });
      var ign = N.columnasIgnoradas(cab, mapa), x = p2.querySelector("#im-ignoradas");
      if (x) x.textContent = ign.length ? LP.t("imx.ignoradas", { cols: ign.join(", ") }) : "";
    }
    p2.addEventListener("change", function (ev) {
      var k = ev.target.getAttribute("data-k");
      if (k) { mapa[k] = +ev.target.value; pintarEjemplos(); calcular(); return; }
      var o = ev.target.getAttribute("data-opcion");
      if (o === "modo") { if (lista) pintarVista(); } else if (o) calcular();
    });

    /* ---- procesar y vista previa ---- */
    function calcular() {
      var mia = ++corrida; lista = null;
      var faltan = def.campos.filter(function (c) { return c.oblig && !(mapa[c.k] >= 0); });
      if (faltan.length) { p3.innerHTML = '<div class="tarjeta"><div class="aviso-caja aviso">' + LP.t("imr.8") + " " + esc(faltan.map(function (c) { return c.t; }).join(", ")) + "</div></div>"; return; }
      p3.innerHTML = progresoHtml(LP.t("imx.revisando"));
      var prog = actualizador();
      N.procesar(def, filas, mapa, { opciones: opciones(), alProgreso: prog, cancelado: function () { return mia !== corrida; } }).then(function (l) {
        if (!l || mia !== corrida) return;
        lista = l; pintarVista();
      });
    }
    function etiquetaFila(r, m) {
      if (r.error) return ui.insignia(r.error, "peligro");
      if (r.dup && r.dup.tipo === "archivo") return ui.insignia(r.dup.etiqueta, "aviso");
      if (r.dup) return m === "actualizar" && def.actualizar ? ui.insignia(LP.t("imx.seActualiza") + " " + r.dup.etiqueta, "info") : ui.insignia(LP.t("imr.f") + " " + r.dup.etiqueta, "aviso");
      return ui.insignia(LP.t.val("Nuevo"), "ok");
    }
    function pintarVista() {
      var m = modo(), c = N.conteos(def, lista, m), filtro = (p3.querySelector("#im-filtro") || {}).value || "todos";
      var orden = { error: 0, omitir: 1, actualizar: 2, crear: 3 };
      var visibles = lista.filter(function (r) {
        var a = N.accion(def, r, m);
        return filtro === "todos" || (filtro === "errores" && a === "error") || (filtro === "duplicados" && !!r.dup && !r.error) || (filtro === "nuevos" && a === "crear");
      });
      if (filtro === "todos") visibles = visibles.map(function (r, i) { return { r: r, i: i }; }).sort(function (a, b) {
        return orden[N.accion(def, a.r, m)] - orden[N.accion(def, b.r, m)] || a.i - b.i;
      }).map(function (x) { return x.r; });
      p3.innerHTML = '<div class="tarjeta"><h3>' + LP.t("imr.9") + '</h3><div class="fila mt-s" id="im-conteos">' +
        ui.insignia(LP.t("imx.nNuevos", { n: num(c.crear) }), "ok") +
        (m === "actualizar" ? ui.insignia(LP.t("imx.nActualizar", { n: num(c.actualizar) }), "info") : "") +
        ui.insignia(LP.t("imx.nOmitidos", { n: num(c.omitir) }), "aviso") + ui.insignia(LP.t("imx.nErrores", { n: num(c.error) }), "peligro") + "</div>" +
        (c.error ? '<p class="sub mt-s">' + LP.t("imx.erroresOmitidos") + "</p>" : "") +
        '<div class="fila mt"><label class="sub" for="im-filtro">' + LP.t("imx.mostrar") + '</label><select id="im-filtro"><option value="todos">' + LP.t("imx.fTodos") + '</option><option value="errores">' + LP.t("imx.fErrores") +
        '</option><option value="duplicados">' + LP.t("imx.fDuplicados") + '</option><option value="nuevos">' + LP.t("imx.fNuevos") + "</option></select>" +
        (c.error ? '<button type="button" class="btn" id="im-informe">' + IC.descargar + LP.t("imx.informe") + "</button>" : "") + "</div>" +
        '<div class="tabla-env mt"><table class="tabla" id="im-tabla"><thead><tr><th>' + LP.t("imr.c") + '</th><th>' + LP.t("imr.d") + '</th><th>' + LP.t("imr.e") + '</th></tr></thead><tbody>' +
        visibles.slice(0, 200).map(function (r) {
          return '<tr><td class="num">' + r.n + "</td><td>" + esc(r.resumen || "") + "</td><td>" + etiquetaFila(r, m) + "</td></tr>";
        }).join("") + "</tbody></table></div>" +
        (visibles.length > 200 ? '<p class="sub mt-s">' + LP.t("imx.mostrando", { n: 200, total: num(visibles.length) }) + "</p>" : "") +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario btn-grande" id="im-importar"' + (c.crear + c.actualizar ? "" : " disabled") + ">" +
        LP.t("imx.importarN", { n: num(c.crear + c.actualizar) }) + "</button></div></div>";
      p3.querySelector("#im-filtro").value = filtro;
      p3.querySelector("#im-filtro").onchange = pintarVista;
      var inf = p3.querySelector("#im-informe");
      if (inf) inf.onclick = function () { bajar("routero-" + def.tipo + "-import-errors.csv", N.informeErroresCSV(cab, lista)); };
      p3.querySelector("#im-importar").onclick = function () {
        if (ocupado) return;
        ui.confirmar(LP.t("imx.confirmar", { crear: num(c.crear), actualizar: num(c.actualizar) }), { titulo: LP.t("cfg.41"), textoSi: LP.t("cfg.41") }).then(function (si) { if (si) importar(m); });
      };
    }

    /* ---- importar ---- */
    function importar(m) {
      ocupado = true; corrida++;
      var datos = lista;
      p2.innerHTML = ""; p3.innerHTML = progresoHtml(LP.t("imx.importando"));
      var prog = actualizador();
      N.aplicar(def, datos, m, { alProgreso: prog }).then(function (r) {
        ocupado = false;
        var lineas = [LP.t("imx.creados", { n: num(r.creados) }), LP.t("imx.actualizados", { n: num(r.actualizados) }), LP.t("imx.sinCambios", { n: num(r.sinCambios) }),
                      LP.t("imx.nOmitidos", { n: num(r.omitidos) }), LP.t("imx.nErrores", { n: num(r.errores) })];
        if (r.fallos.length) lineas.push(LP.t("imx.fallos", { n: num(r.fallos.length) }));
        p3.innerHTML = '<div class="tarjeta"><h3>' + LP.t("imx.listo") + '</h3><ul class="mt-s" id="im-resultado">' + lineas.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul>" +
          '<div class="fila mt">' + (r.foto ? '<button type="button" class="btn btn-peligro" id="im-deshacer2">' + LP.t("imx.deshacer") + "</button>" : "") +
          (r.errores ? '<button type="button" class="btn" id="im-informe2">' + IC.descargar + LP.t("imx.informe") + "</button>" : "") +
          '<a class="btn btn-primario" href="' + def.volver + '">' + LP.t("imx.terminar") + "</a></div></div>";
        var d2 = p3.querySelector("#im-deshacer2"); if (d2) d2.onclick = deshacerUltima;
        var i2 = p3.querySelector("#im-informe2"); if (i2) i2.onclick = function () { bajar("routero-" + def.tipo + "-import-errors.csv", N.informeErroresCSV(cab, datos)); };
        ui.toast(LP.t("imx.creados", { n: num(r.creados) }) + " · " + LP.t("imx.actualizados", { n: num(r.actualizados) }), { ms: 5000 });
        pintarUltima();
      }).catch(function (e) { ocupado = false; ui.avisar(String(e && e.message || e)); });
    }
    pintarUltima();
  }

  /* ---------------- Clientes ---------------- */
  // un valor de datos en español ("Semanal") se reconoce escrito en cualquier idioma (val.<valor> en cada diccionario)
  function coincideValor(valor, texto, exacto) {
    var q = U.normalizar(texto);
    return [valor].concat(LP.i18n.variantes("val." + U.slug(valor).replace(/-/g, "_"))).some(function (x) { var n = U.normalizar(x); return exacto ? n === q : q.indexOf(n) >= 0; });
  }
  var DIAS = { lunes: 1, lun: 1, martes: 2, mar: 2, miercoles: 3, mie: 3, jueves: 4, jue: 4, viernes: 5, vie: 5, monday: 1, mon: 1, tuesday: 2, tue: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, friday: 5, fri: 5 };
  function claveCliente(c) { return U.normalizar(c.nombre) + "|" + U.normalizar(c.direccion); }

  /** Definición de la importación de clientes (también la usan las pruebas de Node). */
  function defClientes() {
    var cfg = D.config();
    // [campo del texto, propiedad del cliente, campo del objeto]: lo que "actualizar" puede cambiar (solo si la columna viene con valor)
    var ACTUALIZABLES = [["direccion", "direccion"], ["telefono", "telefono"], ["cp", "cp"], ["zona", "zona"], ["diaFijo", "diasFijos"], ["estado", "estadoCliente"], ["frecuencia", "frecuencia"],
                         ["horaLlamar", "horaLlamar"], ["formaContacto", "formaContacto"], ["contacto", "contacto"], ["email", "email"], ["notas", "notas"]];
    var def = {
      tipo: "clientes",
      titulo: LP.t("cfg.41") + " " + LP.voc("cliente", { plural: true }), sub: LP.t("imr.j") + " " + LP.voc("cliente", { plural: true }) + " " + LP.t("imr.k"), volver: "#/clientes",
      ayuda: LP.t("imx.ayudaClientes"),
      campos: [
        { k: "nombre", t: LP.t("cli.g"), tk: "cli.g", alias: ["Cliente", "Customer", "Client", "Business", "Business name", "Company", "Negocio", "Compañía", "Razon social"], oblig: true },
        { k: "direccion", t: LP.t("cli.p"), tk: "cli.p", alias: ["Direccion", "Address", "Street", "Street address", "Domicilio", "Calle"] },
        { k: "telefono", t: LP.t("pers.1k"), tk: "pers.1k", alias: ["Telefono", "Tel", "Phone", "Phone number", "Telephone", "Mobile", "Cell", "Celular", "Movil"] },
        { k: "cp", t: "CP", alias: ["Código postal", "Zip", "Zip code", "Postal code", "Codigo postal"] },
        { k: "zona", t: LP.t("imp.y"), tk: "imp.y", alias: ["Ruta", "Route", "Area"] },
        { k: "ultimo", t: LP.t("imr.m"), tk: "imr.m", alias: ["Ultimo pedido"] }, { k: "diasSin", t: LP.t("imr.n"), tk: "imr.n", alias: ["Dias sin pedir"] },
        { k: "diaFijo", t: LP.t("imr.o"), tk: "imr.o", alias: ["Dia fijo", "Días fijos", "Fixed days"] },
        { k: "estado", t: LP.t("asis.f"), tk: "asis.f", alias: ["Status", "Estatus"] }, { k: "frecuencia", t: LP.t("cli.23"), tk: "cli.23" },
        { k: "horaLlamar", t: LP.t("cli.m"), tk: "cli.m" }, { k: "formaContacto", t: LP.t("cli.l"), tk: "cli.l" },
        { k: "contacto", t: LP.t("cli.e"), tk: "cli.e", alias: ["Persona de contacto", "Contact person", "Contact name"] },
        { k: "email", t: LP.t("login.s"), tk: "login.s", alias: ["Email", "E-mail", "Correo electronico"] }, { k: "notas", t: LP.t("pos.u"), tk: "pos.u", alias: ["Notes", "Comments", "Comentarios"] }
      ],
      ejemplos: [
        { nombre: "Cookies & Co", direccion: "12 Maple Street", telefono: "(201) 555-0142", cp: "07030", zona: "North", email: "hello@cookiesandco.example", contacto: "Dana", notas: "Open 8-5" },
        { nombre: "Sunrise Deli", direccion: "48 Harbor Avenue", telefono: "201-555-0178", cp: "07302", zona: "Downtown" },
        { nombre: "Luna Market", direccion: "7 Orchard Road", telefono: "201-555-0105", cp: "07086", zona: "North", email: "orders@lunamarket.example" }
      ],
      preparar: function (o) {
        var errs = [], resumen = o.nombre;
        var tel = "";
        if (o.telefono) { if (N.telefonoValido(o.telefono)) tel = U.formatoTelefono(o.telefono); else errs.push(LP.t("imx.errTelefono")); }
        if (o.email && !N.emailValido(o.email)) errs.push(LP.t("imx.errEmail"));
        var cp = o.cp;
        if (cp && /^\d{4}$/.test(cp)) cp = "0" + cp;                    // Excel borra el cero inicial
        if (cp && !/^\d{5}(-?\d{4})?$/.test(cp)) errs.push(LP.t("imx.errCp")); else cp = cp.slice(0, 5);
        if (o.nombre && !o.direccion && !tel && !errs.length) errs.push(LP.t("imr.s"));
        if (errs.length) return { error: errs.join("; "), resumen: resumen };
        var c = LP.clientesUI.clienteVacio();
        c.nombre = o.nombre; c.direccion = o.direccion; c.telefono = tel; c.cp = cp;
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
        return { obj: c, resumen: c.nombre + " · " + [c.direccion, c.zona, c.telefono].filter(Boolean).join(" · ") };
      },
      /* duplicados: nombre + dirección; sin dirección en la fila, el teléfono */
      existentes: function () { return D.clientes().filter(function (c) { return !c.especial; }); },
      clavesItem: function (c) {
        var ks = [], d = U.soloDigitos(c.telefono);
        if (U.normalizar(c.direccion)) ks.push("na|" + claveCliente(c));
        if (d.length >= 7) ks.push("t|" + d);
        return ks;
      },
      clavesObj: function (c) {
        if (U.normalizar(c.direccion)) return ["na|" + claveCliente(c)];
        var d = U.soloDigitos(c.telefono);
        return d.length >= 7 ? ["t|" + d] : [];
      },
      etiquetaItem: function (c) { return c.nombre + " (" + c.id + ")"; },
      crear: function (c) { var g = D.guardarCliente(c); return { id: g.id }; },
      actualizar: function (c, obj, raw) {
        var antes = {}, hay = false;
        ACTUALIZABLES.concat(def.campos.filter(function (x) { return x.destino; }).map(function (x) { return [x.k, x.destino, x.k]; })).forEach(function (a) {
          var nuevo = a[2] ? obj[a[2]] : obj[a[1]];
          if (!raw[a[0]] || nuevo === undefined || nuevo === "" || JSON.stringify(nuevo) === JSON.stringify(c[a[1]])) return;
          antes[a[1]] = U.clonar(c[a[1]]); c[a[1]] = nuevo; hay = true;
        });
        if (!hay) return null;
        D.guardarCliente(c);
        return { id: c.id, antes: antes };
      },
      deshacerCreado: function (f) { return D.cliente(f.id) ? D.borrarCliente(f.id) : true; },
      deshacerActualizado: function (f) {
        var c = D.cliente(f.id); if (!c) return false;
        Object.keys(f.antes).forEach(function (k) { c[k] = f.antes[k]; });
        D.guardarCliente(c); return true;
      }
    };
    return def;
  }

  /* ---------------- Productos ---------------- */
  var CATEGORIAS_SODA = ["Sodas", "Jugos y tés", "Energéticas y deportivas", "Maltas", "Lácteos y café"];
  function nombreProducto(c, n) { return U.normalizar(c) + "|" + U.normalizar(n); }
  function claveVariante(c, n, t, s) { return nombreProducto(c, n) + "|" + U.normalizar(t) + "|" + U.normalizar(s); }

  /** Definición de la importación de productos: una fila = una presentación (variante). Duplicado = mismo SKU; sin SKU, categoría+nombre+tamaño+sabor. */
  function defProductos() {
    var porProducto = null, tocados = {}, nuevos = {};
    function productos() {
      if (!porProducto) { porProducto = {}; D.productos().forEach(function (p) { porProducto[nombreProducto(p.categoria, p.nombre)] = porProducto[nombreProducto(p.categoria, p.nombre)] || p; }); }
      return porProducto;
    }
    var def = {
      tipo: "productos",
      titulo: LP.t("imr.v"), sub: LP.t("imx.subProductos"), volver: "#/catalogo",
      ayuda: LP.t("imx.ayudaProductos"),
      campos: [
        { k: "categoria", t: LP.t("com.l"), tk: "com.l", alias: ["Categoria", "Category", "Department"], oblig: true },
        { k: "producto", t: LP.t("pers.c"), tk: "pers.c", alias: ["Nombre", "Name", "Product name", "Item", "Articulo"], oblig: true },
        { k: "tamano", t: LP.t("lista.l"), tk: "lista.l", alias: ["Tamano", "Size", "Presentacion"] }, { k: "sabor", t: LP.t("cat.14"), tk: "cat.14", alias: ["Flavor", "Flavour", "Variant"] },
        { k: "unidades", t: LP.t("cfg.51"), tk: "cfg.51", alias: ["Unidades por caja", "Units per case", "Pack", "Qty per case"] },
        { k: "precio", t: LP.t("ven.9"), tk: "ven.9", alias: ["Precio por caja", "Price per case", "Unit price"] },
        { k: "sku", t: "SKU", alias: ["Item code", "Product code", "Codigo", "UPC", "Barcode"] },
        { k: "notas", t: LP.t("pos.u"), tk: "pos.u", alias: ["Notes", "Comments", "Comentarios"] }
      ],
      ejemplos: [
        { categoria: "Cookies", producto: "Chocolate Chip Cookies", tamano: "Box", sabor: "Original", unidades: "12", precio: "18.50", sku: "COOK-CC-12" },
        { categoria: "Cookies", producto: "Chocolate Chip Cookies", tamano: "Box", sabor: "Double chocolate", unidades: "12", precio: "19.75", sku: "COOK-CC-12D" },
        { categoria: "Snacks", producto: "Sea Salt Pretzels", tamano: "Bag", unidades: "24", precio: "21.00", sku: "SNK-PRZ-24", notas: "From" }
      ],
      reiniciar: function () { porProducto = null; tocados = {}; nuevos = {}; },
      preparar: function (o) {
        var errs = [], precio = 0, u = null;
        var pr = LP.t("ven.9"), un = LP.t("cfg.51");
        if (o.precio) { var tx = N.numeroTexto(o.precio); precio = /^-?[\d,]*\.?\d*$/.test(tx.replace(/\s/g, "")) ? U.aCentavos(tx) : null; if (precio === null || precio < 0 || precio > 10000000000) errs.push(LP.t("imx.errNumero", { campo: pr })); }
        if (o.unidades) { var ut = o.unidades.replace(/[,\s]/g, "").replace(/\.0+$/, ""); u = U.aEntero(ut); if (u === null || u < 1 || u > 100000) { errs.push(LP.t("imx.errNumero", { campo: un })); u = null; } }
        if (o.sku && o.sku.length > 120) errs.push(LP.t("imx.errSku"));
        var resumen = [o.categoria, o.producto, o.tamano, o.sabor, o.sku, o.precio ? "$" + o.precio : LP.t("cat.1")].filter(Boolean).join(" · ");
        if (errs.length) return { error: errs.join("; "), resumen: resumen };
        var oz = /(\d+(?:\.\d+)?)\s*oz/i.exec(o.tamano), desde = /\b(desde|from)\b/i.test(o.notas);
        return { obj: { categoria: o.categoria, producto: o.producto, tamano: o.tamano, sabor: o.sabor, unidades: u, precio: precio, sku: o.sku, desde: desde,
                        notas: desde ? "" : o.notas, oz: oz ? parseFloat(oz[1]) : null, conPrecio: !!o.precio }, resumen: resumen };
      },
      /* duplicados: mismo SKU; sin SKU (en la fila o en lo guardado) categoría + nombre + tamaño + sabor */
      existentes: function () {
        var l = [];
        D.productos().forEach(function (p) { p.variantes.forEach(function (v) { l.push({ p: p, v: v }); }); });
        return l;
      },
      clavesItem: function (it) {
        var ks = [claveVariante(it.p.categoria, it.p.nombre, it.v.tamano, it.v.sabor)];
        if (U.normalizar(it.v.sku)) ks.unshift("s|" + U.normalizar(it.v.sku));
        return ks;
      },
      clavesObj: function (x) {
        var ks = [claveVariante(x.categoria, x.producto, x.tamano, x.sabor)];
        if (U.normalizar(x.sku)) ks.unshift("s|" + U.normalizar(x.sku));
        return ks;
      },
      coincideObj: function (a, b) { return !(U.normalizar(a.sku) && U.normalizar(b.sku) && U.normalizar(a.sku) !== U.normalizar(b.sku)); },
      coincide: function (x, it) { return !(U.normalizar(x.sku) && U.normalizar(it.v.sku) && U.normalizar(x.sku) !== U.normalizar(it.v.sku)); },
      etiquetaItem: function (it) { return [it.p.nombre, it.v.tamano, it.v.sabor, it.v.sku].filter(Boolean).join(" · "); },
      crear: function (x) {
        var pk = nombreProducto(x.categoria, x.producto), p = productos()[pk], nuevoP = false;
        if (!p) {
          p = { id: D.nuevoId("P-"), nombre: x.producto, categoria: x.categoria, aplicaSodaTax: CATEGORIAS_SODA.indexOf(x.categoria) >= 0, notas: x.notas || "", activo: true, variantes: [] };
          productos()[pk] = p; nuevoP = true; nuevos[p.id] = true;
        }
        var v = { id: D.nuevoId("V-"), sabor: x.sabor, tamano: x.tamano, unidades: x.unidades, oz: x.oz, sku: x.sku, precio: x.precio, desde: x.desde, sinPrecio: !x.precio,
                  costo: null, existencias: 0, minimo: 0, activo: true };
        p.variantes.push(v); tocados[p.id] = p;
        return nuevoP ? { t: "p", id: p.id } : nuevos[p.id] ? null : { t: "v", p: p.id, v: v.id };     // las presentaciones de un producto nuevo se van con él
      },
      actualizar: function (it, x, raw) {
        var v = it.v, antes = {};
        function cambia(k, nuevo) { if (JSON.stringify(v[k]) !== JSON.stringify(nuevo)) { antes[k] = U.clonar(v[k]); v[k] = nuevo; } }
        if (raw.precio) { cambia("precio", x.precio); cambia("sinPrecio", !x.precio); cambia("desde", x.desde); }
        if (raw.unidades && x.unidades) cambia("unidades", x.unidades);
        if (raw.sku) cambia("sku", x.sku);
        if (!Object.keys(antes).length) return null;
        tocados[it.p.id] = it.p;
        return { t: "u", p: it.p.id, v: v.id, antes: antes };
      },
      cerrarLote: function () { Object.keys(tocados).forEach(function (k) { D.guardarProducto(tocados[k]); }); tocados = {}; },
      deshacerCreado: function (f) {
        if (f.t === "p") return D.producto(f.id) ? D.quitarProducto(f.id) : true;
        var p = D.producto(f.p); if (!p) return true;
        var v = p.variantes.filter(function (z) { return z.id === f.v; })[0]; if (!v) return true;
        if (D.varianteUsada(v.id)) return false;
        if (D.modoRoutero()) v.activo = false; else p.variantes = p.variantes.filter(function (z) { return z.id !== f.v; });
        tocados[p.id] = p; return true;
      },
      deshacerActualizado: function (f) {
        var p = D.producto(f.p); if (!p) return false;
        var v = p.variantes.filter(function (z) { return z.id === f.v; })[0]; if (!v) return false;
        Object.keys(f.antes).forEach(function (k) { v[k] = f.antes[k]; });
        tocados[p.id] = p; return true;
      }
    };
    return def;
  }

  function clientes(el) { importador(el, defClientes()); }
  function productos(el) { importador(el, defProductos()); }

  LP.importar = { clientes: clientes, productos: productos, defClientes: defClientes, defProductos: defProductos, importador: importador };
})();
