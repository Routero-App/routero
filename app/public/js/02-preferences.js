/* =====================================================================
   02-preferences.js — The PERSON's preferences and tab storage (LP.prefs)

   Routero stores nothing on the device (no IndexedDB, no localStorage). What a person sets for themselves
   (language, accessibility, printer, list columns and order, sidebar) lives in Supabase, per user,
   and follows them to any device:
     routero_mis_preferencias()                      → jsonb with all of the caller's preferences
     routero_guardar_preferencia(p_clave, p_valor)   → saves one and returns the full jsonb

   Before signing in (login screen) and for what only applies to THIS tab (chosen company, name of the
   company waiting to be created) sessionStorage is used, with one key per user hash:
     "routero:<hash>:<key>"  —  <hash> = LP.prefs.hash(usuarioId), or "anon" without a session.
   sessionStorage dies with the tab: it's never a copy of the company's data.

   API:
     LP.prefs.hash(texto)                 → short hash (FNV-1a, hex) for the sessionStorage keys
     LP.prefs.sesion(usuarioId?)          → { leer(clave), guardar(clave, valor), quitar(clave) } for that person (or anon)
     LP.prefs.cargar(sb, usuarioId)       → Promise: reads the preferences from the server and applies them (language, a11y)
     LP.prefs.descargar()                 → on sign-out: nothing in memory
     LP.prefs.leer(clave)                 → stored value (server with a session; anon sessionStorage without one) or undefined
     LP.prefs.guardar(clave, valor)       → Promise; with a session it goes to the server, without one to anon sessionStorage
     LP.prefs.usuario()                   → usuarioId with preferences loaded, or null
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

  /** 32-bit FNV-1a in hexadecimal: identifies the person in sessionStorage keys without exposing their id. */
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
  /** Access to a person's (or anon's) sessionStorage. Values are stored as JSON. */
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
  /** What the person saved is applied where it belongs. */
  function apply(p) {
    if (LP.i18n && typeof p.idioma === "string" && p.idioma !== LP.i18n.idioma())
      LP.i18n.cambiar(p.idioma, { sinGuardar: true });
    if (LP.a11y && LP.a11y.changeUser) LP.a11y.changeUser(userId, p.a11y);
  }

  /** When a company is chosen: this person's preferences from the server. Without network it fails (the app doesn't enter without a server). */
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
    if (LP.a11y && LP.a11y.changeUser) LP.a11y.changeUser(null);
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
