/* =====================================================================
   02-preferencias.js — Preferencias de la PERSONA y almacenamiento de la pestaña (LP.prefs)

   Routero no guarda nada en el dispositivo (ni IndexedDB ni localStorage). Lo que una persona ajusta para sí misma
   (idioma, accesibilidad, impresora, columnas y orden de las listas, barra lateral) vive en Supabase, por usuario,
   y la sigue a cualquier dispositivo:
     routero_mis_preferencias()                      → jsonb con todas las preferencias de quien llama
     routero_guardar_preferencia(p_clave, p_valor)   → guarda una y devuelve el jsonb completo

   Antes de iniciar sesión (pantalla de login) y para lo que solo vale en ESTA pestaña (empresa elegida, nombre de la
   empresa pendiente de crear) se usa sessionStorage, con una clave por hash de usuario:
     "routero:<hash>:<clave>"  —  <hash> = LP.prefs.hash(usuarioId), o "anon" sin sesión.
   sessionStorage muere con la pestaña: nunca es una copia de los datos de la empresa.

   API:
     LP.prefs.hash(texto)                 → hash corto (FNV-1a, hex) para las claves de sessionStorage
     LP.prefs.sesion(usuarioId?)          → { leer(clave), guardar(clave, valor), quitar(clave) } de esa persona (o anon)
     LP.prefs.cargar(sb, usuarioId)       → Promise: lee las preferencias del servidor y las aplica (idioma, a11y)
     LP.prefs.descargar()                 → al cerrar sesión: nada en memoria
     LP.prefs.leer(clave)                 → valor guardado (servidor con sesión; sessionStorage anon sin sesión) o undefined
     LP.prefs.guardar(clave, valor)       → Promise; con sesión va al servidor, sin sesión a sessionStorage anon
     LP.prefs.usuario()                   → usuarioId con preferencias cargadas, o null
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.prefs = (function () {
  "use strict";
  var PREFIJO = "routero:";
  var ANON = "anon";
  var REGLA_CLAVE = /^[A-Za-z0-9_-]{1,60}$/;
  var usuarioId = null,
    sb = null,
    memoria = null,
    oyentes = [];

  function claveValida(clave) {
    return typeof clave === "string" && REGLA_CLAVE.test(clave);
  }

  /** FNV-1a de 32 bits en hexadecimal: identifica a la persona en las claves de sessionStorage sin exponer su id. */
  function hash(texto) {
    var h = 0x811c9dc5,
      t = String(texto || "");
    for (var i = 0; i < t.length; i++) {
      h ^= t.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8);
  }
  function almacen() {
    try {
      return typeof sessionStorage !== "undefined" ? sessionStorage : null;
    } catch (e) {
      return null;
    }
  }
  function claveDe(uid, clave) {
    return PREFIJO + (uid ? hash(uid) : ANON) + ":" + clave;
  }
  /** Acceso a sessionStorage de una persona (o anon). Los valores se guardan como JSON. */
  function sesion(uid) {
    return {
      leer: function (clave) {
        var s = almacen();
        if (!s) return undefined;
        try {
          var t = s.getItem(claveDe(uid, clave));
          return t === null ? undefined : JSON.parse(t);
        } catch (e) {
          return undefined;
        }
      },
      guardar: function (clave, valor) {
        var s = almacen();
        if (!s) return false;
        try {
          if (valor === undefined) s.removeItem(claveDe(uid, clave));
          else s.setItem(claveDe(uid, clave), JSON.stringify(valor));
          return true;
        } catch (e) {
          return false;
        }
      },
      quitar: function (clave) {
        return this.guardar(clave, undefined);
      },
    };
  }

  function avisar(clave, valor) {
    oyentes.forEach(function (fn) {
      try {
        fn(clave, valor);
      } catch (e) {
        if (window.console) console.warn(e);
      }
    });
  }
  function objeto(v) {
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  }
  /** Lo que la persona guardó se aplica donde corresponde. */
  function aplicar(p) {
    if (LP.i18n && typeof p.idioma === "string" && p.idioma !== LP.i18n.idioma())
      LP.i18n.cambiar(p.idioma, { sinGuardar: true });
    if (LP.a11y && LP.a11y.cambiarUsuario) LP.a11y.cambiarUsuario(usuarioId, p.a11y);
  }

  /** Al elegir empresa: las preferencias de esta persona desde el servidor. Sin red, falla (la app no entra sin servidor). */
  async function cargar(cliente, uid) {
    var r = await cliente.rpc("routero_mis_preferencias");
    if (r.error) throw r.error;
    sb = cliente;
    usuarioId = uid;
    memoria = objeto(r.data);
    aplicar(memoria);
    avisar(null, memoria);
    return memoria;
  }
  function descargar() {
    usuarioId = null;
    sb = null;
    memoria = null;
    if (LP.a11y && LP.a11y.cambiarUsuario) LP.a11y.cambiarUsuario(null);
  }
  function leer(clave) {
    if (memoria) return memoria[clave];
    return sesion(null).leer(clave);
  }
  async function guardar(clave, valor) {
    if (!claveValida(clave)) {
      var errClave = new Error("invalid preference key");
      errClave.code = "22023";
      throw errClave;
    }
    if (!memoria) {
      sesion(null).guardar(clave, valor);
      avisar(clave, valor);
      return;
    }
    memoria[clave] = valor;
    avisar(clave, valor);
    var r = await sb.rpc("routero_guardar_preferencia", {
      p_clave: clave,
      p_valor: valor === undefined ? null : valor,
    });
    if (r.error) {
      if (LP.ui && LP.ui.avisoServidor) LP.ui.avisoServidor(r.error);
      throw r.error;
    }
    memoria = objeto(r.data);
  }

  return {
    hash: hash,
    claveValida: claveValida,
    sesion: sesion,
    cargar: cargar,
    descargar: descargar,
    leer: leer,
    guardar: guardar,
    usuario: function () {
      return usuarioId;
    },
    alCambiar: function (fn) {
      oyentes.push(fn);
    },
  };
})();
