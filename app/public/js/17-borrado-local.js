/* Limpieza de copias de Routero tras una solicitud aceptada; nunca toca la base del piloto. */
var LP = (window.LP = window.LP || {});
LP.borradoLocal = async function (t) {
  var ids = t.locales.slice(),
    k,
    i;
  if (t.tipo === "cuenta") {
    // Cuenta: se limpia Routero en este dispositivo compartido, incluidas empresas vistas anteriormente.
    if (indexedDB.databases) {
      (await indexedDB.databases()).forEach(function (d) {
        if (/^routero-emp-/.test(d.name || "")) ids.push(d.name.slice(12));
      });
    }
    for (i = 0; i < localStorage.length; i++) {
      k = localStorage.key(i);
      var m = /^routero:emp:([^:]+):/.exec(k);
      if (m) ids.push(m[1]);
    }
  }
  ids = ids.filter(function (v, n, a) {
    return /^[A-Za-z0-9_-]+$/.test(v) && a.indexOf(v) === n;
  });
  if (LP.syncEntidad && LP.syncEntidad.detener) LP.syncEntidad.detener();
  if (LP.datos && LP.datos.cerrarParaBorrado) await LP.datos.cerrarParaBorrado();
  if (LP.fotosStorage && LP.fotosStorage.borrarDeEmpresas) await LP.fotosStorage.borrarDeEmpresas(ids);
  else
    await new Promise(function (ok, mal) {
      var r = indexedDB.open("routero-fotos", 1);
      r.onupgradeneeded = function () {
        r.result.createObjectStore("fotos");
      };
      r.onerror = function () {
        mal(new Error(LP.t("bl.fotos")));
      };
      r.onsuccess = function () {
        var db = r.result,
          tx = db.transaction("fotos", "readwrite"),
          c = tx.objectStore("fotos").openCursor();
        c.onsuccess = function () {
          var fila = c.result;
          if (!fila) return;
          if (
            ids.some(function (id) {
              return String(fila.key).indexOf(id + "|") === 0;
            })
          )
            fila.delete();
          fila.continue();
        };
        tx.oncomplete = function () {
          db.close();
          ok();
        };
        tx.onerror = tx.onabort = function () {
          db.close();
          mal(new Error(LP.t("bl.fotos2")));
        };
      };
    });
  for (var id of ids) {
    await new Promise(function (ok, mal) {
      var r = indexedDB.deleteDatabase("routero-emp-" + id);
      r.onsuccess = ok;
      r.onerror = function () {
        mal(new Error(LP.t("bl.copia")));
      };
      r.onblocked = function () {
        mal(new Error(LP.t("bl.pest")));
      };
    });
  }
  var quitar = [];
  for (i = 0; i < localStorage.length; i++) {
    k = localStorage.key(i);
    if (
      ids.some(function (id) {
        return k.indexOf("routero:emp:" + id + ":") === 0 || k.indexOf("routero:perfil:" + id + ":") === 0;
      }) ||
      k === "routero:membresias:" + t.usuario ||
      k === "routero:empresa-pendiente" ||
      k === "lapopular:marca-cache" ||
      k === "lapopular:pers-cache"
    )
      quitar.push(k);
  }
  quitar.forEach(function (k) {
    localStorage.removeItem(k);
  });
  localStorage.removeItem("routero:borrado:" + t.usuario);
  if (t.tipo === "cuenta" && LP.a11y && LP.a11y.olvidarUsuario) LP.a11y.olvidarUsuario(t.usuario); // ajustes de accesibilidad de esta cuenta
};
