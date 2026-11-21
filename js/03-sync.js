var LP = window.LP = window.LP || {};

LP.sync = (function () {
  "use strict";
  var config = window.LP_SUPABASE || {};
  var activo = !!(config.url && config.publishableKey && !window.LP_SIN_SW);
  var cliente, sesion, ocupado = false, canal, conflicto = false;
  var texto = "Sincronización sin configurar";
  var estado;
  var proyecto;

  async function iniciar() {
    if (!activo) return;
    var url = new URL(config.url);
    if (url.protocol !== "https:" || !config.publishableKey.startsWith("sb_publishable_"))
      throw new Error("Use la URL HTTPS del proyecto y su clave publishable.");
    proyecto = url.origin;
    if (location.protocol !== "https:" && location.hostname !== "localhost") throw new Error("La sincronización requiere HTTPS.");
    if (!navigator.locks || !crypto.randomUUID || !AbortSignal.timeout) throw new Error("Abra el sitio con una versión reciente de Safari.");
    await new Promise(function (ok, mal) {
      navigator.locks.request("lapopular-sync", { ifAvailable: true }, function (lock) {
        if (!lock) return mal(new Error("La aplicación ya está abierta en otra ventana."));
        ok();
        return new Promise(function () {});
      }).catch(mal);
    });
  }

  function mostrar(mensaje) {
    texto = mensaje;
    var salida = document.getElementById("sync-status");
    if (salida) salida.textContent = texto;
    var boton = document.getElementById("sync-chip");
    if (boton) boton.textContent = texto;
  }

  async function rpc(nombre, argumentos) {
    var r = await cliente.rpc(nombre, argumentos).abortSignal(AbortSignal.timeout(15000));
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }

  async function sincronizar() {
    if (!sesion || ocupado || !estado) return;
    ocupado = true;
    try {
      while (estado.pendientes.length) {
        await LP.datos.guardarAhora();
        if (LP.datos.estado() !== "guardado") throw new Error("No se guardó la cola en el iPad");
        var op = estado.pendientes[0];
        var r = await rpc("lp_commit", { p_id: op.id, p_base: estado.revision, p_data: op.datos });
        if (r.status === "conflict") {
          conflicto = true;
          mostrar("Conflicto con otro iPad. Descargue el respaldo local y contacte al encargado.");
          return;
        }
        if (r.status !== "applied") throw new Error("Respuesta inesperada");
        conflicto = false;
        estado.revision = r.revision;
        estado.pendientes.shift();
        await LP.datos.guardarSync();
        if (LP.datos.estado() !== "guardado") throw new Error("No se guardó la confirmación");
      }
      var remoto = await rpc("lp_snapshot");
      if (estado.pendientes.length) return;
      if (remoto.revision > estado.revision) {
        estado.revision = remoto.revision;
        LP.datos.aplicarSync(remoto.data);
        await LP.datos.guardarSync();
        if (LP.datos.estado() !== "guardado") throw new Error("No se guardaron los cambios recibidos");
        // No cerrar un formulario ni sobrescribir el borrador del punto de venta.
        var ruta = LP.ui.ruta();
        if (ruta && /^(inicio|ventas|entregas)$/.test(ruta.nombre) &&
            !document.querySelector("#capa-modales [role=dialog]") &&
            !document.activeElement?.matches("input, select, textarea, [contenteditable]")) LP.ui.refrescar();
        else LP.ui.toast("Cambios recibidos. Vuelva a abrir la pantalla para verlos.");
      }
      await reservarNumeros();
      mostrar(estado.pendientes.length ? "Cambios pendientes de sincronizar" : "Sincronizado");
    } catch (e) {
      mostrar("Sin sincronizar · " + e.message + " · pendientes: " + estado.pendientes.length);
    } finally {
      ocupado = false;
    }
  }

  /* Mantiene un bloque de números reservado en el servidor para trabajar sin conexión. */
  var BLOQUE = 50, MINIMO = 15;
  async function reservarNumeros() {
    if (!LP.datos.agregarRango) return;
    var cambio = false;
    for (var tipo of ["ticket", "recibo"]) {
      if (LP.datos.quedanEnRango(tipo) >= MINIMO) continue;
      var r = await rpc("lp_reservar", { p_tipo: tipo, p_cantidad: BLOQUE });
      LP.datos.agregarRango(tipo, r);
      cambio = true;
    }
    if (cambio) {
      await LP.datos.guardarSync();
      if (LP.datos.estado() !== "guardado") throw new Error("No se guardaron los números reservados");
    }
  }

  function escuchar() {
    if (canal) return;
    canal = cliente.channel("lapopular-sync").on("postgres_changes", {
      event: "UPDATE", schema: "public", table: "lp_sync_signal"
    }, sincronizar).subscribe(function (status) {
      if (status === "SUBSCRIBED") sincronizar();
    });
  }

  async function abrir() {
    if (!activo) return;
    proyecto = new URL(config.url).origin;
    estado = LP.datos.estadoSync();
    if (LP.datos.motor() !== "indexeddb") {
      mostrar("La sincronización requiere almacenamiento local persistente.");
      return;
    }
    cliente = window.supabase.createClient(config.url, config.publishableKey, {
      auth: { detectSessionInUrl: false, storageKey: "lapopular-sync-auth" }
    });
    var r = await cliente.auth.getSession();
    sesion = r.data.session;
    if (estado && estado.usuario !== (sesion && sesion.user.id)) sesion = null;
    if (estado && estado.proyecto !== proyecto) {
      sesion = null;
      mostrar("Este iPad está vinculado a otro proyecto. Conserve el respaldo local.");
      return;
    }
    if (sesion && estado) escuchar();
    cliente.auth.onAuthStateChange(function (evento, nueva) {
      if (evento === "SIGNED_OUT") sesion = null;
      if (nueva && estado && nueva.user.id === estado.usuario) sesion = nueva;
    });
    mostrar(estado ? "Pendientes: " + estado.pendientes.length : "Vincule este iPad con Supabase");
    window.addEventListener("online", sincronizar);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") sincronizar();
    });
    setInterval(sincronizar, 15000);
    sincronizar();
  }

  async function vincular(email, password, publicarInicial, aceptarReemplazo) {
    if (ocupado) throw new Error("Espere a que termine la sincronización.");
    if (estado && estado.proyecto !== proyecto) throw new Error("Este iPad está vinculado a otro proyecto.");
    if (!cliente) throw new Error("Abra la app con IndexedDB habilitada.");
    if (!sesion || sesion.user.email.toLowerCase() !== email.toLowerCase()) {
      var r = await cliente.auth.signInWithPassword({ email: email, password: password });
      if (r.error) throw new Error(r.error.message);
      sesion = r.data.session;
    }
    if (estado && estado.usuario !== sesion.user.id) {
      sesion = null;
      throw new Error("Use la cuenta de dispositivo vinculada a este iPad.");
    }
    var remoto = await rpc("lp_snapshot");
    if (!estado) {
      if (publicarInicial !== (remoto.data === null)) throw new Error(
        remoto.data ? "Ya existe una base compartida. Desmarque la publicación inicial." : "La base está vacía. Publique primero el respaldo conciliado."
      );
      if (publicarInicial && LP.datos.hayDemo()) throw new Error("Quite los datos DEMO antes de publicar.");
      if (!publicarInicial && !aceptarReemplazo) throw new Error("Descargue el respaldo local y confirme el reemplazo de este iPad.");
      estado = { proyecto: proyecto, usuario: sesion.user.id, revision: remoto.revision, pendientes: [] };
      LP.datos.vincularSync(estado, remoto.data);
      if (publicarInicial) encolar(LP.datos.copiaSync());
      await LP.datos.guardarSync();
      if (LP.datos.estado() !== "guardado") throw new Error("No se guardó la vinculación en este iPad.");
    }
    escuchar();
    await sincronizar();
  }

  function encolar(datos) {
    if (!estado) return;
    estado.pendientes.push({ id: crypto.randomUUID(), datos: datos });
    if (!conflicto) mostrar("Cambios pendientes: " + estado.pendientes.length);
  }

  function pedidosHoja() {
    if (!sesion || !estado) return Promise.reject(new Error("Vincule este iPad y vuelva a conectar."));
    return rpc("lp_sheet_orders");
  }

  function panel() {
    if (!activo) return;
    LP.ui.modal({
      titulo: "Sincronización con Supabase",
      html: '<p role="status" id="sync-status">' + LP.util.esc(texto) + '</p>' +
        '<form id="sync-form"><label>Correo del dispositivo <input type="email" name="email" autocomplete="username" required></label>' +
        '<label>Contraseña del dispositivo <input type="password" name="password" autocomplete="current-password"></label>' +
        (estado ? '' : '<label><input type="checkbox" name="inicial"> Publicar los datos de este iPad como base inicial</label>' +
          '<label><input type="checkbox" name="reemplazar"> Ya guardé el respaldo. Usar los datos de Supabase en este iPad</label>') +
        '<button class="btn btn-primario" type="submit">Vincular o volver a conectar</button></form>',
      botones: [{ texto: "Cerrar" }].concat(conflicto ? [{
        texto: "Guardar copia del conflicto", accion: function () {
          var respaldo = LP.datos.exportarTodo();
          respaldo.sync = estado;
          var ok = LP.util.descargar("lapopular-conflicto-" + LP.util.hoy() + ".json",
            JSON.stringify(respaldo), "application/json");
          mostrar(ok ? "Copia descargada. Concilie con el encargado antes de volver a vincular." : "No se pudo descargar la copia.");
          return false;
        }
      }] : [])
    });
    var form = document.getElementById("sync-form");
    form.onsubmit = async function (ev) {
      ev.preventDefault();
      var boton = form.querySelector("button");
      boton.disabled = true;
      try {
        await vincular(form.elements.email.value.trim(), form.elements.password.value,
          !!(form.inicial && form.inicial.checked), !!(form.reemplazar && form.reemplazar.checked));
        if (estado && !estado.pendientes.length && LP.datos.estado() === "guardado") LP.ui.refrescar();
      } catch (e) { mostrar(e.message); }
      finally { form.elements.password.value = ""; boton.disabled = false; }
    };
  }

  return { activo: activo, iniciar: iniciar, abrir: abrir, encolar: encolar, sincronizar: sincronizar,
    texto: function () { return texto; }, panel: panel, pedidosHoja: pedidosHoja };
})();
