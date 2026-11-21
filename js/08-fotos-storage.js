/* Fotos privadas: la cola guarda primero el archivo y después su referencia.
   No usa URLs públicas ni tokens guardados. Copias offline separadas por empresa y usuario. */
var LP = window.LP = window.LP || {};
LP.fotosStorage = (function () {
  "use strict";
  var BUCKET = "routero-fotos", MAX = 60 * 1024;
  var UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  var REF = new RegExp("^storage:(" + UUID + ")/(productos|variantes)/(" + UUID + ")/(" + UUID + ")\\.(webp|jpeg|png)$");
  var memoria = {}, pendientes = {}, bd = null;
  function esReferencia(v) { return typeof v === "string" && REF.test(v); }
  function contexto() {
    var s = LP.login && LP.login.activo && LP.login.sesion();
    if (!s || !LP.syncEntidad || !LP.syncEntidad.activo()) return null;
    return { empresaId: s.empresaId, usuarioId: s.usuarioId, sb: LP.login.cliente() };
  }
  function misma(c) { var s = contexto(); return s && s.empresaId === c.empresaId && s.usuarioId === c.usuarioId; }
  function clave(c, ref) { return c.empresaId + "|" + c.usuarioId + "|" + ref; }
  function autorizada(c, ref) { var m = REF.exec(ref); return m && m[1] === c.empresaId; }
  function error(m, code) { var e = new Error(m); if (code) e.code = code; return e; }
  function limitar(p) {
    var t;
    return Promise.race([p, new Promise(function (ok, mal) {
      t = setTimeout(function () { mal(error("La conexión de fotos tardó demasiado.")); }, 15000);
    })]).finally(function () { clearTimeout(t); });
  }
  function abrir() {
    if (bd) return bd;
    bd = new Promise(function (ok) {
      try {
        var r = indexedDB.open("routero-fotos", 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("fotos"); };
        r.onsuccess = function () { ok(r.result); };
        r.onerror = function () { ok(null); };
        r.onblocked = function () { ok(null); };
      } catch (e) { ok(null); }
    });
    return bd;
  }
  async function cache(k, dato) {
    var db = await abrir(); if (!db) return null;
    return new Promise(function (ok) {
      try {
        var tx = db.transaction("fotos", dato === undefined ? "readonly" : "readwrite");
        var r = dato === undefined ? tx.objectStore("fotos").get(k) : tx.objectStore("fotos").put(dato, k);
        tx.oncomplete = function () { ok(dato === undefined ? r.result : dato); };
        tx.onabort = tx.onerror = function () { ok(null); };
      } catch (e) { ok(null); }
    });
  }
  function dataURL(blob) {
    return new Promise(function (ok, mal) {
      var r = new FileReader(); r.onerror = function () { mal(error("No se pudo leer la foto.", "22023")); };
      r.onload = function () {
        var v = LP.fotos.validar(r.result);
        if (!v || v.indexOf("data:image/") !== 0) mal(error("Foto inválida.", "22023")); else ok(v);
      };
      r.readAsDataURL(blob);
    });
  }
  async function cargar(ref) {
    var c = contexto(); if (!c || !autorizada(c, ref)) return "";
    var k = clave(c, ref);
    if (memoria[k]) return memoria[k];
    if (pendientes[k]) return pendientes[k];
    pendientes[k] = (async function () {
      var d = await cache(k);
      if (!d) {
        var r = await limitar(c.sb.storage.from(BUCKET).download(ref.slice(8)));
        if (r.error) throw r.error;
        if (!r.data || r.data.size > MAX || !/^image\/(webp|jpeg|png)$/.test(r.data.type)) throw error("Foto inválida.");
        d = await dataURL(r.data);
        if (!misma(c)) return "";
        await cache(k, d); // falta de espacio no impide ver la foto
      }
      if (!misma(c) || !LP.fotos.validar(d)) return "";
      memoria[k] = d; return d;
    })().finally(function () { delete pendientes[k]; });
    return pendientes[k];
  }
  function miniaturaHtml(ref, titulo, tam) {
    var c = contexto(), esc = LP.util.esc;
    if (!c || !autorizada(c, ref)) return '<span class="foto-mini sin-foto" style="width:' + tam + 'px;height:' + tam + 'px">' + LP.fotos.ICONO + '</span>';
    setTimeout(cargarVisibles, 0);
    return '<span class="foto-mini sin-foto" data-foto-storage="' + esc(ref) + '" data-titulo="' + esc(titulo) +
      '" style="width:' + tam + 'px;height:' + tam + 'px">' + LP.fotos.ICONO + '</span>';
  }
  function cargarVisibles() {
    var c = contexto(); if (!c) return;
    document.querySelectorAll("[data-foto-storage]").forEach(function (el) {
      var ref = el.getAttribute("data-foto-storage");
      cargar(ref).then(function (d) {
        if (!d || !misma(c) || !el.isConnected || el.getAttribute("data-foto-storage") !== ref) return;
        var img = document.createElement("img"); img.className = "foto-img"; img.alt = ""; img.decoding = "async"; img.src = d;
        el.textContent = ""; el.appendChild(img); el.classList.remove("sin-foto");
        el.setAttribute("data-ver-foto", "1"); el.removeAttribute("data-foto-storage");
      }).catch(function () {}); // conserva el marcador; vuelve a intentar al pintar o recuperar red
    });
  }
  async function prepararOperacion(c, op) {
    var v = op.entidad === "productos" && op.accion === "aplicar" ? op.cambios :
      op.entidad === "variantes" && op.accion === "variante.guardar" ? op.cambios.datos : null;
    if (!v || !v.foto || esReferencia(v.foto)) return;
    var original = v.foto, limpia = LP.fotos.validar(original);
    if (!limpia) throw error("Foto inválida.", "22023");
    // Los enlaces HTTPS existentes siguen como enlaces. Solo se suben fotos propias o del paquete local.
    if (/^https:/.test(limpia)) return;
    if (!misma(c)) throw error("La sesión cambió.");
    var resp;
    try { resp = await fetch(limpia, { signal: AbortSignal.timeout(15000) }); }
    catch (e) {
      if (/^data:/.test(limpia)) throw error("No se pudo leer la foto para subirla.", "22023");
      throw e;
    }
    if (!resp.ok) {
      var lectura = error("No se pudo leer la foto para subirla.", resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429 ? "22023" : "");
      lectura.status = resp.status; throw lectura;
    }
    var blob = await resp.blob();
    if (blob.size > MAX || !/^image\/(webp|jpeg|png)$/.test(blob.type)) throw error("Foto inválida.", "22023");
    var ext = blob.type.split("/")[1], ruta = c.empresaId + "/" + op.entidad + "/" + op.id + "/" + op.op_id + "." + ext;
    var ref = "storage:" + ruta;
    if (!esReferencia(ref)) throw error("Referencia de foto inválida.", "22023");
    var r = await limitar(c.sb.storage.from(BUCKET).upload(ruta, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" }));
    if (r.error && !(/already.?exists|duplicate/i.test(String(r.error.message) + r.error.code) || Number(r.error.statusCode) === 409)) {
      var e = error(r.error.message || "No se pudo subir la foto.");
      e.status = Number(r.error.statusCode || r.error.status) || 0;
      if (e.status === 403) e.code = "42501";
      else if (e.status === 401) e.code = "AUTH_REQUIRED";
      else if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) e.code = "22023";
      throw e;
    }
    if (!misma(c)) throw error("La sesión cambió.");
    // Idempotencia: persistir la referencia ANTES de la RPC. Un archivo repetido usa la misma ruta.
    v.foto = ref;
    var x = op.entidad === "productos" ? LP.datos.producto(op.id) : LP.datos.variante(op.id);
    var obj = op.entidad === "productos" ? x : x && x.variante;
    if (obj && obj.foto === original) obj.foto = ref;
    if (obj && obj.remoto && obj.remoto.foto === original) obj.remoto.foto = ref;
    LP.datos.colaCambio();
    await LP.datos.remotoAplicado(["productos"]);
    if (LP.datos.estado() !== "guardado") throw error("No se guardó la referencia de la foto.");
    // La copia local sirve inmediatamente; la referencia es lo único que viaja en la RPC.
    var d = await dataURL(blob);
    if (misma(c)) { memoria[clave(c, ref)] = d; await cache(clave(c, ref), d); }
    if (!misma(c)) throw error("La sesión cambió.");
  }
  if (typeof window.addEventListener === "function") {
    window.addEventListener("online", cargarVisibles);
    window.addEventListener("routero:sesion", function () { memoria = {}; });
  }
  async function borrarDeEmpresas(ids) {
    var db = await abrir();
    function quitar(k) { return ids.some(function (id) { return String(k).indexOf(id + "|") === 0; }); }
    Object.keys(memoria).forEach(function (k) { if (quitar(k)) delete memoria[k]; });
    if (!db) return;
    await new Promise(function (ok, mal) {
      var tx = db.transaction("fotos", "readwrite"), r = tx.objectStore("fotos").openCursor();
      r.onsuccess = function () { var c = r.result; if (!c) return; if (quitar(c.key)) c.delete(); c.continue(); };
      tx.oncomplete = ok; tx.onerror = tx.onabort = function () { mal(new Error("No se pudo limpiar la caché privada de fotos.")); };
    });
    db.close(); bd = null;
  }
  return { borrarDeEmpresas: borrarDeEmpresas, esReferencia: esReferencia, miniaturaHtml: miniaturaHtml, cargar: cargar,
    cargarVisibles: cargarVisibles, prepararOperacion: prepararOperacion, BUCKET: BUCKET };
})();
