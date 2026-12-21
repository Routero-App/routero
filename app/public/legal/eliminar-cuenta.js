(function(){
 "use strict";
 var cfg=window.ROUTERO,state=document.getElementById("resultado"),button=document.getElementById("solicitar");
 if(!cfg||!window.supabase){state.textContent="No se pudo cargar Routero. Recargue la página.";button.disabled=true;return;}
 // Sesión solo en esta pestaña (sessionStorage), como en la app: nada queda en el disco del equipo.
 var sb=supabase.createClient(cfg.url,cfg.publishableKey,{auth:{storageKey:"routero-auth",storage:window.sessionStorage,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
 sb.rpc("routero_politica_borrado").then(function(r){
   var p=r.data;document.getElementById("politica").textContent=p&&p.configurada?
     "Evidencia legal mínima: "+p.evidencia_dias+" días desde la solicitud de eliminación. Motivo: "+p.fundamento:
     "La política de conservación aún no está configurada. La solicitud no se ejecutará hasta que soporte la complete.";
 }).catch(function(){document.getElementById("politica").textContent="No se pudo consultar la política. Revise su conexión.";});
 document.getElementById("borrado-form").onsubmit=async function(ev){
  ev.preventDefault();if(button.disabled)return;
  if(document.getElementById("confirmacion").value!=="ELIMINAR MI CUENTA"){state.textContent="Escriba la confirmación exacta.";return;}
  button.disabled=true;
  try{
   var r=await sb.auth.signInWithPassword({email:document.getElementById("correo").value.trim(),password:document.getElementById("clave").value});
   document.getElementById("clave").value="";
   if(r.error)throw new Error("Correo o contraseña incorrectos.");
   var token=r.data.session.access_token;
   var resp=await sb.functions.invoke("eliminar-cuenta",{headers:{Authorization:"Bearer "+token},body:{accion:"solicitar",tipo:"cuenta",confirmacion:"ELIMINAR MI CUENTA"}});
   if(resp.error){var m="No se pudo solicitar el borrado.";try{m=(await resp.error.context.json()).message||m;}catch(e){}throw new Error(m);}
   if(!resp.data||!resp.data.id)throw new Error("Respuesta incompleta. Vuelva a comprobar la solicitud.");
   await sb.auth.stopAutoRefresh();await sb.auth.signOut({scope:"local"});
   try{sessionStorage.clear();}catch(e){}
   state.textContent="Solicitud aceptada. El servidor terminará el borrado; la sesión de esta pestaña ya se cerró.";
  }catch(e){state.textContent=e.message;button.disabled=false;}
 };
})();
