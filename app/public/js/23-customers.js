/* =====================================================================
   23-customers.js — Customers: list, record and form
   Routes: #/clientes   #/clientes/nuevo   #/clientes/ID   #/clientes/ID/editar
   To add a new field to the customer: add it to CAMPOS (below) and to
   the formNode function; it saves by itself (readForm takes every name=).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC;
  var PER_PAGE = 50;
  var STATES = ["Activo", "Nuevo", "En Pausa", "Inactivo"];
  var FREQUENCIES = ["Semanal", "Dos veces por semana", "Cada dos semanas", "Cada tres semanas"]; // data values (in Spanish); shown with LP.t.val
  var CONTACT = ["Llamada", "WhatsApp", "Mensaje"];
  var PAYMENT_METHODS = ["Cheque o efectivo", "Solo efectivo", "Crédito"];
  function withLabels(items) {
    return items.map(function (x) {
      return { v: x, t: LP.t.val(x) };
    });
  }
  var filters = { q: "", estado: "", zona: "", vendedor: "", tipo: "", conSaldo: false };
  var page = 0;

  function emptyCustomer() {
    return {
      id: "",
      nombre: "",
      contacto: "",
      cargoContacto: "",
      telefono: "",
      telefono2: "",
      email: "",
      direccion: "",
      ciudad: (D.config().marca || {}).ciudad || "",
      estado: (D.config().marca || {}).estado || "",
      cp: "",
      zona: "",
      tipo: "",
      estadoCliente: "Nuevo",
      vendedor: D.config().vendedorActual || "",
      diasFijos: [],
      frecuencia: "Semanal",
      horaLlamar: "",
      formaContacto: "Llamada",
      formaPago: "Cheque o efectivo",
      horaRecibir: "",
      avisoChofer: "",
      notas: "",
      preciosEspeciales: {},
    };
  }
  function stateBadge(e) {
    return ui.insignia(
      LP.t.val(e || "Activo"),
      e === "Activo" ? "ok" : e === "Nuevo" ? "info" : e === "En Pausa" ? "aviso" : "neutro"
    );
  }

  /* ------------------------------------------------------------------
     Form (used on a page and in a modal)
     ------------------------------------------------------------------ */
  function field(name, label, value, extra) {
    extra = extra || {};
    return dom(
      "div",
      { class: "campo" },
      dom("label", { for: "cf-" + name, class: extra.obligatorio ? "obligatorio" : null }, label),
      dom("input", {
        id: "cf-" + name,
        name: name,
        type: extra.tipo || "text",
        value: value,
        placeholder: extra.ph ? extra.ph : null,
        inputmode: extra.modo ? extra.modo : null,
        autocomplete: extra.auto ? extra.auto : "off",
        "data-autofocus": extra.foco ? "" : null,
      }),
      extra.ayuda ? dom("span", { class: "ayuda" }, extra.ayuda) : null
    );
  }
  function selector(name, label, lista, value, empty) {
    return dom(
      "div",
      { class: "campo" },
      dom("label", { for: "cf-" + name }, label),
      dom("select", { id: "cf-" + name, name: name }, ui.opciones(lista, value, empty))
    );
  }
  /** Only if the company assigns a "fixed driver per customer": the driver (by their truck) who serves this customer. */
  function preferredDriver(c, cfg) {
    if (cfg.asignacionChofer !== "fijo_por_cliente") return null;
    var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    var lista = (cfg.camiones || [])
      .filter(function (x) {
        return UUID.test(x.choferId || "");
      })
      .map(function (x) {
        return { v: x.choferId, t: LP.t("cli.6") + " " + x.nombre };
      });
    return selector("choferPreferido", LP.t("cli.7"), lista, c.choferPreferido || "", LP.t("cli.8"));
  }
  // Enter inside the form must not submit it (before: inline onsubmit="return false"; the security policy doesn't allow inline handlers).
  if (typeof document !== "undefined")
    document.addEventListener("submit", function (ev) {
      if (ev.target && ev.target.classList && ev.target.classList.contains("form-cliente")) ev.preventDefault();
    });
  function formNode(c) {
    var cfg = D.config();
    var days = [1, 2, 3, 4, 5];
    return dom(
      "form",
      { class: "form-cliente", autocomplete: "off" },
      dom(
        "fieldset",
        { class: "seccion" },
        dom("legend", null, LP.t("cli.9")),
        dom(
          "div",
          { class: "rejilla r2" },
          field("nombre", LP.t("cli.a"), c.nombre, { obligatorio: true, foco: !c.id, ph: LP.t("cli.b") }),
          selector("tipo", LP.t("asis.s"), cfg.tiposCliente || [], c.tipo, LP.t("cli.c")),
          selector("estadoCliente", LP.t("asis.f"), withLabels(STATES), c.estadoCliente),
          selector("vendedor", LP.t("pers.a"), cfg.vendedores, c.vendedor, LP.t("cli.d"))
        )
      ),
      dom(
        "fieldset",
        { class: "seccion" },
        dom("legend", null, LP.t("cli.e")),
        dom(
          "div",
          { class: "rejilla r2" },
          field("contacto", LP.t("cli.f"), c.contacto, { ph: LP.t("cli.g") }),
          field("cargoContacto", LP.t("cli.h"), c.cargoContacto, { ph: LP.t("cli.i") }),
          field("telefono", LP.t("pers.1k"), c.telefono, {
            tipo: "tel",
            modo: "tel",
            ph: "215-555-0142",
            ayuda: LP.t("cli.j"),
          }),
          field("telefono2", LP.t("cli.k"), c.telefono2, { tipo: "tel", modo: "tel" }),
          field("email", LP.t("login.s"), c.email, { tipo: "email", modo: "email" }),
          selector("formaContacto", LP.t("cli.l"), withLabels(CONTACT), c.formaContacto),
          field("horaLlamar", LP.t("cli.m"), c.horaLlamar, { ph: LP.t("cli.n") })
        )
      ),
      dom(
        "fieldset",
        { class: "seccion" },
        dom("legend", null, LP.t("cli.o")),
        dom(
          "div",
          { class: "rejilla r2" },
          field("direccion", LP.t("cli.p"), c.direccion, { ph: LP.t("cli.q"), auto: "street-address" }),
          field("ciudad", LP.t("asis.e"), c.ciudad),
          field("estado", LP.t("asis.f"), c.estado, { ph: LP.t("asis.f") }),
          field("cp", LP.t("cli.r"), c.cp, { modo: "numeric", ph: "19140" }),
          withZones() ? selector("zona", LP.t("cli.s"), cfg.zonas, c.zona, LP.t("cli.t")) : null
        )
      ),
      dom(
        "fieldset",
        { class: "seccion" },
        dom("legend", null, LP.t("cli.u")),
        dom(
          "div",
          { class: "rejilla r2" },
          selector("formaPago", LP.t("cli.v"), withLabels(PAYMENT_METHODS), c.formaPago),
          selector("frecuencia", LP.t("cli.w"), withLabels(FREQUENCIES), c.frecuencia),
          dom(
            "div",
            { class: "campo", style: "grid-column:1/-1" },
            dom("span", { class: "etiqueta" }, LP.t("cli.x")),
            dom(
              "div",
              { class: "chips" },
              days.map(function (d) {
                return dom(
                  "label",
                  { class: "chip" },
                  dom("input", {
                    type: "checkbox",
                    "data-lista": "",
                    name: "diasFijos",
                    value: d,
                    checked: (c.diasFijos || []).indexOf(d) >= 0,
                    style: "width:20px;height:20px;accent-color:var(--acento)",
                  }),
                  " ",
                  U.dayName(d)
                );
              })
            )
          )
        )
      ),
      dom(
        "fieldset",
        { class: "seccion" },
        dom("legend", null, LP.t("pos.p")),
        dom(
          "div",
          { class: "rejilla r2" },
          field("horaRecibir", LP.t("cli.y"), c.horaRecibir, { ph: LP.t("cli.z") }),
          field("avisoChofer", LP.t("cli.10"), c.avisoChofer, { ph: LP.t("cli.11") }),
          preferredDriver(c, cfg)
        )
      ),
      dom(
        "fieldset",
        { class: "seccion" },
        dom("legend", null, LP.t("pos.u")),
        dom(
          "div",
          { class: "campo" },
          dom("label", { for: "cf-notas" }, LP.t("pos.u")),
          dom("textarea", { id: "cf-notas", name: "notas", rows: "3" }, c.notas)
        )
      ),
      LP.campos.formNode("clientes", c.campos, { deshabilitado: !LP.permisos.puede("clientes:editar") })
    );
  }

  /** Zones belong to deliveries: a plan or a company without them doesn't see the zone anywhere, and what was saved stays saved. */
  function withZones() {
    return LP.pers.modulo("zonas");
  }

  /** "?" help on the fields that are hard to understand: payment terms (credit), delivery zone and fixed delivery days. */
  function formHints(root) {
    var payment = root.querySelector('[name="formaPago"]'),
      zone = root.querySelector('[name="zona"]'),
      days = root.querySelector('[name="diasFijos"]');
    if (payment) ui.ayudaEn(payment.labels[0], "cliPago");
    if (zone) ui.ayudaEn(zone.labels[0], "cliZona");
    if (days) ui.ayudaEn(days.closest(".campo").querySelector(".etiqueta"), "cliDias");
  }

  /** Reads and validates. Returns the ready customer or null (and marks the errors). */
  function read(el, base) {
    LP.comun.limpiarErrores(el);
    var f = ui.readForm(el);
    var c = U.clonar(base);
    Object.keys(f).forEach(function (k) {
      c[k] = typeof f[k] === "string" ? f[k].trim() : f[k];
    });
    c.diasFijos = (f.diasFijos || []).map(Number);
    c.telefono = U.formatoTelefono(c.telefono);
    c.telefono2 = U.formatoTelefono(c.telefono2);
    c.estado = (c.estado || "").toUpperCase();
    var ok = true;
    if (!c.nombre) {
      LP.comun.fieldError(el, "nombre", LP.t("cli.12"));
      ok = false;
    }
    if (ok && !c.direccion && !c.telefono) {
      LP.comun.fieldError(el, "direccion", LP.t("cli.13"));
      ok = false;
    }
    if (ok && c.telefono && U.digitsOnly(c.telefono).length < 10) {
      LP.comun.fieldError(el, "telefono", LP.t("cli.14"));
      ok = false;
    }
    if (ok && c.telefono2 && U.digitsOnly(c.telefono2).length < 10) {
      LP.comun.fieldError(el, "telefono2", LP.t("cli.15"));
      ok = false;
    }
    if (ok && c.cp && !/^\d{5}$/.test(c.cp)) {
      LP.comun.fieldError(el, "cp", LP.t("cli.16"));
      ok = false;
    }
    if (ok && c.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) {
      LP.comun.fieldError(el, "email", LP.t("cli.17"));
      ok = false;
    }
    if (ok) {
      // custom fields (values by field id; see js/28-fields.js)
      var cp = LP.campos.leer(el, "clientes", base.campos);
      if (cp.error) ok = false;
      else if (Object.keys(cp.valores).length || base.campos) c.campos = cp.valores;
    }
    return ok ? c : null;
  }

  /** Saves with a possible-duplicate warning. Returns Promise<customer|null>. */
  function saveWithDuplicates(c) {
    var s = LP.login && LP.login.sesion(),
      actor = s ? { usuarioId: s.usuarioId, empresaId: s.empresaId } : null;
    function samePerson() {
      var current = LP.login && LP.login.sesion();
      if (actor && (!current || current.usuarioId !== actor.usuarioId || current.empresaId !== actor.empresaId))
        throw new Error(LP.t("cli.18"));
    }
    var dups = D.possibleDuplicates(c);
    var step = dups.length
      ? ui.confirmar(
          LP.t("cli.19") +
            " " +
            dups
              .map(function (d) {
                return d.nombre + " (" + (d.direccion || d.telefono || d.id) + ")";
              })
              .join(", ") +
            LP.t("cli.1a"),
          { titulo: LP.t("cli.1b"), textoSi: LP.t("pos.2k"), textoNo: LP.t("cli.1c") }
        )
      : Promise.resolve(true);
    return step.then(async function (yes) {
      if (!yes) return null;
      samePerson();
      return D.guardarCliente(c);
    });
  }

  /** Form in a window (used by the Point of Sale for "+ New customer" without leaving). */
  function modalForm(c, onSave, preset) {
    var base = c ? U.clonar(c) : emptyCustomer();
    if (preset)
      Object.keys(preset).forEach(function (k) {
        if (preset[k]) base[k] = preset[k];
      });
    ui.modal({
      titulo: c ? LP.t("perf.6") + " " + LP.voc("cliente") : LP.voc.nuevo("cliente"),
      tam: "grande",
      contenido: formNode(base),
      alMontar: formHints,
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("cli.1d"),
          clase: "btn-primario",
          accion: function (el) {
            var x = read(el, base);
            if (!x) return false;
            return saveWithDuplicates(x).then(function (g) {
              if (!g) return false;
              ui.toast(LP.t("fx.guardado", { x: LP.voc("cliente", { mayus: true }), nombre: g.nombre }));
              if (onSave) onSave(g);
            });
          },
        },
      ],
    });
  }

  LP.clientesUI = { modalForm: modalForm, clienteVacio: emptyCustomer };

  /* ------------------------------------------------------------------ */
  LP.pantallas.clientes = {
    render: function (el, args) {
      if (args[0] === "nuevo") return formPage(el, null);
      if (args[0] && args[1] === "editar") return formPage(el, D.cliente(args[0]));
      if (args[0]) return card(el, args[0]);
      list(el);
    },
  };

  /* ---------------- Lista ---------------- */
  function list(el) {
    var cfg = D.config(),
      all = D.clientes();
    var activeOnes = all.filter(function (c) {
      return c.estadoCliente === "Activo" || c.estadoCliente === "Nuevo";
    }).length;
    ui.encabezado(
      LP.voc("cliente", { plural: true, mayus: true }),
      U.plural(all.length, LP.voc("cliente"), LP.voc("cliente", { plural: true })) +
        " · " +
        U.plural(activeOnes, LP.t("fx.activo"), LP.t("fx.activos")) +
        " · " +
        (all.length - activeOnes) +
        " " +
        LP.t("cli.1e"),
      LP.permisos.puede("clientes:editar")
        ? dom("a", { class: "btn btn-primario", href: "#/clientes/nuevo" }, IC.mas, LP.voc.nuevo("cliente"))
        : null
    );
    dom.fill(el, [
      dom(
        "div",
        { class: "buscador" },
        IC.buscar,
        dom("input", { type: "search", id: "c-q", placeholder: LP.t("cli.1f"), value: filters.q })
      ),
      dom(
        "div",
        { class: "chips mt-s", id: "c-filtros" },
        dom(
          "select",
          { class: "chip", "data-f": "estado", "aria-label": LP.t("asis.f") },
          ui.opciones(withLabels(STATES), filters.estado, LP.t("cli.1g"))
        ),
        dom(
          "select",
          { class: "chip", "data-f": "tipo", "aria-label": LP.t("ven.7") },
          ui.opciones(cfg.tiposCliente || [], filters.tipo, LP.t("ven.8"))
        ),
        withZones()
          ? dom(
              "select",
              { class: "chip", "data-f": "zona", "aria-label": LP.t("imp.y") },
              ui.opciones(cfg.zonas, filters.zona, LP.t("ven.3"))
            )
          : null,
        dom(
          "select",
          { class: "chip", "data-f": "vendedor", "aria-label": LP.t("pers.a") },
          ui.opciones(cfg.vendedores, filters.vendedor, LP.t("cli.1h"))
        ),
        dom(
          "button",
          { type: "button", class: "chip" + (filters.conSaldo ? " activo" : ""), id: "c-saldo" },
          LP.t("cli.1i")
        ),
        LP.pers.modulo("importar")
          ? dom("a", { class: "chip", href: "#/config/importar-clientes" }, IC.subir, LP.t("pers.11"))
          : null
      ),
      dom("div", { class: "tarjeta mt", id: "c-tabla" }),
    ]);
    var hace7 = U.addDays(U.hoy(), -6);
    function searchFieldValues(c) {
      var fields = LP.campos;
      return fields && typeof fields.searchText === "function" ? fields.searchText("clientes", c.campos) : "";
    }
    function paint() {
      var owes = D.receivables();
      var r = all
        .filter(function (c) {
          if (filters.estado && c.estadoCliente !== filters.estado) return false;
          if (filters.zona && c.zona !== filters.zona) return false;
          if (filters.vendedor && c.vendedor !== filters.vendedor) return false;
          if (filters.tipo && c.tipo !== filters.tipo) return false;
          if (filters.conSaldo && owes(c.id).saldo <= 0) return false;
          return U.coincide(
            [c.nombre, c.contacto, c.direccion, c.telefono, c.telefono2, c.id, c.email, searchFieldValues(c)].join(" "),
            filters.q
          );
        })
        .sort(function (a, b) {
          return a.id === "CL-0000" ? -1 : b.id === "CL-0000" ? 1 : a.nombre.localeCompare(b.nombre);
        });
      var week = {};
      D.ventas().forEach(function (v) {
        if (v.tipo === "venta" && v.estado !== "anulada" && U.dateKey(v.fecha) >= hace7)
          week[v.clienteId] = (week[v.clienteId] || 0) + v.total;
      });
      var chunk = r.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
      dom.fill(
        el.querySelector("#c-tabla"),
        r.length
          ? [
              dom("p", { class: "sub mb" }, U.plural(r.length, LP.voc("cliente"), LP.voc("cliente", { plural: true }))),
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
                      dom("th", null, LP.t("cli.1j")),
                      dom("th", { class: "ocultar-movil" }, LP.t("ven.7")),
                      withZones() ? dom("th", { class: "ocultar-movil" }, LP.t("imp.y")) : null,
                      dom("th", { class: "ocultar-movil" }, LP.t("pers.a")),
                      dom("th", null, LP.t("asis.f")),
                      dom("th", { class: "num ocultar-movil" }, LP.t("cli.1k")),
                      dom("th", { class: "num" }, LP.t("ini.f"))
                    )
                  ),
                  dom(
                    "tbody",
                    null,
                    chunk.map(function (c) {
                      var s = owes(c.id).saldo;
                      return dom(
                        "tr",
                        { class: "clic", "data-id": c.id },
                        dom(
                          "td",
                          null,
                          dom("div", { class: "nombre-fila" }, LP.t.val(c.nombre), LP.comun.insigniaPrueba(c)),
                          dom("div", { class: "sub" }, c.direccion || c.telefono || c.id)
                        ),
                        dom("td", { class: "ocultar-movil" }, c.tipo || "—"),
                        withZones() ? dom("td", { class: "ocultar-movil" }, c.zona || "—") : null,
                        dom("td", { class: "ocultar-movil" }, c.vendedor || "—"),
                        dom("td", null, stateBadge(c.estadoCliente)),
                        dom("td", { class: "num negrita ocultar-movil" }, U.dinero(week[c.id] || 0)),
                        dom("td", { class: "num " + (s > 0 ? "rojo negrita" : "terc") }, s > 0 ? U.dinero(s) : "—")
                      );
                    })
                  )
                )
              ),
              LP.comun.paginador(page, r.length, PER_PAGE),
            ]
          : null
      );
      if (!r.length) el.querySelector("#c-tabla").replaceChildren(emptyCustomers());
    }
    function hasFilter() {
      return !!(filters.q || filters.estado || filters.zona || filters.vendedor || filters.tipo || filters.conSaldo);
    }
    /** "Nothing yet" on first use; "no results" with Clear filters when a filter or search is on. */
    function emptyCustomers() {
      if (hasFilter())
        return LP.comun.vacio({
          icono: "buscar",
          titulo: LP.t("vacio.sinResultados.t"),
          texto: LP.t("vacio.sinResultados.x"),
          secundaria: {
            texto: LP.t("vacio.limpiar"),
            al: function () {
              filters.q = filters.estado = filters.zona = filters.vendedor = filters.tipo = "";
              filters.conSaldo = false;
              el.querySelector("#c-q").value = "";
              el.querySelectorAll("#c-filtros select").forEach(function (s) {
                s.value = "";
              });
              el.querySelector("#c-saldo").classList.remove("activo");
              page = 0;
              paint();
            },
          },
        });
      return LP.comun.vacio({
        icono: "persona",
        titulo: LP.t("vacio.cli.t"),
        texto: LP.t("vacio.cli.x"),
        accion: LP.permisos.puede("clientes:editar")
          ? { texto: "+ " + LP.voc.nuevo("cliente"), href: "#/clientes/nuevo" }
          : null,
      });
    }
    el.querySelector("#c-q").addEventListener(
      "input",
      U.debounce(function (ev) {
        filters.q = ev.target.value;
        page = 0;
        paint();
      }, 150)
    );
    el.querySelector("#c-filtros").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f");
      if (f) {
        filters[f] = ev.target.value;
        page = 0;
        paint();
      }
    });
    el.querySelector("#c-saldo").onclick = function (ev) {
      filters.conSaldo = !filters.conSaldo;
      ev.currentTarget.classList.toggle("activo", filters.conSaldo);
      page = 0;
      paint();
    };
    ui.al(el, "click", "tr[data-id]", function (tr) {
      ui.ir("clientes/" + tr.getAttribute("data-id"));
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      page = +b.getAttribute("data-pagina");
      paint();
      window.scrollTo(0, 0);
    });
    paint();
  }

  /* ---------------- Form on a page ---------------- */
  function formPage(el, c) {
    var base = c ? U.clonar(c) : emptyCustomer();
    ui.encabezado(
      c ? LP.t("perf.6") + " " + LP.voc("cliente") : LP.voc.nuevo("cliente"),
      c ? LP.t.val(c.nombre) + " · " + c.id : LP.t("cli.1n"),
      dom("a", { class: "btn btn-secundario", href: c ? "#/clientes/" + (c.id || "") : "#/clientes" }, LP.t("app.a"))
    );
    dom.fill(
      el,
      dom(
        "div",
        { style: "max-width:880px" },
        formNode(base),
        dom(
          "div",
          { class: "fila", style: "justify-content:flex-end" },
          dom("a", { class: "btn btn-grande", href: c ? "#/clientes/" + (c.id || "") : "#/clientes" }, LP.t("app.a")),
          dom(
            "button",
            { type: "button", class: "btn btn-primario btn-grande", id: "cf-guardar" },
            LP.t("cli.1o") + " " + LP.voc("cliente")
          )
        )
      )
    );
    formHints(el);
    // the phone is formatted when leaving the field
    ["telefono", "telefono2"].forEach(function (n) {
      el.querySelector('[name="' + n + '"]').addEventListener("blur", function (ev) {
        ev.target.value = U.formatoTelefono(ev.target.value);
      });
    });
    el.querySelector("#cf-guardar").onclick = function () {
      var x = read(el, base);
      if (!x) return;
      saveWithDuplicates(x).then(function (g) {
        if (!g) return;
        ui.toast(LP.t("fx.guardado", { x: LP.voc("cliente", { mayus: true }), nombre: g.nombre }));
        ui.ir("clientes/" + g.id);
      });
    };
  }

  /* ---------------- Ficha ---------------- */
  function card(el, id) {
    var c = D.cliente(id);
    if (!c) {
      ui.encabezado(LP.t("pers.1"), "");
      dom.fill(
        el,
        dom(
          "div",
          { class: "tarjeta" },
          ui.vacio(LP.t("cli.1p"), "", dom("a", { class: "btn", href: "#/clientes" }, LP.t("login.12")))
        )
      );
      return;
    }
    var balance = D.saldoCliente(c.id),
      days = D.customerAge(c.id);
    ui.encabezado(
      LP.t.val(c.nombre),
      (c.demo ? LP.t("cli.1q") + " " : "") +
        c.id +
        (withZones() ? " · " + (c.zona ? LP.t("imp.y") + " " + c.zona : LP.t("ven.o")) : "") +
        " · " +
        LP.t.val(c.estadoCliente || ""),
      dom(
        "a",
        { class: "btn btn-secundario", href: "#/clientes" },
        IC.atras,
        LP.voc("cliente", { plural: true, mayus: true })
      )
    );
    var sales = LP.permisos
      .ventas()
      .filter(function (v) {
        return v.clienteId === c.id;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : (b.ticket || 0) - (a.ticket || 0);
      });
    var purchases = sales.filter(function (v) {
      return v.tipo === "venta" && v.estado !== "anulada";
    });
    var last = purchases[0];
    var payments = D.pagos()
      .filter(function (p) {
        return p.clienteId === c.id;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? 1 : -1;
      });
    var tel = c.telefono || c.telefono2;

    var acc = [
      dom(
        "a",
        { class: "btn btn-primario btn-grande", href: "#/pos/nueva?cliente=" + (c.id || "") },
        IC.mas,
        LP.t("ini.1")
      ),
      last ? dom("button", { type: "button", class: "btn btn-grande", "data-a": "repetir" }, LP.t("cli.1r")) : null,
      tel
        ? [
            dom(
              "a",
              { class: "btn btn-grande", href: "tel:" + (U.digitsOnly(tel) || "") },
              IC.telefono,
              LP.t("cli.1s")
            ),
            dom(
              "a",
              { class: "btn btn-grande", target: "_blank", rel: "noopener", href: LP.comun.urlWhatsApp(tel) },
              IC.mensaje,
              "WhatsApp"
            ),
          ]
        : null,
      c.direccion
        ? dom(
            "a",
            { class: "btn btn-grande", target: "_blank", rel: "noopener", href: LP.comun.urlMapa(c) },
            IC.mapa,
            LP.t("cli.1t")
          )
        : null,
      c.id !== "CL-0000" && LP.permisos.puede("clientes:editar")
        ? dom(
            "a",
            { class: "btn btn-grande", href: "#/clientes/" + (c.id || "") + "/editar" },
            IC.lapiz,
            LP.t("perf.6")
          )
        : null,
    ];
    var h = [dom("div", { class: "grupo-botones mb" }, acc)];
    h.push(
      dom(
        "div",
        { class: "rejilla r3" },
        dom(
          "div",
          { class: "tarjeta indicador" },
          dom("span", { class: "etq" }, LP.t("ini.f")),
          dom("span", { class: "valor" + (balance > 0 ? " rojo" : " verde") }, U.dinero(balance)),
          dom(
            "span",
            { class: "det" },
            balance > 0 ? LP.t("cli.1u") + " " + U.plural(days, LP.t("cli.1v"), LP.t("ini.j")) : LP.t("cli.1w")
          ),
          balance > 0 && LP.permisos.puede("cobro:registrar") && D.ventasCobrables(c.id).length
            ? dom("button", { type: "button", class: "btn btn-ok mt-s", "data-a": "pago" }, IC.pagos, LP.t("ven.11"))
            : null
        ),
        dom(
          "div",
          { class: "tarjeta indicador" },
          dom("span", { class: "etq" }, LP.t("cli.1z")),
          dom("span", { class: "valor" }, purchases.length),
          dom("span", { class: "det" }, last ? LP.t("cli.20") + " " + U.shortDate(last.fecha) : LP.t("cli.21"))
        ),
        dom(
          "div",
          { class: "tarjeta indicador" },
          dom("span", { class: "etq" }, LP.t("cli.v")),
          dom("span", { class: "valor", style: "font-size:1.375rem" }, c.formaPago ? LP.t.val(c.formaPago) : "—"),
          c.formaPago === "Solo efectivo" ? ui.insignia(LP.t("pos.y"), "peligro") : null
        )
      )
    );

    function datum(t, v) {
      return v ? [dom("dt", null, t), dom("dd", null, v)] : null;
    }
    var cards = [];
    cards.push(
      dom(
        "div",
        { class: "tarjeta" },
        dom("div", { class: "tarjeta-cab" }, dom("h3", null, LP.t("cli.22")), stateBadge(c.estadoCliente)),
        dom(
          "dl",
          { class: "ficha-datos" },
          datum(LP.t("cli.p"), [c.direccion, c.ciudad, c.estado, c.cp].filter(Boolean).join(", ")),
          datum(LP.t("imp.y"), withZones() && c.zona),
          datum(LP.t("pers.1k"), c.telefono),
          datum(LP.t("cli.k"), c.telefono2),
          datum(LP.t("login.s"), c.email),
          datum(LP.t("cli.e"), [c.contacto, c.cargoContacto].filter(Boolean).join(" · ")),
          datum(LP.t("cli.l"), LP.t.val(c.formaContacto)),
          datum(LP.t("cli.m"), c.horaLlamar),
          datum(LP.t("ven.7"), c.tipo),
          datum(LP.voc("vendedor", { mayus: true }), c.vendedor),
          datum(LP.t("cli.23"), LP.t.val(c.frecuencia)),
          datum(LP.t("cli.24"), (c.diasFijos || []).map(U.dayName).join(", ")),
          datum(LP.t("cli.y"), c.horaRecibir),
          datum(LP.t("cli.25"), c.avisoChofer),
          datum(LP.t("pos.u"), LP.t.val(c.notas)),
          datum(LP.t("fx.desde", { x: LP.voc("cliente", { mayus: true }) }), c.creado ? U.shortDate(c.creado) : ""),
          LP.campos.dataNode("clientes", c.campos)
        ),
        c.id !== "CL-0000" && LP.permisos.puede("clientes:editar")
          ? dom(
              "div",
              { class: "grupo-botones mt" },
              c.estadoCliente !== "Inactivo"
                ? dom(
                    "button",
                    { type: "button", class: "btn btn-chico btn-peligro-borde", "data-a": "inactivo" },
                    LP.t("cli.26")
                  )
                : dom("button", { type: "button", class: "btn btn-chico", "data-a": "reactivar" }, LP.t("login.2l")),
              !D.customerHasMovements(c.id) &&
                !(LP.syncEntidad && LP.syncEntidad.historial && LP.syncEntidad.historial())
                ? dom(
                    "button",
                    { type: "button", class: "btn btn-chico btn-peligro-borde", "data-a": "borrar" },
                    LP.t("cli.borr", { x: LP.voc("cliente") })
                  )
                : null
            )
          : null
      )
    );
    // Precios especiales
    var spec = Object.keys(c.preciosEspeciales || {});
    cards.push(
      !LP.pers.modulo("preciosCliente")
        ? null
        : dom(
            "div",
            { class: "tarjeta" },
            dom(
              "div",
              { class: "tarjeta-cab" },
              dom("h3", null, LP.t("cli.27")),
              LP.permisos.puede("catalogo:editar")
                ? dom("button", { type: "button", class: "btn btn-chico", "data-a": "precio" }, IC.mas, LP.t("com.1r"))
                : null
            ),
            spec.length
              ? dom(
                  "div",
                  { class: "lista-filas" },
                  spec.map(function (vid) {
                    var x = D.variante(vid);
                    if (!x) return null;
                    return dom(
                      "div",
                      { class: "fila-lista" },
                      dom(
                        "div",
                        { class: "crece" },
                        dom("div", { class: "nombre-fila" }, x.producto.nombre),
                        dom(
                          "div",
                          { class: "sub" },
                          LP.comun.etiquetaVariante(x.variante),
                          " " +
                            LP.t("cli.28") +
                            " " +
                            (x.variante.sinPrecio ? LP.t("cli.29") : U.dinero(x.variante.precio))
                        )
                      ),
                      dom("span", { class: "negrita azul num" }, U.dinero(c.preciosEspeciales[vid])),
                      LP.permisos.puede("catalogo:editar")
                        ? [
                            dom(
                              "button",
                              {
                                type: "button",
                                class: "btn-icono",
                                "data-a": "editar-precio",
                                "data-v": vid,
                                "aria-label": LP.t("cli.cprec"),
                              },
                              IC.lapiz
                            ),
                            dom(
                              "button",
                              {
                                type: "button",
                                class: "btn-icono peligro",
                                "data-a": "quitar-precio",
                                "data-v": vid,
                                "aria-label": LP.t("cli.qprec"),
                              },
                              IC.basura
                            ),
                          ]
                        : null
                    );
                  })
                )
              : dom(
                  "p",
                  { class: "sub" },
                  LP.t("com.s") +
                    " " +
                    LP.voc("cliente") +
                    " " +
                    LP.t("cli.2a") +
                    " " +
                    LP.voc("producto", { art: "un" }) +
                    " " +
                    LP.t("cli.2b")
                )
          )
    );
    h.push(dom("div", { class: "rejilla r2 mt" }, cards));
    // Historial
    h.push(
      LP.syncEntidad && LP.syncEntidad.historyNotice ? LP.syncEntidad.historyNotice() : null,
      dom(
        "div",
        { class: "rejilla r2 mt" },
        dom(
          "div",
          { class: "tarjeta" },
          dom(
            "div",
            { class: "tarjeta-cab" },
            dom("h3", null, LP.t("cli.1z")),
            sales.length
              ? dom(
                  "a",
                  { class: "btn btn-chico", href: "#/ventas?cliente=" + encodeURIComponent(c.nombre) },
                  LP.t("cli.2c")
                )
              : null
          ),
          sales.length
            ? dom(
                "div",
                { class: "lista-filas" },
                sales.slice(0, 15).map(function (v) {
                  var s = D.saldoVenta(v);
                  return dom(
                    "a",
                    { class: "fila-lista", href: "#/ventas/" + (v.id || "") },
                    dom(
                      "div",
                      { class: "crece" },
                      dom("div", { class: "nombre-fila" }, v.tipo === "cotizacion" ? v.cotizacion : "#" + v.ticket),
                      dom("div", { class: "sub" }, U.dateTime(v.fecha))
                    ),
                    dom(
                      "div",
                      { class: "derecha" },
                      dom("div", { class: "negrita num" }, U.dinero(v.total)),
                      v.estado === "anulada"
                        ? ui.insignia(LP.t.val("Anulada"), "neutro")
                        : v.tipo === "cotizacion"
                          ? ui.insignia(LP.t("imp.3"), "info")
                          : s > 0
                            ? dom("div", { class: "rojo sub num" }, LP.t("ini.f") + " " + U.dinero(s))
                            : ui.insignia(LP.t.val("Pagado"), "ok")
                    )
                  );
                })
              )
            : dom("p", { class: "sub" }, LP.t("cli.2d"))
        ),
        dom(
          "div",
          { class: "tarjeta" },
          dom("div", { class: "tarjeta-cab" }, dom("h3", null, LP.t("cli.2e"))),
          payments.length
            ? dom(
                "div",
                { class: "lista-filas" },
                payments.slice(0, 15).map(function (p) {
                  return dom(
                    "a",
                    { class: "fila-lista", href: "#/pagos/recibo/" + (p.id || "") },
                    dom(
                      "div",
                      { class: "crece" },
                      dom("div", { class: "nombre-fila" }, p.recibo, " · " + LP.t.val(p.metodo)),
                      dom("div", { class: "sub" }, U.dateTime(p.fecha))
                    ),
                    p.anulado
                      ? ui.insignia(LP.t("cli.2f"), "neutro")
                      : dom("span", { class: "verde negrita num" }, U.dinero(p.monto))
                  );
                })
              )
            : dom("p", { class: "sub" }, LP.t("ven.1t"))
        )
      )
    );
    dom.fill(el, h);
    // "?" on the balance and on the special prices (built with DOM calls)
    ui.ayudaEn(el.querySelector(".indicador .etq"), "cliSaldo");
    el.querySelectorAll(".tarjeta-cab h3").forEach(function (t) {
      if (t.textContent === LP.t("cli.27")) ui.ayudaEn(t, "cliEspeciales");
    });

    ui.al(el, "click", "[data-a]", function (b) {
      var a = b.getAttribute("data-a");
      if (a === "repetir") {
        var draft = D.meta("borradorPOS");
        var confirm =
          draft &&
          (draft.editandoId ||
            draft.deCotizacionId ||
            draft.lineas.length ||
            draft.notas ||
            draft.otrosCargos ||
            draft.descuentoValor ||
            (draft.pago && (draft.pago.recibido != null || draft.pago.referencia)));
        var step = confirm
          ? ui.confirmar(LP.t("cli.2g"), { titulo: LP.t("pos.6"), textoSi: LP.t("pos.2t") })
          : Promise.resolve(true);
        step.then(function (yes) {
          if (yes) ui.ir("pos/duplicar/" + last.id);
        });
      } else if (a === "pago") LP.pagosUI.registrar({ clienteId: c.id });
      else if (a === "inactivo" || a === "reactivar") {
        ui.confirmar(a === "inactivo" ? "“" + c.nombre + LP.t("cli.2o") : "“" + c.nombre + LP.t("cli.2p"), {
          titulo: a === "inactivo" ? LP.t("cli.26") : LP.t("login.2l"),
          textoSi: a === "inactivo" ? LP.t("cli.26") : LP.t("login.2l"),
          peligro: a === "inactivo",
        }).then(function (yes) {
          if (yes) {
            c.estadoCliente = a === "inactivo" ? "Inactivo" : "Activo";
            D.guardarCliente(c);
            ui.toast(LP.t("cli.2q"));
            ui.refrescar();
          }
        });
      } else if (a === "borrar") {
        ui.confirmar(LP.t("cli.2r") + c.nombre + LP.t("cli.2s"), {
          titulo: LP.t("cli.2t"),
          textoSi: LP.t("com.borrar2"),
          peligro: true,
        }).then(function (yes) {
          if (yes && D.borrarCliente(c.id)) {
            ui.toast(LP.t("cli.2u"));
            ui.ir("clientes");
          }
        });
      } else if (a === "precio" && LP.permisos.puede("catalogo:editar")) {
        LP.comun.chooseVariant({
          titulo: LP.t("cli.2v"),
          alElegir: function (x) {
            requestPrice(c, x);
          },
        });
      } else if (a === "editar-precio" && LP.permisos.puede("catalogo:editar")) {
        requestPrice(c, D.variante(b.getAttribute("data-v")));
      } else if (a === "quitar-precio" && LP.permisos.puede("catalogo:editar")) {
        var vid = b.getAttribute("data-v"),
          before = c.preciosEspeciales[vid];
        delete c.preciosEspeciales[vid];
        D.guardarCliente(c);
        ui.refrescar();
        ui.toast(LP.t("cli.2w"), {
          deshacer: function () {
            c.preciosEspeciales[vid] = before;
            D.guardarCliente(c);
            ui.refrescar();
          },
        });
      }
    });
  }

  function requestPrice(c, x) {
    if (!x || !LP.permisos.puede("catalogo:editar")) return;
    var current = c.preciosEspeciales[x.variante.id];
    ui.modal({
      titulo: LP.t("pos.1c"),
      contenido: [
        dom("p", { class: "negrita" }, LP.datos.descripcion(x.producto, x.variante)),
        dom("p", { class: "sub" }, LP.t("cli.2x") + " ", LP.comun.priceNode(x.variante)),
        dom(
          "div",
          { class: "campo mt" },
          dom("label", { for: "pe-precio" }, LP.t("cli.2y") + " ", c.nombre),
          dom(
            "div",
            { class: "entrada-dinero" },
            dom("input", {
              id: "pe-precio",
              inputmode: "decimal",
              "data-autofocus": "",
              value: current !== undefined ? U.centsToText(current) : "",
              placeholder: "0.00",
            })
          )
        ),
      ],
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("cli.2z"),
          clase: "btn-primario",
          accion: function (el) {
            var p = U.aCentavos(el.querySelector("#pe-precio").value);
            if (p === null || p <= 0) {
              LP.comun.marcarError(el.querySelector("#pe-precio"), LP.t("cli.30"));
              return false;
            }
            c.preciosEspeciales = c.preciosEspeciales || {};
            c.preciosEspeciales[x.variante.id] = p;
            D.guardarCliente(c);
            ui.toast(LP.t("cli.31"));
            ui.refrescar();
          },
        },
      ],
    });
  }
})();
