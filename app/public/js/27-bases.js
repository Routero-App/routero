/* =====================================================================
   27-bases.js — Bases de la empresa (LP.bases): de dónde salen y dónde se estacionan los camiones
   Una base tiene nombre, tipo(s) "salida" (donde el camión carga y sale) y/o "estacionamiento" (donde duerme), dirección,
   notas (portón, horario), latitud/longitud OPCIONALES escritas por la empresa (nunca se leen del GPS del aparato:
   Routero no recoge ubicación precisa) y activa. Se guardan en config.bases; con inicio de sesión de Routero se
   sincronizan por la tabla public.bases (js/04-entity-sync.js). Cada camión puede elegir su base de salida y su de
   estacionamiento (cam.baseSalidaId / cam.baseEstacionamientoId); sin elegir usa la predeterminada de la empresa.
   La ruta del chofer muestra "Depart from" arriba y "Park at" abajo (js/26-deliveries.js). Textos nuevos en inglés con
   diccionario local (claves bases.*); el vocabulario "camión/vehículo" sale de LP.voc("vehiculo").
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.bases = (function () {
  "use strict";
  var TYPES = ["salida", "estacionamiento"];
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
  function vehicles() {
    return LP.voc ? LP.voc("vehiculo", { plural: true }) : "trucks";
  }
  function vehicle() {
    return LP.voc ? LP.voc("vehiculo") : "truck";
  }
  function tt(k, p) {
    return t(k, Object.assign({ vehiculos: vehicles(), vehiculo: vehicle() }, p || {}));
  }

  /* ---------------- Modelo ---------------- */
  function number(v) {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : NaN;
    var s = String(v).trim().replace(",", ".");
    return s === "" ? null : /^-?\d{1,3}(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }
  /** Base limpia a partir de un objeto cualquiera (cadenas recortadas, tipos válidos y sin repetir, banderas coherentes). No valida. */
  function normalize(b) {
    b = b || {};
    var types = [];
    (Array.isArray(b.tipos) ? b.tipos : []).forEach(function (x) {
      if (TYPES.indexOf(x) >= 0 && types.indexOf(x) < 0) types.push(x);
    });
    var lat = number(b.lat),
      lng = number(b.lng);
    var r = {
      id: String(b.id || ""),
      nombre: String(b.nombre || "").trim(),
      tipos: types,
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
    if (!r.activo || types.indexOf("salida") < 0) r.defectoSalida = false;
    if (!r.activo || types.indexOf("estacionamiento") < 0) r.defectoEstacionamiento = false;
    return r;
  }
  /** Errores de una base tal como la escribió la persona ({ campo: texto }); {} si está bien. Acepta lat/lng como texto. */
  function validate(b) {
    var e = {},
      name = String(b.nombre || "").trim(),
      dir = String(b.direccion || "").trim(),
      notes = String(b.notas || "").trim();
    if (!name || name.length > MAX.nombre) e.nombre = tt("bases.errNombre", { n: MAX.nombre });
    if (!dir || dir.length > MAX.direccion) e.direccion = tt("bases.errDireccion", { n: MAX.direccion });
    if (notes.length > MAX.notas) e.notas = tt("bases.errNotas", { n: MAX.notas });
    var types = (Array.isArray(b.tipos) ? b.tipos : []).filter(function (x) {
      return TYPES.indexOf(x) >= 0;
    });
    if (!types.length) e.tipos = tt("bases.errTipos");
    var lat = number(b.lat),
      lng = number(b.lng);
    if ((lat === null) !== (lng === null)) e.coord = tt("bases.errCoord");
    else if (lat !== null && (lat !== lat || lng !== lng || lat < -90 || lat > 90 || lng < -180 || lng > 180))
      e.coord = tt("bases.errRango");
    return e;
  }
  function empty() {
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
  function list(cfg) {
    return ((cfg && cfg.bases) || []).filter(Boolean);
  }
  function activeOnes(cfg, type) {
    return list(cfg).filter(function (b) {
      return b.activo !== false && (!type || (b.tipos || []).indexOf(type) >= 0);
    });
  }
  function byId(cfg, id) {
    var l = list(cfg);
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }
  /** Una sola predeterminada por tipo (la primera marcada gana) y solo si la base está activa y es de ese tipo. */
  function consistent(bases) {
    var seen = { salida: false, estacionamiento: false };
    return bases.map(function (b) {
      var n = normalize(b);
      if (n.defectoSalida) {
        if (seen.salida) n.defectoSalida = false;
        else seen.salida = true;
      }
      if (n.defectoEstacionamiento) {
        if (seen.estacionamiento) n.defectoEstacionamiento = false;
        else seen.estacionamiento = true;
      }
      return n;
    });
  }
  function defaultOne(cfg, type) {
    var l = activeOnes(cfg, type),
      field = type === "salida" ? "defectoSalida" : "defectoEstacionamiento";
    for (var i = 0; i < l.length; i++) if (l[i][field]) return l[i];
    return null;
  }
  /** Base efectiva de un camión: la que eligió (si existe, está activa y es del tipo) o la predeterminada de la empresa; null si no hay. */
  function fromTruck(cfg, cam, type) {
    var id = cam ? (type === "salida" ? cam.baseSalidaId : cam.baseEstacionamientoId) : "";
    if (id) {
      var b = byId(cfg, id);
      if (b && b.activo !== false && (b.tipos || []).indexOf(type) >= 0) return b;
    }
    return defaultOne(cfg, type);
  }
  /** Enlace a Google Maps: con latitud y longitud escritas por la empresa, ese punto; si no, la dirección (igual que las paradas). */
  function mapUrl(b) {
    if (typeof b.lat === "number" && typeof b.lng === "number")
      return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(b.lat + "," + b.lng);
    if (LP.comun && LP.comun.urlMapa) return LP.comun.urlMapa({ direccion: b.direccion });
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(b.direccion || "");
  }

  /* ---------------- Ruta del chofer ---------------- */
  /** Tarjeta "Depart from: X" (tipo "salida") o "Park at: X" (tipo "estacionamiento"); "" si el camión no tiene esa base. */
  function routeCard(cfg, cam, type) {
    var b = fromTruck(cfg, cam, type);
    if (!b) return "";
    var IC = (LP.ui && LP.ui.IC) || {};
    return (
      '<div class="parada" data-base-ruta="' +
      type +
      '"><div style="min-width:0"><strong>' +
      esc(t(type === "salida" ? "bases.salidaDe" : "bases.estacionaEn")) +
      ": " +
      esc(b.nombre) +
      "</strong>" +
      '<div class="sub">' +
      esc(b.direccion) +
      "</div>" +
      (b.notas ? '<div class="sub mt-s">' + esc(b.notas) + "</div>" : "") +
      "</div>" +
      '<div class="grupo-botones mt-s"><a class="btn btn-chico" target="_blank" rel="noopener" href="' +
      esc(mapUrl(b)) +
      '">' +
      (IC.mapa || "") +
      esc(t("bases.abrirMapa")) +
      "</a></div></div>"
    );
  }

  /* ---------------- Camiones: elegir sus bases (Configuración → camiones) ---------------- */
  function options(cfg, type, current) {
    var pre = defaultOne(cfg, type);
    var h = '<option value="">' + esc(t("bases.predet") + (pre ? ": " + pre.nombre : "")) + "</option>";
    var l = activeOnes(cfg, type),
      has = false;
    l.forEach(function (b) {
      if (b.id === current) has = true;
      h +=
        '<option value="' + esc(b.id) + '"' + (b.id === current ? " selected" : "") + ">" + esc(b.nombre) + "</option>";
    });
    return h;
  }
  /** Dos selectores para la fila de un camión (vacío si la empresa no tiene bases). i = posición del camión en la lista. */
  function truckSelectors(cfg, cam, i) {
    if (!list(cfg).length) return "";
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
      options(cfg, "salida", cam.baseSalidaId || "") +
      "</select></label>" +
      '<label class="sub">' +
      esc(ne) +
      ' <select class="entrada" data-bpar="' +
      i +
      '" aria-label="' +
      esc(ne + ": " + cam.nombre) +
      '" style="min-width:160px">' +
      options(cfg, "estacionamiento", cam.baseEstacionamientoId || "") +
      "</select></label>"
    );
  }
  /** Resumen corto para mostrar en la lista de camiones sin edición. */
  function truckSummary(cfg, cam) {
    var s = fromTruck(cfg, cam, "salida"),
      p = fromTruck(cfg, cam, "estacionamiento");
    return [s ? t("bases.camSalida") + ": " + s.nombre : "", p ? t("bases.camEstac") + ": " + p.nombre : ""]
      .filter(Boolean)
      .join(" · ");
  }

  /* ---------------- Configuración → Bases ---------------- */
  /** Small DOM helper: element with class, attributes (name → value) and children (nodes or text). */
  function node(tag, className, attrs, children) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    Object.keys(attrs || {}).forEach(function (k) {
      e.setAttribute(k, String(attrs[k]));
    });
    e.append.apply(e, children || []);
    return e;
  }
  function domRow(b, i) {
    var T = b.tipos || [];
    function chk(id, label, on) {
      var cb = node("input", "", { type: "checkbox", id: id + i }),
        fila = node("label", "fila", {}, [cb, " ", node("span", "", {}, [label])]);
      if (on) cb.setAttribute("checked", "");
      fila.style.gap = "6px";
      return fila;
    }
    function field(id, label, val, extra) {
      var attrs = Object.assign({ id: id + i, value: val }, extra);
      return node("div", "campo", {}, [node("label", "", { for: id + i }, [label]), node("input", "entrada", attrs)]);
    }
    function row(children) {
      var f = node("div", "fila mt-s", {}, children);
      f.style.flexWrap = "wrap";
      f.style.gap = "14px";
      return f;
    }
    function coord(v) {
      return v === null || v === undefined ? "" : v;
    }
    return node("div", "tarjeta", { "data-base": i, "data-id": b.id }, [
      node("div", "rejilla r2", {}, [
        field("bs-n", t("bases.nombre"), b.nombre, { maxlength: MAX.nombre }),
        field("bs-d", t("bases.direccion"), b.direccion, { maxlength: MAX.direccion, autocomplete: "off" }),
      ]),
      field("bs-t", t("bases.notas"), b.notas, { maxlength: MAX.notas }),
      row([
        chk("bs-ts", tt("bases.tipoSalida"), T.indexOf("salida") >= 0),
        chk("bs-te", tt("bases.tipoEstac"), T.indexOf("estacionamiento") >= 0),
      ]),
      row([
        chk("bs-ds", t("bases.defSalida"), b.defectoSalida),
        chk("bs-de", t("bases.defEstac"), b.defectoEstacionamiento),
        chk("bs-a", t("bases.activa"), b.activo !== false),
      ]),
      node("div", "rejilla r2 mt-s", {}, [
        field("bs-la", t("bases.lat"), coord(b.lat), { inputmode: "decimal" }),
        field("bs-lo", t("bases.lng"), coord(b.lng), { inputmode: "decimal" }),
      ]),
      node("p", "sub", {}, [t("bases.ayudaCoord")]),
      node("p", "rojo", { "data-error": "", role: "alert" }),
    ]);
  }
  /** Lee las tarjetas del editor y devuelve { bases, errores } (errores = lista de textos). */
  function readEditor(el, cfg) {
    var errors = [],
      output = [];
    var previous = {};
    list(cfg).forEach(function (b) {
      previous[b.id] = b;
    });
    [].forEach.call(el.querySelectorAll("[data-base]"), function (tj) {
      var i = tj.getAttribute("data-base"),
        v = function (id) {
          return tj.querySelector("#" + id + i);
        },
        on = function (id) {
          return !!v(id).checked;
        };
      var types = [];
      if (on("bs-ts")) types.push("salida");
      if (on("bs-te")) types.push("estacionamiento");
      var raw = {
        id: tj.getAttribute("data-id"),
        nombre: v("bs-n").value,
        direccion: v("bs-d").value,
        notas: v("bs-t").value,
        tipos: types,
        lat: v("bs-la").value,
        lng: v("bs-lo").value,
        activo: on("bs-a"),
        defectoSalida: on("bs-ds"),
        defectoEstacionamiento: on("bs-de"),
      };
      var e = validate(raw),
        p = tj.querySelector("[data-error]"),
        msgs = Object.keys(e).map(function (k) {
          return e[k];
        });
      p.textContent = msgs.join(" ");
      if (msgs.length) {
        errors = errors.concat(msgs);
        return;
      }
      var b = normalize(raw),
        prev = previous[b.id];
      if (prev) {
        if (prev.version !== undefined) b.version = prev.version;
        if (prev.remoto !== undefined) b.remoto = prev.remoto;
      }
      output.push(b);
    });
    return { bases: output, errores: errors };
  }
  function paint(el, onSave) {
    var D = LP.datos,
      ui = LP.ui,
      cfg = D.config(),
      draft = list(cfg).map(normalize);
    function draw() {
      var add = node("button", "btn", { type: "button", "data-bs-agregar": "" }, [
          ui.iconoSvg([["path", { d: "M12 5v14M5 12h14" }]], 20),
          t("bases.agregar"),
        ]),
        save = node("button", "btn btn-primario", { type: "button", "data-bs-guardar": "" }, [t("bases.guardar")]),
        buttons = node("div", "grupo-botones mt", {}, [add, save]),
        stack = node("div", "pila", { id: "bs-lista" }, draft.map(domRow));
      buttons.style.justifyContent = "flex-end";
      var parts = [
        node("div", "tarjeta-cab", {}, [
          node("div", "", {}, [node("h3", "", {}, [t("bases.titulo")]), node("p", "sub", {}, [tt("bases.subtitulo")])]),
        ]),
      ];
      if (!draft.length) parts.push(node("p", "sub", { "data-bases-vacio": "" }, [tt("bases.vacio")]));
      parts.push(stack, buttons);
      el.replaceChildren.apply(el, parts);
      el.querySelector("[data-bs-agregar]").onclick = function () {
        var r = readEditor(el, D.config());
        if (r.errores.length) {
          ui.toast(r.errores[0], { tipo: "aviso" });
          return;
        }
        if (r.bases.length >= MAX.bases) {
          ui.toast(tt("bases.errMax", { n: MAX.bases }), { tipo: "aviso" });
          return;
        }
        draft = r.bases;
        draft.push(empty());
        draw();
      };
      el.querySelector("[data-bs-guardar]").onclick = function () {
        var r = readEditor(el, D.config());
        if (r.errores.length) {
          ui.toast(r.errores[0], { tipo: "aviso" });
          return;
        }
        var c = D.config();
        c.bases = consistent(r.bases);
        // un camión que apunta a una base que ya no es de su tipo o quedó inactiva vuelve a la predeterminada
        (c.camiones || []).forEach(function (cam) {
          if (cam.baseSalidaId && !byId(c, cam.baseSalidaId)) cam.baseSalidaId = "";
          if (cam.baseEstacionamientoId && !byId(c, cam.baseEstacionamientoId)) cam.baseEstacionamientoId = "";
        });
        D.guardarConfig(c);
        ui.toast(t("bases.guardadas"));
        draft = list(D.config()).map(normalize);
        draw();
        if (onSave) onSave();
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
    draw();
  }

  return {
    TIPOS: TYPES,
    MAX: MAX,
    t: t,
    normalizar: normalize,
    validar: validate,
    vacia: empty,
    lista: list,
    activas: activeOnes,
    porId: byId,
    coherentes: consistent,
    predeterminada: defaultOne,
    deCamion: fromTruck,
    urlMapa: mapUrl,
    tarjetaRuta: routeCard,
    selectoresCamion: truckSelectors,
    resumenCamion: truckSummary,
    pintar: paint,
  };
})();
