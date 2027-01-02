/* =====================================================================
   06-permissions.js — Profiles and permissions (LP.permisos)
   Each person has a PROFILE in their company (editable in Settings → Team → Profiles):
   a list of permissions from the catalog below + the sales scope (propias_dia · propias · todas)
   + the start screen. The catalog is the SAME one the server uses
   (supabase/migrations/20261125000500_routero_esquema.sql; tests/test_profiles.js checks they don't drift apart).
   The profile is downloaded from the server on entering and renewed with every sync; here it only
   arranges what each person sees and touches. The real security is on the server (RLS and functions).
   Without sign-in (the usual mode) everything is allowed.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.permisos = (function () {
  "use strict";

  /** [key, label, group]. "ver:<screen>" = enter the screen; "config:<section>" = Settings section. */
  var CATALOG = LP.i18n.vivo(function () {
    return [
      ["ver:inicio", LP.t("perm.1"), LP.t("perm.2")],
      ["ver:pos", LP.t("perm.3"), LP.t("perm.2")],
      ["ver:ventas", LP.t("perm.4"), LP.t("perm.2")],
      ["ver:clientes", LP.t("perm.5"), LP.t("perm.2")],
      ["ver:catalogo", LP.t("perm.6"), LP.t("perm.2")],
      ["ver:inventario", LP.t("perm.7"), LP.t("perm.2")],
      ["ver:entregas", LP.t("perm.8"), LP.t("perm.2")],
      ["ver:pagos", LP.t("perm.9"), LP.t("perm.2")],
      ["ver:config", LP.t("perm.a"), LP.t("perm.2")],
      ["clientes:editar", LP.t("perm.c"), LP.t("pers.2")],
      ["catalogo:editar", LP.t("perm.d"), LP.t("perm.e")],
      ["costos:ver", LP.t("perm.f"), LP.t("perm.e")],
      ["venta:crear", LP.t("perm.g"), LP.t("perm.h")],
      ["venta:cambiar_precio", LP.t("perm.i"), LP.t("perm.h")],
      ["venta:anular", LP.t("perm.j"), LP.t("perm.h")],
      ["cobro:registrar", LP.t("perm.k"), LP.t("perm.l")],
      ["ruta:editar", LP.t("perm.m"), LP.t("perm.n")],
      ["ruta:ver_propias", LP.t("perm.o"), LP.t("perm.n")],
      ["inventario:registrar", LP.t("perm.p"), LP.t("sy.12")],
      ["camiones:editar", LP.t("perm.q"), LP.t("perm.n")],
      ["config:empresa", LP.t("perm.r"), LP.t("perm.s")],
      ["config:impresora", LP.t("perm.t"), LP.t("perm.s")],
      ["config:numeracion", LP.t("perm.u"), LP.t("perm.s")],
      ["config:impuestos", LP.t("perm.v"), LP.t("perm.s")],
      ["config:inventario", LP.t("perm.w"), LP.t("perm.s")],
      ["config:vendedores", LP.t("perm.x"), LP.t("perm.s")],
      ["config:zonas", LP.t("perm.y"), LP.t("perm.s")],
      ["config:camiones", LP.t("perm.z"), LP.t("perm.s")],
      ["config:precio", LP.t("perm.10"), LP.t("perm.s")],
      ["config:acerca", LP.t("perm.11"), LP.t("perm.s")],
      ["config:importar", LP.t("perm.12"), LP.t("perm.s")],
      ["config:respaldo", LP.t("perm.13"), LP.t("perm.s")],
      ["config:demo", LP.t("perm.14"), LP.t("perm.s")],
      ["equipo:gestionar", LP.t("perm.16"), LP.t("perm.17")],
      ["perfiles:editar", LP.t("perm.18"), LP.t("perm.17")],
    ];
  });
  var KEYS = CATALOG.map(function (c) {
    return c[0];
  });

  var SCOPES = LP.i18n.vivo(function () {
    return [
      ["todas", LP.t("perm.19")],
      ["propias", LP.t("perm.1a")],
      ["propias_dia", LP.t("perm.1b")],
    ];
  });

  /** Sample profiles (the same the server creates for each company). They serve as backup if the server hasn't sent the profile yet. */
  var TEMPLATES = LP.i18n.vivo(function () {
    return {
      dueno: {
        nombre: LP.t("perm.1c"),
        color: "#1f6f5c",
        alcance_ventas: "todas",
        pantalla_inicial: "inicio",
        permisos: KEYS.filter(function (c) {
          return c !== "ruta:ver_propias";
        }),
      },
      despacho: {
        nombre: LP.t("perm.1d"),
        color: "#2b5f9e",
        alcance_ventas: "todas",
        pantalla_inicial: "inicio",
        permisos: [
          "ver:inicio",
          "ver:pos",
          "ver:ventas",
          "ver:clientes",
          "ver:catalogo",
          "ver:inventario",
          "ver:entregas",
          "ver:pagos",
          "ver:config",
          "clientes:editar",
          "venta:crear",
          "cobro:registrar",
          "ruta:editar",
          "inventario:registrar",
          "camiones:editar",
          "config:empresa",
          "config:impresora",
          "config:impuestos",
          "config:inventario",
          "config:vendedores",
          "config:zonas",
          "config:camiones",
          "config:precio",
          "config:acerca",
          "config:importar",
        ],
      },
      vendedor: {
        nombre: LP.t("pers.a"),
        color: "#b5651d",
        alcance_ventas: "propias_dia",
        pantalla_inicial: "inicio",
        permisos: [
          "ver:inicio",
          "ver:pos",
          "ver:ventas",
          "ver:clientes",
          "ver:catalogo",
          "clientes:editar",
          "venta:crear",
          "venta:cambiar_precio",
          "cobro:registrar",
        ],
      },
      chofer: {
        nombre: LP.t("pers.8"),
        color: "#6b4c9a",
        alcance_ventas: "propias_dia",
        pantalla_inicial: "entregas/chofer",
        permisos: ["ver:entregas", "ver:pagos", "ruta:ver_propias", "cobro:registrar"],
      },
    };
  });

  /**
   * Modules the company can turn off (LP.pers.modulo, Settings → Customize → Modules).
   * Turning a module off HIDES its permissions (puede() gives false, the menu and the profile matrix don't offer them): it never deletes data
   * or profiles saved on the server, and never grants a permission the profile doesn't have.
   */
  var MODULE_OF = {
    "ver:inventario": "inventario",
    "inventario:registrar": "inventario",
    "config:inventario": "inventario",
    "ver:entregas": "entregas",
    "ruta:editar": "entregas",
    "ruta:ver_propias": "entregas",
    "camiones:editar": "camiones",
    "config:camiones": "camiones",
    "config:bases": "camiones",
    "config:zonas": "zonas",
    "ver:pagos": "cobros",
    "cobro:registrar": "cobros",
    "config:impuestos": "impuestos",
    "config:importar": "importar",
    "config:impresora": "impresion",
  };
  function moduleActive(action) {
    var m = MODULE_OF[action];
    return !m || !LP.pers || LP.pers.modulo(m);
  }
  /** Catalog permissions the company has in view (those of modules turned off aren't offered). */
  function visibleCatalog() {
    return CATALOG.filter(function (c) {
      return moduleActive(c[0]);
    });
  }

  var session = null; // { rol, empresaId, usuarioId, nombre, perfil:{...}, empresaCfg:{ zona_horaria, asignacion_chofer, cargos_max_pct } }

  function profileOf(s) {
    if (!s) return null;
    if (s.perfil && Array.isArray(s.perfil.permisos)) return s.perfil;
    return (
      TEMPLATES[s.rol] || {
        nombre: LP.t("perm.1e"),
        permisos: [],
        alcance_ventas: "propias_dia",
        pantalla_inicial: "inicio",
      }
    );
  }

  function put(s) {
    session = s || null; // the profile comes from the server with the membership; without it, the role's template
    refreshClass();
  }
  function refreshClass() {
    if (typeof document !== "undefined" && document.body)
      document.body.classList.toggle("sin-costos", !can("costos:ver"));
  }
  function current() {
    return session;
  }
  function profile() {
    return profileOf(session);
  }

  /**
   * A new profile or configuration arrived from the server (cambios_desde). Returns true if something changed
   * that requires asking for data again (permissions or scope), so the sync cursor restarts.
   */
  function update(newProfile, companyCfg) {
    if (!session) return false;
    var change = false;
    if (newProfile && Array.isArray(newProfile.permisos)) {
      var a = profileOf(session),
        before = JSON.stringify([a.permisos.slice().sort(), a.alcance_ventas]);
      session.perfil = newProfile; // nothing is kept on the device: the profile lives in memory until the next sign-in
      change = before !== JSON.stringify([newProfile.permisos.slice().sort(), newProfile.alcance_ventas]);
      refreshClass();
    }
    if (companyCfg) session.empresaCfg = companyCfg;
    return change;
  }

  function scope() {
    var p = profileOf(session);
    return p ? p.alcance_ventas || "propias_dia" : "todas";
  }

  function can(action) {
    if (action === "ver:plan" || action === "config:plan") return !!session && can("config:empresa");
    if (action === "ver:operador") return !!session; // Server RPC verifies the private operator table.
    if (
      LP.suscripciones &&
      LP.suscripciones.soloLectura() &&
      /^(ver:pos|venta:|cobro:|clientes:editar|catalogo:editar|inventario:registrar|ruta:editar|camiones:editar)/.test(
        action
      )
    )
      return false;
    if (action === "config:accesibilidad") return true; // accessibility belongs to each person: it never depends on the profile
    if (action === "ver:cuenta" || action === "config:cuenta") return !!session;
    if (action === "config:personalizar" || action === "config:campos") action = "config:empresa"; // Customize and custom fields are edited by whoever configures the company
    if (!moduleActive(action)) return false;
    if (action === "config:bases") return can("config:empresa") || can("camiones:editar"); // bases are edited by whoever configures the company or edits trucks
    if (action === "ver:reportes") return can("ver:ventas") && (!LP.pers || LP.pers.modulo("reportes")); // local reports (js/30-reports.js): each view applies scope, costs and balances
    if (!session) return true;
    var p = profileOf(session);
    if (action === "ventas:todas") return scope() === "todas";
    if (action === "config:equipo")
      return p.permisos.indexOf("equipo:gestionar") >= 0 || p.permisos.indexOf("perfiles:editar") >= 0;
    return p.permisos.indexOf(action) >= 0;
  }
  /** r = { nombre, args } of the route */
  function canRoute(r) {
    if (r.nombre === "plan" || r.nombre === "operador") return can("ver:" + r.nombre);
    if (r.nombre === "config" && r.args && r.args[0] === "cuenta") return !!session;
    // the language belongs to the device and the website is public: whoever enters Settings opens both, as its menu shows
    if (r.nombre === "config" && r.args && /^(idioma|web)$/.test(r.args[0])) return can("ver:config");
    if (!session) {
      // without sign-in everything is allowed, except what the company turned off
      if (!can("ver:" + r.nombre)) return false;
      return (
        !(r.nombre === "config" && r.args && r.args[0]) ||
        can("config:" + (/^importar-/.test(r.args[0]) ? "importar" : r.args[0]))
      );
    }
    if (r.nombre === "config" && r.args && r.args[0] === "importar-productos" && !can("catalogo:editar")) return false; // importing products is editing the catalog
    if (r.nombre === "config" && r.args && r.args[0] === "importar-clientes" && !can("clientes:editar")) return false;
    if (r.nombre === "config" && r.args && r.args[0]) {
      var a = /^importar-/.test(r.args[0]) ? "importar" : r.args[0];
      return can("ver:config") && can("config:" + a);
    }
    if (r.nombre === "catalogo" && r.args && r.args[0] && !can("catalogo:editar")) return false;
    if (
      r.nombre === "clientes" &&
      r.args &&
      r.args[0] &&
      !can("clientes:editar") &&
      (r.args[0] === "nuevo" || r.args[1] === "editar")
    )
      return false;
    return can("ver:" + r.nombre);
  }
  /** The profile's first screen (if they can't enter it, the first one they can). */
  function home() {
    if (!session) return "inicio";
    var p = profileOf(session),
      start = p.pantalla_inicial || "inicio",
      base = String(start).split("/")[0];
    if (can("ver:" + base)) return start;
    var order = ["inicio", "pos", "entregas", "pagos", "ventas", "clientes", "catalogo", "inventario", "config"];
    for (var i = 0; i < order.length; i++)
      if (can("ver:" + order[i]))
        return order[i] === "entregas" && p.permisos.indexOf("ruta:ver_propias") >= 0 ? "entregas/chofer" : order[i];
    return "inicio";
  }

  function dayIn(iso, zone) {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(iso));
    } catch (e) {
      return String(iso).slice(0, 10);
    }
  }
  function companyZone() {
    return (session && session.empresaCfg && session.empresaCfg.zona_horaria) || "America/New_York";
  }
  /**
   * Can this person see this sale according to their profile's scope? Always by the PERSON who created it
   * (creadaPor = user), never by the seller's name or by the device. "Today" is the company's day.
   */
  function seesSale(v, now) {
    if (!session || scope() === "todas") return true;
    if (!v.creadaPor || v.creadaPor !== session.usuarioId) return false;
    if (scope() === "propias") return true;
    var zone = companyZone();
    return dayIn(v.fecha, zone) === dayIn(now || new Date().toISOString(), zone);
  }
  /** Sales this person can see. */
  function sales() {
    var all = LP.datos.ventas();
    if (!session || scope() === "todas") return all;
    var now = new Date().toISOString();
    return all.filter(function (v) {
      return seesSale(v, now);
    });
  }
  /**
   * Can they record a collection on this sale? Needs cobro:registrar and the sale being in their scope
   * (or, as a driver, being on one of their routes: ruta:ver_propias and the sale comes from the server with a delivery).
   */
  function canCollect(v) {
    if (!session) return true;
    if (!can("cobro:registrar")) return false;
    if (seesSale(v)) return true;
    return can("ruta:ver_propias") && v.origen === "servidor" && !!v.entrega;
  }
  function canVoid() {
    return can("venta:anular");
  }

  return {
    CATALOGO: CATALOG,
    MODULE_OF: MODULE_OF,
    visibleCatalog: visibleCatalog,
    moduleActive: moduleActive,
    SCOPES: SCOPES,
    PLANTILLAS: TEMPLATES,
    poner: put,
    actual: current,
    perfil: profile,
    actualizar: update,
    puede: can,
    puedeRuta: canRoute,
    inicio: home,
    ventas: sales,
    veVenta: seesSale,
    puedeCobrar: canCollect,
    canVoid: canVoid,
    alcance: scope,
    companyZone: companyZone,
    dayIn: dayIn,
  };
})();
