/* =====================================================================
   27-bases.js — Bases de la empresa (LP.bases): de dónde salen y dónde se estacionan los camiones
   Una base tiene nombre, tipo(s) "salida" (donde el camión carga y sale) y/o "estacionamiento" (donde duerme), dirección,
   notas (portón, horario), latitud/longitud OPCIONALES escritas por la empresa (nunca se leen del GPS del aparato:
   Routero no recoge ubicación precisa) y activa. Se guardan en config.bases; con inicio de sesión de Routero se
   sincronizan por la tabla public.bases (js/04-sync-entidad.js). Cada camión puede elegir su base de salida y su de
   estacionamiento (cam.baseSalidaId / cam.baseEstacionamientoId); sin elegir usa la predeterminada de la empresa.
   La ruta del chofer muestra "Depart from" arriba y "Park at" abajo (js/26-entregas.js). Textos nuevos en inglés con
   diccionario local (claves bases.*); el vocabulario "camión/vehículo" sale de LP.voc("vehiculo").
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.bases = (function () {
  "use strict";
  var TIPOS = ["salida", "estacionamiento"];
  var MAX = { nombre: 80, direccion: 300, notas: 500, bases: 100 };

  /* Los textos están en js/i18n/en.js y es.js (claves "bases.*"). LP.i18n.agregar("bases", { en: {…}, es: {…} }) sigue sirviendo para módulos nuevos. */
  function t(k, p) {
    return LP.t(k, p);
  }

  function esc(v) {
    return LP.util && LP.util.esc
      ? LP.util.esc(v)
      : String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
          return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
  }
  function vehiculos() {
    return LP.voc ? LP.voc("vehiculo", { plural: true }) : "trucks";
  }
  function vehiculo() {
    return LP.voc ? LP.voc("vehiculo") : "truck";
  }
  function tt(k, p) {
    return t(k, Object.assign({ vehiculos: vehiculos(), vehiculo: vehiculo() }, p || {}));
  }

  /* ---------------- Modelo ---------------- */
  function numero(v) {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : NaN;
    var s = String(v).trim().replace(",", ".");
    return s === "" ? null : /^-?\d{1,3}(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }
  /** Base limpia a partir de un objeto cualquiera (cadenas recortadas, tipos válidos y sin repetir, banderas coherentes). No valida. */
  function normalizar(b) {
    b = b || {};
    var tipos = [];
    (Array.isArray(b.tipos) ? b.tipos : []).forEach(function (x) {
      if (TIPOS.indexOf(x) >= 0 && tipos.indexOf(x) < 0) tipos.push(x);
    });
    var lat = numero(b.lat),
      lng = numero(b.lng);
    var r = {
      id: String(b.id || ""),
      nombre: String(b.nombre || "").trim(),
      tipos: tipos,
      direccion: String(b.direccion || "").trim(),
      notas: String(b.notas || "").trim(),
      lat: lat === null || lat !== lat ? null : lat,
      lng: lng === null || lng !== lng ? null : lng,
      activo: b.activo !== false,
      defectoSalida: !!b.defectoSalida,
      defectoEstacionamiento: !!b.defectoEstacionamiento,
    };
    if (b.version !== undefined) r.version = b.version;
    if (b.remoto !== undefined) r.remoto = b.remoto;
    if (!r.activo || tipos.indexOf("salida") < 0) r.defectoSalida = false;
    if (!r.activo || tipos.indexOf("estacionamiento") < 0) r.defectoEstacionamiento = false;
    return r;
  }
  /** Errores de una base tal como la escribió la persona ({ campo: texto }); {} si está bien. Acepta lat/lng como texto. */
  function validar(b) {
    var e = {},
      nombre = String(b.nombre || "").trim(),
      dir = String(b.direccion || "").trim(),
      notas = String(b.notas || "").trim();
    if (!nombre || nombre.length > MAX.nombre) e.nombre = tt("bases.errNombre", { n: MAX.nombre });
    if (!dir || dir.length > MAX.direccion) e.direccion = tt("bases.errDireccion", { n: MAX.direccion });
    if (notas.length > MAX.notas) e.notas = tt("bases.errNotas", { n: MAX.notas });
    var tipos = (Array.isArray(b.tipos) ? b.tipos : []).filter(function (x) {
      return TIPOS.indexOf(x) >= 0;
    });
    if (!tipos.length) e.tipos = tt("bases.errTipos");
    var lat = numero(b.lat),
      lng = numero(b.lng);
    if ((lat === null) !== (lng === null)) e.coord = tt("bases.errCoord");
    else if (lat !== null && (lat !== lat || lng !== lng || lat < -90 || lat > 90 || lng < -180 || lng > 180))
      e.coord = tt("bases.errRango");
    return e;
  }
  function vacia() {
    var id = LP.datos && LP.datos.nuevoId ? LP.datos.nuevoId("BASE-") : "BASE-" + Date.now().toString(36);
    return {
      id: id,
      nombre: "",
      tipos: ["salida"],
      direccion: "",
      notas: "",
      lat: null,
      lng: null,
      activo: true,
      defectoSalida: false,
      defectoEstacionamiento: false,
    };
  }
  function lista(cfg) {
    return ((cfg && cfg.bases) || []).filter(Boolean);
  }
  function activas(cfg, tipo) {
    return lista(cfg).filter(function (b) {
      return b.activo !== false && (!tipo || (b.tipos || []).indexOf(tipo) >= 0);
    });
  }
  function porId(cfg, id) {
    var l = lista(cfg);
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }
  /** Una sola predeterminada por tipo (la primera marcada gana) y solo si la base está activa y es de ese tipo. */
  function coherentes(bases) {
    var visto = { salida: false, estacionamiento: false };
    return bases.map(function (b) {
      var n = normalizar(b);
      if (n.defectoSalida) {
        if (visto.salida) n.defectoSalida = false;
        else visto.salida = true;
      }
      if (n.defectoEstacionamiento) {
        if (visto.estacionamiento) n.defectoEstacionamiento = false;
        else visto.estacionamiento = true;
      }
      return n;
    });
  }
  function predeterminada(cfg, tipo) {
    var l = activas(cfg, tipo),
      campo = tipo === "salida" ? "defectoSalida" : "defectoEstacionamiento";
    for (var i = 0; i < l.length; i++) if (l[i][campo]) return l[i];
    return null;
  }
  /** Base efectiva de un camión: la que eligió (si existe, está activa y es del tipo) o la predeterminada de la empresa; null si no hay. */
  function deCamion(cfg, cam, tipo) {
    var id = cam ? (tipo === "salida" ? cam.baseSalidaId : cam.baseEstacionamientoId) : "";
    if (id) {
      var b = porId(cfg, id);
      if (b && b.activo !== false && (b.tipos || []).indexOf(tipo) >= 0) return b;
    }
    return predeterminada(cfg, tipo);
  }
  /** Enlace a Google Maps: con latitud y longitud escritas por la empresa, ese punto; si no, la dirección (igual que las paradas). */
  function urlMapa(b) {
    if (typeof b.lat === "number" && typeof b.lng === "number")
      return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(b.lat + "," + b.lng);
    if (LP.comun && LP.comun.urlMapa) return LP.comun.urlMapa({ direccion: b.direccion });
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(b.direccion || "");
  }

  /* ---------------- Ruta del chofer ---------------- */
  /** Tarjeta "Depart from: X" (tipo "salida") o "Park at: X" (tipo "estacionamiento"); "" si el camión no tiene esa base. */
  function tarjetaRuta(cfg, cam, tipo) {
    var b = deCamion(cfg, cam, tipo);
    if (!b) return "";
    var IC = (LP.ui && LP.ui.IC) || {};
    return (
      '<div class="parada" data-base-ruta="' +
      tipo +
      '"><div style="min-width:0"><strong>' +
      esc(t(tipo === "salida" ? "bases.salidaDe" : "bases.estacionaEn")) +
      ": " +
      esc(b.nombre) +
      "</strong>" +
      '<div class="sub">' +
      esc(b.direccion) +
      "</div>" +
      (b.notas ? '<div class="sub mt-s">' + esc(b.notas) + "</div>" : "") +
      "</div>" +
      '<div class="grupo-botones mt-s"><a class="btn btn-chico" target="_blank" rel="noopener" href="' +
      esc(urlMapa(b)) +
      '">' +
      (IC.mapa || "") +
      esc(t("bases.abrirMapa")) +
      "</a></div></div>"
    );
  }

  /* ---------------- Camiones: elegir sus bases (Configuración → camiones) ---------------- */
  function opciones(cfg, tipo, actual) {
    var pre = predeterminada(cfg, tipo);
    var h = '<option value="">' + esc(t("bases.predet") + (pre ? ": " + pre.nombre : "")) + "</option>";
    var l = activas(cfg, tipo),
      hay = false;
    l.forEach(function (b) {
      if (b.id === actual) hay = true;
      h +=
        '<option value="' + esc(b.id) + '"' + (b.id === actual ? " selected" : "") + ">" + esc(b.nombre) + "</option>";
    });
    return h;
  }
  /** Dos selectores para la fila de un camión (vacío si la empresa no tiene bases). i = posición del camión en la lista. */
  function selectoresCamion(cfg, cam, i) {
    if (!lista(cfg).length) return "";
    var ns = t("bases.camSalida"),
      ne = t("bases.camEstac");
    return (
      '<label class="sub">' +
      esc(ns) +
      ' <select class="entrada" data-bsal="' +
      i +
      '" aria-label="' +
      esc(ns + ": " + cam.nombre) +
      '" style="min-width:160px">' +
      opciones(cfg, "salida", cam.baseSalidaId || "") +
      "</select></label>" +
      '<label class="sub">' +
      esc(ne) +
      ' <select class="entrada" data-bpar="' +
      i +
      '" aria-label="' +
      esc(ne + ": " + cam.nombre) +
      '" style="min-width:160px">' +
      opciones(cfg, "estacionamiento", cam.baseEstacionamientoId || "") +
      "</select></label>"
    );
  }
  /** Resumen corto para mostrar en la lista de camiones sin edición. */
  function resumenCamion(cfg, cam) {
    var s = deCamion(cfg, cam, "salida"),
      p = deCamion(cfg, cam, "estacionamiento");
    return [s ? t("bases.camSalida") + ": " + s.nombre : "", p ? t("bases.camEstac") + ": " + p.nombre : ""]
      .filter(Boolean)
      .join(" · ");
  }

  /* ---------------- Configuración → Bases ---------------- */
  /** Small DOM helper: element with class, attributes (name → value) and children (nodes or text). */
  function nodo(tag, clase, attrs, hijos) {
    var e = document.createElement(tag);
    if (clase) e.className = clase;
    Object.keys(attrs || {}).forEach(function (k) {
      e.setAttribute(k, String(attrs[k]));
    });
    e.append.apply(e, hijos || []);
    return e;
  }
  function filaDom(b, i) {
    var T = b.tipos || [];
    function chk(id, etq, on) {
      var cb = nodo("input", "", { type: "checkbox", id: id + i }),
        fila = nodo("label", "fila", {}, [cb, " ", nodo("span", "", {}, [etq])]);
      if (on) cb.setAttribute("checked", "");
      fila.style.gap = "6px";
      return fila;
    }
    function campo(id, etq, val, extra) {
      var attrs = Object.assign({ id: id + i, value: val }, extra);
      return nodo("div", "campo", {}, [nodo("label", "", { for: id + i }, [etq]), nodo("input", "entrada", attrs)]);
    }
    function fila(hijos) {
      var f = nodo("div", "fila mt-s", {}, hijos);
      f.style.flexWrap = "wrap";
      f.style.gap = "14px";
      return f;
    }
    function coord(v) {
      return v === null || v === undefined ? "" : v;
    }
    return nodo("div", "tarjeta", { "data-base": i, "data-id": b.id }, [
      nodo("div", "rejilla r2", {}, [
        campo("bs-n", t("bases.nombre"), b.nombre, { maxlength: MAX.nombre }),
        campo("bs-d", t("bases.direccion"), b.direccion, { maxlength: MAX.direccion, autocomplete: "off" }),
      ]),
      campo("bs-t", t("bases.notas"), b.notas, { maxlength: MAX.notas }),
      fila([
        chk("bs-ts", tt("bases.tipoSalida"), T.indexOf("salida") >= 0),
        chk("bs-te", tt("bases.tipoEstac"), T.indexOf("estacionamiento") >= 0),
      ]),
      fila([
        chk("bs-ds", t("bases.defSalida"), b.defectoSalida),
        chk("bs-de", t("bases.defEstac"), b.defectoEstacionamiento),
        chk("bs-a", t("bases.activa"), b.activo !== false),
      ]),
      nodo("div", "rejilla r2 mt-s", {}, [
        campo("bs-la", t("bases.lat"), coord(b.lat), { inputmode: "decimal" }),
        campo("bs-lo", t("bases.lng"), coord(b.lng), { inputmode: "decimal" }),
      ]),
      nodo("p", "sub", {}, [t("bases.ayudaCoord")]),
      nodo("p", "rojo", { "data-error": "", role: "alert" }),
    ]);
  }
  /** Lee las tarjetas del editor y devuelve { bases, errores } (errores = lista de textos). */
  function leerEditor(el, cfg) {
    var errores = [],
      salida = [];
    var previas = {};
    lista(cfg).forEach(function (b) {
      previas[b.id] = b;
    });
    [].forEach.call(el.querySelectorAll("[data-base]"), function (tj) {
      var i = tj.getAttribute("data-base"),
        v = function (id) {
          return tj.querySelector("#" + id + i);
        },
        on = function (id) {
          return !!v(id).checked;
        };
      var tipos = [];
      if (on("bs-ts")) tipos.push("salida");
      if (on("bs-te")) tipos.push("estacionamiento");
      var crudo = {
        id: tj.getAttribute("data-id"),
        nombre: v("bs-n").value,
        direccion: v("bs-d").value,
        notas: v("bs-t").value,
        tipos: tipos,
        lat: v("bs-la").value,
        lng: v("bs-lo").value,
        activo: on("bs-a"),
        defectoSalida: on("bs-ds"),
        defectoEstacionamiento: on("bs-de"),
      };
      var e = validar(crudo),
        p = tj.querySelector("[data-error]"),
        msgs = Object.keys(e).map(function (k) {
          return e[k];
        });
      p.textContent = msgs.join(" ");
      if (msgs.length) {
        errores = errores.concat(msgs);
        return;
      }
      var b = normalizar(crudo),
        prev = previas[b.id];
      if (prev) {
        if (prev.version !== undefined) b.version = prev.version;
        if (prev.remoto !== undefined) b.remoto = prev.remoto;
      }
      salida.push(b);
    });
    return { bases: salida, errores: errores };
  }
  function pintar(el, alGuardar) {
    var D = LP.datos,
      ui = LP.ui,
      cfg = D.config(),
      borrador = lista(cfg).map(normalizar);
    function dibujar() {
      var agregar = nodo("button", "btn", { type: "button", "data-bs-agregar": "" }, [
          ui.iconoSvg([["path", { d: "M12 5v14M5 12h14" }]], 20),
          t("bases.agregar"),
        ]),
        guardar = nodo("button", "btn btn-primario", { type: "button", "data-bs-guardar": "" }, [t("bases.guardar")]),
        botones = nodo("div", "grupo-botones mt", {}, [agregar, guardar]),
        pila = nodo("div", "pila", { id: "bs-lista" }, borrador.map(filaDom));
      botones.style.justifyContent = "flex-end";
      var partes = [
        nodo("div", "tarjeta-cab", {}, [
          nodo("div", "", {}, [nodo("h3", "", {}, [t("bases.titulo")]), nodo("p", "sub", {}, [tt("bases.subtitulo")])]),
        ]),
      ];
      if (!borrador.length) partes.push(nodo("p", "sub", { "data-bases-vacio": "" }, [tt("bases.vacio")]));
      partes.push(pila, botones);
      el.replaceChildren.apply(el, partes);
      el.querySelector("[data-bs-agregar]").onclick = function () {
        var r = leerEditor(el, D.config());
        if (r.errores.length) {
          ui.toast(r.errores[0], { tipo: "aviso" });
          return;
        }
        if (r.bases.length >= MAX.bases) {
          ui.toast(tt("bases.errMax", { n: MAX.bases }), { tipo: "aviso" });
          return;
        }
        borrador = r.bases;
        borrador.push(vacia());
        dibujar();
      };
      el.querySelector("[data-bs-guardar]").onclick = function () {
        var r = leerEditor(el, D.config());
        if (r.errores.length) {
          ui.toast(r.errores[0], { tipo: "aviso" });
          return;
        }
        var c = D.config();
        c.bases = coherentes(r.bases);
        // un camión que apunta a una base que ya no es de su tipo o quedó inactiva vuelve a la predeterminada
        (c.camiones || []).forEach(function (cam) {
          if (cam.baseSalidaId && !porId(c, cam.baseSalidaId)) cam.baseSalidaId = "";
          if (cam.baseEstacionamientoId && !porId(c, cam.baseEstacionamientoId)) cam.baseEstacionamientoId = "";
        });
        D.guardarConfig(c);
        ui.toast(t("bases.guardadas"));
        borrador = lista(D.config()).map(normalizar);
        dibujar();
        if (alGuardar) alGuardar();
      };
      // una sola predeterminada por tipo en pantalla
      ["bs-ds", "bs-de"].forEach(function (pre) {
        [].forEach.call(el.querySelectorAll('[id^="' + pre + '"]'), function (cb) {
          cb.addEventListener("change", function () {
            if (!cb.checked) return;
            [].forEach.call(el.querySelectorAll('[id^="' + pre + '"]'), function (o) {
              if (o !== cb) o.checked = false;
            });
          });
        });
      });
    }
    dibujar();
  }

  return {
    TIPOS: TIPOS,
    MAX: MAX,
    t: t,
    normalizar: normalizar,
    validar: validar,
    vacia: vacia,
    lista: lista,
    activas: activas,
    porId: porId,
    coherentes: coherentes,
    predeterminada: predeterminada,
    deCamion: deCamion,
    urlMapa: urlMapa,
    tarjetaRuta: tarjetaRuta,
    selectoresCamion: selectoresCamion,
    resumenCamion: resumenCamion,
    pintar: pintar,
  };
})();
