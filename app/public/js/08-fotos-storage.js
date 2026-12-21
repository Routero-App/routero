/* Fotos privadas: la cola sube primero el archivo y después su referencia.
   No usa URLs públicas ni tokens guardados. Las descargas se guardan solo en memoria, separadas por empresa y usuario. */
var LP = (window.LP = window.LP || {});
LP.fotosStorage = (function () {
  "use strict";
  var BUCKET = "routero-fotos",
    MAX = 60 * 1024;
  var UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  var REF = new RegExp(
    "^storage:(" + UUID + ")/(productos|variantes)/(" + UUID + ")/(" + UUID + ")\\.(webp|jpeg|png)$"
  );
  // El logo de la empresa: <empresa>/logo/<uuid>.<ext>, mismo bucket privado. config.marca.logo guarda "storage:<ruta>" o "".
  var LOGO = new RegExp("^storage:(" + UUID + ")/logo/(" + UUID + ")\\.(webp|jpeg|png)$");
  var memory = {},
    pendingOnes = {};
  function isReference(v) {
    return typeof v === "string" && REF.test(v);
  }
  function isLogoReference(v) {
    return typeof v === "string" && LOGO.test(v);
  }
  function context() {
    var s = LP.login && LP.login.activo && LP.login.sesion();
    if (!s || !LP.syncEntidad || !LP.syncEntidad.activo()) return null;
    return { empresaId: s.empresaId, usuarioId: s.usuarioId, sb: LP.login.cliente() };
  }
  function same(c) {
    var s = context();
    return s && s.empresaId === c.empresaId && s.usuarioId === c.usuarioId;
  }
  function key(c, ref) {
    return c.empresaId + "|" + c.usuarioId + "|" + ref;
  }
  function authorized(c, ref) {
    var m = REF.exec(ref);
    return m && m[1] === c.empresaId;
  }
  function error(m, code) {
    var e = new Error(m);
    if (code) e.code = code;
    return e;
  }
  function limit(p) {
    var t;
    return Promise.race([
      p,
      new Promise(function (ok, bad) {
        t = setTimeout(function () {
          bad(error(LP.t("fst.1")));
        }, 15000);
      }),
    ]).finally(function () {
      clearTimeout(t);
    });
  }
  function dataURL(blob) {
    return new Promise(function (ok, bad) {
      var r = new FileReader();
      r.onerror = function () {
        bad(error(LP.t("fst.2"), "22023"));
      };
      r.onload = function () {
        var v = LP.fotos.validar(r.result);
        if (!v || v.indexOf("data:image/") !== 0) bad(error(LP.t("fst.3"), "22023"));
        else ok(v);
      };
      r.readAsDataURL(blob);
    });
  }
  async function load(ref) {
    var c = context();
    if (!c || !authorized(c, ref)) return "";
    var k = key(c, ref);
    if (memory[k]) return memory[k];
    if (pendingOnes[k]) return pendingOnes[k];
    pendingOnes[k] = (async function () {
      var r = await limit(c.sb.storage.from(BUCKET).download(ref.slice(8)));
      if (r.error) throw r.error;
      if (!r.data || r.data.size > MAX || !/^image\/(webp|jpeg|png)$/.test(r.data.type)) throw error(LP.t("fst.3"));
      var d = await dataURL(r.data);
      if (!same(c) || !LP.fotos.validar(d)) return "";
      memory[k] = d;
      return d;
    })().finally(function () {
      delete pendingOnes[k];
    });
    return pendingOnes[k];
  }
  function thumbnailHtml(ref, title, size) {
    var c = context(),
      esc = LP.util.esc;
    if (!c || !authorized(c, ref))
      return (
        '<span class="foto-mini sin-foto" style="width:' +
        size +
        "px;height:" +
        size +
        'px">' +
        LP.fotos.ICONO +
        "</span>"
      );
    setTimeout(loadVisible, 0);
    return (
      '<span class="foto-mini sin-foto" data-foto-storage="' +
      esc(ref) +
      '" data-titulo="' +
      esc(title) +
      '" style="width:' +
      size +
      "px;height:" +
      size +
      'px">' +
      LP.fotos.ICONO +
      "</span>"
    );
  }
  function loadVisible() {
    var c = context();
    if (!c) return;
    document.querySelectorAll("[data-foto-storage]").forEach(function (el) {
      var ref = el.getAttribute("data-foto-storage");
      load(ref)
        .then(function (d) {
          if (!d || !same(c) || !el.isConnected || el.getAttribute("data-foto-storage") !== ref) return;
          var img = document.createElement("img");
          img.className = "foto-img";
          img.alt = "";
          img.decoding = "async";
          img.src = d;
          el.textContent = "";
          el.appendChild(img);
          el.classList.remove("sin-foto");
          el.setAttribute("data-ver-foto", "1");
          el.removeAttribute("data-foto-storage");
        })
        .catch(function () {}); // conserva el marcador; vuelve a intentar al pintar o recuperar red
    });
  }
  function dataABlob(d) {
    var m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+\/]+={0,2})$/.exec(d);
    if (!m) return null;
    try {
      var bin = atob(m[2]),
        bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: m[1] });
    } catch (e) {
      return null;
    }
  }
  async function prepareOperation(c, op) {
    var v =
      op.entidad === "productos" && op.accion === "aplicar"
        ? op.cambios
        : op.entidad === "variantes" && op.accion === "variante.guardar"
          ? op.cambios.datos
          : null;
    if (!v || !v.foto || isReference(v.foto)) return;
    var original = v.foto,
      clean = LP.fotos.validar(original);
    if (!clean) throw error(LP.t("fst.3"), "22023");
    if (!same(c)) throw error(LP.t("sy.f"));
    var blob;
    if (/^data:/.test(clean)) {
      // Una foto propia (data URL) se convierte a Blob aquí mismo: fetch("data:…") obligaría a permitir data: en connect-src de la CSP.
      blob = dataABlob(clean);
      if (!blob) throw error(LP.t("fst.4"), "22023");
    } else {
      var resp = await fetch(clean, { signal: AbortSignal.timeout(15000) });
      if (!resp.ok) {
        var read = error(
          LP.t("fst.4"),
          resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429 ? "22023" : ""
        );
        read.status = resp.status;
        throw read;
      }
      blob = await resp.blob();
    }
    if (blob.size > MAX || !/^image\/(webp|jpeg|png)$/.test(blob.type)) throw error(LP.t("fst.3"), "22023");
    var ext = blob.type.split("/")[1],
      route = c.empresaId + "/" + op.entidad + "/" + op.id + "/" + op.op_id + "." + ext;
    var ref = "storage:" + route;
    if (!isReference(ref)) throw error(LP.t("fst.5"), "22023");
    var r = await limit(
      c.sb.storage.from(BUCKET).upload(route, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" })
    );
    if (
      r.error &&
      !(/already.?exists|duplicate/i.test(String(r.error.message) + r.error.code) || Number(r.error.statusCode) === 409)
    ) {
      var e = error(r.error.message || LP.t("fst.6"));
      e.status = Number(r.error.statusCode || r.error.status) || 0;
      if (e.status === 403) e.code = "42501";
      else if (e.status === 401) e.code = "AUTH_REQUIRED";
      else if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) e.code = "22023";
      throw e;
    }
    if (!same(c)) throw error(LP.t("sy.f"));
    // Idempotencia: persistir la referencia ANTES de la RPC. Un archivo repetido usa la misma ruta.
    v.foto = ref;
    var x = op.entidad === "productos" ? LP.datos.producto(op.id) : LP.datos.variante(op.id);
    var obj = op.entidad === "productos" ? x : x && x.variante;
    if (obj && obj.foto === original) obj.foto = ref;
    if (obj && obj.remoto && obj.remoto.foto === original) obj.remoto.foto = ref;
    LP.datos.remotoAplicado(["productos"]);
    // La copia en memoria sirve inmediatamente; la referencia es lo único que viaja en la RPC.
    var d = await dataURL(blob);
    if (same(c)) memory[key(c, ref)] = d;
    if (!same(c)) throw error(LP.t("sy.f"));
  }
  /* ---------- logo de la empresa ----------
     Se sube al elegirlo (config:empresa) y la referencia viaja en la marca. Se descarga con la sesión y vive solo en
     memoria (la misma de las fotos: por empresa, usuario y referencia); el recibo la lee de ahí. */
  function logoContext() {
    var s = LP.login && LP.login.activo && LP.login.sesion();
    var sb = s && LP.login.cliente();
    return sb ? { empresaId: s.empresaId, usuarioId: s.usuarioId, sb: sb } : null;
  }
  function sameLogo(c) {
    var s = logoContext();
    return !!s && s.empresaId === c.empresaId && s.usuarioId === c.usuarioId;
  }
  function thisCompanyLogo(c, ref) {
    var m = LOGO.exec(typeof ref === "string" ? ref : "");
    return !!m && m[1] === c.empresaId;
  }
  function logoDataURL(blob) {
    return new Promise(function (ok, bad) {
      var r = new FileReader();
      r.onerror = function () {
        bad(error(LP.t("logo.2"), "22023"));
      };
      r.onload = function () {
        if (typeof r.result === "string" && /^data:image\/(webp|jpeg|png);base64,/.test(r.result)) ok(r.result);
        else bad(error(LP.t("logo.2"), "22023"));
      };
      r.readAsDataURL(blob);
    });
  }
  /** Lo que ya hay en memoria (síncrono, para el recibo): data URL o "". No descarga nada. */
  function logoInMemory(ref) {
    var c = logoContext();
    return c && thisCompanyLogo(c, ref) && memory[key(c, ref)] ? memory[key(c, ref)] : "";
  }
  /** Descarga autenticada del logo (una vez por sesión). Promesa de data URL; "" si no hay sesión o no es de esta empresa. */
  function loadLogo(ref) {
    var c = logoContext();
    if (!c || !thisCompanyLogo(c, ref)) return Promise.resolve("");
    var k = key(c, ref);
    if (memory[k]) return Promise.resolve(memory[k]);
    if (pendingOnes[k]) return pendingOnes[k];
    pendingOnes[k] = (async function () {
      var r = await limit(c.sb.storage.from(BUCKET).download(ref.slice(8)));
      if (r.error) throw r.error;
      if (!r.data || r.data.size > MAX || !/^image\/(webp|jpeg|png)$/.test(r.data.type)) throw error(LP.t("logo.2"));
      var d = await logoDataURL(r.data);
      if (!sameLogo(c)) return "";
      memory[k] = d;
      return d;
    })().finally(function () {
      delete pendingOnes[k];
    });
    return pendingOnes[k];
  }
  /** Sube el logo (Blob webp/jpeg/png ≤ 60 KB) a <empresa>/logo/<uuid>.<ext> y devuelve la referencia "storage:<ruta>". */
  async function uploadLogo(blob) {
    var c = logoContext();
    if (!c) throw error(LP.t("sy.f"));
    if (!LP.permisos || !LP.permisos.puede("config:empresa")) throw error(LP.t("logo.1"), "42501");
    if (!blob || blob.size > MAX || !/^image\/(webp|jpeg|png)$/.test(blob.type)) throw error(LP.t("logo.2"), "22023");
    var route = c.empresaId + "/logo/" + window.crypto.randomUUID() + "." + blob.type.split("/")[1];
    var ref = "storage:" + route;
    if (!isLogoReference(ref)) throw error(LP.t("logo.2"), "22023");
    var r = await limit(
      c.sb.storage.from(BUCKET).upload(route, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" })
    );
    if (r.error) {
      var e = error(r.error.message || LP.t("logo.3"));
      e.status = Number(r.error.statusCode || r.error.status) || 0;
      if (e.status === 403) e.code = "42501";
      else if (e.status === 401) e.code = "AUTH_REQUIRED";
      else if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) e.code = "22023";
      throw e;
    }
    if (!sameLogo(c)) throw error(LP.t("sy.f"));
    var d = await logoDataURL(blob);
    if (sameLogo(c)) memory[key(c, ref)] = d; // sirve de inmediato; lo único que viaja es la referencia
    return ref;
  }
  if (typeof window.addEventListener === "function") {
    window.addEventListener("online", loadVisible);
    window.addEventListener("routero:sesion", function () {
      memory = {};
    });
  }
  return {
    esReferencia: isReference,
    esReferenciaLogo: isLogoReference,
    cargarLogo: loadLogo,
    logoEnMemoria: logoInMemory,
    subirLogo: uploadLogo,
    miniaturaHtml: thumbnailHtml,
    cargar: load,
    cargarVisibles: loadVisible,
    prepararOperacion: prepareOperation,
    BUCKET: BUCKET,
  };
})();
