/* =====================================================================
   06-permisos.js — Perfiles y permisos (LP.permisos)
   Cada persona tiene un PERFIL de su empresa (editable en Configuración → Equipo → Perfiles):
   una lista de permisos del catálogo de abajo + el alcance de ventas (propias_dia · propias · todas)
   + la pantalla inicial. El catálogo es el MISMO que usa el servidor
   (supabase/migrations/20261119000100_routero_perfiles.sql; pruebas/prueba_perfiles.js verifica que no se desalineen).
   El perfil se descarga del servidor al entrar y se renueva con cada sincronización; aquí solo
   ordena lo que cada persona ve y toca. La seguridad real está en el servidor (RLS y funciones).
   Sin inicio de sesión (modo de siempre) se puede todo.
   ===================================================================== */
var LP = window.LP = window.LP || {};

LP.permisos = (function () {
  "use strict";

  /** [clave, etiqueta, grupo]. "ver:<pantalla>" = entrar a la pantalla; "config:<sección>" = sección de Configuración. */
  var CATALOGO = [
    ["ver:inicio", "Ver Inicio", "Pantallas"],
    ["ver:pos", "Ver Punto de venta", "Pantallas"],
    ["ver:ventas", "Ver Ventas", "Pantallas"],
    ["ver:clientes", "Ver Clientes", "Pantallas"],
    ["ver:catalogo", "Ver Catálogo", "Pantallas"],
    ["ver:inventario", "Ver Inventario", "Pantallas"],
    ["ver:entregas", "Ver Entregas", "Pantallas"],
    ["ver:pagos", "Ver Cobros", "Pantallas"],
    ["ver:config", "Ver Configuración", "Pantallas"],
    ["ver:pedidos-hoja", "Ver Hoja de pedidos", "Pantallas"],
    ["clientes:editar", "Crear y editar clientes (e importarlos)", "Clientes"],
    ["catalogo:editar", "Editar productos, presentaciones y precios", "Catálogo"],
    ["costos:ver", "Ver y editar costos", "Catálogo"],
    ["venta:crear", "Crear ventas", "Ventas"],
    ["venta:cambiar_precio", "Cambiar el precio o dar descuento al vender", "Ventas"],
    ["venta:anular", "Anular ventas", "Ventas"],
    ["cobro:registrar", "Registrar cobros (según el alcance de ventas)", "Cobros"],
    ["ruta:editar", "Armar y editar rutas de cualquier chofer", "Entregas"],
    ["ruta:ver_propias", "Chofer: ver y cobrar solo lo de sus rutas", "Entregas"],
    ["inventario:registrar", "Registrar entradas, ajustes y devoluciones", "Inventario"],
    ["camiones:editar", "Crear y editar camiones", "Entregas"],
    ["config:empresa", "Configurar empresa y recibo", "Configuración"],
    ["config:impresora", "Configurar impresora", "Configuración"],
    ["config:numeracion", "Configurar numeración", "Configuración"],
    ["config:impuestos", "Configurar impuestos", "Configuración"],
    ["config:inventario", "Configurar inventario", "Configuración"],
    ["config:vendedores", "Configurar vendedores", "Configuración"],
    ["config:zonas", "Configurar zonas y días", "Configuración"],
    ["config:camiones", "Configurar camiones", "Configuración"],
    ["config:precio", "Configurar precio y mínimo", "Configuración"],
    ["config:acerca", "Ver Acerca de", "Configuración"],
    ["config:importar", "Importar datos", "Configuración"],
    ["config:respaldo", "Respaldo de datos", "Configuración"],
    ["config:demo", "Datos de demostración", "Configuración"],
    ["config:borrar", "Borrar todo", "Configuración"],
    ["equipo:gestionar", "Gestionar el equipo (invitar, dar de baja, asignar perfil)", "Equipo"],
    ["perfiles:editar", "Crear y editar perfiles y sus permisos", "Equipo"]
  ];
  var CLAVES = CATALOGO.map(function (c) { return c[0]; });

  var ALCANCES = [
    ["todas", "Todas las ventas"],
    ["propias", "Solo las ventas que hizo la persona"],
    ["propias_dia", "Solo las ventas que hizo la persona hoy"]
  ];

  /** Perfiles de ejemplo (los mismos que crea el servidor para cada empresa). Sirven de respaldo si el servidor aún no mandó el perfil. */
  var PLANTILLAS = {
    dueno: { nombre: "Dueño", color: "#1f6f5c", alcance_ventas: "todas", pantalla_inicial: "inicio",
      permisos: CLAVES.filter(function (c) { return c !== "ruta:ver_propias"; }) },
    despacho: { nombre: "Despacho", color: "#2b5f9e", alcance_ventas: "todas", pantalla_inicial: "inicio",
      permisos: ["ver:inicio", "ver:pos", "ver:ventas", "ver:clientes", "ver:catalogo", "ver:inventario", "ver:entregas", "ver:pagos", "ver:config", "ver:pedidos-hoja", "clientes:editar", "venta:crear", "cobro:registrar", "ruta:editar", "inventario:registrar", "camiones:editar", "config:empresa", "config:impresora", "config:impuestos", "config:inventario", "config:vendedores", "config:zonas", "config:camiones", "config:precio", "config:acerca", "config:importar"] },
    vendedor: { nombre: "Vendedor", color: "#b5651d", alcance_ventas: "propias_dia", pantalla_inicial: "inicio",
      permisos: ["ver:inicio", "ver:pos", "ver:ventas", "ver:clientes", "ver:catalogo", "clientes:editar", "venta:crear", "venta:cambiar_precio", "cobro:registrar"] },
    chofer: { nombre: "Chofer", color: "#6b4c9a", alcance_ventas: "propias_dia", pantalla_inicial: "entregas/chofer",
      permisos: ["ver:entregas", "ver:pagos", "ruta:ver_propias", "cobro:registrar"] }
  };

  /**
   * Módulos que la empresa puede apagar (LP.pers.modulo, Configuración → Personalizar → Módulos).
   * Apagar un módulo OCULTA sus permisos (puede() da false, el menú y la matriz de perfiles no los ofrecen): nunca borra datos
   * ni perfiles guardados en el servidor, y nunca concede un permiso que el perfil no tenga.
   */
  var MODULO_DE = {
    "ver:inventario": "inventario", "inventario:registrar": "inventario", "config:inventario": "inventario",
    "ver:entregas": "entregas", "ruta:editar": "entregas", "ruta:ver_propias": "entregas",
    "camiones:editar": "camiones", "config:camiones": "camiones", "config:bases": "camiones", "config:zonas": "zonas",
    "ver:pagos": "cobros", "cobro:registrar": "cobros", "config:impuestos": "impuestos", "config:importar": "importar",
    "ver:pedidos-hoja": "sheets", "config:impresora": "impresion"
  };
  function moduloActivo(accion) {
    var m = MODULO_DE[accion];
    return !m || !LP.pers || LP.pers.modulo(m);
  }
  /** Permisos del catálogo que la empresa tiene a la vista (los de módulos apagados no se ofrecen). */
  function catalogoVisible() { return CATALOGO.filter(function (c) { return moduloActivo(c[0]); }); }

  var CLAVE_PERFIL = "routero:perfil:";
  var sesion = null;     // { rol, empresaId, usuarioId, nombre, perfil:{...}, empresaCfg:{ zona_horaria, asignacion_chofer, cargos_max_pct } }

  function perfilDe(s) {
    if (!s) return null;
    if (s.perfil && Array.isArray(s.perfil.permisos)) return s.perfil;
    return PLANTILLAS[s.rol] || { nombre: "Sin perfil", permisos: [], alcance_ventas: "propias_dia", pantalla_inicial: "inicio" };
  }

  function poner(s) {
    sesion = s || null;
    if (sesion && !sesion.perfil) {      // sin perfil del servidor: el último que se guardó en este dispositivo, o la plantilla del rol
      var g = guardado(sesion);
      if (g) sesion.perfil = g;
    }
    if (sesion && sesion.perfil) guardar(sesion);
    refrescarClase();
  }
  function refrescarClase() { if (typeof document !== "undefined" && document.body) document.body.classList.toggle("sin-costos", !puede("costos:ver")); }
  function clave(s) { return CLAVE_PERFIL + s.empresaId + ":" + s.usuarioId; }
  function guardado(s) {
    try { if (typeof localStorage === "undefined" || !s.empresaId) return null; var t = localStorage.getItem(clave(s)); return t ? JSON.parse(t) : null; } catch (e) { return null; }
  }
  function guardar(s) {
    try { if (typeof localStorage !== "undefined" && s.empresaId && s.perfil) localStorage.setItem(clave(s), JSON.stringify(s.perfil)); } catch (e) { /* nada */ }
  }
  function actual() { return sesion; }
  function perfil() { return perfilDe(sesion); }

  /**
   * Un perfil o configuración nueva llegó del servidor (cambios_desde). Devuelve true si cambió algo
   * que obliga a volver a pedir datos (permisos o alcance), para que el cursor de sincronización se reinicie.
   */
  function actualizar(nuevoPerfil, empresaCfg) {
    if (!sesion) return false;
    var cambio = false;
    if (nuevoPerfil && Array.isArray(nuevoPerfil.permisos)) {
      var a = perfilDe(sesion), antes = JSON.stringify([a.permisos.slice().sort(), a.alcance_ventas]);
      sesion.perfil = nuevoPerfil; guardar(sesion);
      cambio = antes !== JSON.stringify([nuevoPerfil.permisos.slice().sort(), nuevoPerfil.alcance_ventas]);
      refrescarClase();
    }
    if (empresaCfg) sesion.empresaCfg = empresaCfg;
    return cambio;
  }

  function alcance() { var p = perfilDe(sesion); return p ? p.alcance_ventas || "propias_dia" : "todas"; }

  function puede(accion) {
    if (accion === "ver:plan" || accion === "config:plan") return !!sesion && puede("config:empresa");
    if (accion === "ver:operador") return !!sesion; // Server RPC verifies the private operator table.
    if (LP.suscripciones && LP.suscripciones.soloLectura() && /^(ver:pos|venta:|cobro:|clientes:editar|catalogo:editar|inventario:registrar|ruta:editar|camiones:editar)/.test(accion)) return false;
    if (accion === "config:accesibilidad") return true;      // la accesibilidad es de cada persona: nunca depende del perfil
    if (accion === "ver:cuenta" || accion === "config:cuenta") return !!sesion;
    if (accion === "config:personalizar" || accion === "config:traer-piloto") accion = "config:empresa";      // Personalizar lo edita quien configura la empresa
    if (!moduloActivo(accion)) return false;
    if (accion === "config:bases") return puede("config:empresa") || puede("camiones:editar");      // las bases las edita quien configura la empresa o edita camiones
    if (accion === "ver:panel") return !!sesion && puede("ver:ventas") && alcance() === "todas" && (!LP.pers || LP.pers.modulo("reportes"));
    if (!sesion) return true;
    var p = perfilDe(sesion);
    if (accion === "ventas:todas") return alcance() === "todas";
    if (accion === "config:equipo") return p.permisos.indexOf("equipo:gestionar") >= 0 || p.permisos.indexOf("perfiles:editar") >= 0;
    return p.permisos.indexOf(accion) >= 0;
  }
  /** r = { nombre, args } de la ruta */
  function puedeRuta(r) {
    if (r.nombre === "plan" || r.nombre === "operador") return puede("ver:" + r.nombre);
    if (r.nombre === "config" && r.args && r.args[0] === "cuenta") return !!sesion;
    if (!sesion) {      // sin inicio de sesión se puede todo, salvo lo que la empresa apagó
      if (!puede("ver:" + r.nombre)) return false;
      return !(r.nombre === "config" && r.args && r.args[0]) || puede("config:" + (/^importar-/.test(r.args[0]) ? "importar" : r.args[0]));
    }
    if (r.nombre === "config" && r.args && r.args[0] === "importar-productos" && !puede("catalogo:editar")) return false;   // importar productos es editar el catálogo
    if (r.nombre === "config" && r.args && r.args[0] === "importar-clientes" && !puede("clientes:editar")) return false;
    if (r.nombre === "config" && r.args && r.args[0]) {
      var a = /^importar-/.test(r.args[0]) ? "importar" : r.args[0];
      return puede("ver:config") && puede("config:" + a);
    }
    if (r.nombre === "catalogo" && r.args && r.args[0] && !puede("catalogo:editar")) return false;
    if (r.nombre === "clientes" && r.args && r.args[0] && !puede("clientes:editar") && (r.args[0] === "nuevo" || r.args[1] === "editar")) return false;
    return puede("ver:" + r.nombre);
  }
  /** Primera pantalla del perfil (si no puede entrar a ella, la primera a la que sí puede). */
  function inicio() {
    if (!sesion) return "inicio";
    var p = perfilDe(sesion), ini = p.pantalla_inicial || "inicio", base = String(ini).split("/")[0];
    if (puede("ver:" + base)) return ini;
    var orden = ["inicio", "pos", "entregas", "pagos", "ventas", "clientes", "catalogo", "inventario", "config"];
    for (var i = 0; i < orden.length; i++) if (puede("ver:" + orden[i])) return orden[i] === "entregas" && p.permisos.indexOf("ruta:ver_propias") >= 0 ? "entregas/chofer" : orden[i];
    return "inicio";
  }

  function diaEn(iso, zona) {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso)); }
    catch (e) { return String(iso).slice(0, 10); }
  }
  function zonaEmpresa() { return (sesion && sesion.empresaCfg && sesion.empresaCfg.zona_horaria) || "America/New_York"; }
  /**
   * ¿Esta persona puede ver esta venta según el alcance de su perfil? Siempre por la PERSONA que la creó
   * (creadaPor = usuario), nunca por el nombre del vendedor ni por el dispositivo. "Hoy" es el día de la empresa.
   */
  function veVenta(v, ahora) {
    if (!sesion || alcance() === "todas") return true;
    if (!v.creadaPor || v.creadaPor !== sesion.usuarioId) return false;
    if (alcance() === "propias") return true;
    var zona = zonaEmpresa();
    return diaEn(v.fecha, zona) === diaEn(ahora || new Date().toISOString(), zona);
  }
  /** Ventas que esta persona puede ver. */
  function ventas() {
    var todas = LP.datos.ventas();
    if (!sesion || alcance() === "todas") return todas;
    var ahora = new Date().toISOString();
    return todas.filter(function (v) { return veVenta(v, ahora); });
  }
  /**
   * ¿Puede registrar un cobro a esta venta? Necesita cobro:registrar y que la venta sea de su alcance
   * (o, siendo chofer, que esté en una de sus rutas: ruta:ver_propias y la venta viene del servidor con entrega).
   */
  function puedeCobrar(v) {
    if (!sesion) return true;
    if (!puede("cobro:registrar")) return false;
    if (veVenta(v)) return true;
    return puede("ruta:ver_propias") && v.origen === "servidor" && !!v.entrega;
  }
  function puedeAnular() { return puede("venta:anular"); }

  return { CATALOGO: CATALOGO, MODULO_DE: MODULO_DE, catalogoVisible: catalogoVisible, moduloActivo: moduloActivo, ALCANCES: ALCANCES, PLANTILLAS: PLANTILLAS, poner: poner, actual: actual, perfil: perfil, actualizar: actualizar,
    puede: puede, puedeRuta: puedeRuta, inicio: inicio, ventas: ventas, veVenta: veVenta, puedeCobrar: puedeCobrar, puedeAnular: puedeAnular,
    alcance: alcance, zonaEmpresa: zonaEmpresa, diaEn: diaEn };
})();
