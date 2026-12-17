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
export function crearHandler(op) {
  var cab = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-routero-worker",
    "access-control-allow-methods": "POST,OPTIONS", "content-type": "application/json", "cache-control": "no-store" };
  function responder(x, status) { return new Response(JSON.stringify(x), { status: status || 200, headers: cab }); }
  return async function (req) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cab });
    if (req.method !== "POST") return responder({ message: "Método no permitido" }, 405);
    try {
      var body = await req.json();
      if (body.accion === "procesar") {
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
      var jwt = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
      if (!jwt) return responder({ message: "Inicie sesión" }, 401);
      var user = op.usuario(jwt), comprobada = await user.auth.getUser();
      if (comprobada.error || !comprobada.data.user) return responder({ message: "Sesión inválida" }, 401);
      var r;
      if (body.accion === "estado") {
        r = await user.rpc("routero_estado_borrado", { p_id: body.id });
        if (r.error) throw r.error;
        return responder(r.data);
      }
      if (body.accion !== "solicitar" || (body.tipo !== "cuenta" && body.tipo !== "empresa"))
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
