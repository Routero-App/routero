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
  var memoria = {},
    pendientes = {};
  function esReferencia(v) {
    return typeof v === "string" && REF.test(v);
  }
  function esReferenciaLogo(v) {
    return typeof v === "string" && LOGO.test(v);
  }
  function contexto() {
    var s = LP.login && LP.login.activo && LP.login.sesion();
    if (!s || !LP.syncEntidad || !LP.syncEntidad.activo()) return null;
    return { empresaId: s.empresaId, usuarioId: s.usuarioId, sb: LP.login.cliente() };
  }
  function misma(c) {
    var s = contexto();
    return s && s.empresaId === c.empresaId && s.usuarioId === c.usuarioId;
  }
  function clave(c, ref) {
    return c.empresaId + "|" + c.usuarioId + "|" + ref;
  }
  function autorizada(c, ref) {
    var m = REF.exec(ref);
    return m && m[1] === c.empresaId;
  }
  function error(m, code) {
    var e = new Error(m);
    if (code) e.code = code;
    return e;
  }
  function limitar(p) {
    var t;
    return Promise.race([
      p,
      new Promise(function (ok, mal) {
        t = setTimeout(function () {
          mal(error(LP.t("fst.1")));
        }, 15000);
      }),
    ]).finally(function () {
      clearTimeout(t);
    });
  }
  function dataURL(blob) {
    return new Promise(function (ok, mal) {
      var r = new FileReader();
      r.onerror = function () {
        mal(error(LP.t("fst.2"), "22023"));
      };
      r.onload = function () {
        var v = LP.fotos.validar(r.result);
        if (!v || v.indexOf("data:image/") !== 0) mal(error(LP.t("fst.3"), "22023"));
        else ok(v);
      };
      r.readAsDataURL(blob);
    });
  }
  async function cargar(ref) {
    var c = contexto();
    if (!c || !autorizada(c, ref)) return "";
    var k = clave(c, ref);
    if (memoria[k]) return memoria[k];
    if (pendientes[k]) return pendientes[k];
    pendientes[k] = (async function () {
      var r = await limitar(c.sb.storage.from(BUCKET).download(ref.slice(8)));
      if (r.error) throw r.error;
      if (!r.data || r.data.size > MAX || !/^image\/(webp|jpeg|png)$/.test(r.data.type)) throw error(LP.t("fst.3"));
      var d = await dataURL(r.data);
      if (!misma(c) || !LP.fotos.validar(d)) return "";
      memoria[k] = d;
      return d;
    })().finally(function () {
      delete pendientes[k];
    });
    return pendientes[k];
  }
  function miniaturaHtml(ref, titulo, tam) {
    var c = contexto(),
      esc = LP.util.esc;
    if (!c || !autorizada(c, ref))
      return (
        '<span class="foto-mini sin-foto" style="width:' +
        tam +
        "px;height:" +
        tam +
        'px">' +
        LP.fotos.ICONO +
        "</span>"
      );
    setTimeout(cargarVisibles, 0);
    return (
      '<span class="foto-mini sin-foto" data-foto-storage="' +
      esc(ref) +
      '" data-titulo="' +
      esc(titulo) +
      '" style="width:' +
      tam +
      "px;height:" +
      tam +
      'px">' +
      LP.fotos.ICONO +
      "</span>"
    );
  }
  function cargarVisibles() {
    var c = contexto();
    if (!c) return;
    document.querySelectorAll("[data-foto-storage]").forEach(function (el) {
      var ref = el.getAttribute("data-foto-storage");
      cargar(ref)
        .then(function (d) {
          if (!d || !misma(c) || !el.isConnected || el.getAttribute("data-foto-storage") !== ref) return;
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
  async function prepararOperacion(c, op) {
    var v =
      op.entidad === "productos" && op.accion === "aplicar"
        ? op.cambios
        : op.entidad === "variantes" && op.accion === "variante.guardar"
          ? op.cambios.datos
          : null;
    if (!v || !v.foto || esReferencia(v.foto)) return;
    var original = v.foto,
      limpia = LP.fotos.validar(original);
    if (!limpia) throw error(LP.t("fst.3"), "22023");
    // Los enlaces HTTPS existentes siguen como enlaces. Solo se suben fotos propias o del paquete local.
    if (/^https:/.test(limpia)) return;
    if (!misma(c)) throw error(LP.t("sy.f"));
    var blob;
    if (/^data:/.test(limpia)) {
      // Una foto propia (data URL) se convierte a Blob aquí mismo: fetch("data:…") obligaría a permitir data: en connect-src de la CSP.
      blob = dataABlob(limpia);
      if (!blob) throw error(LP.t("fst.4"), "22023");
    } else {
      var resp = await fetch(limpia, { signal: AbortSignal.timeout(15000) });
      if (!resp.ok) {
        var lectura = error(
          LP.t("fst.4"),
          resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429 ? "22023" : ""
        );
        lectura.status = resp.status;
        throw lectura;
      }
      blob = await resp.blob();
    }
    if (blob.size > MAX || !/^image\/(webp|jpeg|png)$/.test(blob.type)) throw error(LP.t("fst.3"), "22023");
    var ext = blob.type.split("/")[1],
      ruta = c.empresaId + "/" + op.entidad + "/" + op.id + "/" + op.op_id + "." + ext;
    var ref = "storage:" + ruta;
    if (!esReferencia(ref)) throw error(LP.t("fst.5"), "22023");
    var r = await limitar(
      c.sb.storage.from(BUCKET).upload(ruta, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" })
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
    if (!misma(c)) throw error(LP.t("sy.f"));
    // Idempotencia: persistir la referencia ANTES de la RPC. Un archivo repetido usa la misma ruta.
    v.foto = ref;
    var x = op.entidad === "productos" ? LP.datos.producto(op.id) : LP.datos.variante(op.id);
    var obj = op.entidad === "productos" ? x : x && x.variante;
    if (obj && obj.foto === original) obj.foto = ref;
    if (obj && obj.remoto && obj.remoto.foto === original) obj.remoto.foto = ref;
    LP.datos.remotoAplicado(["productos"]);
    // La copia en memoria sirve inmediatamente; la referencia es lo único que viaja en la RPC.
    var d = await dataURL(blob);
    if (misma(c)) memoria[clave(c, ref)] = d;
    if (!misma(c)) throw error(LP.t("sy.f"));
  }
  /* ---------- logo de la empresa ----------
     Se sube al elegirlo (config:empresa) y la referencia viaja en la marca. Se descarga con la sesión y vive solo en
     memoria (la misma de las fotos: por empresa, usuario y referencia); el recibo la lee de ahí. */
  function contextoLogo() {
    var s = LP.login && LP.login.activo && LP.login.sesion();
    var sb = s && LP.login.cliente();
    return sb ? { empresaId: s.empresaId, usuarioId: s.usuarioId, sb: sb } : null;
  }
  function mismaLogo(c) {
    var s = contextoLogo();
    return !!s && s.empresaId === c.empresaId && s.usuarioId === c.usuarioId;
  }
  function logoDeEstaEmpresa(c, ref) {
    var m = LOGO.exec(typeof ref === "string" ? ref : "");
    return !!m && m[1] === c.empresaId;
  }
  function logoDataURL(blob) {
    return new Promise(function (ok, mal) {
      var r = new FileReader();
      r.onerror = function () {
        mal(error(LP.t("logo.2"), "22023"));
      };
      r.onload = function () {
        if (typeof r.result === "string" && /^data:image\/(webp|jpeg|png);base64,/.test(r.result)) ok(r.result);
        else mal(error(LP.t("logo.2"), "22023"));
      };
      r.readAsDataURL(blob);
    });
  }
  /** Lo que ya hay en memoria (síncrono, para el recibo): data URL o "". No descarga nada. */
  function logoEnMemoria(ref) {
    var c = contextoLogo();
    return c && logoDeEstaEmpresa(c, ref) && memoria[clave(c, ref)] ? memoria[clave(c, ref)] : "";
  }
  /** Descarga autenticada del logo (una vez por sesión). Promesa de data URL; "" si no hay sesión o no es de esta empresa. */
  function cargarLogo(ref) {
    var c = contextoLogo();
    if (!c || !logoDeEstaEmpresa(c, ref)) return Promise.resolve("");
    var k = clave(c, ref);
    if (memoria[k]) return Promise.resolve(memoria[k]);
    if (pendientes[k]) return pendientes[k];
    pendientes[k] = (async function () {
      var r = await limitar(c.sb.storage.from(BUCKET).download(ref.slice(8)));
      if (r.error) throw r.error;
      if (!r.data || r.data.size > MAX || !/^image\/(webp|jpeg|png)$/.test(r.data.type)) throw error(LP.t("logo.2"));
      var d = await logoDataURL(r.data);
      if (!mismaLogo(c)) return "";
      memoria[k] = d;
      return d;
    })().finally(function () {
      delete pendientes[k];
    });
    return pendientes[k];
  }
  /** Sube el logo (Blob webp/jpeg/png ≤ 60 KB) a <empresa>/logo/<uuid>.<ext> y devuelve la referencia "storage:<ruta>". */
  async function subirLogo(blob) {
    var c = contextoLogo();
    if (!c) throw error(LP.t("sy.f"));
    if (!LP.permisos || !LP.permisos.puede("config:empresa")) throw error(LP.t("logo.1"), "42501");
    if (!blob || blob.size > MAX || !/^image\/(webp|jpeg|png)$/.test(blob.type)) throw error(LP.t("logo.2"), "22023");
    var ruta = c.empresaId + "/logo/" + window.crypto.randomUUID() + "." + blob.type.split("/")[1];
    var ref = "storage:" + ruta;
    if (!esReferenciaLogo(ref)) throw error(LP.t("logo.2"), "22023");
    var r = await limitar(
      c.sb.storage.from(BUCKET).upload(ruta, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" })
    );
    if (r.error) {
      var e = error(r.error.message || LP.t("logo.3"));
      e.status = Number(r.error.statusCode || r.error.status) || 0;
      if (e.status === 403) e.code = "42501";
      else if (e.status === 401) e.code = "AUTH_REQUIRED";
      else if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) e.code = "22023";
      throw e;
    }
    if (!mismaLogo(c)) throw error(LP.t("sy.f"));
    var d = await logoDataURL(blob);
    if (mismaLogo(c)) memoria[clave(c, ref)] = d; // sirve de inmediato; lo único que viaja es la referencia
    return ref;
  }
  if (typeof window.addEventListener === "function") {
    window.addEventListener("online", cargarVisibles);
    window.addEventListener("routero:sesion", function () {
      memoria = {};
    });
  }
  return {
    esReferencia: esReferencia,
    esReferenciaLogo: esReferenciaLogo,
    cargarLogo: cargarLogo,
    logoEnMemoria: logoEnMemoria,
    subirLogo: subirLogo,
    miniaturaHtml: miniaturaHtml,
    cargar: cargar,
    cargarVisibles: cargarVisibles,
    prepararOperacion: prepararOperacion,
    BUCKET: BUCKET,
  };
})();
