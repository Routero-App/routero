/* =====================================================================
   29-importar-nucleo.js — Motor de la importación CSV (LP.impCSV). Sin pantalla: lo usa js/29-importar.js y las pruebas de Node.

   Una importación es: leer filas (U.leerCSV) → mapear columnas → procesar cada fila (validar + buscar duplicados) → aplicar (crear / actualizar)
   → guardar una foto local de lo que cambió → (opcional) deshacer.

   Todo lo pesado corre por lotes (LOTE filas) cediendo el control al navegador entre lote y lote, con avisos de progreso.

   Definición (def) de una entidad. Los campos extra (campos personalizados) solo agregan elementos a def.campos:
     tipo        "clientes" | "productos" (clave de la foto de deshacer)
     campos      [{ k, t, tk?, alias?, oblig?, destino? }]
                   k = clave interna, t = título visible, tk = clave i18n del título (sus textos en TODOS los idiomas valen como alias),
                   alias = otros nombres de columna, oblig = obligatorio, destino = propiedad del registro que se actualiza al elegir "actualizar".
     ejemplos    [{ k: valor, … }] filas inventadas de la plantilla descargable
     preparar(o, opciones) → { obj, resumen, error }   (o = texto de cada campo; error = texto, ya traducido, de lo que esté mal)
     existentes() → lista de elementos ya guardados      clavesItem(it) → claves de un elemento guardado
     clavesObj(obj) → claves de la fila, de la más fuerte a la más débil      coincide(obj, it)? → ¿la coincidencia por clave es válida?
     etiquetaItem(it) → texto del duplicado
     crear(obj, o) → ficha de deshacer (JSON) | null       actualizar(it, obj, o) → ficha de deshacer | null (nada cambió)
     deshacerCreado(ficha) → true (quitado) | false (se conserva, ya tiene movimientos)       deshacerActualizado(ficha) → true | false
     reiniciar()? cerrarLote()?  (cachés por corrida y cierre de cada lote, dentro de D.agrupar)
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util, D = LP.datos;
  var LOTE = 250;
  var MAX_FILAS = 50000;

  function pausa() { return new Promise(function (ok) { setTimeout(ok, 0); }); }
  function claveCab(h) { return U.normalizar(h).replace(/[^a-z0-9]+/g, " ").trim(); }

  /* ---------------- columnas ---------------- */
  function aliasDe(c) {
    var l = [c.t].concat(c.alias || []);
    if (c.tk && LP.i18n && LP.i18n.variantes) l = l.concat(LP.i18n.variantes(c.tk));
    return l.map(claveCab).filter(Boolean);
  }
  /** Adivina { k: índice de columna | -1 }. Acepta encabezados en inglés y en español; una columna se usa para un solo campo. */
  function adivinar(cabecera, campos) {
    var cab = cabecera.map(claveCab), usadas = {}, mapa = {};
    campos.forEach(function (c) {
      var al = aliasDe(c); mapa[c.k] = -1;
      for (var i = 0; i < cab.length; i++) if (!usadas[i] && cab[i] && al.indexOf(cab[i]) >= 0) { mapa[c.k] = i; usadas[i] = true; break; }
    });
    return mapa;
  }
  function columnasIgnoradas(cabecera, mapa) {
    var usadas = {};
    Object.keys(mapa).forEach(function (k) { if (mapa[k] >= 0) usadas[mapa[k]] = true; });
    return cabecera.map(function (h, i) { return usadas[i] ? null : (h || LP.t("imr.7") + " " + (i + 1)); }).filter(function (x) { return x !== null; });
  }
  function valores(fila, mapa, campos) {
    var o = {};
    campos.forEach(function (c) { var i = mapa[c.k]; o[c.k] = i >= 0 && fila[i] !== undefined && fila[i] !== null ? String(fila[i]).trim() : ""; });
    return o;
  }

  /* ---------------- plantilla e informe (CSV; U.escribirCSV neutraliza fórmulas con celdaSegura) ---------------- */
  function plantillaCSV(def) {
    var filas = [def.campos.map(function (c) { return c.t; })];
    (def.ejemplos || []).forEach(function (ej) { filas.push(def.campos.map(function (c) { return ej[c.k] === undefined ? "" : ej[c.k]; })); });
    return U.escribirCSV(filas);
  }
  function informeErroresCSV(cabecera, lista) {
    var filas = [[LP.t("imr.c"), LP.t("imx.colError")].concat(cabecera)];
    lista.forEach(function (r) { if (r.error) filas.push([r.n, r.error].concat(r.fila || [])); });
    return U.escribirCSV(filas);
  }

  /* ---------------- duplicados ---------------- */
  function indice(def) {
    var mapa = {}, reclamados = new Map();      // reclamados: elemento guardado → fila del archivo que ya lo usó
    (def.existentes ? def.existentes() : []).forEach(function (it) {
      (def.clavesItem(it) || []).forEach(function (k) { (mapa[k] = mapa[k] || []).push({ item: it }); });
    });
    return {
      buscar: function (obj, n) {
        var ks = def.clavesObj(obj) || [];
        for (var i = 0; i < ks.length; i++) {
          var cands = mapa[ks[i]];
          for (var j = 0; cands && j < cands.length; j++) {
            var c = cands[j];
            if (c.obj) {                                   // una fila anterior del archivo
              if (def.coincideObj && !def.coincideObj(obj, c.obj)) continue;
              return { tipo: "archivo", n: c.n };
            }
            if (def.coincide && !def.coincide(obj, c.item)) continue;
            if (reclamados.has(c.item)) return { tipo: "archivo", n: reclamados.get(c.item) };
            reclamados.set(c.item, n);
            return { tipo: "existente", item: c.item, etiqueta: def.etiquetaItem ? def.etiquetaItem(c.item) : "" };
          }
        }
        ks.forEach(function (k) { (mapa[k] = mapa[k] || []).push({ obj: obj, n: n }); });
        return null;
      }
    };
  }

  /* ---------------- procesar (validar + duplicados), por lotes ---------------- */
  function procesarFila(def, fila, n, mapa, idx, opciones) {
    var o = valores(fila, mapa, def.campos), errores = [];
    def.campos.forEach(function (c) { if (c.oblig && !o[c.k]) errores.push(LP.t("imx.errFalta", { campo: c.t })); });
    var r = {};
    try { r = def.preparar(o, opciones || {}) || {}; } catch (e) { r = { error: String(e && e.message || e) }; }
    if (r.error) errores.push(r.error);
    if (errores.length || !r.obj) return { n: n, fila: fila, raw: o, error: errores.join("; ") || LP.t("imx.errFila"), resumen: r.resumen || "" };
    var res = { n: n, fila: fila, raw: o, obj: r.obj, resumen: r.resumen || "", dup: null };
    var d = idx.buscar(r.obj, n);
    if (d) { if (d.tipo === "archivo") d.etiqueta = LP.t("imx.enArchivo", { n: d.n }); res.dup = d; }
    return res;
  }
  /** → Promise<lista de {n, fila, raw, obj?, error?, resumen, dup?}> (null si se canceló). op = { opciones, alProgreso(hecho, total), cancelado() } */
  function procesar(def, filas, mapa, op) {
    op = op || {};
    if (def.reiniciar) def.reiniciar();
    var idx = indice(def), lista = [], i = 0;
    function paso() {
      if (op.cancelado && op.cancelado()) return Promise.resolve(null);
      var fin = Math.min(i + LOTE, filas.length);
      for (; i < fin; i++) lista.push(procesarFila(def, filas[i], i + 2, mapa, idx, op.opciones));
      if (op.alProgreso) op.alProgreso(i, filas.length);
      if (i >= filas.length) return Promise.resolve(lista);
      return pausa().then(paso);
    }
    return pausa().then(paso);
  }
  /** "crear" | "actualizar" | "omitir" | "error" según el modo de duplicados ("omitir" | "actualizar"). */
  function accion(def, r, modo) {
    if (r.error) return "error";
    if (!r.dup) return "crear";
    if (r.dup.tipo === "archivo") return "omitir";
    return modo === "actualizar" && def.actualizar ? "actualizar" : "omitir";
  }
  function conteos(def, lista, modo) {
    var c = { crear: 0, actualizar: 0, omitir: 0, error: 0, dupExistentes: 0, dupArchivo: 0 };
    lista.forEach(function (r) {
      var a = accion(def, r, modo); c[a]++;
      if (r.dup) c[r.dup.tipo === "archivo" ? "dupArchivo" : "dupExistentes"]++;
    });
    return c;
  }

  /* ---------------- aplicar + foto para deshacer ---------------- */
  var enMemoria = {};
  function claveFoto(tipo) { return D.claveLocal ? D.claveLocal("importar-ultima-" + tipo) : "routero:importar-ultima-" + tipo; }
  function guardarFoto(foto) {
    enMemoria[foto.tipo] = foto; foto.persistente = false;
    try {
      if (typeof localStorage !== "undefined") { localStorage.setItem(claveFoto(foto.tipo), JSON.stringify(foto)); foto.persistente = true; }
    } catch (e) { /* sin espacio: queda en memoria mientras la app siga abierta */ }
    return foto;
  }
  function leerFoto(tipo) {
    try {
      if (typeof localStorage !== "undefined") { var s = localStorage.getItem(claveFoto(tipo)); if (s) return JSON.parse(s); }
    } catch (e) { /* nada */ }
    return enMemoria[tipo] || null;
  }
  function borrarFoto(tipo) {
    delete enMemoria[tipo];
    try { if (typeof localStorage !== "undefined") localStorage.removeItem(claveFoto(tipo)); } catch (e) { /* nada */ }
  }

  /** Aplica la importación por lotes. → Promise<{creados, actualizados, sinCambios, omitidos, errores, fallos[], foto}> */
  function aplicar(def, lista, modo, op) {
    op = op || {};
    var tareas = lista.map(function (r) { return { r: r, a: accion(def, r, modo) }; }).filter(function (x) { return x.a === "crear" || x.a === "actualizar"; });
    var foto = { v: 1, tipo: def.tipo, fecha: new Date().toISOString(), creados: [], actualizados: [] };
    var res = { creados: 0, actualizados: 0, sinCambios: 0, omitidos: 0, errores: 0, fallos: [], foto: foto };
    lista.forEach(function (r) { var a = accion(def, r, modo); if (a === "omitir") res.omitidos++; else if (a === "error") res.errores++; });
    if (def.reiniciar) def.reiniciar();
    var i = 0;
    function paso() {
      if (op.cancelado && op.cancelado()) { res.cancelado = true; return Promise.resolve(); }
      var fin = Math.min(i + LOTE, tareas.length);
      D.agrupar(function () {
        for (; i < fin; i++) {
          var x = tareas[i];
          try {
            if (x.a === "crear") { var f = def.crear(x.r.obj, x.r.raw); res.creados++; if (f) foto.creados.push(f); }
            else { var u = def.actualizar(x.r.dup.item, x.r.obj, x.r.raw); if (u) { foto.actualizados.push(u); res.actualizados++; } else res.sinCambios++; }
          } catch (e) { res.fallos.push({ n: x.r.n, error: String(e && e.message || e) }); }
        }
        if (def.cerrarLote) def.cerrarLote();
      });
      if (op.alProgreso) op.alProgreso(i, tareas.length);
      if (i >= tareas.length) return Promise.resolve();
      return pausa().then(paso);
    }
    return pausa().then(paso).then(function () { return D.guardarAhora ? D.guardarAhora() : null; }).then(function () {
      if (foto.creados.length || foto.actualizados.length) guardarFoto(foto); else res.foto = null;
      return res;
    });
  }

  /** Deshace la última importación de ese tipo: quita lo creado (si aún no tiene movimientos) y restaura lo actualizado.
      → Promise<{quitados, restaurados, conservados}> */
  function deshacer(def, op) {
    op = op || {};
    var foto = leerFoto(def.tipo), res = { quitados: 0, restaurados: 0, conservados: 0 };
    if (!foto) return Promise.resolve(res);
    var tareas = foto.actualizados.map(function (f) { return { u: true, f: f }; }).concat(foto.creados.map(function (f) { return { u: false, f: f }; }));
    if (def.reiniciar) def.reiniciar();
    var i = 0;
    function paso() {
      var fin = Math.min(i + LOTE, tareas.length);
      D.agrupar(function () {
        for (; i < fin; i++) {
          var x = tareas[i], bien;
          try { bien = x.u ? def.deshacerActualizado(x.f) : def.deshacerCreado(x.f); } catch (e) { bien = false; }
          if (!bien) res.conservados++; else if (x.u) res.restaurados++; else res.quitados++;
        }
        if (def.cerrarLote) def.cerrarLote();
      });
      if (op.alProgreso) op.alProgreso(i, tareas.length);
      if (i >= tareas.length) return Promise.resolve();
      return pausa().then(paso);
    }
    return pausa().then(paso).then(function () { return D.guardarAhora ? D.guardarAhora() : null; }).then(function () { borrarFoto(def.tipo); return res; });
  }

  /* ---------------- ayudas para las definiciones ---------------- */
  var RE_EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
  function emailValido(s) { return RE_EMAIL.test(s); }
  function telefonoValido(s) {
    var d = String(s).replace(/\D/g, "");
    return /^\+?[\d\s().\-]+(\s*(x|ext\.?)\s*\d+)?$/i.test(s) && d.length >= 7 && d.length <= 15;
  }
  /** "18,50" → "18.50"; "1.234,50" → "1234.50"; "1,234.50" queda igual. */
  function numeroTexto(s) {
    s = String(s || "").replace(/^\$\s*/, "").trim();
    var m = /^(-?)(\d[\d.\s]*),(\d{1,2})$/.exec(s);
    return m ? m[1] + m[2].replace(/[.\s]/g, "") + "." + m[3] : s;
  }

  LP.impCSV = {
    LOTE: LOTE, MAX_FILAS: MAX_FILAS, pausa: pausa, adivinar: adivinar, columnasIgnoradas: columnasIgnoradas, valores: valores,
    plantillaCSV: plantillaCSV, informeErroresCSV: informeErroresCSV, procesar: procesar, accion: accion, conteos: conteos,
    aplicar: aplicar, deshacer: deshacer, leerFoto: leerFoto, borrarFoto: borrarFoto,
    emailValido: emailValido, telefonoValido: telefonoValido, numeroTexto: numeroTexto
  };
})();
