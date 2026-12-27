/* =====================================================================
   24-catalog.js — Catalog of products and variants
   Routes: #/catalogo   #/catalogo/nuevo (?de=ID to duplicate)   #/catalogo/ID
   A product has variants = size × flavor. Price per CASE in cents.
   Variants without a price (sinPrecio) show "Price to be set".
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC,
    C = LP.comun;

  LP.pantallas.catalogo = {
    render: function (el, args, q) {
      if (args[0] === "nuevo") return editor(el, null, q.de);
      if (args[0]) return editor(el, D.producto(args[0]), undefined, q.v);
      list(el, q);
    },
  };

  function stockState(v) {
    var e = v.existencias || 0;
    if (e <= 0) return LP.t("com.7");
    if (v.minimo > 0 && e < v.minimo) return LP.t("com.a");
    return "";
  }
  function productBadges(p) {
    var act = p.variantes.filter(function (v) {
      return v.activo !== false;
    });
    var r = [];
    if (p.demo) r.push(ui.insignia(LP.t("com.1l"), "neutro"));
    if (p.activo === false) r.push(ui.insignia("Inactivo", "neutro"));
    if (p.aplicaSodaTax) r.push(ui.insignia(LP.t("lista.d"), "naranja"));
    var sp = act.filter(function (v) {
      return v.sinPrecio;
    }).length;
    if (sp) r.push(ui.insignia(sp === act.length ? LP.t("com.3") : sp + " " + LP.t("cat.1"), "aviso"));
    var lowOnes = act.filter(function (v) {
      return D.stockState(v) === "bajo";
    }).length;
    var exhausted = act.filter(function (v) {
      var st = D.stockState(v);
      return st === "agotado" || st === "negativo";
    }).length;
    if (lowOnes) r.push(ui.insignia(LP.t("com.a"), "aviso"));
    if (exhausted) r.push(ui.insignia(LP.t("com.7"), "peligro"));
    return r.map(function (b, i) {
      return [i ? " " : null, b];
    });
  }

  /* ---------------- Lista ---------------- */
  function copyList(all) {
    var lines = [];
    all.forEach(function (p) {
      if (p.activo === false) return;
      p.variantes.forEach(function (v) {
        if (v.activo !== false) lines.push("• " + D.descripcion(p, v));
      });
    });
    if (!lines.length) {
      ui.toast(LP.t("cat.2"), { tipo: "aviso", titulo: LP.t("cat.3") });
      return;
    }
    var text = LP.marca.nombreCorto(D.config()) + " " + LP.t("cat.4") + lines.join("\n");
    function manualCopy() {
      ui.modal({
        titulo: LP.t("cat.3"),
        contenido: dom(
          "div",
          { class: "campo" },
          dom("label", { for: "k-whatsapp-texto" }, LP.t("cat.5")),
          dom("textarea", { id: "k-whatsapp-texto", rows: "10", readonly: true })
        ),
        alMontar: function (el) {
          el.querySelector("#k-whatsapp-texto").value = text;
        },
        botones: [{ texto: LP.t("sync.12") }],
      });
    }
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      manualCopy();
      return;
    }
    navigator.clipboard.writeText(text).then(function () {
      ui.toast(LP.t("cat.6"), { tipo: "info" });
    }, manualCopy);
  }

  function photoNode(p, size) {
    return LP.fotos.miniaturaNode(p, null, size);
  }

  function list(el, q) {
    var edit = LP.permisos.puede("catalogo:editar");
    LP.lista.reiniciar("catalogo");
    var cfg = D.config(),
      all = D.productos();
    var nVar = 0,
      nWithout = 0;
    all.forEach(function (p) {
      p.variantes.forEach(function (v) {
        nVar++;
        if (v.activo !== false && v.sinPrecio) nWithout++;
      });
    });
    ui.encabezado(
      LP.t("perm.e"),
      U.plural(all.length, LP.voc("producto"), LP.voc("producto", { plural: true })) +
        " · " +
        U.plural(nVar, LP.t("lista.p"), LP.t("pl.presentaciones")) +
        " · " +
        nWithout +
        " " +
        LP.t("cat.1"),
      [
        dom("button", { type: "button", class: "btn btn-secundario", "data-a": "copiar-lista" }, LP.t("cat.7")),
        edit
          ? dom("a", { class: "btn btn-primario", href: "#/catalogo/nuevo" }, IC.mas, LP.voc.nuevo("producto"))
          : null,
      ],
      function (btn, a) {
        if (a === "copiar-lista") copyList(all);
      }
    );
    dom.fill(el, [
      dom("div", { id: "k-montaje" }),
      edit && LP.pers.modulo("importar")
        ? dom(
            "div",
            { class: "chips mt-s" },
            dom("a", { class: "chip", href: "#/config/importar-productos" }, IC.subir, LP.t("pers.11"))
          )
        : null,
    ]);
    LP.lista.mount(el.querySelector("#k-montaje"), {
      ctx: "catalogo",
      idQ: "k-q",
      especiales: edit,
      verInactivos: true,
      mostrarSoda: true,
      esp: q && q.filtro ? q.filtro : undefined,
      href: edit
        ? function (x) {
            return "#/catalogo/" + x.p.id + "?v=" + encodeURIComponent(x.v.id);
          }
        : undefined,
      vacioNuevo: {
        icono: "caja",
        titulo: LP.t("vacio.cat.t"),
        texto: LP.t("vacio.cat.x"),
        accion: { texto: "+ " + LP.voc.nuevo("producto"), href: "#/catalogo/nuevo" },
      },
      nodosProducto: function (ps) {
        return dom(
          "div",
          { class: "tarjeta mt-s" },
          dom(
            "div",
            { class: "lista-filas" },
            ps.map(function (g) {
              var p = g.p,
                act = g.vars.filter(function (v) {
                  return v.activo !== false;
                });
              var sizes = [];
              act.forEach(function (v) {
                if (v.tamano && sizes.indexOf(v.tamano) < 0) sizes.push(v.tamano);
              });
              var stock = act.reduce(function (s, v) {
                return s + (v.existencias || 0);
              }, 0);
              var loaded =
                D.inventoryControl() &&
                act.some(function (v) {
                  return D.inventoryLoaded(v.id);
                });
              var content = [
                photoNode(p, 56),
                dom(
                  "div",
                  { class: "crece" },
                  dom("div", { class: "nombre-fila" }, p.nombre),
                  dom(
                    "div",
                    { class: "sub" },
                    p.categoria,
                    " · " +
                      U.plural(act.length, LP.t("lista.p"), LP.t("pl.presentaciones")) +
                      (sizes.length ? " · " + sizes.slice(0, 4).join(", ") + (sizes.length > 4 ? "…" : "") : "")
                  ),
                  dom("div", { class: "mt-s" }, productBadges(p))
                ),
                dom(
                  "div",
                  { class: "derecha" },
                  dom("div", { class: "negrita" }, C.productPriceNode(p)),
                  dom(
                    "div",
                    { class: "sub" },
                    loaded && LP.pers.modulo("inventario")
                      ? U.plural(stock, LP.voc("unidad"), LP.voc("unidad", { plural: true }))
                      : ""
                  )
                ),
              ];
              return edit
                ? dom("a", { href: "#/catalogo/" + (p.id || ""), class: "fila-lista" }, content)
                : dom("div", { class: "fila-lista" }, content);
            })
          )
        );
      },
    });
  }

  /* ---------------- Product editor ---------------- */
  function emptyVariant(size, flavor) {
    return {
      id: "",
      sabor: flavor || "",
      tamano: size || "",
      unidades: null,
      oz: null,
      sku: "",
      precio: 0,
      sinPrecio: true,
      costo: null,
      existencias: 0,
      minimo: 0,
      activo: true,
      _nueva: true,
      _inicial: 0,
    };
  }

  function editor(el, original, fromId, highlightV) {
    var cfg = D.config();
    var newOne = !original;
    var p;
    if (original) p = U.clonar(original);
    else if (fromId && D.producto(fromId)) {
      p = U.clonar(D.producto(fromId));
      p.id = "";
      p.nombre += " " + LP.t("fx.copia");
      p.variantes.forEach(function (v) {
        v.id = "";
        v.existencias = 0;
        v._nueva = true;
        v._inicial = 0;
      });
    } else
      p = {
        id: "",
        nombre: "",
        categoria: cfg.categorias[0] || "",
        aplicaSodaTax: false,
        notas: "",
        activo: true,
        variantes: [],
      };
    var sizes = [],
      flavors = [];

    ui.encabezado(
      newOne ? (fromId ? LP.t("perf.7") + " " + LP.voc("producto") : LP.voc.nuevo("producto")) : p.nombre,
      newOne
        ? LP.t("cat.8")
        : p.categoria + " · " + U.plural(p.variantes.length, LP.t("lista.p"), LP.t("pl.presentaciones")),
      dom("a", { class: "btn btn-secundario", href: "#/catalogo" }, IC.atras, LP.t("perm.e"))
    );
    dom.fill(el, [
      !newOne
        ? dom(
            "div",
            { class: "grupo-botones mb" },
            dom("a", { class: "btn", href: "#/catalogo/nuevo?de=" + (p.id || "") }, LP.t("perf.7")),
            dom(
              "button",
              { type: "button", class: "btn " + (p.activo === false ? "" : "btn-peligro-borde"), "data-a": "activo" },
              p.activo === false ? LP.t("cat.9") : LP.t("cat.a")
            )
          )
        : null,
      dom(
        "fieldset",
        { class: "seccion" },
        dom("legend", null, LP.t("pers.c")),
        dom(
          "div",
          { class: "rejilla r2" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pf-nombre", class: "obligatorio" }, LP.t("cli.g")),
            dom("input", {
              id: "pf-nombre",
              name: "nombre",
              value: p.nombre,
              "data-autofocus": newOne ? "" : null,
              placeholder: LP.t("cat.ejm"),
            })
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pf-cat", class: "obligatorio" }, LP.t("com.l")),
            dom(
              "select",
              { id: "pf-cat", name: "categoria" },
              ui.opciones(cfg.categorias, p.categoria),
              dom("option", { value: "__nueva" }, LP.t("cat.f"))
            ),
            dom("input", { id: "pf-cat-nueva", class: "entrada oculto mt-s", placeholder: LP.t("cat.g") })
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pf-notas" }, LP.t("pos.u")),
            dom("input", { id: "pf-notas", name: "notas", value: p.notas })
          ),
          dom(
            "div",
            { class: "campo" },
            dom("span", { class: "etiqueta" }, LP.t("cat.i")),
            dom(
              "div",
              { class: "fila" },
              dom("span", { id: "pf-foto-vista" }),
              LP.fotos.canEdit()
                ? [
                    dom("button", { type: "button", class: "btn", "data-a": "foto-producto" }, LP.t("cat.j")),
                    dom(
                      "button",
                      { type: "button", class: "btn btn-secundario", "data-a": "quitar-foto-producto" },
                      LP.t("cat.k")
                    ),
                  ]
                : null
            ),
            dom("span", { class: "ayuda" }, LP.t("cat.l"))
          ),
          dom(
            "div",
            { class: "campo" },
            dom("span", { class: "etiqueta" }, LP.t("cat.m")),
            dom(
              "label",
              { class: "casilla" },
              dom("input", { type: "checkbox", id: "pf-soda", checked: p.aplicaSodaTax }),
              " " + LP.t("cat.n")
            )
          )
        )
      ),
      LP.campos.formNode("productos", p.campos, { deshabilitado: !LP.permisos.puede("catalogo:editar") }),
      dom(
        "fieldset",
        { class: "seccion" },
        dom("legend", null, LP.t("cat.o")),
        dom("p", { class: "sub mb" }, LP.t("cat.p")),
        dom(
          "div",
          { class: "rejilla r2" },
          dom(
            "div",
            { class: "campo" },
            dom("span", { class: "etiqueta" }, LP.t("cat.q")),
            dom("div", { class: "chips-edit", id: "pf-tamanos" })
          ),
          dom(
            "div",
            { class: "campo" },
            dom("span", { class: "etiqueta" }, LP.t("cat.r")),
            dom("div", { class: "chips-edit", id: "pf-sabores" })
          )
        ),
        dom(
          "div",
          { class: "fila mt" },
          dom("button", { type: "button", class: "btn btn-azul", "data-a": "combinar" }, LP.t("cat.s")),
          dom("button", { type: "button", class: "btn", "data-a": "agregar-una" }, IC.mas, LP.t("cat.t")),
          dom("span", { class: "sub", id: "pf-combi-info" })
        )
      ),
      dom(
        "fieldset",
        { class: "seccion" },
        dom("legend", null, LP.t("cat.u"), dom("span", { id: "pf-nvar" }, "0"), ")"),
        dom("p", { class: "sub mb" }, LP.t("cat.v") + " " + U.dinero(cfg.margenPorCaja) + " " + LP.t("cat.w")),
        dom("div", { id: "pf-var", class: "lista-variantes" })
      ),
      dom(
        "div",
        { class: "fila", style: "justify-content:flex-end" },
        dom("a", { class: "btn btn-grande", href: "#/catalogo" }, LP.t("app.a")),
        dom("button", { type: "button", class: "btn btn-primario btn-grande", "data-a": "guardar" }, LP.t("cat.x"))
      ),
    ]);

    /* --- size/flavor chips --- */
    function chips(cont, items) {
      var painting = false;
      function paintChips() {
        if (painting) return;
        painting = true;
        dom.fill(cont, [
          items.map(function (t, i) {
            return dom(
              "span",
              { class: "chip-x" },
              t,
              dom("button", { type: "button", "data-x": i, "aria-label": LP.t("com.quitar", { x: t }) }, "×")
            );
          }),
          dom("input", {
            type: "text",
            enterkeyhint: "done",
            placeholder: items.length ? LP.t("cat.y") : cont.id === "pf-tamanos" ? LP.t("cat.z") : LP.t("cat.10"),
            "aria-label": cont.id === "pf-tamanos" ? LP.t("cat.11") : LP.t("cat.12"),
          }),
        ]);
        var inp = cont.querySelector("input");
        inp.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter" || ev.key === ",") {
            ev.preventDefault();
            add(inp);
          } else if (ev.key === "Backspace" && !inp.value && items.length) {
            items.pop();
            paintChips();
            cont.querySelector("input").focus();
          }
        });
        inp.addEventListener("blur", function () {
          if (inp.value.trim()) add(inp, true);
        });
        painting = false;
      }
      function add(inp, unfocused) {
        var t = inp.value.trim().replace(/,$/, "");
        inp.value = ""; // emptied BEFORE redrawing: removing the field fires "blur" and it must not be added twice
        if (t && items.indexOf(t) < 0) items.push(t);
        paintChips();
        if (!unfocused) cont.querySelector("input").focus();
      }
      ui.al(cont, "click", "[data-x]", function (b) {
        items.splice(+b.getAttribute("data-x"), 1);
        paintChips();
      });
      paintChips();
    }
    chips(el.querySelector("#pf-tamanos"), sizes);
    chips(el.querySelector("#pf-sabores"), flavors);

    ui.ayudaEn(el.querySelector("#pf-cat").labels[0], "categoria");
    var sodaCheckbox = el.querySelector("#pf-soda").closest("label"),
      sodaRow = document.createElement("div");
    sodaRow.className = "etiqueta-ayuda";
    sodaCheckbox.before(sodaRow);
    sodaRow.append(sodaCheckbox, ui.ayuda("soda", LP.t("cat.n")));

    /* --- product photo --- */
    function productPhotoView() {
      dom.fill(el.querySelector("#pf-foto-vista"), LP.fotos.miniaturaNode(p, null, 96));
    }
    LP.fotos.enlazar(el);
    productPhotoView();

    /* --- variants table --- */
    var tb = el.querySelector("#pf-var");
    if (!newOne) {
      // "Delete product": built with DOM calls (rule 9). Permanent: product, packs and their stock movements, here and in Routero.
      var bDelete = document.createElement("button");
      bDelete.type = "button";
      bDelete.className = "btn btn-peligro";
      bDelete.setAttribute("data-a", "borrar-producto");
      bDelete.textContent = LP.t("cat.borrar");
      el.querySelector(".grupo-botones.mb").appendChild(bDelete);
    }
    /** Field with a visible label for a presentation's card. */
    function varField(i, k, label, value, extra) {
      extra = extra || {};
      var id = "pv-" + i + "-" + k;
      return dom(
        "div",
        { class: "campo " + (extra.clase || "") },
        dom("label", { for: id }, label),
        dom("input", {
          id: id,
          "data-i": i,
          "data-k": k,
          value: value === null || value === undefined ? "" : value,
          inputmode: extra.modo ? extra.modo : null,
          "data-dinero": k === "precio" || k === "costo" ? "" : null,
          placeholder: extra.ph ? extra.ph : null,
          class: extra.resaltar ? "resaltar-precio" : null,
        }),
        extra.ayuda || null
      );
    }
    /** Each presentation is a two-row card (no sideways scrolling). */
    function paintVariants() {
      el.querySelector("#pf-nvar").textContent = p.variantes.length;
      dom.fill(
        tb,
        p.variantes.length
          ? p.variantes.map(function (v, i) {
              var withoutP = !v.precio;
              return dom(
                "div",
                {
                  class:
                    "var-tarjeta" +
                    (v.activo === false ? " inactiva" : "") +
                    (highlightV && v.id === highlightV ? " resaltada" : ""),
                  "data-fila": i,
                },
                dom(
                  "div",
                  { class: "var-r1" },
                  varField(i, "tamano", LP.t("lista.l"), v.tamano, { ph: LP.t("cat.z") }),
                  varField(i, "sabor", LP.t("cat.14"), v.sabor, { ph: LP.t("cat.10") }),
                  varField(i, "unidades", LP.t("cat.ucaja"), v.unidades, { modo: "numeric" }),
                  varField(i, "oz", LP.t("cat.15"), v.oz, { modo: "decimal" }),
                  varField(i, "sku", "SKU", v.sku)
                ),
                dom(
                  "div",
                  { class: "var-r2" },
                  varField(i, "precio", LP.t("cat.16"), v.precio ? U.centsToText(v.precio) : "", {
                    modo: "decimal",
                    ph: LP.t("cat.17"),
                    resaltar: withoutP,
                    ayuda: withoutP
                      ? dom("span", { class: "precio-por-definir", style: "font-size:0.75rem" }, LP.t("com.3"))
                      : null,
                  }),
                  LP.permisos.puede("costos:ver")
                    ? varField(
                        i,
                        "costo",
                        LP.t("cat.18"),
                        v.costo !== null && v.costo !== undefined ? U.centsToText(v.costo) : "",
                        {
                          modo: "decimal",
                          ayuda: dom(
                            "button",
                            { type: "button", class: "btn btn-chico", "data-a": "sugerido", "data-i": i },
                            LP.t("cat.19")
                          ),
                        }
                      )
                    : null,
                  v._nueva
                    ? varField(i, "_inicial", LP.t("cat.1a"), v._inicial || "", { modo: "numeric" })
                    : dom(
                        "div",
                        { class: "campo" },
                        dom("span", { class: "etiqueta" }, LP.t("cat.1b")),
                        dom(
                          "div",
                          { class: "valor-fijo num" },
                          (v.existencias || 0) + " ",
                          dom("span", { class: "sub" }, LP.t("cat.2d"))
                        )
                      ),
                  varField(i, "minimo", LP.t("ini.p"), v.minimo || "", { modo: "numeric" }),
                  dom(
                    "div",
                    { class: "campo" },
                    dom("span", { class: "etiqueta" }, LP.t("cat.1c")),
                    dom(
                      "label",
                      { class: "casilla-celda" },
                      dom("input", {
                        type: "checkbox",
                        "data-i": i,
                        "data-k": "activo",
                        checked: v.activo !== false,
                        "aria-label": LP.t("cat.act"),
                      })
                    )
                  ),
                  dom(
                    "div",
                    { class: "campo" },
                    dom("span", { class: "etiqueta" }, "\u00a0"),
                    dom(
                      "button",
                      {
                        type: "button",
                        class: "btn-icono peligro",
                        "data-a": "borrar-var",
                        "data-i": i,
                        "aria-label": LP.t("cat.qpres"),
                      },
                      IC.basura
                    )
                  )
                ),
                LP.fotos.canEdit()
                  ? dom(
                      "div",
                      { class: "var-foto fila mt-s" },
                      dom("span", { class: "etiqueta" }, LP.t("fotos.1")),
                      LP.fotos.miniaturaNode(p, v, 48),
                      dom(
                        "button",
                        { type: "button", class: "btn btn-chico", "data-a": "foto-var", "data-i": i },
                        LP.t("cat.j")
                      ),
                      dom(
                        "button",
                        {
                          type: "button",
                          class: "btn btn-chico btn-secundario",
                          "data-a": "quitar-foto-var",
                          "data-i": i,
                        },
                        LP.t("cat.k")
                      ),
                      dom("span", { class: "sub" }, LP.fotos.validar(v.foto) ? LP.t("cat.1d") : LP.t("cat.1e"))
                    )
                  : null
              );
            })
          : ui.vacio(LP.t("cat.1f"), LP.t("cat.1g"))
      );
      variantHints();
    }
    /** "?" buttons (DOM calls) on the pack fields that are hard to understand: what each one is and what it feeds. */
    function variantHints() {
      var keys = {
        unidades: "unidades",
        oz: "oz",
        sku: "sku",
        precio: "precio",
        costo: "costo",
        _inicial: "inicial",
        minimo: "minimo",
      };
      tb.querySelectorAll(".var-tarjeta").forEach(function (card) {
        card.querySelectorAll("label[for]").forEach(function (lb) {
          var k = lb.getAttribute("for").split("-").slice(2).join("-");
          if (keys[k]) ui.ayudaEn(lb, keys[k]);
        });
        var sug = card.querySelector('[data-a="sugerido"]');
        if (sug) sug.after(ui.ayuda("precioSugerido", LP.t("cat.19")));
        card.querySelectorAll("span.etiqueta").forEach(function (et) {
          var c = et.parentNode;
          if (c.querySelector(".valor-fijo")) ui.ayudaEn(et, "existencias");
          else if (c.querySelector('[data-k="activo"]')) ui.ayudaEn(et, "activa");
        });
      });
    }
    tb.addEventListener("input", function (ev) {
      var i = ev.target.getAttribute("data-i"),
        k = ev.target.getAttribute("data-k");
      if (i === null || !k) return;
      var v = p.variantes[+i],
        val = ev.target.value;
      if (k === "activo") {
        v[k] = ev.target.checked;
        return;
      }
      if (k === "precio") {
        var c = U.aCentavos(val);
        v.precio = c && c > 0 ? c : 0;
        v.sinPrecio = !v.precio;
        ev.target.classList.toggle("resaltar-precio", !v.precio);
        return;
      }
      if (k === "costo") {
        var co = U.aCentavos(val);
        v.costo = co === null ? null : co;
        return;
      }
      if (k === "unidades" || k === "minimo" || k === "_inicial") {
        var n = U.toInteger(val);
        v[k] = n === null ? (k === "unidades" ? null : 0) : n;
        return;
      }
      if (k === "oz") {
        var o = U.toNumber(val);
        v.oz = o > 0 ? o : null;
        return;
      }
      v[k] = val;
    });
    tb.addEventListener("change", function (ev) {
      if (ev.target.type === "checkbox") {
        var v = p.variantes[+ev.target.getAttribute("data-i")];
        v[ev.target.getAttribute("data-k")] = ev.target.checked;
        paintVariants();
      }
    });

    ui.al(el, "click", "[data-a]", function (b) {
      var a = b.getAttribute("data-a"),
        i = +b.getAttribute("data-i");
      if (a === "combinar") {
        var ts = sizes.length ? sizes : [""],
          ss = flavors.length ? flavors : [""];
        if (!sizes.length && !flavors.length) {
          ui.toast(LP.t("cat.1h"), { tipo: "aviso" });
          return;
        }
        var n = 0;
        ts.forEach(function (t) {
          ss.forEach(function (s) {
            if (
              p.variantes.some(function (v) {
                return v.tamano === t && v.sabor === s;
              })
            )
              return;
            var nv = emptyVariant(t, s);
            var oz = /(\d+(?:\.\d+)?)\s*oz/i.exec(t);
            if (oz) nv.oz = parseFloat(oz[1]);
            p.variantes.push(nv);
            n++;
          });
        });
        el.querySelector("#pf-combi-info").textContent = n
          ? LP.t("cat.1i") + " " + U.plural(n, LP.t("lista.p"), LP.t("pl.presentaciones")) + "."
          : LP.t("cat.1j");
        paintVariants();
      } else if (a === "agregar-una") {
        p.variantes.push(emptyVariant());
        paintVariants();
        var ins = tb.querySelectorAll('[data-k="tamano"]');
        ins[ins.length - 1].focus();
      } else if (a === "sugerido") {
        var v = p.variantes[i];
        if (v.costo === null || v.costo === undefined) {
          ui.toast(LP.t("cat.1k"), { tipo: "aviso" });
          return;
        }
        v.precio = D.precioSugerido(v.costo);
        v.sinPrecio = false;
        paintVariants();
        ui.toast(LP.t("cat.1l") + " " + U.dinero(v.precio), { tipo: "info" });
      } else if (a === "borrar-var") {
        var vb = p.variantes[i];
        if (vb.id && D.variantWithSales(vb.id)) {
          // sold at least once: the sales history needs it, so it can only be deactivated
          ui.confirmar(LP.t("cat.1m"), { titulo: LP.t("cat.1n"), textoSi: LP.t("cat.1o") }).then(function (yes) {
            if (yes) {
              vb.activo = false;
              paintVariants();
            }
          });
        } else if (vb._nueva) {
          p.variantes.splice(i, 1);
          paintVariants();
        } else {
          ui.confirmar(LP.t("cat.borrarPres", { x: D.descripcion(p, vb) }), {
            titulo: LP.t("cat.1n"),
            textoSi: LP.t("cat.quitar"),
            peligro: true,
          }).then(function (yes) {
            if (!yes) return;
            p.variantes.splice(i, 1);
            paintVariants();
          });
        }
      } else if (a === "borrar-producto") {
        var origB = D.producto(p.id);
        if (!origB) return;
        if (D.productWithSales(origB)) {
          ui.toast(LP.t("cat.borrarVentas"), { tipo: "aviso", titulo: LP.t("cat.borrar") });
          return;
        }
        ui.confirmar(
          LP.t("cat.borrarConfirma", {
            nombre: origB.nombre,
            x: U.plural(origB.variantes.length, LP.t("lista.p"), LP.t("pl.presentaciones")),
          }),
          { titulo: LP.t("cat.borrar"), textoSi: LP.t("cat.borrar"), peligro: true }
        ).then(function (yes) {
          if (!yes || !D.borrarProducto(origB.id)) return;
          ui.toast(LP.t("cat.borrado", { nombre: origB.nombre }));
          location.hash = "#/catalogo";
        });
      } else if (a === "foto-producto" || a === "foto-var" || a === "quitar-foto-producto" || a === "quitar-foto-var") {
        if (!LP.fotos.canEdit()) return;
        var owner = /var$/.test(a) ? p.variantes[i] : p;
        var refresh = function () {
          if (owner === p) productPhotoView();
          else paintVariants();
        };
        if (/^quitar/.test(a)) {
          owner.foto = "";
          owner.fotoQuitada = true; // fotoQuitada: merging the seed doesn't put it back
          refresh();
          ui.toast(LP.t("cat.1p"), { tipo: "info" });
        } else {
          LP.fotos.elegir(
            function (d) {
              owner.foto = d;
              delete owner.fotoQuitada;
              refresh();
              ui.toast(LP.t("cat.1q"), { tipo: "info" });
            },
            function (e) {
              ui.toast(e.message, { tipo: "peligro", titulo: LP.t("fotos.1") });
            }
          );
        }
      } else if (a === "activo") {
        var orig = D.producto(p.id);
        ui.confirmar(orig.activo === false ? LP.t("cat.1y") : LP.t("cat.1z"), {
          titulo: orig.activo === false ? LP.t("login.2l") : LP.t("cat.a"),
          textoSi: orig.activo === false ? LP.t("login.2l") : LP.t("cat.1o"),
          peligro: orig.activo !== false,
        }).then(function (yes) {
          if (yes) {
            orig.activo = orig.activo === false;
            D.guardarProducto(orig);
            ui.toast(LP.t("cli.2q"));
            ui.refrescar();
          }
        });
      } else if (a === "guardar") save();
    });
    var selCat = el.querySelector("#pf-cat");
    selCat.addEventListener("change", function () {
      el.querySelector("#pf-cat-nueva").classList.toggle("oculto", selCat.value !== "__nueva");
      if (selCat.value === "__nueva") el.querySelector("#pf-cat-nueva").focus();
    });

    function save() {
      // takes what was typed in the chips without Enter
      LP.comun.limpiarErrores(el);
      p.nombre = el.querySelector("#pf-nombre").value.trim();
      p.categoria = selCat.value === "__nueva" ? el.querySelector("#pf-cat-nueva").value.trim() : selCat.value;
      p.notas = el.querySelector("#pf-notas").value.trim();
      if (p.foto) p.foto = LP.fotos.validar(p.foto);
      p.variantes.forEach(function (v) {
        if (v.foto) v.foto = LP.fotos.validar(v.foto);
      });
      p.aplicaSodaTax = el.querySelector("#pf-soda").checked;
      if (!p.nombre) {
        LP.comun.fieldError(el, "nombre", LP.t("cat.21"));
        return;
      }
      if (!p.categoria) {
        LP.comun.fieldError(el, "categoria", LP.t("cat.22"));
        return;
      }
      var cp = LP.campos.leer(el, "productos", p.campos); // custom fields (values by field id; see js/28-fields.js)
      if (cp.error) {
        return;
      }
      if (Object.keys(cp.valores).length || p.campos) p.campos = cp.valores;
      if (!p.variantes.length) {
        ui.toast(LP.t("cat.23"), { tipo: "aviso", titulo: LP.t("cat.24") });
        return;
      }
      var keys = {};
      for (var i = 0; i < p.variantes.length; i++) {
        var v = p.variantes[i];
        v.tamano = (v.tamano || "").trim();
        v.sabor = (v.sabor || "").trim();
        var k = v.tamano + "|" + v.sabor + "|" + (v.unidades || "");
        if (keys[k]) {
          ui.toast(LP.t("cat.25") + " " + C.etiquetaVariante(v) + LP.t("cat.26"), {
            tipo: "aviso",
            titulo: LP.t("cat.27"),
          });
          return;
        }
        keys[k] = true;
        v.sinPrecio = !v.precio;
        if (!v.precio) v.precio = 0;
      }
      var other = D.productos().filter(function (x) {
        return x.id !== p.id && U.normalizar(x.nombre) === U.normalizar(p.nombre) && x.categoria === p.categoria;
      })[0];
      var step =
        other && newOne
          ? ui.confirmar(LP.t("cat.28") + other.nombre + LP.t("cat.29") + " " + other.categoria + LP.t("cat.2a"), {
              titulo: LP.t("cli.1b"),
              textoSi: LP.t("cat.2b"),
            })
          : Promise.resolve(true);
      step.then(function (yes) {
        if (!yes) return;
        var initials = [];
        p.variantes.forEach(function (v) {
          if (v._nueva && v._inicial > 0) initials.push(v);
          delete v._nueva;
        });
        var saved = D.guardarProducto(p);
        if (initials.length)
          D.recibirMercancia(
            initials.map(function (v) {
              var c = v._inicial;
              delete v._inicial;
              return { varianteId: v.id, cajas: c };
            }),
            LP.t("cat.1a")
          );
        saved.variantes.forEach(function (v) {
          delete v._inicial;
        });
        ui.toast(LP.t("cat.2c") + " " + saved.nombre);
        ui.ir("catalogo/" + saved.id);
      });
    }
    paintVariants();
    var rv = el.querySelector(".var-tarjeta.resaltada");
    if (rv && rv.scrollIntoView)
      setTimeout(function () {
        rv.scrollIntoView({ block: "center" });
      }, 50);
  }
})();
