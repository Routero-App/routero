/* Plantillas de arranque: preferencias y sugerencias, nunca permisos ni datos de clientes. */
var LP = (window.LP = window.LP || {});
LP.plantillas = (function () {
  "use strict";
  function copy(x) {
    return JSON.parse(JSON.stringify(x));
  }
  /* Los datos (datos/plantillas/*.json) están en español y los valida el servidor; los textos que ve la persona salen del diccionario del idioma actual. */
  function translate(p) {
    var id = p.id,
      u = LP.t("plt.u." + id).split("|"),
      v = p.personalizacion && p.personalizacion.vocabulario && p.personalizacion.vocabulario.unidad;
    p.nombre = LP.t("plt.n." + id);
    p.categorias = LP.t("plt.c." + id).split("|");
    p.perfilesSugeridos = LP.t("plt.p." + id).split("|");
    if (v) {
      v.s = u[0];
      v.p = u[1];
      if (LP.i18n.idioma() !== "es") v.g = "m";
    }
    return p;
  }
  function list() {
    return copy(LP.PLANTILLAS || []).map(translate);
  }
  function search(id) {
    return (
      list().find(function (p) {
        return p.id === id;
      }) || null
    );
  }
  function preferences(id) {
    var p = search(id);
    return p ? LP.pers.normalizar(p.personalizacion) : null;
  }
  function apply(id, modules) {
    var p = search(id);
    if (!p) throw new Error(LP.t("plt.1"));
    var s = LP.login && LP.login.activo && LP.login.sesion();
    if (LP.login && LP.login.activo && (!s || !LP.permisos.puede("config:empresa"))) throw new Error(LP.t("plt.2"));
    var D = LP.datos,
      c = D.config(),
      pers = preferences(id);
    if (modules) pers = LP.pers.fusionar(pers, { modulos: modules });
    pers.campos = LP.pers.normalizarCampos((c.personalizacion || {}).campos); // una plantilla no borra los campos personalizados
    c.personalizacion = pers;
    if (!D.productos().length) c.categorias = p.categorias.slice();
    if (s)
      c.personalizacionMeta = {
        empresaId: s.empresaId,
        version: (c.personalizacionMeta || {}).version || 0,
        pendiente: true,
      };
    D.guardarConfig(c);
    LP.pers.refrescar();
    return LP.login && LP.login.subirPersonalizacion ? LP.login.subirPersonalizacion() : Promise.resolve(true);
  }
  return { lista: list, buscar: search, preferencias: preferences, aplicar: apply };
})();
