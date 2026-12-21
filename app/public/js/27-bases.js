/* =====================================================================
   27-bases.js — Company bases (LP.bases): where the trucks leave from and where they park
   A base has a name, type(s) "salida" (where the truck loads and leaves) and/or "estacionamiento" (where it sleeps), address,
   notes (gate, hours), OPTIONAL latitude/longitude typed by the company (never read from the device's GPS:
   Routero doesn't collect precise location) and active. Stored in config.bases; with Routero sign-in they're
   synced through the public.bases table (js/04-entity-sync.js). Each truck can pick its departure base and its
   parking base (cam.baseSalidaId / cam.baseEstacionamientoId); without a choice it uses the company's default.
   The driver's route shows "Depart from" at the top and "Park at" at the bottom (js/26-deliveries.js). New texts in English with a
   local dictionary (bases.* keys); the "truck/vehicle" vocabulary comes from LP.voc("vehiculo").
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.bases = (function () {
  "use strict";
  var TYPES = ["salida", "estacionamiento"];
  var MAX = { nombre: 80, direccion: 300, notas: 500, bases: 100 };

  /* The texts are in js/i18n/en.js and es.js ("bases.*" keys). LP.i18n.agregar("bases", { en: {…}, es: {…} }) still works for new modules. */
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
  /** Clean base from any object (trimmed strings, valid non-repeated types, consistent flags). Doesn't validate. */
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
  /** Errors of a base as the person typed it ({ field: text }); {} if it's fine. Accepts lat/lng as text. */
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
  /** A single default per type (the first one marked wins) and only if the base is active and of that type. */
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
  /** Effective base of a truck: the one it chose (if it exists, is active and of the type) or the company's default; null if there is none. */
  function fromTruck(cfg, cam, type) {
    var id = cam ? (type === "salida" ? cam.baseSalidaId : cam.baseEstacionamientoId) : "";
    if (id) {
      var b = byId(cfg, id);
      if (b && b.activo !== false && (b.tipos || []).indexOf(type) >= 0) return b;
    }
    return defaultOne(cfg, type);
  }
  /** Google Maps link: with latitude and longitude typed by the company, that point; otherwise the address (same as the stops). */
  function mapUrl(b) {
    if (typeof b.lat === "number" && typeof b.lng === "number")
      return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(b.lat + "," + b.lng);
    if (LP.comun && LP.comun.urlMapa) return LP.comun.urlMapa({ direccion: b.direccion });
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(b.direccion || "");
  }

  /* ---------------- Driver's route ---------------- */
  /** "Depart from: X" card (type "salida") or "Park at: X" (type "estacionamiento"); "" if the truck doesn't have that base. */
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

  /* ---------------- Trucks: pick their bases (Settings → trucks) ---------------- */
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
  /** Two selectors for a truck's row (empty if the company has no bases). i = the truck's position in the list. */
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
  /** Short summary to show in the truck list without editing. */
  function truckSummary(cfg, cam) {
    var s = fromTruck(cfg, cam, "salida"),
      p = fromTruck(cfg, cam, "estacionamiento");
    return [s ? t("bases.camSalida") + ": " + s.nombre : "", p ? t("bases.camEstac") + ": " + p.nombre : ""]
      .filter(Boolean)
      .join(" · ");
  }

  /* ---------------- Settings → Bases ---------------- */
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
  /** Reads the editor's cards and returns { bases, errores } (errores = list of texts). */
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
          ui.iconSvg([["path", { d: "M12 5v14M5 12h14" }]], 20),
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
        // a truck pointing to a base that's no longer of its type or became inactive goes back to the default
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
      // a single default per type on screen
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
    byId: byId,
    coherentes: consistent,
    predeterminada: defaultOne,
    fromTruck: fromTruck,
    urlMapa: mapUrl,
    routeCard: routeCard,
    truckSelectors: truckSelectors,
    truckSummary: truckSummary,
    pintar: paint,
  };
})();
