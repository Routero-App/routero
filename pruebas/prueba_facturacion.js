"use strict";
var assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
var ctx={LP:{util:{esc:String}},Intl:Intl,console:console};
ctx.window=ctx;ctx.addEventListener=function(){};vm.createContext(ctx);
require("./ayuda_i18n").preparar(ctx,"en");
vm.runInContext(fs.readFileSync(path.join(__dirname,"../js/19-facturacion.js"),"utf8"),ctx);
var F=ctx.LP.facturacionUI;
var p={id:"distribucion",nombre:"Distribution",moneda:"USD",mensual_centavos:6900,alta_centavos:0,asistencia_centavos:9900,usuarios:7,modulos:["entregas"],version:1};
var payload={planes:[p],actual:{plan_id:"prueba"}},antes=JSON.stringify(payload);
assert.equal(F.catalogo(payload).length,1);assert.equal(JSON.stringify(payload),antes);
assert.equal(F.totales(p,false).antesImpuestos,6900);
assert.equal(F.totales(p,true).antesImpuestos,16800);assert.equal(F.totales(p,true).mensual,6900);
assert.equal(F.totales(Object.assign({},p,{alta_centavos:1000}),true).antesImpuestos,17800);
assert.equal(F.totales(Object.assign({},p,{mensual_centavos:7100,asistencia_centavos:5000}),true).antesImpuestos,12100);
assert.throws(function(){F.totales(Object.assign({},p,{asistencia_centavos:null}),true);});
for(var malo of [-1,1.2,null,"6900",NaN,100000001])assert.throws(function(){F.catalogo({planes:[Object.assign({},p,{mensual_centavos:malo})],actual:{}});});
assert.throws(function(){F.catalogo({planes:[p,p],actual:{}});});
assert.throws(function(){F.catalogo({planes:[Object.assign({},p,{moneda:"usd"})],actual:{}});});
assert.throws(function(){F.catalogo({planes:[p]});});
assert.equal(F.catalogo({planes:[],actual:{}}).length,0);
// Live checkout: yearly price, extra-person price, online flags; bad values rejected
var vivo=Object.assign({},p,{mensual_centavos:9900,anual_centavos:99000,persona_extra_centavos:1500,en_linea:true,en_linea_anual:true,propio:false});
var c=F.catalogo({planes:[vivo],actual:{}})[0];
assert.equal(c.anual_centavos,99000);assert.equal(c.persona_extra_centavos,1500);assert.equal(c.en_linea,true);assert.equal(c.en_linea_anual,true);
assert.equal(F.catalogo({planes:[Object.assign({},vivo,{anual_centavos:null,en_linea_anual:true})],actual:{}})[0].en_linea_anual,false,"no yearly price, no yearly online");
assert.equal(F.catalogo({planes:[Object.assign({},vivo,{en_linea:"true"})],actual:{}})[0].en_linea,false,"only strict true");
for(var mal2 of [-1,1.5,"99000"])assert.throws(function(){F.catalogo({planes:[Object.assign({},vivo,{anual_centavos:mal2})],actual:{}});});
assert.equal(F.totalesCiclo(vivo,false,"anual").antesImpuestos,99000);assert.equal(F.totalesCiclo(vivo,true,"anual").antesImpuestos,108900);
assert.equal(F.totalesCiclo(vivo,false,"mensual").recurrente,9900);
assert.equal(F.totalesCiclo(Object.assign({},vivo,{anual_centavos:null}),false,"anual").recurrente,9900,"no yearly price falls back to monthly");
// New-customer offer: first payment is US$69 (+ setup + assisted), the monthly price follows; the offer flag is not part of the plan data
var of=F.totalesOferta(vivo,false);assert.equal(of.primero,6900);assert.equal(of.recurrente,9900);assert.equal(of.oferta,6900);
assert.equal(F.totalesOferta(vivo,true).primero,6900+9900);assert.equal(F.totalesOferta(Object.assign({},vivo,{alta_centavos:1000}),false).primero,7900);
assert.throws(function(){F.totalesOferta(Object.assign({},vivo,{asistencia_centavos:null}),true);});
assert.equal(F.totalesCiclo(vivo,false,"mensual").antesImpuestos,9900,"normal totals unchanged by the offer");
ctx.LP.i18n.cambiar("es");assert.throws(function(){F.totales(null,false);},/planes/);
for(var k of ["offerTitle","offerBody","recurringConsentOffer"]){assert.ok(ctx.LP.t.tiene("bill."+k),k);}
ctx.LP.i18n.cambiar("en");assert.ok(/\$69/.test(ctx.LP.t("bill.recurringConsentOffer",{first:"$69",amount:"$99"}))&&/\$99/.test(ctx.LP.t("bill.recurringConsentOffer",{first:"$69",amount:"$99"})));ctx.LP.i18n.cambiar("es");
console.log("✓ Billing preview and live checkout: integer-cent totals, yearly cycle, recurring vs one-time, editable prices, invalid catalogs and bilingual errors");
