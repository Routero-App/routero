// Núcleo comprobable sin red. El llamador proporciona clientes Supabase de usuario/servicio y, para Stripe,
// stripeBorrar(ruta) (DELETE en la API de Stripe; null si no hay STRIPE_SECRET_KEY).
export async function procesar(admin, id, huella, stripeBorrar) {
  var r = await admin.rpc("routero_borrado_tomar", { p_id: id || null });
  if (r.error) throw r.error;
  var b = r.data;
  if (!b) return { estado: "sin_trabajo" };
  var args = { p_id: b.id, p_lease: b.lease };
  if (b.estado !== "datos_borrados") {
    // Política de privacidad §8: si el negocio pagó con tarjeta, se cancela la suscripción y se pide a Stripe borrar el
    // cliente. Va ANTES de borrar datos: routero_borrado_datos elimina la fila de suscripciones que guarda estos ids.
    // Sin clave de Stripe no se sigue (el worker reintenta): borrar el negocio dejando el cobro activo sería peor.
    var stripe = Array.isArray(b.stripe) ? b.stripe : [];
    if (stripe.length && typeof stripeBorrar !== "function") throw new Error("falta STRIPE_SECRET_KEY para cancelar en Stripe");
    for (var s of stripe) {
      if (s.suscripcion) {
        if (!/^sub_[A-Za-z0-9]{1,200}$/.test(s.suscripcion)) throw new Error("suscripción de Stripe inválida");
        await stripeBorrar("subscriptions/" + s.suscripcion);
      }
      if (s.cliente) {
        if (!/^cus_[A-Za-z0-9]{1,200}$/.test(s.cliente)) throw new Error("cliente de Stripe inválido");
        await stripeBorrar("customers/" + s.cliente);
      }
    }
    for (var i = 0; i < b.fotos.length; i += 100) {
      var borradas = await admin.storage.from("routero-fotos").remove(b.fotos.slice(i, i + 100));
      if (borradas.error) throw borradas.error;
    }
    // Manifiesto persistido ANTES de tocar archivos. Si se interrumpe tras remove, el temporal permite recuperar.
    for (var obj of b.objetos_compartidos) {
      if (obj.bucket !== "routero-fotos") throw new Error("bucket no autorizado");
      var bucket = admin.storage.from(obj.bucket), temporal = "__borrado/" + b.id + "/" + await huella(obj.name);
      async function listo() {
        var r = await admin.rpc("routero_borrado_objeto_listo", { p_id: b.id, p_lease: b.lease, p_nombre: obj.name });
        if (r.error) throw r.error;
      }
      var tmp = await bucket.download(temporal);
      if (tmp.error) {
        if (!esAusente(tmp.error)) throw tmp.error;
        var original = await bucket.download(obj.name);
        if (original.error) {
          if (esAusente(original.error)) { await listo(); continue; }
          throw original.error;
        }
        var copia = await bucket.copy(obj.name, temporal);
        if (copia.error) throw copia.error;
      }
      var quitar = await bucket.remove([obj.name]);
      if (quitar.error) throw quitar.error;
      var mover = await bucket.move(temporal, obj.name);
      if (mover.error) throw mover.error;
      await listo();
    }
    var datos = await admin.rpc("routero_borrado_datos", args);
    if (datos.error) throw datos.error;
  }
  if (b.tipo === "cuenta") {
    var auth = await admin.auth.admin.deleteUser(b.usuario_id, false);
    if (auth.error && !esAusente(auth.error)) throw auth.error;
  }
  var fin = await admin.rpc("routero_borrado_completar", args);
  if (fin.error) throw fin.error;
  return { id: b.id, estado: "completo" };
}
function esAusente(e) {
  return String(e.statusCode || e.status || "") === "404" || e.code === "user_not_found" || e.code === "not_found";
}
var MAX_BYTES_BORRADO = 16384;
var CLAVES_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
var CLAVES_PROCESAR = new Set(["accion"]);
var CLAVES_ESTADO = new Set(["accion", "id"]);
var CLAVES_SOLICITAR = new Set(["accion", "tipo", "confirmacion", "empresa", "usuario"]);

function esUuid(v) {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
function esObjetoSeguro(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  var ks = Object.keys(v);
  for (var i = 0; i < ks.length; i++) if (CLAVES_PROHIBIDAS.has(ks[i])) return false;
  return true;
}
function soloClaves(v, permitidas) {
  return Object.keys(v).every(function (k) {
    return permitidas.has(k);
  });
}
async function leerJsonAcotado(req, maxBytes) {
  var cl = req.headers.get("content-length");
  if (cl !== null && /^\d+$/.test(cl.trim()) && Number(cl.trim()) > maxBytes) {
    return { ok: false, status: 413, message: "Solicitud demasiado grande" };
  }
  var texto = "";
  if (!req.body || typeof req.body.getReader !== "function") {
    var buf = new Uint8Array(await req.arrayBuffer());
    if (buf.byteLength > maxBytes) return { ok: false, status: 413, message: "Solicitud demasiado grande" };
    texto = new TextDecoder().decode(buf);
  } else {
    var reader = req.body.getReader(),
      trozos = [],
      total = 0;
    try {
      while (true) {
        var r = await reader.read();
        if (r.done) break;
        if (!r.value) continue;
        total += r.value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch (_) { /* cerrado */ }
          return { ok: false, status: 413, message: "Solicitud demasiado grande" };
        }
        trozos.push(r.value);
      }
    } catch (_) {
      return { ok: false, status: 400, message: "Solicitud inválida" };
    }
    var unido = new Uint8Array(total),
      pos = 0;
    for (var i = 0; i < trozos.length; i++) {
      unido.set(trozos[i], pos);
      pos += trozos[i].byteLength;
    }
    texto = new TextDecoder().decode(unido);
  }
  if (/"(__proto__|constructor|prototype)"\s*:/.test(texto)) {
    return { ok: false, status: 400, message: "Solicitud inválida" };
  }
  try {
    var body = JSON.parse(texto);
    if (!esObjetoSeguro(body)) return { ok: false, status: 400, message: "Solicitud inválida" };
    return { ok: true, body: body };
  } catch (_) {
    return { ok: false, status: 400, message: "Solicitud inválida" };
  }
}

export function crearHandler(op) {
  var origenes = op && Array.isArray(op.origenes) && op.origenes.length ? op.origenes : ["https://app.routerodispatch.com"];
  function cabeceras(req) {
    var o = req.headers.get("origin");
    var c = {
      "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-routero-worker",
      "access-control-allow-methods": "POST, OPTIONS",
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      vary: "origin",
    };
    if (o && origenes.includes(o)) c["access-control-allow-origin"] = o;
    return c;
  }
  return async function (req) {
    var cab = cabeceras(req);
    var origin = req.headers.get("origin");
    function responder(x, status, extra) {
      return new Response(JSON.stringify(x), { status: status || 200, headers: extra ? Object.assign({}, cab, extra) : cab });
    }
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cab });
    if (req.method !== "POST") return responder({ message: "Método no permitido" }, 405, { allow: "POST, OPTIONS" });
    if (origin && !origenes.includes(origin)) return responder({ message: "Origen no permitido" }, 403);
    try {
      var leido = await leerJsonAcotado(req, MAX_BYTES_BORRADO);
      if (!leido.ok) return responder({ message: leido.message }, leido.status);
      var body = leido.body;
      if (body.accion === "procesar") {
        if (!soloClaves(body, CLAVES_PROCESAR)) return responder({ message: "Solicitud inválida" }, 400);
        // The token lives only in Vault (routero_borrado_worker): the database says whether the header matches (20261217000100).
        var token = req.headers.get("x-routero-worker") || "", valido = false;
        if (token) {
          var v = await op.admin.rpc("routero_borrado_worker_valido", { p_token: token });
          if (v.error) throw v.error;
          valido = v.data === true;
        }
        if (!valido) return responder({ message: "Sin permiso" }, 403);
        return responder(await procesar(op.admin, null, op.huella, op.stripeBorrar));
      }
      var jwt = ((req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i) || [])[1] || "";
      if (!jwt) return responder({ message: "Inicie sesión" }, 401);
      var user = op.usuario(jwt), comprobada = await user.auth.getUser();
      if (comprobada.error || !comprobada.data.user) return responder({ message: "Sesión inválida" }, 401);
      var r;
      if (body.accion === "estado") {
        if (!soloClaves(body, CLAVES_ESTADO) || !esUuid(body.id)) return responder({ message: "Solicitud inválida" }, 400);
        r = await user.rpc("routero_estado_borrado", { p_id: body.id });
        if (r.error) throw r.error;
        return responder(r.data);
      }
      if (body.accion !== "solicitar" || !soloClaves(body, CLAVES_SOLICITAR) || (body.tipo !== "cuenta" && body.tipo !== "empresa"))
        return responder({ message: "Solicitud inválida" }, 400);
      if (body.confirmacion !== undefined && (typeof body.confirmacion !== "string" || body.confirmacion.length > 100))
        return responder({ message: "Solicitud inválida" }, 400);
      if (body.tipo === "empresa" && !esUuid(body.empresa))
        return responder({ message: "Solicitud inválida" }, 400);
      r = await user.rpc("routero_solicitar_borrado", { p_tipo: body.tipo, p_confirmacion: body.confirmacion, p_empresa: body.tipo === "empresa" ? body.empresa : null });
      if (r.error) throw r.error;
      // Se acepta la solicitud persistida; nunca se afirma que ya terminó el borrado. El trigger de routero_private.borrados
      // despierta al worker al insertar la fila (única vía de arranque): aquí no se procesa.
      return responder(r.data, 202);
    } catch (e) {
      var negocio = ["22023", "23514", "55000"].indexOf(String(e.code)) >= 0;
      return responder({ message: negocio ? e.message : "No se pudo completar la solicitud. Intente de nuevo." },
        String(e.code) === "42501" ? 403 : negocio ? 409 : 503);
    }
  };
}
