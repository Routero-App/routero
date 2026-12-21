/* After an accepted deletion request: Routero stores nothing on the computer, so only the
   sync is stopped, the in-memory copy is emptied and this tab's things are cleared (session, chosen company, anon preferences). */
var LP = (window.LP = window.LP || {});
LP.localWipe = async function () {
  if (LP.syncEntidad && LP.syncEntidad.detener) LP.syncEntidad.detener();
  if (LP.datos && LP.datos.iniciarSinEmpresa) await LP.datos.iniciarSinEmpresa();
  try {
    sessionStorage.clear();
  } catch (e) {
    /* almacenamiento no disponible */
  }
  if (LP.prefs && LP.prefs.descargar) LP.prefs.descargar();
};
