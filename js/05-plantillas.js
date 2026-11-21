/* Plantillas de arranque: preferencias y sugerencias, nunca permisos ni datos de clientes. */
var LP = window.LP = window.LP || {};
LP.plantillas=(function(){
  "use strict";
  function copia(x){return JSON.parse(JSON.stringify(x));}
  function lista(){return copia(LP.PLANTILLAS || []);}
  function buscar(id){return lista().find(function(p){return p.id===id;}) || null;}
  function preferencias(id){var p=buscar(id);return p ? LP.pers.normalizar(p.personalizacion) : null;}
  function aplicar(id,modulos){
    var p=buscar(id);if(!p)throw new Error("Elija un tipo de negocio válido.");
    var s=LP.login && LP.login.activo && LP.login.sesion();
    if(LP.login && LP.login.activo && (!s || !LP.permisos.puede("config:empresa")))throw new Error("No tiene permiso para configurar la empresa.");
    var D=LP.datos,c=D.config(),pers=preferencias(id);
    if(modulos)pers=LP.pers.fusionar(pers,{modulos:modulos});
    c.personalizacion=pers;
    if(!D.productos().length)c.categorias=p.categorias.slice();
    if(s)c.personalizacionMeta={empresaId:s.empresaId,version:(c.personalizacionMeta||{}).version||0,pendiente:true};
    D.guardarConfig(c);LP.pers.refrescar();
    return LP.login && LP.login.subirPersonalizacion ? LP.login.subirPersonalizacion() : Promise.resolve(true);
  }
  return {lista:lista,buscar:buscar,preferencias:preferencias,aplicar:aplicar};
})();
