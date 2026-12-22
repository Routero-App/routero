// Core testable offline. The caller provides user/service Supabase clients and, for Stripe,
// stripeBorrar(path) (DELETE on the Stripe API; null if there's no STRIPE_SECRET_KEY).
export async function processDeletion(admin, id, fingerprint, stripeDelete) {
  var r = await admin.rpc("routero_borrado_tomar", { p_id: id || null });
  if (r.error) throw r.error;
  var b = r.data;
  if (!b) return { estado: "sin_trabajo" };
  var args = { p_id: b.id, p_lease: b.lease };
  if (b.estado !== "datos_borrados") {
    // Privacy policy §8: if the business paid by card, the subscription is canceled and Stripe is asked to delete the
    // customer. It goes BEFORE deleting data: routero_borrado_datos deletes the subscriptions row that stores these ids.
    // Without a Stripe key it doesn't go on (the worker retries): deleting the business while leaving billing active would be worse.
    var stripe = Array.isArray(b.stripe) ? b.stripe : [];
    if (stripe.length && typeof stripeDelete !== "function")
      throw new Error("falta STRIPE_SECRET_KEY para cancelar en Stripe");
    for (var s of stripe) {
      if (s.suscripcion) {
        if (!/^sub_[A-Za-z0-9]{1,200}$/.test(s.suscripcion)) throw new Error("suscripción de Stripe inválida");
        await stripeDelete("subscriptions/" + s.suscripcion);
      }
      if (s.cliente) {
        if (!/^cus_[A-Za-z0-9]{1,200}$/.test(s.cliente)) throw new Error("cliente de Stripe inválido");
        await stripeDelete("customers/" + s.cliente);
      }
    }
    for (var i = 0; i < b.fotos.length; i += 100) {
      var deletedOnes = await admin.storage.from("routero-fotos").remove(b.fotos.slice(i, i + 100));
      if (deletedOnes.error) throw deletedOnes.error;
    }
    // Manifest persisted BEFORE touching files. If it's interrupted after remove, the temporary one allows recovery.
    for (var obj of b.objetos_compartidos) {
      if (obj.bucket !== "routero-fotos") throw new Error("bucket no autorizado");
      var bucket = admin.storage.from(obj.bucket),
        temp = "__borrado/" + b.id + "/" + (await fingerprint(obj.name));
      async function ready() {
        var r = await admin.rpc("routero_borrado_objeto_listo", { p_id: b.id, p_lease: b.lease, p_nombre: obj.name });
        if (r.error) throw r.error;
      }
      var tmp = await bucket.download(temp);
      if (tmp.error) {
        if (!esAusente(tmp.error)) throw tmp.error;
        var original = await bucket.download(obj.name);
        if (original.error) {
          if (esAusente(original.error)) {
            await ready();
            continue;
          }
          throw original.error;
        }
        var copy = await bucket.copy(obj.name, temp);
        if (copy.error) throw copy.error;
      }
      var remove = await bucket.remove([obj.name]);
      if (remove.error) throw remove.error;
      var move = await bucket.move(temp, obj.name);
      if (move.error) throw move.error;
      await ready();
    }
    var data = await admin.rpc("routero_borrado_datos", args);
    if (data.error) throw data.error;
  }
  if (b.tipo === "cuenta") {
    var auth = await admin.auth.admin.deleteUser(b.usuario_id, false);
    if (auth.error && !esAusente(auth.error)) throw auth.error;
  }
  var end = await admin.rpc("routero_borrado_completar", args);
  if (end.error) throw end.error;
  return { id: b.id, estado: "completo" };
}
function esAusente(e) {
  return String(e.statusCode || e.status || "") === "404" || e.code === "user_not_found" || e.code === "not_found";
}
var MAX_BYTES_BORRADO = 16384;
var FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
var CLAVES_PROCESAR = new Set(["accion"]);
var STATE_KEYS = new Set(["accion", "id"]);
var CLAVES_SOLICITAR = new Set(["accion", "tipo", "confirmacion", "empresa", "usuario"]);

function esUuid(v) {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
function isSafeObject(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  var ks = Object.keys(v);
  for (var i = 0; i < ks.length; i++) if (FORBIDDEN_KEYS.has(ks[i])) return false;
  return true;
}
function soloClaves(v, allowed) {
  return Object.keys(v).every(function (k) {
    return allowed.has(k);
  });
}
async function readBoundedJson(req, maxBytes) {
  var cl = req.headers.get("content-length");
  if (cl !== null && /^\d+$/.test(cl.trim()) && Number(cl.trim()) > maxBytes) {
    return { ok: false, status: 413, message: "Solicitud demasiado grande" };
  }
  var text = "";
  if (!req.body || typeof req.body.getReader !== "function") {
    var buf = new Uint8Array(await req.arrayBuffer());
    if (buf.byteLength > maxBytes) return { ok: false, status: 413, message: "Solicitud demasiado grande" };
    text = new TextDecoder().decode(buf);
  } else {
    var reader = req.body.getReader(),
      chunks = [],
      total = 0;
    try {
      while (true) {
        var r = await reader.read();
        if (r.done) break;
        if (!r.value) continue;
        total += r.value.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch (_) {
            /* cerrado */
          }
          return { ok: false, status: 413, message: "Solicitud demasiado grande" };
        }
        chunks.push(r.value);
      }
    } catch (_) {
      return { ok: false, status: 400, message: "Solicitud inválida" };
    }
    var joined = new Uint8Array(total),
      pos = 0;
    for (var i = 0; i < chunks.length; i++) {
      joined.set(chunks[i], pos);
      pos += chunks[i].byteLength;
    }
    text = new TextDecoder().decode(joined);
  }
  if (/"(__proto__|constructor|prototype)"\s*:/.test(text)) {
    return { ok: false, status: 400, message: "Solicitud inválida" };
  }
  try {
    var body = JSON.parse(text);
    if (!isSafeObject(body)) return { ok: false, status: 400, message: "Solicitud inválida" };
    return { ok: true, body: body };
  } catch (_) {
    return { ok: false, status: 400, message: "Solicitud inválida" };
  }
}

// The Capacitor apps send these as Origin (default schemes, app/native-app/capacitor.config.js). Both stores require deleting the
// account from inside the app, so the function must accept them besides the website.
export const NATIVE_ORIGINS = ["capacitor://localhost", "https://localhost"];

export function createHandler(op) {
  var origins =
    op && Array.isArray(op.origenes) && op.origenes.length ? op.origenes : ["https://app.routerodispatch.com"];
  function headers(req) {
    var o = req.headers.get("origin");
    var c = {
      "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-routero-worker",
      "access-control-allow-methods": "POST, OPTIONS",
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      vary: "origin",
    };
    if (o && origins.includes(o)) c["access-control-allow-origin"] = o;
    return c;
  }
  return async function (req) {
    var header = headers(req);
    var origin = req.headers.get("origin");
    function respond(x, status, extra) {
      return new Response(JSON.stringify(x), {
        status: status || 200,
        headers: extra ? Object.assign({}, header, extra) : header,
      });
    }
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: header });
    if (req.method !== "POST") return respond({ message: "Método no permitido" }, 405, { allow: "POST, OPTIONS" });
    if (origin && !origins.includes(origin)) return respond({ message: "Origen no permitido" }, 403);
    try {
      var read = await readBoundedJson(req, MAX_BYTES_BORRADO);
      if (!read.ok) return respond({ message: read.message }, read.status);
      var body = read.body;
      if (body.accion === "procesar") {
        if (!soloClaves(body, CLAVES_PROCESAR)) return respond({ message: "Solicitud inválida" }, 400);
        // The token lives only in Vault (routero_borrado_worker): the database says whether the header matches (20261217000100).
        var token = req.headers.get("x-routero-worker") || "",
          valid = false;
        if (token) {
          var v = await op.admin.rpc("routero_borrado_worker_valido", { p_token: token });
          if (v.error) throw v.error;
          valid = v.data === true;
        }
        if (!valid) return respond({ message: "Sin permiso" }, 403);
        return respond(await processDeletion(op.admin, null, op.huella, op.stripeBorrar));
      }
      var jwt = ((req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i) || [])[1] || "";
      if (!jwt) return respond({ message: "Inicie sesión" }, 401);
      var user = op.usuario(jwt),
        checked = await user.auth.getUser();
      if (checked.error || !checked.data.user) return respond({ message: "Sesión inválida" }, 401);
      var r;
      if (body.accion === "estado") {
        if (!soloClaves(body, STATE_KEYS) || !esUuid(body.id)) return respond({ message: "Solicitud inválida" }, 400);
        r = await user.rpc("routero_estado_borrado", { p_id: body.id });
        if (r.error) throw r.error;
        return respond(r.data);
      }
      if (
        body.accion !== "solicitar" ||
        !soloClaves(body, CLAVES_SOLICITAR) ||
        (body.tipo !== "cuenta" && body.tipo !== "empresa")
      )
        return respond({ message: "Solicitud inválida" }, 400);
      if (body.confirmacion !== undefined && (typeof body.confirmacion !== "string" || body.confirmacion.length > 100))
        return respond({ message: "Solicitud inválida" }, 400);
      if (body.tipo === "empresa" && !esUuid(body.empresa)) return respond({ message: "Solicitud inválida" }, 400);
      r = await user.rpc("routero_solicitar_borrado", {
        p_tipo: body.tipo,
        p_confirmacion: body.confirmacion,
        p_empresa: body.tipo === "empresa" ? body.empresa : null,
      });
      if (r.error) throw r.error;
      // The persisted request is accepted; it never claims the deletion already finished. The trigger on routero_private.borrados
      // wakes the worker when the row is inserted (the only way to start it): nothing is processed here.
      return respond(r.data, 202);
    } catch (e) {
      var business = ["22023", "23514", "55000"].indexOf(String(e.code)) >= 0;
      return respond(
        { message: business ? e.message : "No se pudo completar la solicitud. Intente de nuevo." },
        String(e.code) === "42501" ? 403 : business ? 409 : 503
      );
    }
  };
}
