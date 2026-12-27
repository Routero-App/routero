/* After an accepted deletion request: the sync is stopped, the in-memory copy is emptied and this tab's things are cleared (session,
   chosen company, anon preferences), plus what the store apps keep on the phone (js/17-native.js). */
var LP = (window.LP = window.LP || {});
LP.localWipe = async function () {
  if (LP.syncEntidad && LP.syncEntidad.detener) LP.syncEntidad.detener();
  if (LP.datos && LP.datos.iniciarSinEmpresa) await LP.datos.iniciarSinEmpresa();
  try {
    sessionStorage.clear();
  } catch (e) {
    /* almacenamiento no disponible */
  }
  await LP.nativo.borrarGuardado();
  if (LP.prefs && LP.prefs.descargar) LP.prefs.descargar();
};
