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
  var PREFIX = "routero:";
  var ANON = "anon";
  var KEY_RULE = /^[A-Za-z0-9_-]{1,60}$/;
  var userId = null,
    sb = null,
    memory = null,
    listeners = [];

  function validKey(key) {
    return typeof key === "string" && KEY_RULE.test(key);
  }

  /** FNV-1a de 32 bits en hexadecimal: identifica a la persona en las claves de sessionStorage sin exponer su id. */
  function hash(text) {
    var h = 0x811c9dc5,
      t = String(text || "");
    for (var i = 0; i < t.length; i++) {
      h ^= t.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8);
  }
  function store() {
    try {
      return typeof sessionStorage !== "undefined" ? sessionStorage : null;
    } catch (e) {
      return null;
    }
  }
  function keyOf(uid, key) {
    return PREFIX + (uid ? hash(uid) : ANON) + ":" + key;
  }
  /** Acceso a sessionStorage de una persona (o anon). Los valores se guardan como JSON. */
  function session(uid) {
    return {
      leer: function (key) {
        var s = store();
        if (!s) return undefined;
        try {
          var t = s.getItem(keyOf(uid, key));
          return t === null ? undefined : JSON.parse(t);
        } catch (e) {
          return undefined;
        }
      },
      guardar: function (key, value) {
        var s = store();
        if (!s) return false;
        try {
          if (value === undefined) s.removeItem(keyOf(uid, key));
          else s.setItem(keyOf(uid, key), JSON.stringify(value));
          return true;
        } catch (e) {
          return false;
        }
      },
      quitar: function (key) {
        return this.guardar(key, undefined);
      },
    };
  }

  function notify(key, value) {
    listeners.forEach(function (fn) {
      try {
        fn(key, value);
      } catch (e) {
        if (window.console) console.warn(e);
      }
    });
  }
  function obj(v) {
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  }
  /** Lo que la persona guardó se aplica donde corresponde. */
  function apply(p) {
    if (LP.i18n && typeof p.idioma === "string" && p.idioma !== LP.i18n.idioma())
      LP.i18n.cambiar(p.idioma, { sinGuardar: true });
    if (LP.a11y && LP.a11y.cambiarUsuario) LP.a11y.cambiarUsuario(userId, p.a11y);
  }

  /** Al elegir empresa: las preferencias de esta persona desde el servidor. Sin red, falla (la app no entra sin servidor). */
  async function load(customer, uid) {
    var r = await customer.rpc("routero_mis_preferencias");
    if (r.error) throw r.error;
    sb = customer;
    userId = uid;
    memory = obj(r.data);
    apply(memory);
    notify(null, memory);
    return memory;
  }
  function download() {
    userId = null;
    sb = null;
    memory = null;
    if (LP.a11y && LP.a11y.cambiarUsuario) LP.a11y.cambiarUsuario(null);
  }
  function read(key) {
    if (memory) return memory[key];
    return session(null).leer(key);
  }
  async function save(key, value) {
    if (!validKey(key)) {
      var errKey = new Error("invalid preference key");
      errKey.code = "22023";
      throw errKey;
    }
    if (!memory) {
      session(null).guardar(key, value);
      notify(key, value);
      return;
    }
    memory[key] = value;
    notify(key, value);
    var r = await sb.rpc("routero_guardar_preferencia", {
      p_clave: key,
      p_valor: value === undefined ? null : value,
    });
    if (r.error) {
      if (LP.ui && LP.ui.avisoServidor) LP.ui.avisoServidor(r.error);
      throw r.error;
    }
    memory = obj(r.data);
  }

  return {
    hash: hash,
    claveValida: validKey,
    sesion: session,
    cargar: load,
    descargar: download,
    leer: read,
    guardar: save,
    usuario: function () {
      return userId;
    },
    alCambiar: function (fn) {
      listeners.push(fn);
    },
  };
})();
