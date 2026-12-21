/* =====================================================================
   23-customers.js — Clientes: lista, ficha y formulario
   Rutas: #/clientes   #/clientes/nuevo   #/clientes/ID   #/clientes/ID/editar
   Para agregar un campo nuevo al cliente: añádelo en CAMPOS (abajo) y en
   la función formHtml; se guarda solo (leerForm toma todos los name=).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC;
  var PER_PAGE = 50;
  var STATES = ["Activo", "Nuevo", "En Pausa", "Inactivo"];
  var FREQUENCIES = ["Semanal", "Dos veces por semana", "Cada dos semanas", "Cada tres semanas"]; // valores de datos (en español); se muestran con LP.t.val
  var CONTACT = ["Llamada", "WhatsApp", "Mensaje"];
  var PAYMENT_METHODS = ["Cheque o efectivo", "Solo efectivo", "Crédito"];
  function withLabels(lista) {
    return lista.map(function (x) {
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
     Formulario (se usa en página y en modal)
     ------------------------------------------------------------------ */
  function field(name, label, value, extra) {
    extra = extra || {};
    return (
      '<div class="campo"><label for="cf-' +
      name +
      '"' +
      (extra.obligatorio ? ' class="obligatorio"' : "") +
      ">" +
      esc(label) +
      "</label>" +
      '<input id="cf-' +
      name +
      '" name="' +
      name +
      '" type="' +
      (extra.tipo || "text") +
      '" value="' +
      esc(value) +
      '"' +
      (extra.ph ? ' placeholder="' + esc(extra.ph) + '"' : "") +
      (extra.modo ? ' inputmode="' + extra.modo + '"' : "") +
      (extra.auto ? ' autocomplete="' + extra.auto + '"' : ' autocomplete="off"') +
      (extra.foco ? " data-autofocus" : "") +
      ">" +
      (extra.ayuda ? '<span class="ayuda">' + esc(extra.ayuda) + "</span>" : "") +
      "</div>"
    );
  }
  function selector(name, label, lista, value, empty) {
    return (
      '<div class="campo"><label for="cf-' +
      name +
      '">' +
      esc(label) +
      '</label><select id="cf-' +
      name +
      '" name="' +
      name +
      '">' +
      ui.opciones(lista, value, empty) +
      "</select></div>"
    );
  }
  /** Solo si la empresa asigna "chofer fijo por cliente": el chofer (por su camión) que lleva a este cliente. */
  function preferredDriver(c, cfg) {
    if (cfg.asignacionChofer !== "fijo_por_cliente") return "";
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
  // Enter dentro del formulario no debe enviarlo (antes: onsubmit="return false" en línea; la política de seguridad no permite manejadores en línea).
  if (typeof document !== "undefined")
    document.addEventListener("submit", function (ev) {
      if (ev.target && ev.target.classList && ev.target.classList.contains("form-cliente")) ev.preventDefault();
    });
  function formHtml(c) {
    var cfg = D.config();
    var days = [1, 2, 3, 4, 5];
    return (
      '<form class="form-cliente" autocomplete="off">' +
      '<fieldset class="seccion"><legend>' +
      LP.t("cli.9") +
      '</legend><div class="rejilla r2">' +
      field("nombre", LP.t("cli.a"), c.nombre, { obligatorio: true, foco: !c.id, ph: LP.t("cli.b") }) +
      selector("tipo", LP.t("asis.s"), cfg.tiposCliente || [], c.tipo, LP.t("cli.c")) +
      selector("estadoCliente", LP.t("asis.f"), withLabels(STATES), c.estadoCliente) +
      selector("vendedor", LP.t("pers.a"), cfg.vendedores, c.vendedor, LP.t("cli.d")) +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>' +
      LP.t("cli.e") +
      '</legend><div class="rejilla r2">' +
      field("contacto", LP.t("cli.f"), c.contacto, { ph: LP.t("cli.g") }) +
      field("cargoContacto", LP.t("cli.h"), c.cargoContacto, { ph: LP.t("cli.i") }) +
      field("telefono", LP.t("pers.1k"), c.telefono, {
        tipo: "tel",
        modo: "tel",
        ph: "215-555-0142",
        ayuda: LP.t("cli.j"),
      }) +
      field("telefono2", LP.t("cli.k"), c.telefono2, { tipo: "tel", modo: "tel" }) +
      field("email", LP.t("login.s"), c.email, { tipo: "email", modo: "email" }) +
      selector("formaContacto", LP.t("cli.l"), withLabels(CONTACT), c.formaContacto) +
      field("horaLlamar", LP.t("cli.m"), c.horaLlamar, { ph: LP.t("cli.n") }) +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>' +
      LP.t("cli.o") +
      '</legend><div class="rejilla r2">' +
      field("direccion", LP.t("cli.p"), c.direccion, { ph: LP.t("cli.q"), auto: "street-address" }) +
      field("ciudad", LP.t("asis.e"), c.ciudad) +
      field("estado", LP.t("asis.f"), c.estado, { ph: LP.t("asis.f") }) +
      field("cp", LP.t("cli.r"), c.cp, { modo: "numeric", ph: "19140" }) +
      selector("zona", LP.t("cli.s"), cfg.zonas, c.zona, LP.t("cli.t")) +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>' +
      LP.t("cli.u") +
      '</legend><div class="rejilla r2">' +
      selector("formaPago", LP.t("cli.v"), withLabels(PAYMENT_METHODS), c.formaPago) +
      selector("frecuencia", LP.t("cli.w"), withLabels(FREQUENCIES), c.frecuencia) +
      '<div class="campo" style="grid-column:1/-1"><span class="etiqueta">' +
      LP.t("cli.x") +
      '</span><div class="chips">' +
      days
        .map(function (d) {
          return (
            '<label class="chip"><input type="checkbox" data-lista name="diasFijos" value="' +
            d +
            '"' +
            ((c.diasFijos || []).indexOf(d) >= 0 ? " checked" : "") +
            ' style="width:20px;height:20px;accent-color:var(--acento)"> ' +
            U.nombreDia(d) +
            "</label>"
          );
        })
        .join("") +
      "</div></div></div></fieldset>" +
      '<fieldset class="seccion"><legend>' +
      LP.t("pos.p") +
      '</legend><div class="rejilla r2">' +
      field("horaRecibir", LP.t("cli.y"), c.horaRecibir, { ph: LP.t("cli.z") }) +
      field("avisoChofer", LP.t("cli.10"), c.avisoChofer, { ph: LP.t("cli.11") }) +
      preferredDriver(c, cfg) +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>' +
      LP.t("pos.u") +
      '</legend><div class="campo"><label for="cf-notas">' +
      LP.t("pos.u") +
      '</label><textarea id="cf-notas" name="notas" rows="3">' +
      esc(c.notas) +
      "</textarea></div></fieldset>" +
      LP.campos.formHtml("clientes", c.campos, { deshabilitado: !LP.permisos.puede("clientes:editar") }) +
      "</form>"
    );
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

  /** Lee y valida. Devuelve el cliente listo o null (y marca los errores). */
  function read(el, base) {
    LP.comun.limpiarErrores(el);
    var f = ui.leerForm(el);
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
      LP.comun.errorCampo(el, "nombre", LP.t("cli.12"));
      ok = false;
    }
    if (ok && !c.direccion && !c.telefono) {
      LP.comun.errorCampo(el, "direccion", LP.t("cli.13"));
      ok = false;
    }
    if (ok && c.telefono && U.soloDigitos(c.telefono).length < 10) {
      LP.comun.errorCampo(el, "telefono", LP.t("cli.14"));
      ok = false;
    }
    if (ok && c.telefono2 && U.soloDigitos(c.telefono2).length < 10) {
      LP.comun.errorCampo(el, "telefono2", LP.t("cli.15"));
      ok = false;
    }
    if (ok && c.cp && !/^\d{5}$/.test(c.cp)) {
      LP.comun.errorCampo(el, "cp", LP.t("cli.16"));
      ok = false;
    }
    if (ok && c.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) {
      LP.comun.errorCampo(el, "email", LP.t("cli.17"));
      ok = false;
    }
    if (ok) {
      // campos personalizados (valores por id del campo; ver js/28-fields.js)
      var cp = LP.campos.leer(el, "clientes", base.campos);
      if (cp.error) ok = false;
      else if (Object.keys(cp.valores).length || base.campos) c.campos = cp.valores;
    }
    return ok ? c : null;
  }

  /** Guarda con aviso de posible duplicado. Devuelve Promise<cliente|null>. */
  function saveWithDuplicates(c) {
    var s = LP.login && LP.login.sesion(),
      actor = s ? { usuarioId: s.usuarioId, empresaId: s.empresaId } : null;
    function samePerson() {
      var current = LP.login && LP.login.sesion();
      if (actor && (!current || current.usuarioId !== actor.usuarioId || current.empresaId !== actor.empresaId))
        throw new Error(LP.t("cli.18"));
    }
    var dups = D.posiblesDuplicados(c);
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

  /** Formulario en ventana (lo usa el Punto de Venta para "+ Cliente nuevo" sin salir). */
  function modalForm(c, onSave, preset) {
    var base = c ? U.clonar(c) : emptyCustomer();
    if (preset)
      Object.keys(preset).forEach(function (k) {
        if (preset[k]) base[k] = preset[k];
      });
    ui.modal({
      titulo: c ? LP.t("perf.6") + " " + LP.voc("cliente") : LP.voc.nuevo("cliente"),
      tam: "grande",
      html: formHtml(base),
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

  LP.clientesUI = { formularioModal: modalForm, clienteVacio: emptyCustomer };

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
        ? '<a class="btn btn-primario" href="#/clientes/nuevo">' + IC.mas + esc(LP.voc.nuevo("cliente")) + "</a>"
        : ""
    );
    el.innerHTML =
      '<div class="buscador">' +
      IC.buscar +
      '<input type="search" id="c-q" placeholder="' +
      esc(LP.t("cli.1f")) +
      '" value="' +
      esc(filters.q) +
      '"></div>' +
      '<div class="chips mt-s" id="c-filtros">' +
      '<select class="chip" data-f="estado" aria-label="' +
      esc(LP.t("asis.f")) +
      '">' +
      ui.opciones(withLabels(STATES), filters.estado, LP.t("cli.1g")) +
      "</select>" +
      '<select class="chip" data-f="tipo" aria-label="' +
      esc(LP.t("ven.7")) +
      '">' +
      ui.opciones(cfg.tiposCliente || [], filters.tipo, LP.t("ven.8")) +
      "</select>" +
      '<select class="chip" data-f="zona" aria-label="' +
      esc(LP.t("imp.y")) +
      '">' +
      ui.opciones(cfg.zonas, filters.zona, LP.t("ven.3")) +
      "</select>" +
      '<select class="chip" data-f="vendedor" aria-label="' +
      esc(LP.t("pers.a")) +
      '">' +
      ui.opciones(cfg.vendedores, filters.vendedor, LP.t("cli.1h")) +
      "</select>" +
      '<button type="button" class="chip' +
      (filters.conSaldo ? " activo" : "") +
      '" id="c-saldo">' +
      LP.t("cli.1i") +
      "</button>" +
      (LP.pers.modulo("importar")
        ? '<a class="chip" href="#/config/importar-clientes">' + IC.subir + LP.t("pers.11") + "</a>"
        : "") +
      "</div>" +
      '<div class="tarjeta mt" id="c-tabla"></div>';
    var hace7 = U.sumarDias(U.hoy(), -6);
    function searchFieldValues(c) {
      var fields = LP.campos;
      return fields && typeof fields.textoBusqueda === "function" ? fields.textoBusqueda("clientes", c.campos) : "";
    }
    function paint() {
      var r = all
        .filter(function (c) {
          if (filters.estado && c.estadoCliente !== filters.estado) return false;
          if (filters.zona && c.zona !== filters.zona) return false;
          if (filters.vendedor && c.vendedor !== filters.vendedor) return false;
          if (filters.tipo && c.tipo !== filters.tipo) return false;
          if (filters.conSaldo && D.saldoCliente(c.id) <= 0) return false;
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
        if (v.tipo === "venta" && v.estado !== "anulada" && U.fechaClave(v.fecha) >= hace7)
          week[v.clienteId] = (week[v.clienteId] || 0) + v.total;
      });
      var chunk = r.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
      el.querySelector("#c-tabla").innerHTML = r.length
        ? '<p class="sub mb">' +
          U.plural(r.length, LP.voc("cliente"), LP.voc("cliente", { plural: true })) +
          "</p>" +
          '<div class="tabla-env"><table class="tabla"><thead><tr><th>' +
          LP.t("cli.1j") +
          '</th><th class="ocultar-movil">' +
          LP.t("ven.7") +
          '</th><th class="ocultar-movil">' +
          LP.t("imp.y") +
          '</th><th class="ocultar-movil">' +
          LP.t("pers.a") +
          "</th><th>" +
          LP.t("asis.f") +
          '</th><th class="num ocultar-movil">' +
          LP.t("cli.1k") +
          '</th><th class="num">' +
          LP.t("ini.f") +
          "</th></tr></thead><tbody>" +
          chunk
            .map(function (c) {
              var s = D.saldoCliente(c.id);
              return (
                '<tr class="clic" data-id="' +
                esc(c.id) +
                '"><td><div class="nombre-fila">' +
                esc(LP.t.val(c.nombre)) +
                LP.comun.insigniaPrueba(c) +
                '</div><div class="sub">' +
                esc(c.direccion || c.telefono || c.id) +
                "</div></td>" +
                '<td class="ocultar-movil">' +
                esc(c.tipo || "—") +
                '</td><td class="ocultar-movil">' +
                esc(c.zona || "—") +
                '</td><td class="ocultar-movil">' +
                esc(c.vendedor || "—") +
                "</td>" +
                "<td>" +
                stateBadge(c.estadoCliente) +
                '</td><td class="num negrita ocultar-movil">' +
                U.dinero(week[c.id] || 0) +
                "</td>" +
                '<td class="num ' +
                (s > 0 ? "rojo negrita" : "terc") +
                '">' +
                (s > 0
                  ? U.dinero(s)
                  : s < 0
                    ? '<span class="verde">' + LP.t("pos.x") + " " + U.dinero(-s) + "</span>"
                    : "—") +
                "</td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div>" +
          LP.comun.paginador(page, r.length, PER_PAGE)
        : "";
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

  /* ---------------- Formulario en página ---------------- */
  function formPage(el, c) {
    var base = c ? U.clonar(c) : emptyCustomer();
    ui.encabezado(
      c ? LP.t("perf.6") + " " + LP.voc("cliente") : LP.voc.nuevo("cliente"),
      c ? LP.t.val(c.nombre) + " · " + c.id : LP.t("cli.1n"),
      '<a class="btn btn-secundario" href="' +
        (c ? "#/clientes/" + esc(c.id) : "#/clientes") +
        '">' +
        LP.t("app.a") +
        "</a>"
    );
    el.innerHTML =
      '<div style="max-width:880px">' +
      formHtml(base) +
      '<div class="fila" style="justify-content:flex-end"><a class="btn btn-grande" href="' +
      (c ? "#/clientes/" + esc(c.id) : "#/clientes") +
      '">' +
      LP.t("app.a") +
      "</a>" +
      '<button type="button" class="btn btn-primario btn-grande" id="cf-guardar">' +
      LP.t("cli.1o") +
      " " +
      esc(LP.voc("cliente")) +
      "</button></div></div>";
    formHints(el);
    // el teléfono se formatea al salir del campo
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
      el.innerHTML =
        '<div class="tarjeta">' +
        ui.vacio(LP.t("cli.1p"), "", '<a class="btn" href="#/clientes">' + LP.t("login.12") + "</a>") +
        "</div>";
      return;
    }
    var balance = D.saldoCliente(c.id),
      days = D.antiguedadCliente(c.id);
    ui.encabezado(
      LP.t.val(c.nombre),
      (c.demo ? LP.t("cli.1q") + " " : "") +
        c.id +
        " · " +
        (c.zona ? LP.t("imp.y") + " " + c.zona : LP.t("ven.o")) +
        " · " +
        LP.t.val(c.estadoCliente || ""),
      '<a class="btn btn-secundario" href="#/clientes">' +
        IC.atras +
        esc(LP.voc("cliente", { plural: true, mayus: true })) +
        "</a>"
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

    var acc =
      '<a class="btn btn-primario btn-grande" href="#/pos/nueva?cliente=' +
      esc(c.id) +
      '">' +
      IC.mas +
      LP.t("ini.1") +
      "</a>" +
      (last ? '<button type="button" class="btn btn-grande" data-a="repetir">' + LP.t("cli.1r") + "</button>" : "") +
      (tel
        ? '<a class="btn btn-grande" href="tel:' +
          esc(U.soloDigitos(tel)) +
          '">' +
          IC.telefono +
          LP.t("cli.1s") +
          "</a>" +
          '<a class="btn btn-grande" target="_blank" rel="noopener" href="' +
          esc(LP.comun.urlWhatsApp(tel)) +
          '">' +
          IC.mensaje +
          "WhatsApp</a>"
        : "") +
      (c.direccion
        ? '<a class="btn btn-grande" target="_blank" rel="noopener" href="' +
          esc(LP.comun.urlMapa(c)) +
          '">' +
          IC.mapa +
          LP.t("cli.1t") +
          "</a>"
        : "") +
      (c.id !== "CL-0000" && LP.permisos.puede("clientes:editar")
        ? '<a class="btn btn-grande" href="#/clientes/' + esc(c.id) + '/editar">' + IC.lapiz + LP.t("perf.6") + "</a>"
        : "");
    var h = '<div class="grupo-botones mb">' + acc + "</div>";
    h +=
      '<div class="rejilla r3">' +
      '<div class="tarjeta indicador"><span class="etq">' +
      LP.t("ini.f") +
      '</span><span class="valor' +
      (balance > 0 ? " rojo" : " verde") +
      '">' +
      (balance < 0 ? LP.t("pos.x") + " " + U.dinero(-balance) : U.dinero(balance)) +
      "</span>" +
      '<span class="det">' +
      (balance > 0 ? LP.t("cli.1u") + " " + U.plural(days, LP.t("cli.1v"), LP.t("ini.j")) : LP.t("cli.1w")) +
      (D.aFavorCliente(c.id) > 0 && balance >= 0
        ? ' · <span class="verde negrita">' +
          LP.t("cli.1x") +
          " " +
          U.dinero(D.aFavorCliente(c.id)) +
          " " +
          LP.t("cli.1y") +
          "</span>"
        : "") +
      "</span>" +
      (balance > 0 && LP.permisos.puede("cobro:registrar") && D.ventasCobrables(c.id).length
        ? '<button type="button" class="btn btn-ok mt-s" data-a="pago">' + IC.pagos + LP.t("ven.11") + "</button>"
        : "") +
      (D.aFavorCliente(c.id) > 0 && D.ventasConSaldo(c.id).length
        ? '<button type="button" class="btn btn-azul mt-s" data-a="afavor">' +
          LP.t("pos.10") +
          U.dinero(D.aFavorCliente(c.id)) +
          ")</button>"
        : "") +
      "</div>" +
      '<div class="tarjeta indicador"><span class="etq">' +
      LP.t("cli.1z") +
      '</span><span class="valor">' +
      purchases.length +
      '</span><span class="det">' +
      (last ? LP.t("cli.20") + " " + U.fechaCorta(last.fecha) : LP.t("cli.21")) +
      "</span></div>" +
      '<div class="tarjeta indicador"><span class="etq">' +
      LP.t("cli.v") +
      '</span><span class="valor" style="font-size:1.375rem">' +
      esc(c.formaPago ? LP.t.val(c.formaPago) : "—") +
      "</span>" +
      (c.formaPago === "Solo efectivo" ? ui.insignia(LP.t("pos.y"), "peligro") : "") +
      "</div></div>";

    function datum(t, v) {
      return v ? "<dt>" + esc(t) + "</dt><dd>" + esc(v) + "</dd>" : "";
    }
    h +=
      '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>' +
      LP.t("cli.22") +
      "</h3>" +
      stateBadge(c.estadoCliente) +
      '</div><dl class="ficha-datos">' +
      datum(LP.t("cli.p"), [c.direccion, c.ciudad, c.estado, c.cp].filter(Boolean).join(", ")) +
      datum(LP.t("imp.y"), c.zona) +
      datum(LP.t("pers.1k"), c.telefono) +
      datum(LP.t("cli.k"), c.telefono2) +
      datum(LP.t("login.s"), c.email) +
      datum(LP.t("cli.e"), [c.contacto, c.cargoContacto].filter(Boolean).join(" · ")) +
      datum(LP.t("cli.l"), LP.t.val(c.formaContacto)) +
      datum(LP.t("cli.m"), c.horaLlamar) +
      datum(LP.t("ven.7"), c.tipo) +
      datum(LP.voc("vendedor", { mayus: true }), c.vendedor) +
      datum(LP.t("cli.23"), LP.t.val(c.frecuencia)) +
      datum(LP.t("cli.24"), (c.diasFijos || []).map(U.nombreDia).join(", ")) +
      datum(LP.t("cli.y"), c.horaRecibir) +
      datum(LP.t("cli.25"), c.avisoChofer) +
      datum(LP.t("pos.u"), LP.t.val(c.notas)) +
      datum(LP.t("fx.desde", { x: LP.voc("cliente", { mayus: true }) }), c.creado ? U.fechaCorta(c.creado) : "") +
      LP.campos.datosHtml("clientes", c.campos) +
      "</dl>" +
      (c.id !== "CL-0000" && LP.permisos.puede("clientes:editar")
        ? '<div class="grupo-botones mt">' +
          (c.estadoCliente !== "Inactivo"
            ? '<button type="button" class="btn btn-chico btn-peligro-borde" data-a="inactivo">' +
              LP.t("cli.26") +
              "</button>"
            : '<button type="button" class="btn btn-chico" data-a="reactivar">' + LP.t("login.2l") + "</button>") +
          (!D.clienteTieneMovimientos(c.id) &&
          !(LP.syncEntidad && LP.syncEntidad.historial && LP.syncEntidad.historial())
            ? '<button type="button" class="btn btn-chico btn-peligro-borde" data-a="borrar">' +
              esc(LP.t("cli.borr", { x: LP.voc("cliente") })) +
              "</button>"
            : "") +
          "</div>"
        : "") +
      "</div>";
    // Precios especiales
    var spec = Object.keys(c.preciosEspeciales || {});
    h +=
      (!LP.pers.modulo("preciosCliente")
        ? ""
        : '<div class="tarjeta"><div class="tarjeta-cab"><h3>' +
          LP.t("cli.27") +
          "</h3>" +
          (LP.permisos.puede("catalogo:editar")
            ? '<button type="button" class="btn btn-chico" data-a="precio">' + IC.mas + LP.t("com.1r") + "</button>"
            : "") +
          "</div>" +
          (spec.length
            ? '<div class="lista-filas">' +
              spec
                .map(function (vid) {
                  var x = D.variante(vid);
                  if (!x) return "";
                  return (
                    '<div class="fila-lista"><div class="crece"><div class="nombre-fila">' +
                    esc(x.producto.nombre) +
                    '</div><div class="sub">' +
                    esc(LP.comun.etiquetaVariante(x.variante)) +
                    " " +
                    LP.t("cli.28") +
                    " " +
                    (x.variante.sinPrecio ? LP.t("cli.29") : U.dinero(x.variante.precio)) +
                    '</div></div><span class="negrita azul num">' +
                    U.dinero(c.preciosEspeciales[vid]) +
                    "</span>" +
                    (LP.permisos.puede("catalogo:editar")
                      ? '<button type="button" class="btn-icono" data-a="editar-precio" data-v="' +
                        esc(vid) +
                        '" aria-label="' +
                        esc(LP.t("cli.cprec")) +
                        '">' +
                        IC.lapiz +
                        "</button>" +
                        '<button type="button" class="btn-icono peligro" data-a="quitar-precio" data-v="' +
                        esc(vid) +
                        '" aria-label="' +
                        esc(LP.t("cli.qprec")) +
                        '">' +
                        IC.basura +
                        "</button>"
                      : "") +
                    "</div>"
                  );
                })
                .join("") +
              "</div>"
            : '<p class="sub">' +
              LP.t("com.s") +
              " " +
              esc(LP.voc("cliente")) +
              " " +
              LP.t("cli.2a") +
              " " +
              esc(LP.voc("producto", { art: "un" })) +
              " " +
              LP.t("cli.2b") +
              "</p>") +
          "</div>") + "</div>";
    // Historial
    h +=
      (LP.syncEntidad && LP.syncEntidad.avisoHistorial ? LP.syncEntidad.avisoHistorial() : "") +
      '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>' +
      LP.t("cli.1z") +
      "</h3>" +
      (sales.length
        ? '<a class="btn btn-chico" href="#/ventas?cliente=' +
          encodeURIComponent(c.nombre) +
          '">' +
          LP.t("cli.2c") +
          "</a>"
        : "") +
      "</div>" +
      (sales.length
        ? '<div class="lista-filas">' +
          sales
            .slice(0, 15)
            .map(function (v) {
              var s = D.saldoVenta(v);
              return (
                '<a class="fila-lista" href="#/ventas/' +
                esc(v.id) +
                '"><div class="crece"><div class="nombre-fila">' +
                (v.tipo === "cotizacion" ? esc(v.cotizacion) : "#" + v.ticket) +
                '</div><div class="sub">' +
                esc(U.fechaHora(v.fecha)) +
                "</div></div>" +
                '<div class="derecha"><div class="negrita num">' +
                U.dinero(v.total) +
                "</div>" +
                (v.estado === "anulada"
                  ? ui.insignia(LP.t.val("Anulada"), "neutro")
                  : v.tipo === "cotizacion"
                    ? ui.insignia(LP.t("imp.3"), "info")
                    : s > 0
                      ? '<div class="rojo sub num">' + LP.t("ini.f") + " " + U.dinero(s) + "</div>"
                      : ui.insignia(LP.t.val("Pagado"), "ok")) +
                "</div></a>"
              );
            })
            .join("") +
          "</div>"
        : '<p class="sub">' + LP.t("cli.2d") + "</p>") +
      "</div>" +
      '<div class="tarjeta"><div class="tarjeta-cab"><h3>' +
      LP.t("cli.2e") +
      "</h3></div>" +
      (payments.length
        ? '<div class="lista-filas">' +
          payments
            .slice(0, 15)
            .map(function (p) {
              return (
                '<a class="fila-lista" href="#/pagos/recibo/' +
                esc(p.id) +
                '"><div class="crece"><div class="nombre-fila">' +
                esc(p.recibo) +
                " · " +
                esc(LP.t.val(p.metodo)) +
                '</div><div class="sub">' +
                esc(U.fechaHora(p.fecha)) +
                "</div></div>" +
                (p.anulado
                  ? ui.insignia(LP.t("cli.2f"), "neutro")
                  : '<span class="verde negrita num">' + U.dinero(p.monto) + "</span>") +
                "</a>"
              );
            })
            .join("") +
          "</div>"
        : '<p class="sub">' + LP.t("ven.1t") + "</p>") +
      "</div></div>";
    el.innerHTML = h;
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
      else if (a === "afavor") {
        ui.confirmar(
          LP.t("cli.2h") +
            " " +
            U.dinero(D.aFavorCliente(c.id)) +
            " " +
            LP.t("cli.2i") +
            " " +
            c.nombre +
            " " +
            LP.t("cli.2j"),
          { titulo: LP.t("cli.2k"), textoSi: LP.t("cli.2l") }
        ).then(function (yes) {
          if (yes) {
            var t = D.aplicarAFavor(c.id);
            ui.toast(LP.t("cli.2m") + " " + U.dinero(t) + " " + LP.t("cli.2n"));
            ui.refrescar();
          }
        });
      } else if (a === "inactivo" || a === "reactivar") {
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
        LP.comun.elegirVariante({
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
      html:
        '<p class="negrita">' +
        esc(LP.datos.descripcion(x.producto, x.variante)) +
        '</p><p class="sub">' +
        LP.t("cli.2x") +
        " " +
        LP.comun.precioHtml(x.variante) +
        "</p>" +
        '<div class="campo mt"><label for="pe-precio">' +
        LP.t("cli.2y") +
        " " +
        esc(c.nombre) +
        '</label><div class="entrada-dinero"><input id="pe-precio" inputmode="decimal" data-autofocus value="' +
        (current !== undefined ? U.centavosATexto(current) : "") +
        '" placeholder="0.00"></div></div>',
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
