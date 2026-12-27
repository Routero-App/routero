/* =====================================================================
   25-inventory.js — Inventory and resource management
   Routes: #/inventario (stock) · /movimientos · /faltantes · /recursos
   Every in/out is recorded as a "movement" (LP.datos.movimientos()).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC,
    C = LP.comun;
  var PER_PAGE = 50;
  var TABS = LP.i18n.vivo(function () {
    return [
      ["existencias", LP.t("cat.1b")],
      ["movimientos", LP.t("inv.1")],
      ["faltantes", LP.t("inv.2")],
      ["recursos", LP.t("inv.3")],
    ];
  });
  var TYPES = LP.i18n.vivo(function () {
    return {
      entrada: [LP.t("inv.4"), "ok"],
      venta: [LP.t("sy.w"), "info"],
      ajuste: [LP.t("inv.5"), "aviso"],
      devolucion: [LP.t("inv.6"), "naranja"],
      anulacion: [LP.t("sy.y"), "neutro"],
      saldo: [LP.t("inv.saldo"), "neutro"],
    };
  });
  var fx = { q: "", cat: "", solo: "" },
    pageX = 0;
  var fm = { q: "", tipo: "", desde: "", hasta: "" },
    pageM = 0;

  LP.pantallas.inventario = {
    render: function (el, args) {
      var tab = args[0] || "existencias";
      ui.encabezado(
        LP.t("sy.12"),
        LP.t("inv.7") + " " + LP.voc("unidad", { plural: true }) + " " + LP.t("inv.8"),
        [
          dom(
            "button",
            { type: "button", class: "btn btn-primario", "data-a": "recibir" },
            IC.descargar,
            LP.t("inv.9")
          ),
          dom("button", { type: "button", class: "btn", "data-a": "ajuste" }, LP.t("inv.a")),
          dom("button", { type: "button", class: "btn", "data-a": "devolucion" }, LP.t("inv.6")),
        ],
        function (b, a) {
          if (a === "recibir") receive();
          else if (a === "ajuste") setting();
          else if (a === "devolucion") refund();
        }
      );
      dom.fill(el, [
        dom(
          "div",
          { class: "pestanas", role: "tablist" },
          TABS.map(function (p) {
            return dom(
              "button",
              { type: "button", role: "tab", class: p[0] === tab ? "activo" : "", "data-tab": p[0] },
              p[1]
            );
          })
        ),
        dom("div", { id: "inv-cuerpo" }),
      ]);
      ui.al(el, "click", "[data-tab]", function (b) {
        ui.ir("inventario/" + b.getAttribute("data-tab"));
      });
      var body = el.querySelector("#inv-cuerpo");
      if (tab === "movimientos") movements(body);
      else if (tab === "faltantes") missingOnes(body);
      else if (tab === "recursos") resources(body);
      else stock(body);
    },
  };

  /* ---------------- Existencias ---------------- */
  function stock(el) {
    var cfg = D.config();
    var totalValue = 0,
      totalBoxes = 0;
    D.productos().forEach(function (p) {
      p.variantes.forEach(function (v) {
        var e = v.existencias || 0;
        if (e > 0) {
          totalBoxes += e;
          if (v.costo) totalValue += e * v.costo;
        }
      });
    });
    dom.fill(el, [
      D.inventoryControl() ? null : dom("div", { class: "aviso-caja info mb" }, LP.t("inv.b")),
      dom(
        "div",
        { class: "rejilla r3 mb" },
        dom(
          "div",
          { class: "tarjeta indicador" },
          dom("span", { class: "etq" }, LP.t("inv.c")),
          dom("span", { class: "valor" }, totalBoxes)
        ),
        dom(
          "div",
          { class: "tarjeta indicador col-costo" },
          dom("span", { class: "etq" }, LP.t("inv.d")),
          dom("span", { class: "valor" }, U.dinero(totalValue)),
          dom("span", { class: "det" }, LP.t("inv.e"))
        ),
        dom(
          "a",
          { class: "tarjeta indicador", href: "#/inventario/faltantes" },
          dom("span", { class: "etq" }, LP.t("inv.f")),
          dom("span", { class: "valor" + (D.faltantes().length ? " ambar" : "") }, D.faltantes().length)
        )
      ),
      dom(
        "div",
        { class: "fila", style: "flex-wrap:nowrap" },
        dom(
          "div",
          { class: "buscador", style: "flex:1" },
          IC.buscar,
          dom("input", { type: "search", id: "ix-q", placeholder: LP.t("inv.g"), value: fx.q })
        )
      ),
      dom(
        "div",
        { class: "chips mt-s", id: "ix-f" },
        dom(
          "select",
          { class: "chip", "data-f": "cat", "aria-label": LP.t("com.l") },
          ui.opciones(cfg.categorias, fx.cat, LP.t("inv.h"))
        ),
        dom(
          "select",
          { class: "chip", "data-f": "solo", "aria-label": LP.t("login.n") },
          ui.opciones(
            [
              { v: "con", t: LP.t("lista.n") },
              { v: "bajo", t: LP.t("inv.i") },
              { v: "neg", t: LP.t("inv.j") },
            ],
            fx.solo,
            LP.t("inv.k")
          )
        )
      ),
      dom("div", { class: "tarjeta mt", id: "ix-tabla" }),
    ]);
    el.prepend(
      C.filaAyudas([
        ["invExistencias", LP.t("ayuda.invExistencias.t")],
        ["invMinimo", LP.t("ayuda.invMinimo.t")],
        ["invMovimientos", LP.t("ayuda.invMovimientos.t")],
      ])
    );
    function paint() {
      var r = [];
      D.productos().forEach(function (p) {
        if (fx.cat && p.categoria !== fx.cat) return;
        p.variantes.forEach(function (v) {
          if (v.activo === false || p.activo === false) return;
          var e = v.existencias || 0;
          if (fx.solo === "con" && e <= 0) return;
          var st = D.stockState(v);
          if (fx.solo === "bajo" && st !== "agotado" && st !== "bajo" && st !== "negativo") return;
          if (fx.solo === "neg" && e >= 0) return;
          if (fx.q && !U.coincide(p.nombre + " " + v.tamano + " " + v.sabor + " " + v.sku, fx.q)) return;
          r.push({ p: p, v: v });
        });
      });
      var chunk = r.slice(pageX * PER_PAGE, (pageX + 1) * PER_PAGE);
      dom.fill(
        el.querySelector("#ix-tabla"),
        r.length
          ? [
              dom("p", { class: "sub mb" }, U.plural(r.length, LP.t("lista.p"), LP.t("pl.presentaciones"))),
              dom(
                "div",
                { class: "tabla-env" },
                dom(
                  "table",
                  { class: "tabla" },
                  dom(
                    "thead",
                    null,
                    dom(
                      "tr",
                      null,
                      dom("th", null, LP.t("pers.c")),
                      dom("th", { class: "num" }, LP.t("cat.1b")),
                      dom("th", { class: "num ocultar-movil" }, LP.t("ini.p")),
                      dom("th", { class: "num ocultar-movil col-costo" }, LP.t("inv.l")),
                      dom("th", { class: "num ocultar-movil col-costo" }, LP.t("inv.m")),
                      dom("th", null, LP.t("asis.f")),
                      dom("th")
                    )
                  ),
                  dom(
                    "tbody",
                    null,
                    chunk.map(function (x) {
                      var e = x.v.existencias || 0;
                      var state = C.stockBadge(x.v);
                      return dom(
                        "tr",
                        null,
                        dom(
                          "td",
                          null,
                          dom("div", { class: "nombre-fila" }, x.p.nombre),
                          dom("div", { class: "sub" }, C.etiquetaVariante(x.v))
                        ),
                        dom("td", { class: "num negrita" + (e < 0 ? " rojo" : "") }, e),
                        dom("td", { class: "num ocultar-movil" }, x.v.minimo || 0),
                        dom("td", { class: "num ocultar-movil" }, x.v.costo ? U.dinero(x.v.costo) : "—"),
                        dom("td", { class: "num ocultar-movil" }, x.v.costo && e > 0 ? U.dinero(x.v.costo * e) : "—"),
                        dom("td", null, state),
                        dom(
                          "td",
                          null,
                          dom(
                            "button",
                            { type: "button", class: "btn btn-chico", "data-ajustar": x.v.id },
                            LP.t("inv.n")
                          )
                        )
                      );
                    })
                  )
                )
              ),
              C.paginador(pageX, r.length, PER_PAGE),
            ]
          : null
      );
      if (!r.length)
        el.querySelector("#ix-tabla").replaceChildren(
          C.emptyListing(
            !!(fx.q || fx.cat || fx.solo),
            { icono: "caja", titulo: LP.t("vacio.inv.t"), texto: LP.t("vacio.inv.x") },
            function () {
              fx.q = fx.cat = fx.solo = "";
              el.querySelector("#ix-q").value = "";
              el.querySelectorAll("#ix-f select").forEach(function (s) {
                s.value = "";
              });
              pageX = 0;
              paint();
            }
          )
        );
    }
    el.querySelector("#ix-q").addEventListener(
      "input",
      U.debounce(function (ev) {
        fx.q = ev.target.value;
        pageX = 0;
        paint();
      }, 150)
    );
    el.querySelector("#ix-f").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f");
      if (f) {
        fx[f] = ev.target.value;
        pageX = 0;
        paint();
      }
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      pageX = +b.getAttribute("data-pagina");
      paint();
    });
    ui.al(el, "click", "[data-ajustar]", function (b) {
      setting(D.variante(b.getAttribute("data-ajustar")));
    });
    paint();
  }

  /* ---------------- Receive goods (several lines) ---------------- */
  function receive() {
    var lines = [];
    var m = ui.modal({
      titulo: LP.t("inv.9"),
      tam: "grande",
      contenido: [
        dom(
          "div",
          { class: "campo" },
          dom("label", { for: "rm-nota" }, LP.t("inv.r")),
          dom("input", { id: "rm-nota", placeholder: LP.t("inv.s"), value: "" })
        ),
        dom(
          "div",
          { class: "fila-entre mt" },
          dom("p", { class: "seccion-titulo", style: "margin:0" }, LP.t("inv.t")),
          dom("button", { type: "button", class: "btn btn-azul", id: "rm-agregar" }, IC.mas, LP.t("inv.u"))
        ),
        dom("div", { id: "rm-lineas", class: "mt-s" }),
      ],
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("inv.v"),
          clase: "btn-primario",
          id: "rm-guardar",
          accion: function (el) {
            var valid = lines.filter(function (l) {
              return l.cajas > 0;
            });
            if (!valid.length) {
              ui.toast(LP.t("inv.w"), { tipo: "aviso" });
              return false;
            }
            D.recibirMercancia(valid, el.querySelector("#rm-nota").value.trim());
            ui.toast(
              LP.t("inv.x") +
                " " +
                U.plural(
                  valid.reduce(function (s, l) {
                    return s + l.cajas;
                  }, 0),
                  LP.t("pl.caja"),
                  LP.t("pl.cajas")
                )
            );
            ui.refrescar();
          },
        },
      ],
    });
    function paint() {
      var c = m.el.querySelector("#rm-lineas");
      dom.fill(
        c,
        lines.length
          ? dom(
              "div",
              { class: "tabla-env" },
              dom(
                "table",
                { class: "tabla tabla-variantes" },
                dom(
                  "thead",
                  null,
                  dom(
                    "tr",
                    null,
                    dom("th", null, LP.t("pers.c")),
                    dom("th", null, LP.t("pers.5")),
                    dom("th", { class: "col-costo" }, LP.t("inv.y")),
                    dom("th")
                  )
                ),
                dom(
                  "tbody",
                  null,
                  lines.map(function (l, i) {
                    var x = D.variante(l.varianteId);
                    return dom(
                      "tr",
                      null,
                      dom(
                        "td",
                        null,
                        dom("div", { class: "nombre-fila" }, x.producto.nombre),
                        dom(
                          "div",
                          { class: "sub" },
                          C.etiquetaVariante(x.variante),
                          " " + LP.t("inv.z") + " " + (x.variante.existencias || 0)
                        )
                      ),
                      dom(
                        "td",
                        { class: "c-num" },
                        dom("input", {
                          "data-i": i,
                          "data-k": "cajas",
                          inputmode: "numeric",
                          value: l.cajas || "",
                          "aria-label": LP.t("inv.caj"),
                        })
                      ),
                      dom(
                        "td",
                        { class: "c-dinero col-costo" },
                        dom("input", {
                          "data-i": i,
                          "data-k": "costo",
                          "data-dinero": "",
                          inputmode: "decimal",
                          value: l.costo !== null && l.costo !== undefined ? U.centsToText(l.costo) : "",
                          "aria-label": LP.t("inv.cost"),
                        })
                      ),
                      dom(
                        "td",
                        null,
                        dom(
                          "button",
                          { type: "button", class: "btn-icono peligro", "data-q": i, "aria-label": LP.t("inv.quit") },
                          IC.basura
                        )
                      )
                    );
                  })
                )
              )
            )
          : dom("p", { class: "sub" }, LP.t("inv.10"))
      );
    }
    m.el.querySelector("#rm-lineas").addEventListener("input", function (ev) {
      var i = ev.target.getAttribute("data-i");
      if (i === null) return;
      var l = lines[+i];
      if (ev.target.getAttribute("data-k") === "cajas") l.cajas = Math.max(0, U.toInteger(ev.target.value) || 0);
      else {
        var c = U.aCentavos(ev.target.value);
        l.costo = c === null ? null : c;
      }
    });
    ui.al(m.el, "click", "[data-q]", function (b) {
      lines.splice(+b.getAttribute("data-q"), 1);
      paint();
    });
    m.el.querySelector("#rm-agregar").onclick = function () {
      C.chooseVariant({
        titulo: LP.t("inv.11"),
        filtro: function (p, v) {
          return v.activo !== false;
        },
        alElegir: function (x) {
          var already = lines.filter(function (l) {
            return l.varianteId === x.variante.id;
          })[0];
          if (!already)
            lines.push({
              varianteId: x.variante.id,
              cajas: 1,
              costo: x.variante.costo !== undefined ? x.variante.costo : null,
            });
          paint();
          var ins = m.el.querySelectorAll('[data-k="cajas"]');
          var focus = ins[already ? lines.indexOf(already) : ins.length - 1];
          if (focus) {
            focus.focus();
            focus.select();
          }
        },
      });
    };
    paint();
  }

  /* ---------------- Adjustment by physical count ---------------- */
  function setting(xInitial) {
    function open(x) {
      ui.modal({
        titulo: LP.t("inv.12"),
        contenido: [
          dom("p", { class: "negrita" }, D.descripcion(x.producto, x.variante)),
          dom(
            "p",
            { class: "sub" },
            LP.t("inv.13") + " ",
            dom("b", null, x.variante.existencias || 0),
            " " + LP.t("inv.25")
          ),
          dom(
            "div",
            { class: "campo mt" },
            dom("label", { for: "aj-conteo" }, LP.t("inv.14")),
            dom("input", { id: "aj-conteo", inputmode: "numeric", "data-autofocus": "" })
          ),
          dom(
            "div",
            { class: "campo mt" },
            dom("label", { for: "aj-nota" }, LP.t("inv.15")),
            dom("input", { id: "aj-nota", placeholder: LP.t("inv.16") })
          ),
        ],
        botones: [
          { texto: LP.t("app.a") },
          {
            texto: LP.t("inv.17"),
            clase: "btn-primario",
            accion: function (el) {
              var n = U.toInteger(el.querySelector("#aj-conteo").value);
              if (n === null || n < 0) {
                ui.toast(LP.t("inv.18"), { tipo: "aviso" });
                return false;
              }
              var mv = D.ajustarExistencia(x.variante.id, n, el.querySelector("#aj-nota").value.trim());
              ui.toast(
                LP.t("inv.19") + " " + n + " " + LP.t("fx.diferencia", { d: (mv.cajas > 0 ? "+" : "") + mv.cajas })
              );
              ui.refrescar();
            },
          },
        ],
      });
    }
    if (xInitial) open(xInitial);
    else C.chooseVariant({ titulo: LP.t("inv.1a"), alElegir: open });
  }

  /* ---------------- Return ---------------- */
  function refund() {
    C.chooseVariant({
      titulo: LP.t("inv.1b"),
      alElegir: function (x) {
        ui.modal({
          titulo: LP.t("inv.1c"),
          contenido: [
            dom("p", { class: "negrita" }, D.descripcion(x.producto, x.variante)),
            dom(
              "div",
              { class: "campo mt" },
              dom("label", { for: "dv-cajas" }, LP.t("inv.1d")),
              dom("input", { id: "dv-cajas", inputmode: "numeric", "data-autofocus": "" })
            ),
            dom(
              "div",
              { class: "campo mt" },
              dom("label", { for: "dv-nota" }, LP.t("inv.1e")),
              dom("input", { id: "dv-nota", placeholder: LP.t("inv.1f") })
            ),
          ],
          botones: [
            { texto: LP.t("app.a") },
            {
              texto: LP.t("inv.1g"),
              clase: "btn-primario",
              accion: function (el) {
                var n = U.toInteger(el.querySelector("#dv-cajas").value);
                if (!n || n < 1) {
                  ui.toast(LP.t("inv.1h"), { tipo: "aviso" });
                  return false;
                }
                D.devolucion(x.variante.id, n, el.querySelector("#dv-nota").value.trim());
                ui.toast(LP.t("inv.1i") + U.plural(n, LP.t("pl.caja"), LP.t("pl.cajas")));
                ui.refrescar();
              },
            },
          ],
        });
      },
    });
  }

  /* ---------------- Movimientos ---------------- */
  function movements(el) {
    dom.fill(el, [
      LP.syncEntidad && LP.syncEntidad.historyNotice ? LP.syncEntidad.historyNotice(fm.desde) : null,
      dom(
        "div",
        { class: "buscador" },
        IC.buscar,
        dom("input", { type: "search", id: "im-q", placeholder: LP.t("inv.1j"), value: fm.q })
      ),
      dom(
        "div",
        { class: "chips mt-s", id: "im-f" },
        dom(
          "select",
          { class: "chip", "data-f": "tipo", "aria-label": LP.t("ven.7") },
          ui.opciones(
            Object.keys(TYPES).map(function (k) {
              return { v: k, t: TYPES[k][0] };
            }),
            fm.tipo,
            LP.t("ven.8")
          )
        ),
        dom(
          "label",
          { class: "chip" },
          LP.t("com.4") + " ",
          dom("input", {
            type: "date",
            "data-f": "desde",
            value: fm.desde,
            style: "border:0;background:transparent;min-height:40px",
          })
        ),
        dom(
          "label",
          { class: "chip" },
          LP.t("ven.2") + " ",
          dom("input", {
            type: "date",
            "data-f": "hasta",
            value: fm.hasta,
            style: "border:0;background:transparent;min-height:40px",
          })
        )
      ),
      dom("div", { id: "im-carga", role: "status" }),
      dom("div", { class: "tarjeta mt", id: "im-tabla" }),
    ]);
    el.prepend(C.filaAyudas([["invMovimientos", LP.t("ayuda.invMovimientos.t")]]));
    var S = LP.syncEntidad;
    function arriving() {
      return !!S && S.movementsPending();
    }
    function paint() {
      var partial = arriving();
      var r = D.movimientos()
        .filter(function (m) {
          if (partial && m.tipo === "saldo") return false; // it still stands for the ones that are on their way
          var d = U.dateKey(m.fecha);
          if (fm.tipo && m.tipo !== fm.tipo) return false;
          if (fm.desde && d < fm.desde) return false;
          if (fm.hasta && d > fm.hasta) return false;
          if (fm.q) {
            var x = D.variante(m.varianteId);
            if (!U.coincide((x ? D.descripcion(x.producto, x.variante) : "") + " " + m.nota, fm.q)) return false;
          }
          return true;
        })
        .slice()
        .reverse();
      var chunk = r.slice(pageM * PER_PAGE, (pageM + 1) * PER_PAGE);
      dom.fill(
        el.querySelector("#im-tabla"),
        r.length
          ? [
              dom(
                "div",
                { class: "tabla-env" },
                dom(
                  "table",
                  { class: "tabla" },
                  dom(
                    "thead",
                    null,
                    dom(
                      "tr",
                      null,
                      dom("th", null, LP.t("pos.q")),
                      dom("th", null, LP.t("pers.c")),
                      dom("th", null, LP.t("ven.7")),
                      dom("th", { class: "num" }, LP.t("pers.5")),
                      dom("th", { class: "ocultar-movil" }, LP.t("inv.15"))
                    )
                  ),
                  dom(
                    "tbody",
                    null,
                    chunk.map(function (m) {
                      var x = D.variante(m.varianteId),
                        t = TYPES[m.tipo] || [m.tipo, "neutro"];
                      return dom(
                        "tr",
                        null,
                        dom("td", null, U.shortDate(m.fecha), dom("div", { class: "sub" }, U.hora(m.fecha))),
                        dom(
                          "td",
                          null,
                          x ? D.descripcion(x.producto, x.variante) : LP.t("inv.pb"),
                          dom("div", { class: "sub solo-movil" }, m.nota)
                        ),
                        dom("td", null, ui.insignia(t[0], t[1])),
                        dom(
                          "td",
                          { class: "num negrita " + (m.cajas < 0 ? "rojo" : "verde") },
                          m.cajas > 0 ? "+" : "",
                          m.cajas
                        ),
                        dom("td", { class: "ocultar-movil sub" }, m.nota)
                      );
                    })
                  )
                )
              ),
              C.paginador(pageM, r.length, PER_PAGE),
            ]
          : null
      );
      el.querySelector("#im-tabla").hidden = partial && !r.length;
      if (!r.length && !partial)
        el.querySelector("#im-tabla").replaceChildren(
          C.emptyListing(
            !!(fm.q || fm.tipo || fm.desde || fm.hasta),
            { icono: "caja", titulo: LP.t("vacio.mov.t"), texto: LP.t("vacio.mov.x") },
            function () {
              fm.q = fm.tipo = fm.desde = fm.hasta = "";
              el.querySelector("#im-q").value = "";
              el.querySelectorAll("#im-f select, #im-f input").forEach(function (s) {
                s.value = "";
              });
              pageM = 0;
              paint();
            }
          )
        );
    }
    /** Opening the company leaves this list for when someone looks at it: it arrives newest first, page by page. */
    function bring() {
      var state = el.querySelector("#im-carga"),
        line = dom("p", { class: "sub mt" }, LP.t("inv.movCargando"));
      state.replaceChildren(line);
      S.loadMovements(function (n) {
        line.textContent = LP.t("sy.hist.progreso", { n: n.toLocaleString(LP.i18n.idioma()) });
        if (el.isConnected) paint();
      }).then(
        function () {
          state.replaceChildren();
        },
        function (e) {
          state.replaceChildren(
            dom(
              "div",
              { class: "aviso-caja aviso mt" },
              IC.alerta,
              dom("span", { class: "crece" }, LP.t("inv.movError") + " " + e.message),
              dom("button", { type: "button", class: "btn btn-chico", "data-mov-reintentar": "" }, LP.t("imp.p"))
            )
          );
          state.querySelector("button").onclick = bring;
        }
      );
    }
    el.querySelector("#im-q").addEventListener(
      "input",
      U.debounce(function (ev) {
        fm.q = ev.target.value;
        pageM = 0;
        paint();
      }, 150)
    );
    el.querySelector("#im-f").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f");
      if (f) {
        fm[f] = ev.target.value;
        pageM = 0;
        paint();
      }
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      pageM = +b.getAttribute("data-pagina");
      paint();
    });
    paint();
    if (arriving()) bring();
  }

  /* ---------------- Faltantes ---------------- */
  function missingOnes(el) {
    var r = D.faltantes();
    dom.fill(el, [
      dom(
        "div",
        { class: "grupo-botones mb" },
        dom(
          "button",
          { type: "button", class: "btn", "data-a": "csv", disabled: !r.length },
          IC.descargar,
          LP.t("inv.1m")
        ),
        dom(
          "button",
          { type: "button", class: "btn", "data-a": "imprimir", disabled: !r.length },
          IC.imprimir,
          LP.t("inv.1n")
        )
      ),
      dom(
        "div",
        { class: "tarjeta" },
        r.length
          ? dom(
              "div",
              { class: "tabla-env" },
              dom(
                "table",
                { class: "tabla" },
                dom(
                  "thead",
                  null,
                  dom(
                    "tr",
                    null,
                    dom("th", null, LP.t("pers.c")),
                    dom("th", { class: "num" }, LP.t("inv.1o")),
                    dom("th", { class: "num" }, LP.t("ini.p")),
                    dom("th", { class: "num" }, LP.t("inv.1p")),
                    dom("th", { class: "num ocultar-movil" }, LP.t("inv.l"))
                  )
                ),
                dom(
                  "tbody",
                  null,
                  r.map(function (x) {
                    var e = x.variante.existencias || 0;
                    return dom(
                      "tr",
                      null,
                      dom(
                        "td",
                        null,
                        dom("div", { class: "nombre-fila" }, x.producto.nombre),
                        dom("div", { class: "sub" }, C.etiquetaVariante(x.variante))
                      ),
                      dom("td", { class: "num negrita" + (e < 0 ? " rojo" : "") }, e),
                      dom("td", { class: "num" }, x.variante.minimo || 0),
                      dom("td", { class: "num negrita" }, Math.max(x.falta, e < 0 ? -e : 0)),
                      dom("td", { class: "num ocultar-movil" }, x.variante.costo ? U.dinero(x.variante.costo) : "—")
                    );
                  })
                )
              )
            )
          : null
      ),
    ]);
    if (!r.length)
      el.querySelector(".tarjeta").append(
        C.vacio({ icono: "caja", titulo: LP.t("vacio.falt.t"), texto: LP.t("vacio.falt.x") })
      );
    function rows() {
      return r.map(function (x) {
        var e = x.variante.existencias || 0;
        return [
          x.producto.categoria,
          x.producto.nombre,
          C.etiquetaVariante(x.variante),
          e,
          x.variante.minimo || 0,
          Math.max(x.falta, e < 0 ? -e : 0),
          x.variante.costo ? U.centsToText(x.variante.costo) : "",
        ];
      });
    }
    ui.al(el, "click", "[data-a]", function (b) {
      if (b.getAttribute("data-a") === "csv") {
        U.descargar(
          "faltantes-" + U.hoy() + ".csv",
          U.escribirCSV(
            [
              [
                LP.t("com.l"),
                LP.t("pers.c"),
                LP.t("sy.11"),
                LP.t("inv.1o"),
                LP.t("ini.p"),
                LP.t("inv.1p"),
                LP.t("inv.l"),
              ],
            ].concat(rows())
          ),
          "text/csv;charset=utf-8"
        );
        ui.toast(LP.t("inv.1s"));
      } else {
        LP.impresion.letterSheet(
          LP.t("inv.2"),
          dom(
            "table",
            null,
            dom(
              "tbody",
              null,
              dom(
                "tr",
                null,
                dom("th", null, LP.t("com.l")),
                dom("th", null, LP.t("pers.c")),
                dom("th", null, LP.t("sy.11")),
                dom("th", { class: "n" }, LP.t("inv.1o")),
                dom("th", { class: "n" }, LP.t("ini.p")),
                dom("th", { class: "n" }, LP.t("inv.1p")),
                dom("th", null, "✓")
              ),
              rows().map(function (f) {
                return dom(
                  "tr",
                  null,
                  dom("td", null, f[0]),
                  dom("td", null, f[1]),
                  dom("td", null, f[2]),
                  dom("td", { class: "n" }, f[3]),
                  dom("td", { class: "n" }, f[4]),
                  dom("td", { class: "n" }, dom("b", null, f[5])),
                  dom("td", { style: "width:40px" })
                );
              })
            )
          )
        );
      }
    });
  }

  /* ---------------- Resources: trucks and sellers ---------------- */
  function resources(el) {
    var cfg = D.config();
    var days = [],
      f = U.hoy();
    if (!U.isDeliveryDay(f)) f = U.proximoDiaHabil(f);
    for (var i = 0, nd = Math.max(5, U.diasReparto().length); i < nd; i++) {
      days.push(f);
      f = U.proximoDiaHabil(f);
    }
    var h = [
      dom(
        "div",
        { class: "tarjeta" },
        dom(
          "div",
          { class: "tarjeta-cab" },
          dom("h3", null, LP.t("inv.1t")),
          dom("a", { class: "btn btn-chico", href: "#/config/camiones" }, LP.t("inv.1u"))
        ),
        (cfg.camiones || []).length
          ? dom(
              "div",
              { class: "tabla-env" },
              dom(
                "table",
                { class: "tabla" },
                dom(
                  "thead",
                  null,
                  dom(
                    "tr",
                    null,
                    dom("th", null, LP.t("sy.o")),
                    days.map(function (d) {
                      return dom("th", null, U.shortDayName(U.diaSemana(d)) + " " + U.shortDate(d).slice(0, 5));
                    })
                  )
                ),
                dom(
                  "tbody",
                  null,
                  cfg.camiones.map(function (c) {
                    return dom(
                      "tr",
                      null,
                      dom(
                        "td",
                        { class: "nombre-fila" },
                        c.nombre,
                        dom("div", { class: "sub" }, LP.t("inv.1v") + " ", c.capacidad)
                      ),
                      days.map(function (d) {
                        var n = D.truckBoxes(c.id, d);
                        var pct = c.capacidad ? (n * 100) / c.capacidad : 0;
                        return dom(
                          "td",
                          { style: "min-width:110px" },
                          dom(
                            "a",
                            { href: "#/entregas?fecha=" + d, style: "color:inherit;text-decoration:none" },
                            dom(
                              "div",
                              { class: "num negrita" + (n > c.capacidad ? " rojo" : "") },
                              n,
                              " / ",
                              c.capacidad,
                              n > c.capacidad ? " " + LP.t("inv.1w") : ""
                            ),
                            dom(
                              "div",
                              { class: "barra-progreso" + (n > c.capacidad ? " pasado" : pct > 90 ? " casi" : "") },
                              dom("div", { style: "width:" + Math.min(100, pct) + "%" })
                            )
                          )
                        );
                      })
                    );
                  })
                )
              )
            )
          : dom("p", { class: "sub" }, LP.t("inv.1x"))
      ),
    ];
    var today = U.hoy(),
      monday = U.addDays(today, -(U.diaSemana(today) - 1));
    h.push(
      dom(
        "div",
        { class: "tarjeta" },
        dom(
          "div",
          { class: "tarjeta-cab" },
          dom("h3", null, LP.t("inv.1y")),
          dom("a", { class: "btn btn-chico", href: "#/config/vendedores" }, LP.t("inv.1z"))
        ),
        dom(
          "div",
          { class: "tabla-env" },
          dom(
            "table",
            { class: "tabla" },
            dom(
              "thead",
              null,
              dom(
                "tr",
                null,
                dom("th", null, LP.t("pers.a")),
                dom("th", { class: "num" }, LP.t("panel.p")),
                dom("th", { class: "num" }, LP.t("inv.20")),
                dom("th", { class: "num" }, LP.t("inv.21")),
                dom("th", { class: "num" }, LP.t("inv.22")),
                dom("th", { class: "num" }, LP.t("inv.23"))
              )
            ),
            dom(
              "tbody",
              null,
              cfg.vendedores.map(function (vn) {
                var vs = D.ventas().filter(function (v) {
                  return (
                    v.tipo === "venta" && v.estado !== "anulada" && v.vendedor === vn && U.dateKey(v.fecha) >= monday
                  );
                });
                var vh = vs.filter(function (v) {
                  return U.dateKey(v.fecha) === today;
                });
                return dom(
                  "tr",
                  null,
                  dom(
                    "td",
                    { class: "nombre-fila" },
                    vn,
                    vn === cfg.vendedorActual ? [" ", ui.insignia(LP.t("inv.24"), "naranja")] : null
                  ),
                  dom(
                    "td",
                    { class: "num negrita" },
                    U.dinero(
                      vh.reduce(function (s, v) {
                        return s + v.total;
                      }, 0)
                    )
                  ),
                  dom("td", { class: "num" }, vh.length),
                  dom(
                    "td",
                    { class: "num negrita" },
                    U.dinero(
                      vs.reduce(function (s, v) {
                        return s + v.total;
                      }, 0)
                    )
                  ),
                  dom("td", { class: "num" }, vs.length),
                  dom(
                    "td",
                    { class: "num" },
                    vs.reduce(function (s, v) {
                      return s + D.cajasVenta(v);
                    }, 0)
                  )
                );
              })
            )
          )
        )
      )
    );
    dom.fill(el, h);
  }

  LP.inventoryUI = { recibir: receive, ajuste: setting, devolucion: refund };
})();
