/* Tras una solicitud de eliminación aceptada: Routero no guarda nada en el equipo, así que solo se detiene la
   sincronización, se vacía la copia en memoria y se limpia lo de esta pestaña (sesión, empresa elegida, preferencias anon). */
var LP = (window.LP = window.LP || {});
LP.borradoLocal = async function () {
  if (LP.syncEntidad && LP.syncEntidad.detener) LP.syncEntidad.detener();
  if (LP.datos && LP.datos.iniciarSinEmpresa) await LP.datos.iniciarSinEmpresa();
  try {
    sessionStorage.clear();
  } catch (e) {
    /* almacenamiento no disponible */
  }
  if (LP.prefs && LP.prefs.descargar) LP.prefs.descargar();
};
