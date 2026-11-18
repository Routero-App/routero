/* =====================================================================
   06-permisos.js — Permisos por rol (LP.permisos)
   UNA tabla fácil de editar: acción → roles que pueden. Sin inicio de
   sesión (modo de siempre) se puede todo. La seguridad real está en el
   servidor (RLS); esto solo ordena lo que cada persona ve y toca.
   Roles: dueno · despacho · vendedor · chofer
   ===================================================================== */
var LP = window.LP = window.LP || {};

LP.permisos = (function () {
  "use strict";
  var D = "dueno", DE = "despacho", V = "vendedor", C = "chofer";

  /** Edite aquí. "ver:<pantalla>" = entrar a la pantalla; "config:<sección>" = sección de Configuración. */
  var TABLA = {
    "ver:inicio": [D, DE, V],
    "ver:pos": [D, DE, V],
    "ver:ventas": [D, DE, V],
    "ver:clientes": [D, DE, V],
    "ver:catalogo": [D, DE, V],
    "ver:inventario": [D, DE],
    "ver:entregas": [D, DE, C],
    "ver:pagos": [D, DE, C],
    "ver:config": [D, DE],
    "ver:pedidos-hoja": [D, DE],
    "ventas:todas": [D, DE],            // vendedor: solo las suyas
    "catalogo:editar": [D],             // despacho y vendedor: solo mirar (productos, presentaciones y precios son del dueño)
    "costos:ver": [D],                  // costos de los productos
    "config:empresa": [D, DE], "config:impresora": [D, DE], "config:numeracion": [D, DE], "config:impuestos": [D, DE],
    "config:inventario": [D, DE], "config:vendedores": [D, DE], "config:zonas": [D, DE], "config:camiones": [D, DE],
    "config:precio": [D, DE], "config:acerca": [D, DE], "config:importar": [D, DE],
    "config:equipo": [D], "config:respaldo": [D], "config:demo": [D], "config:borrar": [D]
  };

  var sesion = null;     // { rol, empresaId, usuarioId, nombre }

  function poner(s) { sesion = s || null; if (typeof document !== "undefined") document.body.classList.toggle("sin-costos", !puede("costos:ver")); }
  function actual() { return sesion; }
  function puede(accion) {
    if (!sesion) return true;
    var t = TABLA[accion];
    return !!t && t.indexOf(sesion.rol) >= 0;
  }
  /** r = { nombre, args } de la ruta */
  function puedeRuta(r) {
    if (!sesion) return true;
    if (r.nombre === "config" && r.args && r.args[0] === "importar-productos" && !puede("catalogo:editar")) return false;   // importar productos es editar el catálogo
    if (r.nombre === "config" && r.args && r.args[0]) {
      var a = /^importar-/.test(r.args[0]) ? "importar" : r.args[0];
      return puede("ver:config") && puede("config:" + a);
    }
    if (r.nombre === "catalogo" && r.args && r.args[0] && !puede("catalogo:editar")) return puede("ver:catalogo") && false;
    return puede("ver:" + r.nombre);
  }
  /** Primera pantalla de cada rol */
  function inicio() { return sesion && !puede("ver:inicio") ? (puede("ver:entregas") ? "entregas/chofer" : "pagos") : "inicio"; }
  /** Ventas que esta persona puede ver (el vendedor, solo las suyas). */
  function ventas() {
    var todas = LP.datos.ventas();
    if (!sesion || puede("ventas:todas")) return todas;
    return todas.filter(function (v) { return v.vendedor === sesion.nombre; });
  }

  return { TABLA: TABLA, poner: poner, actual: actual, puede: puede, puedeRuta: puedeRuta, inicio: inicio, ventas: ventas };
})();
