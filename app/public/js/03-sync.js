var LP = (window.LP = window.LP || {});

LP.sync = (function () {
  "use strict";
  var config = window.LP_SUPABASE || {};
  var activo = !!(config.url && config.publishableKey && !window.LP_SIN_SW);
  var cliente,
    sesion,
    ocupado = false,
    canal,
    conflicto = false;
  var texto = LP.t("sync.1");
  var estado;
  var proyecto;
  var reintentos = LP.util.crearReintentos({ base: 15000 }); // retroceso ante 429/5xx/57014 (ver LP.util.esSobrecarga)

  async function iniciar() {
    if (!activo) return;
    var url = new URL(config.url);
    if (url.protocol !== "https:" || !config.publishableKey.startsWith("sb_publishable_"))
      throw new Error(LP.t("sync.2"));
    proyecto = url.origin;
    if (location.protocol !== "https:" && location.hostname !== "localhost") throw new Error(LP.t("sync.3"));
    if (!navigator.locks || !crypto.randomUUID || !AbortSignal.timeout) throw new Error(LP.t("sync.4"));
    await new Promise(function (ok, mal) {
      navigator.locks
        .request("lapopular-sync", { ifAvailable: true }, function (lock) {
          if (!lock) return mal(new Error(LP.t("sync.5")));
          ok();
          return new Promise(function () {});
        })
        .catch(mal);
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
    if (r.error) {
      var e = new Error(r.error.message);
      e.code = r.error.code || "";
      e.status = r.status || 0;
      throw e;
    }
    return r.data;
  }

  async function sincronizar() {
    if (!sesion || ocupado || !estado) return;
    if (reintentos.enEspera()) return; // servidor sobrecargado: lo pendiente sigue en cola y sale en el primer ciclo tras la espera
    ocupado = true;
    try {
      while (estado.pendientes.length) {
        await LP.datos.guardarAhora();
        if (LP.datos.estado() !== "guardado") throw new Error(LP.t("sync.6"));
        var op = estado.pendientes[0];
        var r = await rpc("lp_commit", { p_id: op.id, p_base: estado.revision, p_data: op.datos });
        if (r.status === "conflict") {
          conflicto = true;
          mostrar(LP.t("sync.7"));
          return;
        }
        if (r.status !== "applied") throw new Error(LP.t("sync.8"));
        conflicto = false;
        estado.revision = r.revision;
        estado.pendientes.shift();
        await LP.datos.guardarSync();
        if (LP.datos.estado() !== "guardado") throw new Error(LP.t("sync.9"));
      }
      var remoto = await rpc("lp_snapshot");
      if (estado.pendientes.length) return;
      if (remoto.revision > estado.revision) {
        estado.revision = remoto.revision;
        LP.datos.aplicarSync(remoto.data);
        await LP.datos.guardarSync();
        if (LP.datos.estado() !== "guardado") throw new Error(LP.t("sync.a"));
        // No cerrar un formulario ni sobrescribir el borrador del punto de venta.
        var ruta = LP.ui.ruta();
        if (
          ruta &&
          /^(inicio|ventas|entregas)$/.test(ruta.nombre) &&
          !document.querySelector("#capa-modales [role=dialog]") &&
          !document.activeElement?.matches("input, select, textarea, [contenteditable]")
        )
          LP.ui.refrescar();
        else LP.ui.toast(LP.t("sync.b"));
      }
      await reservarNumeros();
      reintentos.exito();
      mostrar(estado.pendientes.length ? LP.t("sync.c") : LP.t("sync.d"));
    } catch (e) {
      reintentos.fallo(e); // sobrecarga: la operación NO se quita de la cola (sólo se quita tras "applied")
      mostrar(LP.t("sync.e") + " " + e.message + " " + LP.t("sync.f") + " " + estado.pendientes.length);
    } finally {
      ocupado = false;
    }
  }

  /* Mantiene un bloque de números reservado en el servidor para trabajar sin conexión. */
  var BLOQUE = 50,
    MINIMO = 15;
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
      if (LP.datos.estado() !== "guardado") throw new Error(LP.t("sync.g"));
    }
  }

  function escuchar() {
    if (canal) return;
    canal = cliente
      .channel("lapopular-sync")
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "lp_sync_signal",
        },
        sincronizar
      )
      .subscribe(function (status) {
        if (status === "SUBSCRIBED") sincronizar();
      });
  }

  async function abrir() {
    if (!activo) return;
    proyecto = new URL(config.url).origin;
    estado = LP.datos.estadoSync();
    if (LP.datos.motor() !== "indexeddb") {
      mostrar(LP.t("sync.h"));
      return;
    }
    cliente = window.supabase.createClient(config.url, config.publishableKey, {
      auth: { detectSessionInUrl: false, storageKey: "lapopular-sync-auth" },
    });
    var r = await cliente.auth.getSession();
    sesion = r.data.session;
    if (estado && estado.usuario !== (sesion && sesion.user.id)) sesion = null;
    if (estado && estado.proyecto !== proyecto) {
      sesion = null;
      mostrar(LP.t("sync.i"));
      return;
    }
    if (sesion && estado) escuchar();
    cliente.auth.onAuthStateChange(function (evento, nueva) {
      if (evento === "SIGNED_OUT") sesion = null;
      if (nueva && estado && nueva.user.id === estado.usuario) sesion = nueva;
    });
    mostrar(estado ? LP.t("sync.j") + " " + estado.pendientes.length : LP.t("sync.k"));
    window.addEventListener("online", sincronizar);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") sincronizar();
    });
    setInterval(sincronizar, 15000);
    sincronizar();
  }

  async function vincular(email, password, publicarInicial, aceptarReemplazo) {
    if (ocupado) throw new Error(LP.t("sync.l"));
    if (estado && estado.proyecto !== proyecto) throw new Error(LP.t("sync.m"));
    if (!cliente) throw new Error(LP.t("sync.n"));
    if (!sesion || sesion.user.email.toLowerCase() !== email.toLowerCase()) {
      var r = await cliente.auth.signInWithPassword({ email: email, password: password });
      if (r.error) throw new Error(r.error.message);
      sesion = r.data.session;
    }
    if (estado && estado.usuario !== sesion.user.id) {
      sesion = null;
      throw new Error(LP.t("sync.o"));
    }
    var remoto = await rpc("lp_snapshot");
    if (!estado) {
      if (publicarInicial !== (remoto.data === null)) throw new Error(remoto.data ? LP.t("sync.p") : LP.t("sync.q"));
      if (publicarInicial && LP.datos.hayDemo()) throw new Error(LP.t("sync.r"));
      if (!publicarInicial && !aceptarReemplazo) throw new Error(LP.t("sync.s"));
      estado = { proyecto: proyecto, usuario: sesion.user.id, revision: remoto.revision, pendientes: [] };
      LP.datos.vincularSync(estado, remoto.data);
      if (publicarInicial) encolar(LP.datos.copiaSync());
      await LP.datos.guardarSync();
      if (LP.datos.estado() !== "guardado") throw new Error(LP.t("sync.t"));
    }
    escuchar();
    await sincronizar();
  }

  function encolar(datos) {
    if (!estado) return;
    estado.pendientes.push({ id: crypto.randomUUID(), datos: datos });
    if (!conflicto) mostrar(LP.t("sync.u") + " " + estado.pendientes.length);
  }

  function pedidosHoja() {
    if (!sesion || !estado) return Promise.reject(new Error(LP.t("sync.v")));
    return rpc("lp_sheet_orders");
  }

  function panel() {
    if (!activo) return;
    LP.ui.modal({
      titulo: LP.t("sync.w"),
      html:
        '<p role="status" id="sync-status">' +
        LP.util.esc(texto) +
        "</p>" +
        '<form id="sync-form"><label>' +
        LP.t("sync.x") +
        ' <input type="email" name="email" autocomplete="username" required></label>' +
        "<label>" +
        LP.t("sync.y") +
        ' <input type="password" name="password" autocomplete="current-password"></label>' +
        (estado
          ? ""
          : '<label><input type="checkbox" name="inicial"> ' +
            LP.t("sync.z") +
            "</label>" +
            '<label><input type="checkbox" name="reemplazar"> ' +
            LP.t("sync.10") +
            "</label>") +
        '<button class="btn btn-primario" type="submit">' +
        LP.t("sync.11") +
        "</button></form>",
      botones: [{ texto: LP.t("sync.12") }].concat(
        conflicto
          ? [
              {
                texto: LP.t("sync.13"),
                accion: function () {
                  var respaldo = LP.datos.exportarTodo();
                  respaldo.sync = estado;
                  var ok = LP.util.descargar(
                    "lapopular-conflicto-" + LP.util.hoy() + ".json",
                    JSON.stringify(respaldo),
                    "application/json"
                  );
                  mostrar(ok ? LP.t("sync.14") : LP.t("sync.15"));
                  return false;
                },
              },
            ]
          : []
      ),
    });
    var form = document.getElementById("sync-form");
    form.onsubmit = async function (ev) {
      ev.preventDefault();
      var boton = form.querySelector("button");
      boton.disabled = true;
      try {
        await vincular(
          form.elements.email.value.trim(),
          form.elements.password.value,
          !!(form.inicial && form.inicial.checked),
          !!(form.reemplazar && form.reemplazar.checked)
        );
        if (estado && !estado.pendientes.length && LP.datos.estado() === "guardado") LP.ui.refrescar();
      } catch (e) {
        mostrar(e.message);
      } finally {
        form.elements.password.value = "";
        boton.disabled = false;
      }
    };
  }

  return {
    activo: activo,
    iniciar: iniciar,
    abrir: abrir,
    encolar: encolar,
    sincronizar: sincronizar,
    texto: function () {
      return texto;
    },
    panel: panel,
    pedidosHoja: pedidosHoja,
  };
})();
