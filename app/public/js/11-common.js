/* =====================================================================
   11-common.js — Pieces reused across screens (LP.comun)
   - chooseCustomer(): customer search with "+ New customer"
   - chooseVariant(): product/variant search (inventory, special prices)
   - variantSelector(): size → flavor → quantity → price (Point of Sale)
   - firma(): touch canvas for signing
   - price texts ("Price to be set", "From $X")
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.comun = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    IC = LP.ui.IC;

  /* ---------------- Variant/price texts ---------------- */

  /** "Latas 12 oz · Cherry" */
  function variantLabel(v) {
    var t = [v.tamano, v.sabor].filter(Boolean).join(" · ");
    return t || LP.t("com.2");
  }
  /** A price: amber if missing. */
  function priceNode(v, price) {
    if (v.sinPrecio && !price) return dom("span", { class: "precio-por-definir" }, LP.t("com.3"));
    var p = price !== undefined ? price : v.precio;
    return dom("span", { class: "num" }, U.dinero(p));
  }
  /** Plain text of a product's price (the lowest of its variants). */
  function productPriceNode(p) {
    var vs = p.variantes.filter(function (v) {
      return v.activo !== false;
    });
    var withPrice = vs.filter(function (v) {
      return !v.sinPrecio;
    });
    if (!withPrice.length) return dom("span", { class: "precio-por-definir" }, LP.t("com.3"));
    var min = Math.min.apply(
      null,
      withPrice.map(function (v) {
        return v.precio;
      })
    );
    var several = withPrice.some(function (v) {
      return v.precio !== min;
    });
    return [
      several ? dom("span", { class: "sub" }, LP.t("com.4") + " ") : null,
      dom("span", { class: "num" }, U.dinero(min)),
    ];
  }
  /** Stock text by status (LP.datos.stockState). */
  function stockText(v) {
    var e = v.existencias || 0;
    switch (LP.datos.stockState(v)) {
      case "apagado":
        return dom("span", { class: "terc" }, LP.t("com.5"));
      case "sincargar":
        return dom("span", { class: "terc" }, LP.t("com.6"));
      case "negativo":
        return dom("span", { class: "rojo" }, e, " " + LP.voc("unidad", { plural: true }) + " " + LP.t("com.1y"));
      case "agotado":
        return dom("span", { class: "rojo" }, LP.t("com.7"));
      case "bajo":
        return dom("span", { class: "ambar" }, e, " " + LP.voc("unidad", { plural: true }) + " " + LP.t("com.8"));
      default:
        return LP.util.plural(e, LP.voc("unidad"), LP.voc("unidad", { plural: true }));
    }
  }
  /** Stock status badge (always with text). */
  function stockBadge(v) {
    var st = LP.datos.stockState(v);
    return st === "negativo"
      ? LP.ui.insignia(LP.t("com.9"), "peligro")
      : st === "agotado"
        ? LP.ui.insignia(LP.t("com.7"), "peligro")
        : st === "bajo"
          ? LP.ui.insignia(LP.t("com.a"), "aviso")
          : st === "ok"
            ? LP.ui.insignia("OK", "ok")
            : st === "apagado"
              ? LP.ui.insignia(LP.t("com.b"), "neutro")
              : LP.ui.insignia(LP.t("com.6"), "neutro");
  }
  function searchableText(p) {
    return (
      p.nombre +
      " " +
      p.categoria +
      " " +
      p.variantes
        .map(function (v) {
          return v.tamano + " " + v.sabor + " " + v.sku;
        })
        .join(" ")
    );
  }

  /* ---------------- Elegir cliente ---------------- */
  /**
   * Customer search modal.
   * op = { titulo, alElegir(cliente), permitirNuevo:true, incluirPublico:true }
   */
  function chooseCustomer(op) {
    op = op || {};
    var m = ui.modal({
      titulo: op.titulo || LP.t("com.c") + " " + LP.voc("cliente"),
      tam: "grande",
      contenido: [
        dom(
          "div",
          { class: "fila", style: "flex-wrap:nowrap" },
          dom(
            "div",
            { class: "buscador", style: "flex:1" },
            IC.buscar,
            dom("input", {
              type: "search",
              id: "bc-q",
              placeholder: LP.t("com.d"),
              autocomplete: "off",
              "data-autofocus": "",
            })
          ),
          op.permitirNuevo !== false && LP.permisos.puede("clientes:editar")
            ? dom(
                "button",
                { type: "button", class: "btn btn-primario", id: "bc-nuevo" },
                IC.mas,
                LP.voc.nuevo("cliente")
              )
            : null
        ),
        dom("div", { id: "bc-lista", class: "lista-filas mt" }),
      ],
      botones: [{ texto: LP.t("app.a") }],
    });
    var list = m.el.querySelector("#bc-lista");
    function paint() {
      var q = m.el.querySelector("#bc-q").value;
      var r = LP.datos
        .clientes()
        .filter(function (c) {
          if (c.estadoCliente === "Inactivo" && !q) return false;
          if (c.id === "CL-0000" && op.incluirPublico === false) return false;
          return U.coincide(
            c.nombre +
              " " +
              c.direccion +
              " " +
              c.telefono +
              " " +
              c.telefono2 +
              " " +
              c.contacto +
              " " +
              c.zona +
              " " +
              c.id,
            q
          );
        })
        .sort(function (a, b) {
          if (a.id === "CL-0000") return -1;
          if (b.id === "CL-0000") return 1;
          return a.nombre.localeCompare(b.nombre);
        });
      var total = r.length;
      r = r.slice(0, 60);
      dom.fill(
        list,
        r.length
          ? [
              r.map(function (c) {
                var s = LP.datos.saldoCliente(c.id);
                return dom(
                  "button",
                  { type: "button", class: "fila-lista", "data-id": c.id },
                  dom(
                    "div",
                    { class: "crece" },
                    dom("div", { class: "nombre-fila" }, LP.t.val(c.nombre)),
                    dom("div", { class: "sub" }, [c.direccion, c.zona, c.telefono].filter(Boolean).join(" · ") || c.id)
                  ),
                  c.estadoCliente === "Inactivo" ? ui.insignia(LP.t.val("Inactivo"), "neutro") : null,
                  s > 0 ? dom("span", { class: "rojo negrita num" }, LP.t("com.e") + " " + U.dinero(s)) : null
                );
              }),
              total > 60 ? dom("p", { class: "sub centro mt-s" }, LP.t("com.f") + " ", total, LP.t("com.g")) : null,
            ]
          : ui.vacio(
              LP.t("com.sinres", { x: LP.voc("cliente", { plural: true }) }),
              LP.t("com.sinres2", { y: LP.voc("cliente", { art: "un" }) })
            )
      );
    }
    m.el.querySelector("#bc-q").addEventListener("input", U.debounce(paint, 120));
    ui.al(list, "click", "[data-id]", function (b) {
      var c = LP.datos.cliente(b.getAttribute("data-id"));
      m.cerrar();
      if (op.alElegir) op.alElegir(c);
    });
    var bn = m.el.querySelector("#bc-nuevo");
    if (bn)
      bn.onclick = function () {
        LP.clientesUI.modalForm(
          null,
          function (c) {
            m.cerrar();
            if (op.alElegir) op.alElegir(c);
          },
          { nombre: m.el.querySelector("#bc-q").value }
        );
      };
    paint();
    return m;
  }

  /* ---------------- Pick variant (flat search, paged) ---------------- */
  /**
   * op = { titulo, alElegir({producto, variante}), filtro(p, v) → bool, multiple:false }
   */
  function chooseVariant(op) {
    op = op || {};
    var PER_PAGE = 40,
      page = 0;
    var m = ui.modal({
      titulo: op.titulo || LP.t("com.c") + " " + LP.voc("producto"),
      tam: "grande",
      contenido: [
        dom(
          "div",
          { class: "fila fila-busqueda", style: "flex-wrap:nowrap" },
          dom(
            "div",
            { class: "buscador", style: "flex:1" },
            IC.buscar,
            dom("input", {
              type: "search",
              id: "ev-q",
              placeholder: LP.t("com.k"),
              autocomplete: "off",
              "data-autofocus": "",
            })
          ),
          dom(
            "select",
            { class: "chip", id: "ev-cat", "aria-label": LP.t("com.l") },
            ui.opciones(LP.datos.config().categorias, "", LP.t("com.m"))
          )
        ),
        dom("div", { id: "ev-lista", class: "lista-filas mt" }),
        dom("div", { id: "ev-pag", class: "paginador" }),
      ],
      botones: [{ texto: LP.t("app.a") }],
    });
    function rows() {
      var q = m.el.querySelector("#ev-q").value,
        cat = m.el.querySelector("#ev-cat").value,
        r = [];
      LP.datos.productos().forEach(function (p) {
        if (cat && p.categoria !== cat) return;
        p.variantes.forEach(function (v) {
          if (op.filtro && !op.filtro(p, v)) return;
          if (q && !U.coincide(p.nombre + " " + v.tamano + " " + v.sabor + " " + v.sku + " " + p.categoria, q)) return;
          r.push({ producto: p, variante: v });
        });
      });
      return r;
    }
    function paint() {
      var r = rows();
      var pages = Math.max(1, Math.ceil(r.length / PER_PAGE));
      if (page >= pages) page = pages - 1;
      var chunk = r.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
      dom.fill(
        m.el.querySelector("#ev-lista"),
        chunk.length
          ? chunk.map(function (x) {
              return dom(
                "button",
                { type: "button", class: "fila-lista", "data-v": x.variante.id },
                dom(
                  "div",
                  { class: "crece" },
                  dom("div", { class: "nombre-fila" }, x.producto.nombre),
                  dom(
                    "div",
                    { class: "sub" },
                    variantLabel(x.variante),
                    (x.variante.unidades ? " · " + x.variante.unidades + " u" : "") + " · ",
                    x.producto.categoria
                  )
                ),
                dom(
                  "div",
                  { class: "derecha" },
                  dom("div", null, priceNode(x.variante)),
                  dom("div", { class: "sub" }, stockText(x.variante))
                )
              );
            })
          : ui.vacio(LP.t("com.n"), LP.t("com.o"))
      );
      dom.fill(
        m.el.querySelector("#ev-pag"),
        pages > 1
          ? [
              dom(
                "button",
                { type: "button", class: "btn btn-chico", "data-p": "-1", disabled: page === 0 },
                LP.t("com.p")
              ),
              dom(
                "span",
                { class: "sub" },
                LP.t("fx.pagina", { a: page + 1, b: pages }) + " · ",
                r.length,
                " " + LP.t("com.1z")
              ),
              dom(
                "button",
                { type: "button", class: "btn btn-chico", "data-p": "1", disabled: page >= pages - 1 },
                LP.t("com.r")
              ),
            ]
          : null
      );
    }
    m.el.querySelector("#ev-q").addEventListener(
      "input",
      U.debounce(function () {
        page = 0;
        paint();
      }, 120)
    );
    m.el.querySelector("#ev-cat").addEventListener("change", function () {
      page = 0;
      paint();
    });
    ui.al(m.el, "click", "[data-p]", function (b) {
      page += +b.getAttribute("data-p");
      paint();
      m.el.querySelector(".modal-cuerpo").scrollTop = 0;
    });
    ui.al(m.el, "click", "[data-v]", function (b) {
      var x = LP.datos.variante(b.getAttribute("data-v"));
      m.cerrar();
      if (op.alElegir) op.alElegir(x);
    });
    paint();
    return m;
  }

  /* ---------------- Point of Sale selector: size → flavor → quantity ---------------- */
  /**
   * op = { clienteId, alAgregar({producto, variante, cajas, precio, especial}) }
   * If the variant has no price (sinPrecio) it must be typed.
   * If the price is "From" it's highlighted so it gets confirmed.
   */
  function variantSelector(p, op) {
    var activeOnes = p.variantes.filter(function (v) {
      return v.activo !== false;
    });
    if (!activeOnes.length) {
      ui.toast(LP.t("com.s") + " " + LP.voc("producto") + " " + LP.t("com.t"), { tipo: "aviso", titulo: p.nombre });
      return;
    }
    // Group by size (if the same size comes with different units per case, they're split)
    var groups = [],
      byKey = {};
    activeOnes.forEach(function (v) {
      var dupUnits = activeOnes.some(function (o) {
        return o !== v && o.tamano === v.tamano && o.sabor === v.sabor && o.unidades !== v.unidades;
      });
      var key = v.tamano + "|" + (dupUnits ? v.unidades : "");
      if (!byKey[key]) {
        byKey[key] = {
          clave: key,
          etiqueta: (v.tamano || LP.t("com.2")) + (dupUnits && v.unidades ? " · " + v.unidades + " u" : ""),
          variantes: [],
        };
        groups.push(byKey[key]);
      }
      byKey[key].variantes.push(v);
    });
    var groupSel = groups.length === 1 ? groups[0] : null;
    var varSel = groupSel && groupSel.variantes.length === 1 ? groupSel.variantes[0] : null;
    // Flat list: the presentation is already chosen, only cases and price are asked for
    var fixed = !!(op.variante && activeOnes.indexOf(op.variante) >= 0);
    if (fixed) {
      varSel = op.variante;
      groupSel = groups.filter(function (g) {
        return g.variantes.indexOf(varSel) >= 0;
      })[0];
    }
    var boxes = 1;

    var m = ui.modal({
      titulo: fixed ? [p.nombre, varSel.tamano, varSel.sabor].filter(Boolean).join(" · ") : p.nombre,
      tam: "grande",
      contenido: dom("div", { id: "sv-cuerpo" }),
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("com.u"),
          clase: "btn-primario btn-grande",
          id: "sv-agregar",
          accion: function (el) {
            return add(el);
          },
        },
      ],
    });
    var body = m.el.querySelector("#sv-cuerpo");

    function currentPrice() {
      if (!varSel) return null;
      return LP.datos.precioPara(op.clienteId, varSel.id);
    }

    function paint() {
      var h = [];
      if (!fixed)
        h.push(
          dom("p", { class: "seccion-titulo" }, LP.t("com.v")),
          dom(
            "div",
            { class: "opciones-variante" },
            groups.map(function (g, i) {
              var prices = g.variantes
                .filter(function (v) {
                  return !v.sinPrecio;
                })
                .map(function (v) {
                  return v.precio;
                });
              var det = prices.length ? U.dinero(Math.min.apply(null, prices)) : LP.t("com.3");
              return dom(
                "button",
                { type: "button", class: "opcion-var" + (g === groupSel ? " activo" : ""), "data-g": i },
                dom("span", { class: "ov-nombre" }, g.etiqueta),
                dom(
                  "span",
                  { class: "ov-det" },
                  g.variantes.length > 1
                    ? LP.util.plural(g.variantes.length, LP.t("pl.sabor"), LP.t("pl.sabores")) + " · "
                    : "",
                  det
                )
              );
            })
          )
        );
      if (!fixed && groupSel && (groupSel.variantes.length > 1 || groupSel.variantes[0].sabor)) {
        h.push(
          dom("p", { class: "seccion-titulo mt" }, LP.t("com.w")),
          dom(
            "div",
            { class: "opciones-variante" },
            groupSel.variantes.map(function (v) {
              var pp = LP.datos.precioPara(op.clienteId, v.id);
              return dom(
                "button",
                { type: "button", class: "opcion-var" + (v === varSel ? " activo" : ""), "data-v": v.id },
                dom("span", { class: "ov-nombre" }, v.sabor || LP.t("alm.1d")),
                dom("span", { class: "ov-det" }, priceNode(v, pp.especial ? pp.precio : undefined), " · ", stockText(v))
              );
            })
          )
        );
      }
      if (varSel) {
        var pa = currentPrice();
        var missing = varSel.sinPrecio && !pa.especial;
        h.push(
          dom(
            "div",
            { class: "rejilla r2 mt" },
            dom(
              "div",
              null,
              dom("p", { class: "seccion-titulo" }, LP.voc("unidad", { plural: true, mayus: true })),
              dom(
                "div",
                { class: "cant-grande" },
                dom(
                  "button",
                  { type: "button", "data-c": "-1", "aria-label": LP.t("com.menos", { u: LP.voc("unidad") }) },
                  IC.menos
                ),
                dom("input", {
                  type: "text",
                  inputmode: "numeric",
                  pattern: "[0-9]*",
                  id: "sv-cajas",
                  value: boxes,
                  "aria-label": LP.voc("unidad", { plural: true, mayus: true }),
                }),
                dom(
                  "button",
                  { type: "button", "data-c": "1", "aria-label": LP.t("com.mas", { u: LP.voc("unidad") }) },
                  IC.mas
                )
              ),
              dom(
                "div",
                { class: "teclado mt-s" },
                [1, 2, 3, 4, 5, 6, 7, 8, 9, "borrar", 0, "+10"].map(function (k) {
                  return dom(
                    "button",
                    { type: "button", "data-k": k, "aria-label": k === "borrar" ? LP.t("com.borrarUltimo") : null },
                    k === "borrar" ? IC.borrarUltimo : k
                  );
                })
              )
            ),
            dom(
              "div",
              null,
              dom("p", { class: "seccion-titulo" }, LP.t("com.y") + " " + LP.voc("unidad")),
              dom(
                "div",
                { class: "campo" },
                dom(
                  "div",
                  { class: "entrada-dinero" + (missing ? " resaltar-precio" : "") },
                  dom("input", {
                    type: "text",
                    inputmode: "decimal",
                    id: "sv-precio",
                    value: missing ? "" : U.centsToText(pa.precio),
                    placeholder: "0.00",
                    "aria-label": LP.t("com.pxu", { u: LP.voc("unidad") }),
                    readonly: !LP.permisos.puede("venta:cambiar_precio") && !missing,
                    "data-precio-fijo": !LP.permisos.puede("venta:cambiar_precio") && !missing ? "" : null,
                    title: !LP.permisos.puede("venta:cambiar_precio") && !missing ? LP.t("com.pfijo") : null,
                  })
                ),
                missing
                  ? dom(
                      "div",
                      {
                        class: "aviso-caja aviso mt-s",
                        "data-aviso-sin-lista": LP.permisos.puede("venta:cambiar_precio") ? null : "",
                      },
                      IC.alerta,
                      dom(
                        "span",
                        null,
                        LP.permisos.puede("venta:cambiar_precio")
                          ? LP.t("com.s") +
                              " " +
                              LP.voc("producto") +
                              " " +
                              LP.t("com.z") +
                              " " +
                              LP.t("com.10") +
                              " " +
                              LP.voc("unidad") +
                              " " +
                              LP.t("com.11")
                          : LP.t("psl.linea", { p: LP.voc("producto") })
                      )
                    )
                  : null,
                pa.especial
                  ? dom("div", { class: "aviso-caja info mt-s" }, LP.t("com.14") + " " + LP.voc("cliente") + ".")
                  : null
              ),
              dom(
                "div",
                { class: "mt" },
                dom("div", { class: "sub" }, LP.t("com.15")),
                dom("div", { class: "negrita" }, LP.datos.descripcion(p, varSel)),
                LP.pers.modulo("inventario")
                  ? dom("div", { class: "sub" }, LP.t("com.16") + " ", stockText(varSel))
                  : null
              ),
              dom(
                "div",
                { class: "mt" },
                dom("div", { class: "sub" }, LP.t("com.17")),
                dom("div", { id: "sv-sub", class: "negrita azul num", style: "font-size:1.5rem" })
              )
            )
          )
        );
      } else {
        h.push(
          dom(
            "p",
            { class: "mt sub", id: "sv-falta" },
            LP.t("com.18") + " " + (groupSel ? LP.t("com.19") : LP.t("com.1a")) + " " + LP.t("com.1b")
          )
        );
      }
      dom.fill(body, h);
      updateSub();
    }
    function updateSub() {
      var s = body.querySelector("#sv-sub");
      if (!s) return;
      var pr = U.aCentavos(body.querySelector("#sv-precio").value);
      var n = U.toInteger(body.querySelector("#sv-cajas").value) || 0;
      s.textContent = pr === null ? "—" : U.dinero(pr * n);
    }
    function putBoxes(n) {
      boxes = Math.max(0, Math.min(99999, n));
      var i = body.querySelector("#sv-cajas");
      if (i) i.value = boxes;
      updateSub();
    }
    ui.al(body, "click", "[data-g]", function (b) {
      groupSel = groups[+b.getAttribute("data-g")];
      varSel = groupSel.variantes.length === 1 ? groupSel.variantes[0] : null;
      paint();
    });
    ui.al(body, "click", "[data-v]", function (b) {
      varSel = groupSel.variantes.filter(function (v) {
        return v.id === b.getAttribute("data-v");
      })[0];
      paint();
      var pr = body.querySelector("#sv-precio");
      if (pr && !pr.value) pr.focus();
    });
    ui.al(body, "click", "[data-c]", function (b) {
      putBoxes((U.toInteger(body.querySelector("#sv-cajas").value) || 0) + +b.getAttribute("data-c"));
    });
    var justOpened = true;
    ui.al(body, "click", "[data-k]", function (b) {
      var k = b.getAttribute("data-k"),
        act = String(body.querySelector("#sv-cajas").value || "");
      if (k === "borrar") {
        putBoxes(U.toInteger(act.slice(0, -1)) || 0);
        justOpened = false;
        return;
      }
      if (k === "+10") {
        putBoxes((U.toInteger(act) || 0) + 10);
        justOpened = false;
        return;
      }
      // the first number tapped replaces the initial 1
      putBoxes(U.toInteger((justOpened ? "" : act) + k) || 0);
      justOpened = false;
    });
    body.addEventListener("keydown", function (ev) {
      // Enter confirms, as in the dialog that edits a line
      if (ev.key !== "Enter" || ev.target.tagName !== "INPUT") return;
      ev.preventDefault();
      m.el.querySelector("#sv-agregar").click();
    });
    body.addEventListener("input", function (ev) {
      if (ev.target.id === "sv-cajas") {
        boxes = U.toInteger(ev.target.value) || 0;
        justOpened = false;
      }
      updateSub();
    });

    function add(el) {
      if (!varSel) {
        var hint = body.querySelector("#sv-falta");
        hint.className = "mt campo-error";
        hint.setAttribute("role", "alert");
        body.querySelector(groupSel ? "[data-v]" : "[data-g]").focus();
        return false;
      }
      clearErrors(body);
      var boxesField = body.querySelector("#sv-cajas"),
        n = U.toInteger(boxesField.value);
      if (!n || n < 1) {
        markError(
          boxesField,
          LP.t("com.1c") + " " + LP.voc("unidad", { plural: true }) + " " + LP.t("com.1d"),
          boxesField.closest(".cant-grande").parentNode
        );
        return false;
      }
      var price = U.aCentavos(body.querySelector("#sv-precio").value);
      if (price === null || price <= 0) {
        markError(body.querySelector("#sv-precio"), LP.t("com.10") + " " + LP.voc("unidad") + ".");
        return false;
      }
      var pa = currentPrice();
      op.alAgregar({
        producto: p,
        variante: varSel,
        cajas: n,
        precio: price,
        especial: pa.especial && price === pa.precio,
        precioLista: varSel.precio,
      });
    }
    paint();
    if (fixed) {
      var pf = body.querySelector("#sv-precio");
      if (pf && !pf.value) pf.focus();
    }
    return m;
  }

  /* ---------------- Firma ---------------- */
  /**
   * Large canvas for signing with a finger.
   * op = { titulo, nombre, alConfirmar(dataURL, nombre) }
   * Saved as a small black and white PNG, trimmed to the strokes: with the empty canvas around it, the receipt printed
   * lines thinner than one dot of the thermal head. Max 400 × 1200 px, the server's limit.
   */
  function signature(op) {
    op = op || {};
    var strokes = 0;
    var m = ui.modal({
      titulo: op.titulo || LP.t("com.1e"),
      tam: "completo",
      fijo: true,
      contenido: [
        dom(
          "div",
          { class: "campo mb" },
          dom("label", { for: "fi-nombre" }, LP.t("com.1f")),
          dom("input", { id: "fi-nombre", type: "text", value: op.nombre || "", autocomplete: "off" })
        ),
        dom("canvas", { class: "firma-lienzo", id: "fi-lienzo", "aria-label": LP.t("com.1g") }),
        dom("p", { class: "sub mt-s centro" }, LP.t("com.1h")),
      ],
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("com.borrar"),
          accion: function () {
            clear();
            return false;
          },
        },
        {
          texto: LP.t("com.1i"),
          clase: "btn-primario",
          id: "fi-ok",
          accion: function (el) {
            if (!strokes) {
              ui.toast(LP.t("com.1j"), { tipo: "aviso" });
              return false;
            }
            op.alConfirmar(exportIt(), el.querySelector("#fi-nombre").value.trim());
          },
        },
      ],
    });
    var cv = m.el.querySelector("#fi-lienzo"),
      ctx = cv.getContext("2d");
    function adjust() {
      var r = cv.getBoundingClientRect(),
        dpr = window.devicePixelRatio || 1;
      cv.width = Math.max(1, Math.round(r.width * dpr));
      cv.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#000";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, r.width, r.height);
    }
    var ink = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    function mark(p) {
      ink.x0 = Math.min(ink.x0, p.x);
      ink.y0 = Math.min(ink.y0, p.y);
      ink.x1 = Math.max(ink.x1, p.x);
      ink.y1 = Math.max(ink.y1, p.y);
    }
    function clear() {
      strokes = 0;
      ink = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      adjust();
    }
    var drawing = false,
      last = null;
    function pos(ev) {
      var r = cv.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    }
    cv.addEventListener("pointerdown", function (ev) {
      ev.preventDefault();
      drawing = true;
      last = pos(ev);
      mark(last);
      strokes++;
      try {
        cv.setPointerCapture(ev.pointerId);
      } catch (e) {
        /* nada */
      }
      ctx.beginPath();
      ctx.arc(last.x, last.y, 1.5, 0, Math.PI * 2);
      ctx.fillStyle = "#000";
      ctx.fill();
    });
    cv.addEventListener("pointermove", function (ev) {
      if (!drawing) return;
      ev.preventDefault();
      var p = pos(ev);
      mark(p);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last = p;
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (t) {
      cv.addEventListener(t, function () {
        drawing = false;
      });
    });
    function exportIt() {
      var r = cv.getBoundingClientRect(),
        dpr = cv.width / r.width,
        margin = 8;
      // the minimum keeps a dot or a short initial from being blown up to the full height of the receipt's space
      function side(from, to, min, max) {
        var a = Math.max(0, from - margin),
          b = Math.min(max, to + margin),
          size = Math.min(max, Math.max(min, b - a));
        return { from: Math.max(0, Math.min(max - size, (a + b - size) / 2)), size: size };
      }
      var h = side(ink.x0, ink.x1, 160, r.width),
        v = side(ink.y0, ink.y1, 80, r.height);
      var scale = Math.min(dpr, 400 / h.size, 1200 / v.size);
      var width = Math.max(1, Math.round(h.size * scale)),
        height = Math.max(1, Math.round(v.size * scale));
      var c2 = document.createElement("canvas");
      c2.width = width;
      c2.height = height;
      var x = c2.getContext("2d");
      x.fillStyle = "#fff";
      x.fillRect(0, 0, width, height);
      x.drawImage(cv, h.from * dpr, v.from * dpr, h.size * dpr, v.size * dpr, 0, 0, width, height);
      return c2.toDataURL("image/png");
    }
    setTimeout(adjust, 30);
    return m;
  }

  /* ---------------- Paginador sencillo ---------------- */
  function paginator(page, total, perPage) {
    var pages = Math.ceil(total / perPage);
    if (pages <= 1) return null;
    return dom(
      "div",
      { class: "paginador" },
      dom(
        "button",
        { type: "button", class: "btn btn-chico", "data-pagina": page - 1, disabled: page <= 0 },
        LP.t("com.p")
      ),
      dom("span", { class: "sub" }, LP.t("fx.pagina", { a: page + 1, b: pages }) + " · ", total),
      dom(
        "button",
        { type: "button", class: "btn btn-chico", "data-pagina": page + 1, disabled: page >= pages - 1 },
        LP.t("com.r")
      )
    );
  }

  /** A customer's external links */
  function mapUrl(c) {
    var d = [c.direccion, c.ciudad, c.estado, c.cp].filter(Boolean).join(", ");
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(d);
  }
  function urlWhatsApp(tel) {
    var d = U.digitsOnly(tel);
    if (d.length === 10) d = "1" + d;
    return "https://wa.me/" + d;
  }

  /* ---------------- Sample material (Routero: generic, device only) ---------------- */
  /** "Sample" badge for a sale, collection, product or customer with demo:true. */
  function testBadge(x) {
    return x && x.demo ? [" ", dom("span", { class: "insignia neutro", title: LP.t("com.1k") }, LP.t("com.1l"))] : null;
  }
  /** Home: "your company is empty" (with the sample material button) or the notice that sample material is being shown. Only in Routero companies. Returns the element, or null. */
  function testBlock() {
    var D = LP.datos;
    if (!D.companySpace || !D.companySpace() || (LP.permisos && !LP.permisos.puede("config:demo"))) return null;
    function create(tag, className, textValue) {
      var e = document.createElement(tag);
      if (className) e.className = Array.isArray(className) ? className.join(" ") : className;
      if (textValue !== undefined) e.textContent = textValue;
      return e;
    }
    function button(className, action, texto) {
      var b = create("button", className, texto);
      b.type = "button";
      b.setAttribute("data-mp", action);
      return b;
    }
    if (D.hayDemo()) {
      var notice = create("div", ["aviso-caja", "aviso", "mb"]),
        text = create("span"),
        bold = create("b", "", LP.t("com.1m"));
      notice.id = "mp-aviso";
      text.style.flex = "1";
      text.append(bold, " " + LP.t("com.1n"));
      notice.append(
        LP.ui.iconSvg(LP.ui.TOAST_SHAPES.aviso, 20),
        text,
        button("btn btn-chico", "borrar", LP.t("com.1o"))
      );
      return notice;
    }
    var vacia =
      !D.productos().length &&
      !D.ventas().length &&
      D.clientes().every(function (c) {
        return c.id === "CL-0000";
      });
    if (!vacia) return null;
    var card = create("div", "tarjeta mb"),
      buttons = create("div", "grupo-botones");
    function add(className, href, voc) {
      var a = create("a", className, LP.t("com.1r") + " " + LP.voc(voc, { art: "un" }));
      a.setAttribute("href", href);
      buttons.appendChild(a);
    }
    card.id = "mp-vacia";
    if (LP.permisos.puede("catalogo:editar")) add("btn btn-primario", "#/catalogo/nuevo", "producto");
    if (LP.permisos.puede("clientes:editar")) add("btn", "#/clientes/nuevo", "cliente");
    buttons.appendChild(button("btn", "cargar", LP.t("com.1s")));
    card.append(create("h3", "", LP.t("com.1p")), create("p", "sub", LP.t("com.1q")), buttons);
    return card;
  }
  /** Actions for the bloquePrueba() buttons and for Settings. */
  function testAction(what) {
    var D = LP.datos,
      ui = LP.ui;
    if (what === "cargar") {
      if (D.cargarDemo()) {
        ui.toast(LP.t("com.1t"));
        ui.refrescar();
      } else ui.toast(LP.t("com.1u"), { tipo: "info", titulo: LP.t("com.1v") });
      return Promise.resolve();
    }
    return ui
      .confirmar(LP.t("com.1w"), { titulo: LP.t("com.1o"), textoSi: LP.t("com.1o"), peligro: true })
      .then(function (yes) {
        if (yes) {
          D.deleteDemo();
          ui.toast(LP.t("com.1x"));
          ui.refrescar();
        }
      });
  }
  function bindTest(el) {
    LP.ui.al(el, "click", "[data-mp]", function (b) {
      testAction(b.getAttribute("data-mp"));
    });
  }

  /* ---------------- Empty states and field errors (DOM calls only) ---------------- */

  var SVG_NS = "http://www.w3.org/2000/svg";
  /** Line shapes (24x24 grid) for the empty-state illustrations; drawn inside a tinted circle. */
  var EMPTY_SHAPES = {
    caja: [
      ["path", { d: "M4 8l8-4 8 4-8 4z" }],
      ["path", { d: "M4 8v8l8 4 8-4V8" }],
      ["path", { d: "M12 12v8" }],
    ],
    persona: [
      ["circle", { cx: "12", cy: "8", r: "3.5" }],
      ["path", { d: "M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" }],
    ],
    recibo: [
      ["path", { d: "M6 3h12v18l-3-2-3 2-3-2-3 2z" }],
      ["path", { d: "M9 8h6M9 12h6" }],
    ],
    camion: [
      ["path", { d: "M3 6h11v10H3z" }],
      ["path", { d: "M14 10h4l3 3v3h-7" }],
      ["circle", { cx: "7", cy: "17.5", r: "1.8" }],
      ["circle", { cx: "17", cy: "17.5", r: "1.8" }],
    ],
    monedas: [
      ["ellipse", { cx: "12", cy: "7", rx: "6", ry: "3" }],
      ["path", { d: "M6 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7" }],
      ["path", { d: "M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5" }],
    ],
    grafica: [
      ["path", { d: "M4 20h16" }],
      ["path", { d: "M7 20v-6M12 20V6M17 20v-9" }],
    ],
    buscar: [
      ["circle", { cx: "11", cy: "11", r: "6" }],
      ["path", { d: "M20 20l-4.5-4.5" }],
    ],
  };
  /** 64x64 illustration: a soft tinted circle with a 2px round-capped line icon inside. */
  function emptyIcon(name) {
    var s = document.createElementNS(SVG_NS, "svg"),
      g = document.createElementNS(SVG_NS, "g"),
      background = document.createElementNS(SVG_NS, "circle");
    s.setAttribute("viewBox", "0 0 64 64");
    s.setAttribute("width", "64");
    s.setAttribute("height", "64");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    s.setAttribute("class", "vacio-icono" + (name === "buscar" ? " vacio-icono-info" : ""));
    background.setAttribute("cx", "32");
    background.setAttribute("cy", "32");
    background.setAttribute("r", "32");
    background.setAttribute("class", "vacio-fondo");
    g.setAttribute("transform", "translate(16 16)");
    g.setAttribute("fill", "none");
    g.setAttribute("stroke", "currentColor");
    g.setAttribute("stroke-width", "2");
    g.setAttribute("stroke-linecap", "round");
    g.setAttribute("stroke-linejoin", "round");
    (EMPTY_SHAPES[name] || EMPTY_SHAPES.caja).forEach(function (f) {
      var e = document.createElementNS(SVG_NS, f[0]);
      Object.keys(f[1]).forEach(function (k) {
        e.setAttribute(k, f[1][k]);
      });
      g.appendChild(e);
    });
    s.append(background, g);
    return s;
  }
  /**
   * Friendly empty state. op = { icono, titulo, texto, accion:{texto, al, href, clase}, secundaria:{texto, al} }.
   * Returns a DOM element (.vacio). The primary action is a button, or a link when it has href.
   */
  function empty(op) {
    var el = document.createElement("div"),
      t = document.createElement("h3"),
      actions = document.createElement("div");
    el.className = "vacio vacio-amable";
    el.append(emptyIcon(op.icono));
    t.textContent = op.titulo;
    el.append(t);
    if (op.texto) {
      var p = document.createElement("p");
      p.className = "sub";
      p.textContent = op.texto;
      el.append(p);
    }
    actions.className = "vacio-acciones";
    [op.accion, op.secundaria].forEach(function (a, i) {
      if (!a) return;
      var b = document.createElement(a.href ? "a" : "button");
      if (a.href) b.href = a.href;
      else b.type = "button";
      b.className = "btn " + (a.clase || (i === 0 ? "btn-primario" : ""));
      b.textContent = a.texto;
      if (a.al) b.addEventListener("click", a.al);
      actions.append(b);
    });
    if (actions.childNodes.length) el.append(actions);
    return el;
  }
  /** Empty list: `nuevo` ({icono, titulo, texto, accion}) on first use, or "no results" with Clear filters when `filtrado`. */
  function emptyListing(filtered, newOne, clear) {
    if (!filtered) return empty(newOne);
    return empty({
      icono: "buscar",
      titulo: LP.t("vacio.sinResultados.t"),
      texto: LP.t("vacio.sinResultados.x"),
      secundaria: { texto: LP.t("vacio.limpiar"), al: clear },
    });
  }
  /** A row of "?" help buttons for a whole screen: items = [[clave, texto], ...] (texto = visible label and dialog title). */
  function hintsRow(items) {
    var row = document.createElement("div");
    row.className = "fila-ayudas";
    items.forEach(function (it) {
      var label = document.createElement("span"),
        box = document.createElement("div");
      label.className = "etiqueta";
      label.textContent = it[1];
      box.className = "etiqueta-ayuda";
      box.append(label, ui.ayuda(it[0], it[1]));
      row.append(box);
    });
    return row;
  }
  /** Writes the message under a field: aria-invalid + aria-describedby to a .campo-error line (appended to `donde` or the field's .campo). */
  function putError(input, message, where) {
    if (!input.id) input.id = "campo-" + Math.random().toString(36).slice(2, 8);
    var id = input.id + "-err",
      box = where || input.closest(".campo") || input.parentNode,
      msg = document.getElementById(id);
    if (!msg) {
      msg = document.createElement("small");
      msg.id = id;
      msg.className = "campo-error";
      box.append(msg);
    }
    msg.textContent = message;
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", id);
    return msg;
  }
  /** Shows an inline message under a field and focuses the first invalid one: for a save that was refused. */
  function markError(input, message, where) {
    var msg = putError(input, message, where);
    // the first invalid field (in page order) takes the focus and scrolls into view
    var root = input.closest("form, .modal") || document;
    var first = root.querySelector('[aria-invalid="true"]');
    if (first) {
      var d = first.closest("details");
      if (d) d.open = true;
      if (first.scrollIntoView) first.scrollIntoView({ block: "center" });
      first.focus({ preventScroll: true });
    }
    return msg;
  }
  /** Same as marcarError, finding the field by its name="" inside the form. Returns false when there is no such field. */
  function fieldError(form, name, message) {
    var i = form.querySelector('[name="' + name + '"]');
    if (!i) return false;
    markError(i, message);
    return true;
  }
  /** Removes one field's inline error. */
  function clearError(input) {
    var msg = document.getElementById(input.id + "-err");
    if (msg) msg.remove();
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
  }

  /* ---------------- Leaving a field (every form, one place) ----------------
     The person types an amount, a phone or an email their own way: on leaving the field it is shown tidied up, so they see what was
     understood, and what can't be understood is said there and then, not after Save. An empty field never complains here (it may be
     optional, or not reached yet) and the focus is never taken away. As soon as a marked field changes, its message goes. */
  var LEAVING = [
    {
      selector: ".entrada-dinero input, input[data-dinero]",
      tidy: function (v) {
        var c = U.aCentavos(v);
        return c === null ? null : U.centsToText(c);
      },
      message: "campo.monto",
    },
    {
      selector: 'input[inputmode="tel"]',
      tidy: function (v) {
        return U.digitsOnly(v).length < 10 ? null : U.formatoTelefono(v);
      },
      message: "cli.14",
    },
    {
      selector: 'input[type="email"]',
      tidy: function (v) {
        return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v : null;
      },
      message: "login.x",
    },
    {
      selector: 'input[name="cp"]',
      tidy: function (v) {
        return /^\d{5}$/.test(v) ? v : null;
      },
      message: "cli.16",
    },
  ];
  /* While the mouse button is down, a message that appears would move the button the person is pressing and the click would be lost:
     it waits for the release. */
  var pressing = false;
  ["pointerdown", "pointerup", "pointercancel"].forEach(function (n) {
    document.addEventListener(
      n,
      function () {
        pressing = n === "pointerdown";
      },
      true
    );
  });
  document.addEventListener("focusout", function (ev) {
    var i = ev.target;
    if (!i || i.tagName !== "INPUT" || i.readOnly || !i.isConnected) return;
    var typed = i.value.trim(),
      rule = LEAVING.filter(function (r) {
        return i.matches(r.selector);
      })[0];
    if (!rule || !typed) return;
    var tidied = rule.tidy(typed);
    if (tidied !== null) {
      if (tidied !== i.value) i.value = tidied;
      return;
    }
    function say() {
      if (i.isConnected && i.value.trim() === typed && i.getAttribute("aria-invalid") !== "true")
        putError(i, LP.t(rule.message));
    }
    if (!pressing) say();
    else
      document.addEventListener(
        "pointerup",
        function () {
          setTimeout(say, 0); // after the click this release produces
        },
        { once: true }
      );
  });
  document.addEventListener("input", function (ev) {
    var i = ev.target;
    if (i && i.getAttribute && i.getAttribute("aria-invalid") === "true" && document.getElementById(i.id + "-err"))
      clearError(i);
  });

  /** Removes every inline error inside a form (or container). */
  function clearErrors(form) {
    form.querySelectorAll(".campo-error").forEach(function (m) {
      m.remove();
    });
    form.querySelectorAll('[aria-invalid="true"]').forEach(function (i) {
      i.removeAttribute("aria-invalid");
      i.removeAttribute("aria-describedby");
    });
  }
  return {
    vacio: empty,
    filaAyudas: hintsRow,
    emptyListing: emptyListing,
    marcarError: markError,
    fieldError: fieldError,
    limpiarErrores: clearErrors,
    insigniaPrueba: testBadge,
    bloquePrueba: testBlock,
    testAction: testAction,
    enlazarPrueba: bindTest,
    etiquetaVariante: variantLabel,
    priceNode: priceNode,
    productPriceNode: productPriceNode,
    stockText: stockText,
    stockBadge: stockBadge,
    searchableText: searchableText,
    chooseCustomer: chooseCustomer,
    chooseVariant: chooseVariant,
    variantSelector: variantSelector,
    firma: signature,
    paginador: paginator,
    urlMapa: mapUrl,
    urlWhatsApp: urlWhatsApp,
  };
})();
