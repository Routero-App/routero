/* =====================================================================
   28-fields.js — Custom fields for customers and products (LP.campos)
   Each company defines, in Settings → Custom fields (only with the config:empresa permission), a list of fields for
   customers and another for products. PRODUCT fields also require catalogo:editar: without it (e.g. dispatch) that group is shown
   read-only and on save the product list is kept exactly as stored (the server requires it too, see
   20261123000600). Customer fields still only need config:empresa. Each list has: label, type (text · number · yes/no), required or optional, and the list order.
   They're stored INSIDE config.personalizacion.campos (see js/05-customization.js), so they travel with the company's customization
   and sync the same way (routero_guardar_personalizacion). A deactivated field is hidden from forms, detail and CSV,
   but its values stay in the records. Saved fields are never deleted: they're deactivated.
   The VALUES live in each record, in `registro.campos = { <field id>: value }` (stable key, never the label):
   text → string · number → number · yes/no → boolean. A new company has none.
   API:  LP.campos.lista(ent)           ACTIVE fields of "clientes" | "productos", in order
         LP.campos.formNode(ent, valores, { deshabilitado })   <fieldset> for the form ("" if there are no active fields)
         LP.campos.leer(el, ent, previos)  → { valores } | { error } (marks the field with the error and focuses it)
         LP.campos.dataNode(ent, valores) <dt>/<dd> for the detail (only those with a value)
         LP.campos.columnas(ent) / celdas(ent, valores)   for the CSV (one column per active field, header = label)
         LP.campos.searchText(ent, valores)   text to search in the list (yes/no values, in the words of every language)
         LP.campos.fromText(ent, cols)   values from the columns of an import CSV (mapped by label)
         LP.campos.pintar(el)              Settings editor
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.campos = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui;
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
  /** A number's text as the person typed it ("12,5" or "12.5" → 12.5; "1,234" depends on the language) or null if it isn't a valid number. */
  function readNumber(t) {
    var x = String(t).trim().replace(/\s/g, "");
    if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(x))
      x = x.replace(/\./g, "").replace(",", "."); // 1.234,50 (thousands dot and decimal comma)
    else if (/^-?\d{1,3},\d{3}$/.test(x)) {
      if (LP.i18n.idioma() === "es") x = x.replace(",", ".");
      else x = x.replace(",", "");
    } // "1,234" is ambiguous: English → thousands (1234), Spanish → decimal (1.234)
    else if (/^-?\d+,\d{1,2}$/.test(x)) x = x.replace(",", ".");
    else x = x.replace(/,(?=\d{3}(\D|$))/g, "");
    if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(x)) return null;
    var n = Number(x);
    return isFinite(n) && Math.abs(n) < 1e12 ? n : null;
  }
  /** Displayed value (detail and CSV). "" if it has no value. */
  function show(c, v) {
    if (v === undefined || v === null || v === "") return "";
    if (c.tipo === "sino") return yesNo(v === true);
    if (c.tipo === "numero") return typeof v === "number" ? String(v) : "";
    return String(v);
  }
  /** Value from any text (import): { v } (v may be undefined if empty) or { error }. */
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
  function formNode(ent, values, o) {
    var fields = list(ent);
    if (!fields.length) return null;
    values = values || {};
    o = o || {};
    var dis = !!o.deshabilitado;
    return dom(
      "fieldset",
      { class: "seccion campos-personalizados", "data-campos": ent },
      dom("legend", null, LP.t("campos.legend")),
      dom(
        "div",
        { class: "rejilla r2" },
        fields.map(function (c) {
          var id = idCtl(ent, c),
            v = values[c.id],
            label = dom("label", { for: id, class: c.requerido ? "obligatorio" : null }, c.etiqueta);
          var ctl;
          if (c.tipo === "sino") {
            ctl = dom(
              "select",
              { id: id, "data-campo": c.id, "aria-required": c.requerido ? "true" : null, disabled: dis },
              dom("option", { value: "" }, LP.t("campos.elegir")),
              dom("option", { value: "1", selected: v === true }, LP.t("campos.si")),
              dom("option", { value: "0", selected: v === false }, LP.t("campos.no"))
            );
          } else {
            ctl = dom("input", {
              id: id,
              "data-campo": c.id,
              type: "text",
              autocomplete: "off",
              inputmode: c.tipo === "numero" ? "decimal" : null,
              maxlength: c.tipo === "numero" ? null : MAX_TEXT,
              "aria-required": c.requerido ? "true" : null,
              value: v === undefined || v === null ? "" : String(v),
              disabled: dis,
            });
          }
          return dom("div", { class: "campo" }, label, ctl);
        })
      )
    );
  }
  function markError(el, ent, c, text) {
    var i = el.querySelector("#" + idCtl(ent, c));
    if (!i) return;
    LP.comun.marcarError(i, text);
  }
  /**
   * Reads and validates the form's fields in `el`. `previos` = values the record already had: those of deactivated fields or fields
   * no longer shown are kept. Returns { valores } or { error: { id, mensaje } } (and marks the field).
   * If the form carries no fields (or they're disabled) it returns the previous ones untouched.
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
  /** For the detail: <dt>label</dt><dd>value</dd> of the active fields that have a value. */
  function dataNode(ent, values) {
    values = values || {};
    return list(ent).map(function (c) {
      var t = show(c, values[c.id]);
      return t ? [dom("dt", null, c.etiqueta), dom("dd", null, t)] : null;
    });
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
  /** Import fields: [{ k: "cp:<id>", t: label }] so the column mapping finds them by header (label). */
  function importFields(ent) {
    return list(ent).map(function (c) {
      return { k: "cp:" + c.id, t: c.etiqueta };
    });
  }
  /** Values from an object { "cp:<id>": text }. Returns { valores, error, faltantes }: error = label of the first badly written field;
      faltantes = labels of the required fields without a value (the importer decides whether it matters: only when CREATING a record). */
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

  /* ---------- Settings editor ---------- */
  function paint(el) {
    var P = LP.pers,
      D = LP.datos;
    if (!LP.permisos.puede("config:empresa")) {
      dom.fill(
        el,
        dom(
          "div",
          { class: "tarjeta-cab" },
          dom(
            "div",
            null,
            dom("h3", null, LP.t("campos.titulo")),
            dom("p", { class: "sub" }, LP.t("campos.sinPermiso"))
          )
        )
      );
      return;
    }
    var draft = JSON.parse(JSON.stringify(P.normalizeFields((D.config().personalizacion || {}).campos)));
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
    function rowNode(ent, c, i, n) {
      var ro = ent === "productos" && !editsProducts,
        dis = ro;
      return dom(
        "li",
        {
          class: "campo-fila",
          "data-id": c.id,
          style: "list-style:none;border-bottom:1px solid var(--borde);padding:12px 4px",
        },
        dom(
          "div",
          { class: "rejilla r2" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: ide(ent, c.id, "name") }, LP.t("campos.etiqueta")),
            dom("input", {
              id: ide(ent, c.id, "name"),
              "data-e": "etiqueta",
              maxlength: P.MAX_LABEL,
              value: c.etiqueta,
              disabled: dis,
            })
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: ide(ent, c.id, "kind") }, LP.t("campos.tipo")),
            dom(
              "select",
              { id: ide(ent, c.id, "kind"), "data-e": "tipo", disabled: saved[c.id] || ro },
              P.FIELD_TYPES.map(function (t) {
                return dom("option", { value: t, selected: c.tipo === t }, textType(t));
              })
            ),
            saved[c.id] ? dom("span", { class: "ayuda" }, LP.t("campos.tipoFijo")) : null
          )
        ),
        dom(
          "div",
          { class: "fila mt-s", style: "flex-wrap:wrap;gap:8px" },
          dom(
            "label",
            { class: "casilla" },
            dom("input", { type: "checkbox", "data-e": "requerido", checked: c.requerido, disabled: dis }),
            " " + LP.t("campos.requerido")
          ),
          dom(
            "label",
            { class: "casilla" },
            dom("input", { type: "checkbox", "data-e": "activo", checked: c.activo, disabled: dis }),
            " " + LP.t("campos.activo")
          ),
          dom("span", { class: "crece" }),
          dom(
            "button",
            {
              type: "button",
              class: "btn-icono",
              "data-a": "subir",
              "data-foco": key(c.id, "up"),
              "aria-label": LP.t("campos.subir", { x: c.etiqueta || LP.t("campos.sinNombre") }),
              disabled: i === 0 || ro,
            },
            "↑"
          ),
          dom(
            "button",
            {
              type: "button",
              class: "btn-icono",
              "data-a": "bajar",
              "data-foco": key(c.id, "down"),
              "aria-label": LP.t("campos.bajar", { x: c.etiqueta || LP.t("campos.sinNombre") }),
              disabled: i === n - 1 || ro,
            },
            "↓"
          ),
          saved[c.id]
            ? null
            : dom(
                "button",
                {
                  type: "button",
                  class: "btn-icono peligro",
                  "data-a": "quitar",
                  disabled: dis,
                  "aria-label": LP.t("campos.quitar", { x: c.etiqueta || LP.t("campos.sinNombre") }),
                },
                LP.ui.IC.basura
              )
        )
      );
    }
    function groupNode(ent) {
      var l = draft[ent],
        ro = ent === "productos" && !editsProducts;
      return dom(
        "fieldset",
        { class: "seccion", "data-grupo": ent, "data-solo-lectura": ro ? "1" : null },
        dom("legend", null, names[ent]()),
        ro ? dom("p", { class: "sub", role: "note" }, LP.t("campos.productosSinCatalogo")) : null,
        l.length
          ? dom(
              "ol",
              { class: "campos-lista", style: "margin:0;padding:0" },
              l.map(function (c, i) {
                return rowNode(ent, c, i, l.length);
              })
            )
          : dom("p", { class: "sub" }, LP.t("campos.vacio")),
        dom(
          "div",
          { class: "mt-s" },
          dom(
            "button",
            {
              type: "button",
              class: "btn",
              "data-a": "agregar",
              disabled: l.length >= P.MAX_FIELDS || ro,
              "data-foco": key(ent, "add"),
            },
            LP.t("campos.agregar")
          )
        )
      );
    }
    function draw(focus) {
      dom.fill(el, [
        dom(
          "div",
          { class: "tarjeta-cab" },
          dom("div", null, dom("h3", null, LP.t("campos.titulo")), dom("p", { class: "sub" }, LP.t("campos.sub")))
        ),
        groupNode("clientes"),
        groupNode("productos"),
        dom(
          "div",
          { class: "fila mt", style: "justify-content:flex-end" },
          dom("button", { type: "button", class: "btn btn-primario", id: "campos-guardar" }, LP.t("campos.guardar"))
        ),
      ]);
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
        if (draft[ent].length >= P.MAX_FIELDS) return;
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
      var clean = P.normalizeFields(draft);
      for (var e = 0; e < 2; e++) {
        var ent = e ? "productos" : "clientes",
          seen = {};
        if (ent === "productos" && !editsProducts) continue;
        for (var k = 0; k < draft[ent].length; k++) {
          var text = P.cleanLabel(draft[ent][k].etiqueta),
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
        // without catalogo:editar the product list stays EXACTLY as stored (it never leaves the draft)
        var previous = (cfg.personalizacion || {}).campos;
        clean.productos = JSON.parse(
          JSON.stringify(previous && Array.isArray(previous.productos) ? previous.productos : [])
        );
        draft.productos = JSON.parse(JSON.stringify(P.normalizeFields({ productos: clean.productos }).productos));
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
    formNode: formNode,
    leer: read,
    dataNode: dataNode,
    columnas: columns,
    celdas: cells,
    searchText: searchText,
    importFields: importFields,
    fromText: fromText,
    mostrar: show,
    leerNumero: readNumber,
    nuevoId: newId,
    pintar: paint,
    MAX_TEXT: MAX_TEXT,
  };
})();
