(function(){
 "use strict";
 var cfg=window.ROUTERO,estado=document.getElementById("resultado"),boton=document.getElementById("solicitar"),retry=document.getElementById("limpiar"),trabajo=null;
 if(!cfg||!window.supabase){estado.textContent="No se pudo cargar Routero. Recargue la página.";boton.disabled=true;return;}
 // Una limpieza interrumpida puede completarse incluso si Auth ya terminó de borrar la cuenta.
 for(var i=0;i<localStorage.length;i++){
  var k=localStorage.key(i);
  if(k.indexOf("routero:borrado:")===0){try{
   var t=JSON.parse(localStorage.getItem(k));
   if(t&&t.id&&t.usuario&&Array.isArray(t.locales)){trabajo=t;retry.hidden=false;estado.textContent="Hay una solicitud aceptada anteriormente. Puede terminar la limpieza de este dispositivo.";break;}
  }catch(e){}}
 }
 var sb=supabase.createClient(cfg.url,cfg.publishableKey,{auth:{storageKey:"routero-auth",persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
 sb.rpc("routero_politica_borrado").then(function(r){
   var p=r.data;document.getElementById("politica").textContent=p&&p.configurada?
     "Evidencia legal mínima: "+p.evidencia_dias+" días desde la solicitud de eliminación. Motivo: "+p.fundamento:
     "La política de conservación aún no está configurada. La solicitud no se ejecutará hasta que soporte la complete.";
 }).catch(function(){document.getElementById("politica").textContent="No se pudo consultar la política. Revise su conexión.";});
 async function limpiar(){
   try{await LP.borradoLocal(trabajo);retry.hidden=true;await sb.auth.stopAutoRefresh();await sb.auth.signOut({scope:"local"});
     localStorage.removeItem("routero-auth");localStorage.removeItem("routero-auth-code-verifier");localStorage.removeItem("routero-auth-user");
     estado.textContent="Solicitud aceptada. El servidor terminará el borrado; la copia local de este dispositivo ya se limpió.";}
   catch(e){estado.textContent=e.message+" La solicitud sigue aceptada.";retry.hidden=false;}
 }
 retry.onclick=limpiar;
 document.getElementById("borrado-form").onsubmit=async function(ev){
  ev.preventDefault();if(boton.disabled)return;
  if(document.getElementById("confirmacion").value!=="ELIMINAR MI CUENTA"){estado.textContent="Escriba la confirmación exacta.";return;}
  boton.disabled=true;
  try{
   var r=await sb.auth.signInWithPassword({email:document.getElementById("correo").value.trim(),password:document.getElementById("clave").value});
   document.getElementById("clave").value="";
   if(r.error)throw new Error("Correo o contraseña incorrectos.");
   var actor=r.data.user.id,token=r.data.session.access_token;
   var resp=await sb.functions.invoke("eliminar-cuenta",{headers:{Authorization:"Bearer "+token},body:{accion:"solicitar",tipo:"cuenta",confirmacion:"ELIMINAR MI CUENTA"}});
   if(resp.error){var m="No se pudo solicitar el borrado.";try{m=(await resp.error.context.json()).message||m;}catch(e){}throw new Error(m);}
   if(!resp.data||!resp.data.id||!Array.isArray(resp.data.locales))throw new Error("Respuesta incompleta. Vuelva a comprobar la solicitud.");
   trabajo={id:resp.data.id,locales:resp.data.locales,usuario:actor,tipo:"cuenta"};
   try{localStorage.setItem("routero:borrado:"+actor,JSON.stringify(trabajo));}catch(e){}await limpiar();
  }catch(e){estado.textContent=e.message;boton.disabled=false;}
 };
})();
