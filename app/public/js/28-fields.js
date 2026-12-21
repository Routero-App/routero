/* =====================================================================
   28-fields.js — Campos personalizados de clientes y productos (LP.campos)
   Cada empresa define, en Configuración → Campos personalizados (solo con el permiso config:empresa), una lista de campos para
   clientes y otra para productos. Los de PRODUCTOS además exigen catalogo:editar: sin él (p. ej. el despacho) ese grupo se muestra
   de solo lectura y al guardar la lista de productos se conserva tal cual está guardada (el servidor también lo exige, ver
   20261123000600). Los de clientes siguen pidiendo solo config:empresa. Cada lista tiene: etiqueta, tipo (texto · número · sí/no), obligatorio u opcional, y el orden de la lista.
   Se guardan DENTRO de config.personalizacion.campos (ver js/05-customization.js), así viajan con la personalización de la empresa
   y se sincronizan igual (routero_guardar_personalizacion). Un campo desactivado se oculta de los formularios, el detalle y el CSV,
   pero sus valores siguen en los registros. Nunca se borran campos guardados: se desactivan.
   Los VALORES viven en cada registro, en `registro.campos = { <id del campo>: valor }` (clave estable, nunca la etiqueta):
   texto → string · número → number · sí/no → boolean. Una empresa nueva no trae ninguno.
   API:  LP.campos.lista(ent)           campos ACTIVOS de "clientes" | "productos", en orden
         LP.campos.formHtml(ent, valores, { deshabilitado })   <fieldset> para el formulario ("" si no hay campos activos)
         LP.campos.leer(el, ent, previos)  → { valores } | { error } (marca el campo con error y lo enfoca)
         LP.campos.datosHtml(ent, valores) <dt>/<dd> para el detalle (solo los que tienen valor)
         LP.campos.columnas(ent) / celdas(ent, valores)   para el CSV (una columna por campo activo, encabezado = etiqueta)
         LP.campos.textoBusqueda(ent, valores)   texto para buscar en la lista (los valores sí/no, en las palabras de todos los idiomas)
         LP.campos.desdeTexto(ent, cols)   valores desde las columnas de un CSV de importación (mapeadas por etiqueta)
         LP.campos.pintar(el)              editor de Configuración
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.campos = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    esc = U.esc;
  var MAX_TEXT = 200;

  function all(ent) {
    return LP.pers.campos(ent);
  }
  function list(ent) {
    return all(ent).filter(function (c) {
      return c.activo;
    });
  }
  function newId() {
    var s = "f",
      abc = "abcdefghijklmnopqrstuvwxyz0123456789";
    for (var i = 0; i < 8; i++) s += abc.charAt(Math.floor(Math.random() * abc.length));
    return s;
  }
  function textType(t) {
    return LP.t("campos.tipo." + t);
  }
  function yesNo(v) {
    return v ? LP.t("campos.si") : LP.t("campos.no");
  }

  /* ---------- valores ---------- */
  /** Texto de un número como lo escribió la persona ("12,5" o "12.5" → 12.5; "1,234" depende del idioma) o null si no es un número válido. */
  function readNumber(t) {
    var x = String(t).trim().replace(/\s/g, "");
    if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(x))
      x = x.replace(/\./g, "").replace(",", "."); // 1.234,50 (punto de miles y coma decimal)
    else if (/^-?\d{1,3},\d{3}$/.test(x)) {
      if (LP.i18n.idioma() === "es") x = x.replace(",", ".");
      else x = x.replace(",", "");
    } // "1,234" es ambiguo: inglés → miles (1234), español → decimal (1.234)
    else if (/^-?\d+,\d{1,2}$/.test(x)) x = x.replace(",", ".");
    else x = x.replace(/,(?=\d{3}(\D|$))/g, "");
    if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(x)) return null;
    var n = Number(x);
    return isFinite(n) && Math.abs(n) < 1e12 ? n : null;
  }
  /** Valor mostrado (detalle y CSV). "" si no tiene valor. */
  function show(c, v) {
    if (v === undefined || v === null || v === "") return "";
    if (c.tipo === "sino") return yesNo(v === true);
    if (c.tipo === "numero") return typeof v === "number" ? String(v) : "";
    return String(v);
  }
  /** Valor de un texto cualquiera (importación): { v } (v puede ser undefined si está vacío) o { error }. */
  function fromFieldText(c, text) {
    var t = String(text === undefined || text === null ? "" : text).trim();
    if (!t) return {};
    if (c.tipo === "numero") {
      var n = readNumber(t);
      return n === null ? { error: true } : { v: n };
    }
    if (c.tipo === "sino") {
      var q = U.normalizar(t),
        yes = ["true", "1", "yes", "y", "si", "s"].concat(LP.i18n.variantes("campos.si").map(U.normalizar)),
        no = ["false", "0", "no", "n"].concat(LP.i18n.variantes("campos.no").map(U.normalizar));
      if (yes.indexOf(q) >= 0) return { v: true };
      if (no.indexOf(q) >= 0) return { v: false };
      return { error: true };
    }
    return { v: t.slice(0, MAX_TEXT) };
  }

  /* ---------- formulario ---------- */
  function idCtl(ent, c) {
    return "cpv-" + ent + "-" + c.id;
  }
  function formHtml(ent, values, o) {
    var fields = list(ent);
    if (!fields.length) return "";
    values = values || {};
    o = o || {};
    var dis = o.deshabilitado ? " disabled" : "";
    return (
      '<fieldset class="seccion campos-personalizados" data-campos="' +
      ent +
      '"><legend>' +
      esc(LP.t("campos.legend")) +
      '</legend><div class="rejilla r2">' +
      fields
        .map(function (c) {
          var id = idCtl(ent, c),
            v = values[c.id],
            label =
              '<label for="' +
              id +
              '"' +
              (c.requerido ? ' class="obligatorio"' : "") +
              ">" +
              esc(c.etiqueta) +
              "</label>";
          var ctl;
          if (c.tipo === "sino") {
            ctl =
              '<select id="' +
              id +
              '" data-campo="' +
              c.id +
              '"' +
              (c.requerido ? ' aria-required="true"' : "") +
              dis +
              '><option value="">' +
              esc(LP.t("campos.elegir")) +
              '</option><option value="1"' +
              (v === true ? " selected" : "") +
              ">" +
              esc(LP.t("campos.si")) +
              '</option><option value="0"' +
              (v === false ? " selected" : "") +
              ">" +
              esc(LP.t("campos.no")) +
              "</option></select>";
          } else {
            ctl =
              '<input id="' +
              id +
              '" data-campo="' +
              c.id +
              '" type="text" autocomplete="off"' +
              (c.tipo === "numero" ? ' inputmode="decimal"' : ' maxlength="' + MAX_TEXT + '"') +
              (c.requerido ? ' aria-required="true"' : "") +
              ' value="' +
              esc(v === undefined || v === null ? "" : String(v)) +
              '"' +
              dis +
              ">";
          }
          return '<div class="campo">' + label + ctl + "</div>";
        })
        .join("") +
      "</div></fieldset>"
    );
  }
  function markError(el, ent, c, text) {
    var i = el.querySelector("#" + idCtl(ent, c));
    if (!i) return;
    LP.comun.marcarError(i, text);
  }
  /**
   * Lee y valida los campos del formulario en `el`. `previos` = valores que ya tenía el registro: los de campos desactivados o que
   * ya no se muestran se conservan. Devuelve { valores } o { error: { id, mensaje } } (y marca el campo).
   * Si el formulario no trae campos (o están deshabilitados) devuelve los previos sin tocarlos.
   */
  function read(el, ent, previous) {
    var values = JSON.parse(JSON.stringify(previous || {}));
    var cont = el.querySelector('[data-campos="' + ent + '"]');
    if (!cont) return { valores: values };
    LP.comun.limpiarErrores(cont);
    var fields = list(ent);
    for (var k = 0; k < fields.length; k++) {
      var c = fields[k],
        i = el.querySelector("#" + idCtl(ent, c));
      if (!i || i.disabled) continue;
      var text = i.value.trim(),
        r = fromFieldText(c, c.tipo === "sino" ? (text === "1" ? "yes" : text === "0" ? "no" : "") : text);
      if (r.error) {
        var m = LP.t("campos.err.num", { x: c.etiqueta });
        markError(el, ent, c, m);
        return { error: { id: c.id, mensaje: m } };
      }
      if (c.requerido && r.v === undefined) {
        var m2 = LP.t("campos.err.req", { x: c.etiqueta });
        markError(el, ent, c, m2);
        return { error: { id: c.id, mensaje: m2 } };
      }
      if (r.v === undefined) delete values[c.id];
      else values[c.id] = r.v;
    }
    return { valores: values };
  }
  /** Para el detalle: <dt>etiqueta</dt><dd>valor</dd> de los campos activos que tienen valor. */
  function dataHtml(ent, values) {
    values = values || {};
    return list(ent)
      .map(function (c) {
        var t = show(c, values[c.id]);
        return t ? "<dt>" + esc(c.etiqueta) + "</dt><dd>" + esc(t) + "</dd>" : "";
      })
      .join("");
  }
  function columns(ent) {
    return list(ent).map(function (c) {
      return c.etiqueta;
    });
  }
  function cells(ent, values) {
    values = values || {};
    return list(ent).map(function (c) {
      return show(c, values[c.id]);
    });
  }
  /** Search text of a record's custom-field values: the shown values, and for a yes/no field with a value ALSO the yes/no word of every language
      (the UI language may differ from the one a colleague of the same company types in). Text and number fields are searched as shown. */
  function searchText(ent, values) {
    values = values || {};
    return list(ent)
      .map(function (c) {
        var v = values[c.id],
          t = show(c, v);
        return c.tipo === "sino" && t
          ? t + " " + LP.i18n.variantes(v === true ? "campos.si" : "campos.no").join(" ")
          : t;
      })
      .join(" ");
  }
  /** Campos de importación: [{ k: "cp:<id>", t: etiqueta }] para que el mapeo de columnas los encuentre por el encabezado (etiqueta). */
  function importFields(ent) {
    return list(ent).map(function (c) {
      return { k: "cp:" + c.id, t: c.etiqueta };
    });
  }
  /** Valores desde un objeto { "cp:<id>": texto }. Devuelve { valores, error, faltantes }: error = etiqueta del primer campo mal escrito;
      faltantes = etiquetas de los campos obligatorios sin valor (quien importa decide si pesa: solo al CREAR un registro). */
  function fromText(ent, o) {
    var values = {},
      error = "",
      missingOnes = [];
    list(ent).forEach(function (c) {
      var r = fromFieldText(c, o["cp:" + c.id]);
      if (r.error) {
        if (!error) error = c.etiqueta;
      } else if (r.v !== undefined) values[c.id] = r.v;
      else if (c.requerido) missingOnes.push(c.etiqueta);
    });
    return { valores: values, error: error, faltantes: missingOnes };
  }

  /* ---------- editor de Configuración ---------- */
  function paint(el) {
    var P = LP.pers,
      D = LP.datos;
    if (!LP.permisos.puede("config:empresa")) {
      el.innerHTML =
        '<div class="tarjeta-cab"><div><h3>' +
        esc(LP.t("campos.titulo")) +
        '</h3><p class="sub">' +
        esc(LP.t("campos.sinPermiso")) +
        "</p></div></div>";
      return;
    }
    var draft = JSON.parse(JSON.stringify(P.normalizarCampos((D.config().personalizacion || {}).campos)));
    var saved = {},
      editsProducts = LP.permisos.puede("catalogo:editar");
    ["clientes", "productos"].forEach(function (e) {
      draft[e].forEach(function (c) {
        saved[c.id] = true;
      });
    });
    var names = {
      clientes: function () {
        return LP.voc("cliente", { plural: true, mayus: true });
      },
      productos: function () {
        return LP.voc("producto", { plural: true, mayus: true });
      },
    };

    function ide(ent, id, part) {
      return "cpe-" + ent + "-" + id + "-" + part;
    }
    function key(id, action) {
      return id + ":" + action;
    }
    function rowHtml(ent, c, i, n) {
      var ro = ent === "productos" && !editsProducts,
        dis = ro ? " disabled" : "";
      return (
        '<li class="campo-fila" data-id="' +
        c.id +
        '" style="list-style:none;border-bottom:1px solid var(--borde);padding:12px 4px">' +
        '<div class="rejilla r2"><div class="campo"><label for="' +
        ide(ent, c.id, "name") +
        '">' +
        esc(LP.t("campos.etiqueta")) +
        "</label>" +
        '<input id="' +
        ide(ent, c.id, "name") +
        '" data-e="etiqueta" maxlength="' +
        P.MAX_ETIQUETA +
        '" value="' +
        esc(c.etiqueta) +
        '"' +
        dis +
        "></div>" +
        '<div class="campo"><label for="' +
        ide(ent, c.id, "kind") +
        '">' +
        esc(LP.t("campos.tipo")) +
        '</label><select id="' +
        ide(ent, c.id, "kind") +
        '" data-e="tipo"' +
        (saved[c.id] || ro ? " disabled" : "") +
        ">" +
        P.TIPOS_CAMPO.map(function (t) {
          return '<option value="' + t + '"' + (c.tipo === t ? " selected" : "") + ">" + esc(textType(t)) + "</option>";
        }).join("") +
        "</select>" +
        (saved[c.id] ? '<span class="ayuda">' + esc(LP.t("campos.tipoFijo")) + "</span>" : "") +
        "</div></div>" +
        '<div class="fila mt-s" style="flex-wrap:wrap;gap:8px">' +
        '<label class="casilla"><input type="checkbox" data-e="requerido"' +
        (c.requerido ? " checked" : "") +
        dis +
        "> " +
        esc(LP.t("campos.requerido")) +
        "</label>" +
        '<label class="casilla"><input type="checkbox" data-e="activo"' +
        (c.activo ? " checked" : "") +
        dis +
        "> " +
        esc(LP.t("campos.activo")) +
        "</label>" +
        '<span class="crece"></span>' +
        '<button type="button" class="btn-icono" data-a="subir" data-foco="' +
        key(c.id, "up") +
        '" aria-label="' +
        esc(LP.t("campos.subir", { x: c.etiqueta || LP.t("campos.sinNombre") })) +
        '"' +
        (i === 0 || ro ? " disabled" : "") +
        ">&#8593;</button>" +
        '<button type="button" class="btn-icono" data-a="bajar" data-foco="' +
        key(c.id, "down") +
        '" aria-label="' +
        esc(LP.t("campos.bajar", { x: c.etiqueta || LP.t("campos.sinNombre") })) +
        '"' +
        (i === n - 1 || ro ? " disabled" : "") +
        ">&#8595;</button>" +
        (saved[c.id]
          ? ""
          : '<button type="button" class="btn-icono peligro" data-a="quitar"' +
            dis +
            ' aria-label="' +
            esc(LP.t("campos.quitar", { x: c.etiqueta || LP.t("campos.sinNombre") })) +
            '">' +
            LP.ui.IC.basura +
            "</button>") +
        "</div></li>"
      );
    }
    function groupHtml(ent) {
      var l = draft[ent],
        ro = ent === "productos" && !editsProducts;
      return (
        '<fieldset class="seccion" data-grupo="' +
        ent +
        '"' +
        (ro ? ' data-solo-lectura="1"' : "") +
        "><legend>" +
        esc(names[ent]()) +
        "</legend>" +
        (ro ? '<p class="sub" role="note">' + esc(LP.t("campos.productosSinCatalogo")) + "</p>" : "") +
        (l.length
          ? '<ol class="campos-lista" style="margin:0;padding:0">' +
            l
              .map(function (c, i) {
                return rowHtml(ent, c, i, l.length);
              })
              .join("") +
            "</ol>"
          : '<p class="sub">' + esc(LP.t("campos.vacio")) + "</p>") +
        '<div class="mt-s"><button type="button" class="btn" data-a="agregar"' +
        (l.length >= P.MAX_CAMPOS || ro ? " disabled" : "") +
        ' data-foco="' +
        key(ent, "add") +
        '">' +
        esc(LP.t("campos.agregar")) +
        "</button></div></fieldset>"
      );
    }
    function draw(focus) {
      el.innerHTML =
        '<div class="tarjeta-cab"><div><h3>' +
        esc(LP.t("campos.titulo")) +
        '</h3><p class="sub">' +
        esc(LP.t("campos.sub")) +
        "</p></div></div>" +
        groupHtml("clientes") +
        groupHtml("productos") +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" id="campos-guardar">' +
        esc(LP.t("campos.guardar")) +
        "</button></div>";
      if (focus) {
        var f =
          el.querySelector('[data-grupo="' + focus.ent + '"] [data-foco="' + focus.clave + '"]:not([disabled])') ||
          el.querySelector('[data-grupo="' + focus.ent + '"] [data-a="agregar"]');
        if (f) f.focus();
      }
    }
    function search(ev) {
      var li = ev.target.closest && ev.target.closest("li.campo-fila"),
        g = ev.target.closest && ev.target.closest("[data-grupo]");
      if (!li || !g) return null;
      var ent = g.getAttribute("data-grupo"),
        id = li.getAttribute("data-id");
      var i = draft[ent].findIndex(function (c) {
        return c.id === id;
      });
      return i < 0 ? null : { ent: ent, i: i, c: draft[ent][i] };
    }
    el.addEventListener("input", function (ev) {
      var x = search(ev),
        k = ev.target.getAttribute && ev.target.getAttribute("data-e");
      if (x && k === "etiqueta") x.c.etiqueta = ev.target.value;
    });
    el.addEventListener("change", function (ev) {
      var x = search(ev),
        k = ev.target.getAttribute && ev.target.getAttribute("data-e");
      if (!x || !k || k === "etiqueta") return;
      if (k === "tipo") x.c.tipo = ev.target.value;
      else x.c[k] = ev.target.checked;
    });
    el.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("[data-a]");
      if (!b || b.disabled) return;
      var a = b.getAttribute("data-a"),
        g = b.closest("[data-grupo]"),
        x = search(ev);
      if (a === "agregar" && g) {
        var ent = g.getAttribute("data-grupo");
        if (draft[ent].length >= P.MAX_CAMPOS) return;
        var newOne = { id: newId(), etiqueta: "", tipo: "texto", requerido: false, activo: true };
        draft[ent].push(newOne);
        draw(null);
        var inp = el.querySelector("#cpe-" + ent + "-" + newOne.id + "-name");
        if (inp) inp.focus();
      } else if (x && (a === "subir" || a === "bajar")) {
        var j = a === "subir" ? x.i - 1 : x.i + 1;
        if (j < 0 || j >= draft[x.ent].length) return;
        draft[x.ent].splice(x.i, 1);
        draft[x.ent].splice(j, 0, x.c);
        draw({ ent: x.ent, clave: key(x.c.id, a === "subir" ? "up" : "down") });
      } else if (x && a === "quitar" && !saved[x.c.id]) {
        draft[x.ent].splice(x.i, 1);
        draw({ ent: x.ent, clave: "" + x.ent + ":add" });
      }
    });
    el.addEventListener("click", function (ev) {
      if (!ev.target.closest || !ev.target.closest("#campos-guardar")) return;
      if (!LP.permisos.puede("config:empresa")) {
        ui.toast(LP.t("campos.sinPermiso"), { tipo: "aviso" });
        return;
      }
      var clean = P.normalizarCampos(draft);
      for (var e = 0; e < 2; e++) {
        var ent = e ? "productos" : "clientes",
          seen = {};
        if (ent === "productos" && !editsProducts) continue;
        for (var k = 0; k < draft[ent].length; k++) {
          var text = P.limpiarEtiqueta(draft[ent][k].etiqueta),
            norm = U.normalizar(text);
          if (!text) {
            ui.toast(LP.t("campos.err.vacio"), { tipo: "aviso" });
            var f = el.querySelector("#cpe-" + ent + "-" + draft[ent][k].id + "-name");
            if (f) f.focus();
            return;
          }
          if (seen[norm]) {
            ui.toast(LP.t("campos.err.repetido", { x: text }), { tipo: "aviso" });
            var f2 = el.querySelector("#cpe-" + ent + "-" + draft[ent][k].id + "-name");
            if (f2) f2.focus();
            return;
          }
          seen[norm] = true;
        }
      }
      var cfg = D.config(),
        base = P.normalizar(cfg.personalizacion);
      if (!editsProducts) {
        // sin catalogo:editar la lista de productos queda EXACTAMENTE como está guardada (nunca sale del borrador)
        var previous = (cfg.personalizacion || {}).campos;
        clean.productos = JSON.parse(
          JSON.stringify(previous && Array.isArray(previous.productos) ? previous.productos : [])
        );
        draft.productos = JSON.parse(JSON.stringify(P.normalizarCampos({ productos: clean.productos }).productos));
      }
      base.campos = clean;
      cfg.personalizacion = base;
      D.guardarConfig(cfg);
      P.refrescar();
      var upload =
        LP.login && LP.login.activo && LP.login.subirPersonalizacion
          ? LP.login.subirPersonalizacion(true)
          : Promise.resolve(true);
      upload.then(function (ok) {
        if (ok !== false) ui.toast(LP.t("campos.guardado"));
      });
      ["clientes", "productos"].forEach(function (e2) {
        clean[e2].forEach(function (c) {
          saved[c.id] = true;
        });
      });
      draft = JSON.parse(JSON.stringify(clean));
      draw(null);
    });
    draw(null);
  }

  return {
    lista: list,
    todos: all,
    formHtml: formHtml,
    leer: read,
    datosHtml: dataHtml,
    columnas: columns,
    celdas: cells,
    textoBusqueda: searchText,
    camposImportar: importFields,
    desdeTexto: fromText,
    mostrar: show,
    leerNumero: readNumber,
    nuevoId: newId,
    pintar: paint,
    MAX_TEXTO: MAX_TEXT,
  };
})();
