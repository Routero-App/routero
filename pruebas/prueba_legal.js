"use strict";
var fs=require("fs"),path=require("path"),vm=require("vm"),assert=require("node:assert/strict"),crypto=require("crypto"),cp=require("child_process");
var raiz=path.join(__dirname,"..");
async function main(){
 var estado="guardado",meta={},llamadas=[],fallar=true;
 var ctx={console:console,crypto:crypto.webcrypto,Date:Date,Promise:Promise,setTimeout:setTimeout,
  document:{addEventListener:function(){}},LP:{util:{esc:function(s){return String(s);}},
   datos:{meta:function(k){return meta[k];},guardarMeta:function(k,v){meta[k]=v;},guardarAhora:async function(){},estado:function(){return estado;}},
   ui:{toast:function(){}},
   login:{sesion:function(){return {empresaId:"e1",usuarioId:"u1"};},cliente:function(){return {rpc:async function(n,a){llamadas.push({n:n,a:a});return fallar?{error:{message:"sin red"}}:{data:{id:a.p_evento}};}}}
  }}};
 ctx.window=ctx;vm.createContext(ctx);
 ["09-legal-documentos.js","09-legal.js"].forEach(function(f){vm.runInContext(fs.readFileSync(path.join(raiz,"js",f),"utf8"),ctx);});
 var docs=ctx.LP.LEGALES.documentos;
 Object.keys(docs).forEach(function(k){assert.equal(docs[k].sha256,crypto.createHash("sha256").update(docs[k].texto).digest("hex"));});
 var F=ctx.LP.legal,html=F.casillasHtml("registro");
 assert.equal((html.match(/type="checkbox"/g)||[]).length,2);
 assert(!/checked(?:\s|>)/.test(html));
 assert(html.includes('data-legal-doc="terminos"'));assert(html.includes('data-legal-doc="privacidad"'));
 var t={checked:false,focus:function(){}},p={checked:false,focus:function(){}},err={textContent:""};
 var f={querySelector:function(s){return s==="[data-legal-terminos]"?t:s==="[data-legal-privacidad]"?p:err;},
  hasAttribute:function(){return false;},getAttribute:function(){return "cliente_guardar";}};
 var el={querySelector:function(){return f;}};
 assert.equal(F.validar(el),false);t.checked=p.checked=true;assert.equal(F.validar(el),false,"un borrador nunca se acepta");
 ctx.LP.LEGALES.config.publicado=true;
 t.checked=false;assert.equal(F.validar(el),false);t.checked=true;p.checked=false;assert.equal(F.validar(el),false);
 p.checked=true;assert.equal(F.validar(el),true);
 var m=F.metadatosRegistro().routero_legal;
 assert.equal(m.terminos,true);assert.equal(m.privacidad,true);assert.equal(m.documentos.terminos.id,docs.terminos.id);
 assert.equal(m.ip,undefined);assert.equal(m.userAgent,undefined);
 await F.registrarActual("cliente_guardar");
 assert.equal(meta.legalPendientes.length,1,"sin red queda la evidencia persistida");
 var id=meta.legalPendientes[0].id;
 fallar=false;await F.sincronizarPendientes();assert.equal(meta.legalPendientes.length,0);
 assert.equal(llamadas[0].a.p_evento,id);assert.equal(llamadas[1].a.p_evento,id,"reintento idempotente");
 assert.equal(llamadas[0].a.p_usuario_esperado,"u1");
 var ver=require("../herramientas/verificar-lanzamiento.js");
 assert(ver.pendientes(JSON.parse(fs.readFileSync(path.join(raiz,"legal/config.json"),"utf8"))).includes("operador"));
 var r=cp.spawnSync(process.execPath,["herramientas/verificar-lanzamiento.js"],{cwd:raiz,encoding:"utf8"});
 assert.equal(r.status,1);assert(r.stderr.includes("Lanzamiento comercial bloqueado"));
 var inv=JSON.parse(fs.readFileSync(path.join(raiz,"auditoria/imagenes.json"),"utf8"));
 assert(inv.imagenes.length>=300);
 for(var im of inv.imagenes){assert.equal(im.licenciaComercialVerificada,false);assert.equal(im.sha256,crypto.createHash("sha256").update(fs.readFileSync(path.join(raiz,im.archivo))).digest("hex"));}
 console.log("✓ Legal: dos casillas, borradores bloqueados, huellas, evidencia offline/idempotente, lanzamiento e inventario de imágenes");
}
main().catch(function(e){console.error(e);process.exitCode=1;});
