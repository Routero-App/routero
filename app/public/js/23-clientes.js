/* =====================================================================
   23-clientes.js — Clientes: lista, ficha y formulario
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
  var POR_PAGINA = 50;
  var ESTADOS = ["Activo", "Nuevo", "En Pausa", "Inactivo"];
  var FRECUENCIAS = ["Semanal", "Dos veces por semana", "Cada dos semanas", "Cada tres semanas"]; // valores de datos (en español); se muestran con LP.t.val
  var CONTACTO = ["Llamada", "WhatsApp", "Mensaje"];
  var FORMAS_PAGO = ["Cheque o efectivo", "Solo efectivo", "Crédito"];
  function conEtiquetas(lista) {
    return lista.map(function (x) {
      return { v: x, t: LP.t.val(x) };
    });
  }
  var filtros = { q: "", estado: "", zona: "", vendedor: "", tipo: "", conSaldo: false };
  var pagina = 0;

  function clienteVacio() {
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
  function insigniaEstado(e) {
    return ui.insignia(
      LP.t.val(e || "Activo"),
      e === "Activo" ? "ok" : e === "Nuevo" ? "info" : e === "En Pausa" ? "aviso" : "neutro"
    );
  }

  /* ------------------------------------------------------------------
     Formulario (se usa en página y en modal)
     ------------------------------------------------------------------ */
  function campo(nombre, etiqueta, valor, extra) {
    extra = extra || {};
    return (
      '<div class="campo"><label for="cf-' +
      nombre +
      '"' +
      (extra.obligatorio ? ' class="obligatorio"' : "") +
      ">" +
      esc(etiqueta) +
      "</label>" +
      '<input id="cf-' +
      nombre +
      '" name="' +
      nombre +
      '" type="' +
      (extra.tipo || "text") +
      '" value="' +
      esc(valor) +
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
  function selector(nombre, etiqueta, lista, valor, vacio) {
    return (
      '<div class="campo"><label for="cf-' +
      nombre +
      '">' +
      esc(etiqueta) +
      '</label><select id="cf-' +
      nombre +
      '" name="' +
      nombre +
      '">' +
      ui.opciones(lista, valor, vacio) +
      "</select></div>"
    );
  }
  /** Solo si la empresa asigna "chofer fijo por cliente": el chofer (por su camión) que lleva a este cliente. */
  function choferPreferido(c, cfg) {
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
    var dias = [1, 2, 3, 4, 5];
    return (
      '<form class="form-cliente" autocomplete="off">' +
      '<fieldset class="seccion"><legend>' +
      LP.t("cli.9") +
      '</legend><div class="rejilla r2">' +
      campo("nombre", LP.t("cli.a"), c.nombre, { obligatorio: true, foco: !c.id, ph: LP.t("cli.b") }) +
      selector("tipo", LP.t("asis.s"), cfg.tiposCliente || [], c.tipo, LP.t("cli.c")) +
      selector("estadoCliente", LP.t("asis.f"), conEtiquetas(ESTADOS), c.estadoCliente) +
      selector("vendedor", LP.t("pers.a"), cfg.vendedores, c.vendedor, LP.t("cli.d")) +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>' +
      LP.t("cli.e") +
      '</legend><div class="rejilla r2">' +
      campo("contacto", LP.t("cli.f"), c.contacto, { ph: LP.t("cli.g") }) +
      campo("cargoContacto", LP.t("cli.h"), c.cargoContacto, { ph: LP.t("cli.i") }) +
      campo("telefono", LP.t("pers.1k"), c.telefono, {
        tipo: "tel",
        modo: "tel",
        ph: "215-555-0142",
        ayuda: LP.t("cli.j"),
      }) +
      campo("telefono2", LP.t("cli.k"), c.telefono2, { tipo: "tel", modo: "tel" }) +
      campo("email", LP.t("login.s"), c.email, { tipo: "email", modo: "email" }) +
      selector("formaContacto", LP.t("cli.l"), conEtiquetas(CONTACTO), c.formaContacto) +
      campo("horaLlamar", LP.t("cli.m"), c.horaLlamar, { ph: LP.t("cli.n") }) +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>' +
      LP.t("cli.o") +
      '</legend><div class="rejilla r2">' +
      campo("direccion", LP.t("cli.p"), c.direccion, { ph: LP.t("cli.q"), auto: "street-address" }) +
      campo("ciudad", LP.t("asis.e"), c.ciudad) +
      campo("estado", LP.t("asis.f"), c.estado, { ph: LP.t("asis.f") }) +
      campo("cp", LP.t("cli.r"), c.cp, { modo: "numeric", ph: "19140" }) +
      selector("zona", LP.t("cli.s"), cfg.zonas, c.zona, LP.t("cli.t")) +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>' +
      LP.t("cli.u") +
      '</legend><div class="rejilla r2">' +
      selector("formaPago", LP.t("cli.v"), conEtiquetas(FORMAS_PAGO), c.formaPago) +
      selector("frecuencia", LP.t("cli.w"), conEtiquetas(FRECUENCIAS), c.frecuencia) +
      '<div class="campo" style="grid-column:1/-1"><span class="etiqueta">' +
      LP.t("cli.x") +
      '</span><div class="chips">' +
      dias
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
      campo("horaRecibir", LP.t("cli.y"), c.horaRecibir, { ph: LP.t("cli.z") }) +
      campo("avisoChofer", LP.t("cli.10"), c.avisoChofer, { ph: LP.t("cli.11") }) +
      choferPreferido(c, cfg) +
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
  function ayudasFormulario(raiz) {
    var pago = raiz.querySelector('[name="formaPago"]'),
      zona = raiz.querySelector('[name="zona"]'),
      dias = raiz.querySelector('[name="diasFijos"]');
    if (pago) ui.ayudaEn(pago.labels[0], "cliPago");
    if (zona) ui.ayudaEn(zona.labels[0], "cliZona");
    if (dias) ui.ayudaEn(dias.closest(".campo").querySelector(".etiqueta"), "cliDias");
  }

  /** Lee y valida. Devuelve el cliente listo o null (y marca los errores). */
  function leer(el, base) {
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
      // campos personalizados (valores por id del campo; ver js/28-campos.js)
      var cp = LP.campos.leer(el, "clientes", base.campos);
      if (cp.error) ok = false;
      else if (Object.keys(cp.valores).length || base.campos) c.campos = cp.valores;
    }
    return ok ? c : null;
  }

  /** Guarda con aviso de posible duplicado. Devuelve Promise<cliente|null>. */
  function guardarConDuplicados(c) {
    var s = LP.login && LP.login.sesion(),
      actor = s ? { usuarioId: s.usuarioId, empresaId: s.empresaId } : null;
    function mismaPersona() {
      var actual = LP.login && LP.login.sesion();
      if (actor && (!actual || actual.usuarioId !== actor.usuarioId || actual.empresaId !== actor.empresaId))
        throw new Error(LP.t("cli.18"));
    }
    var dups = D.posiblesDuplicados(c);
    var paso = dups.length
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
    return paso.then(async function (si) {
      if (!si) return null;
      mismaPersona();
      return D.guardarCliente(c);
    });
  }

  /** Formulario en ventana (lo usa el Punto de Venta para "+ Cliente nuevo" sin salir). */
  function formularioModal(c, alGuardar, preset) {
    var base = c ? U.clonar(c) : clienteVacio();
    if (preset)
      Object.keys(preset).forEach(function (k) {
        if (preset[k]) base[k] = preset[k];
      });
    ui.modal({
      titulo: c ? LP.t("perf.6") + " " + LP.voc("cliente") : LP.voc.nuevo("cliente"),
      tam: "grande",
      html: formHtml(base),
      alMontar: ayudasFormulario,
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("cli.1d"),
          clase: "btn-primario",
          accion: function (el) {
            var x = leer(el, base);
            if (!x) return false;
            return guardarConDuplicados(x).then(function (g) {
              if (!g) return false;
              ui.toast(LP.t("fx.guardado", { x: LP.voc("cliente", { mayus: true }), nombre: g.nombre }));
              if (alGuardar) alGuardar(g);
            });
          },
        },
      ],
    });
  }

  LP.clientesUI = { formularioModal: formularioModal, clienteVacio: clienteVacio };

  /* ------------------------------------------------------------------ */
  LP.pantallas.clientes = {
    render: function (el, args) {
      if (args[0] === "nuevo") return pagFormulario(el, null);
      if (args[0] && args[1] === "editar") return pagFormulario(el, D.cliente(args[0]));
      if (args[0]) return ficha(el, args[0]);
      lista(el);
    },
  };

  /* ---------------- Lista ---------------- */
  function lista(el) {
    var cfg = D.config(),
      todos = D.clientes();
    var activos = todos.filter(function (c) {
      return c.estadoCliente === "Activo" || c.estadoCliente === "Nuevo";
    }).length;
    ui.encabezado(
      LP.voc("cliente", { plural: true, mayus: true }),
      U.plural(todos.length, LP.voc("cliente"), LP.voc("cliente", { plural: true })) +
        " · " +
        U.plural(activos, LP.t("fx.activo"), LP.t("fx.activos")) +
        " · " +
        (todos.length - activos) +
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
      esc(filtros.q) +
      '"></div>' +
      '<div class="chips mt-s" id="c-filtros">' +
      '<select class="chip" data-f="estado" aria-label="' +
      esc(LP.t("asis.f")) +
      '">' +
      ui.opciones(conEtiquetas(ESTADOS), filtros.estado, LP.t("cli.1g")) +
      "</select>" +
      '<select class="chip" data-f="tipo" aria-label="' +
      esc(LP.t("ven.7")) +
      '">' +
      ui.opciones(cfg.tiposCliente || [], filtros.tipo, LP.t("ven.8")) +
      "</select>" +
      '<select class="chip" data-f="zona" aria-label="' +
      esc(LP.t("imp.y")) +
      '">' +
      ui.opciones(cfg.zonas, filtros.zona, LP.t("ven.3")) +
      "</select>" +
      '<select class="chip" data-f="vendedor" aria-label="' +
      esc(LP.t("pers.a")) +
      '">' +
      ui.opciones(cfg.vendedores, filtros.vendedor, LP.t("cli.1h")) +
      "</select>" +
      '<button type="button" class="chip' +
      (filtros.conSaldo ? " activo" : "") +
      '" id="c-saldo">' +
      LP.t("cli.1i") +
      "</button>" +
      (LP.pers.modulo("importar")
        ? '<a class="chip" href="#/config/importar-clientes">' + IC.subir + LP.t("pers.11") + "</a>"
        : "") +
      "</div>" +
      '<div class="tarjeta mt" id="c-tabla"></div>';
    var hace7 = U.sumarDias(U.hoy(), -6);
    function valoresCamposBusqueda(c) {
      var campos = LP.campos;
      return campos && typeof campos.textoBusqueda === "function" ? campos.textoBusqueda("clientes", c.campos) : "";
    }
    function pintar() {
      var r = todos
        .filter(function (c) {
          if (filtros.estado && c.estadoCliente !== filtros.estado) return false;
          if (filtros.zona && c.zona !== filtros.zona) return false;
          if (filtros.vendedor && c.vendedor !== filtros.vendedor) return false;
          if (filtros.tipo && c.tipo !== filtros.tipo) return false;
          if (filtros.conSaldo && D.saldoCliente(c.id) <= 0) return false;
          return U.coincide(
            [c.nombre, c.contacto, c.direccion, c.telefono, c.telefono2, c.id, c.email, valoresCamposBusqueda(c)].join(
              " "
            ),
            filtros.q
          );
        })
        .sort(function (a, b) {
          return a.id === "CL-0000" ? -1 : b.id === "CL-0000" ? 1 : a.nombre.localeCompare(b.nombre);
        });
      var semana = {};
      D.ventas().forEach(function (v) {
        if (v.tipo === "venta" && v.estado !== "anulada" && U.fechaClave(v.fecha) >= hace7)
          semana[v.clienteId] = (semana[v.clienteId] || 0) + v.total;
      });
      var trozo = r.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);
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
          trozo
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
                insigniaEstado(c.estadoCliente) +
                '</td><td class="num negrita ocultar-movil">' +
                U.dinero(semana[c.id] || 0) +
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
          LP.comun.paginador(pagina, r.length, POR_PAGINA)
        : "";
      if (!r.length) el.querySelector("#c-tabla").replaceChildren(vacioClientes());
    }
    function hayFiltro() {
      return !!(filtros.q || filtros.estado || filtros.zona || filtros.vendedor || filtros.tipo || filtros.conSaldo);
    }
    /** "Nothing yet" on first use; "no results" with Clear filters when a filter or search is on. */
    function vacioClientes() {
      if (hayFiltro())
        return LP.comun.vacio({
          icono: "buscar",
          titulo: LP.t("vacio.sinResultados.t"),
          texto: LP.t("vacio.sinResultados.x"),
          secundaria: {
            texto: LP.t("vacio.limpiar"),
            al: function () {
              filtros.q = filtros.estado = filtros.zona = filtros.vendedor = filtros.tipo = "";
              filtros.conSaldo = false;
              el.querySelector("#c-q").value = "";
              el.querySelectorAll("#c-filtros select").forEach(function (s) {
                s.value = "";
              });
              el.querySelector("#c-saldo").classList.remove("activo");
              pagina = 0;
              pintar();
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
        filtros.q = ev.target.value;
        pagina = 0;
        pintar();
      }, 150)
    );
    el.querySelector("#c-filtros").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f");
      if (f) {
        filtros[f] = ev.target.value;
        pagina = 0;
        pintar();
      }
    });
    el.querySelector("#c-saldo").onclick = function (ev) {
      filtros.conSaldo = !filtros.conSaldo;
      ev.currentTarget.classList.toggle("activo", filtros.conSaldo);
      pagina = 0;
      pintar();
    };
    ui.al(el, "click", "tr[data-id]", function (tr) {
      ui.ir("clientes/" + tr.getAttribute("data-id"));
    });
    ui.al(el, "click", "[data-pagina]", function (b) {
      pagina = +b.getAttribute("data-pagina");
      pintar();
      window.scrollTo(0, 0);
    });
    pintar();
  }

  /* ---------------- Formulario en página ---------------- */
  function pagFormulario(el, c) {
    var base = c ? U.clonar(c) : clienteVacio();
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
    ayudasFormulario(el);
    // el teléfono se formatea al salir del campo
    ["telefono", "telefono2"].forEach(function (n) {
      el.querySelector('[name="' + n + '"]').addEventListener("blur", function (ev) {
        ev.target.value = U.formatoTelefono(ev.target.value);
      });
    });
    el.querySelector("#cf-guardar").onclick = function () {
      var x = leer(el, base);
      if (!x) return;
      guardarConDuplicados(x).then(function (g) {
        if (!g) return;
        ui.toast(LP.t("fx.guardado", { x: LP.voc("cliente", { mayus: true }), nombre: g.nombre }));
        ui.ir("clientes/" + g.id);
      });
    };
  }

  /* ---------------- Ficha ---------------- */
  function ficha(el, id) {
    var c = D.cliente(id);
    if (!c) {
      ui.encabezado(LP.t("pers.1"), "");
      el.innerHTML =
        '<div class="tarjeta">' +
        ui.vacio(LP.t("cli.1p"), "", '<a class="btn" href="#/clientes">' + LP.t("login.12") + "</a>") +
        "</div>";
      return;
    }
    var saldo = D.saldoCliente(c.id),
      dias = D.antiguedadCliente(c.id);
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
    var ventas = LP.permisos
      .ventas()
      .filter(function (v) {
        return v.clienteId === c.id;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : (b.ticket || 0) - (a.ticket || 0);
      });
    var compras = ventas.filter(function (v) {
      return v.tipo === "venta" && v.estado !== "anulada";
    });
    var ultima = compras[0];
    var pagos = D.pagos()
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
      (ultima ? '<button type="button" class="btn btn-grande" data-a="repetir">' + LP.t("cli.1r") + "</button>" : "") +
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
      (saldo > 0 ? " rojo" : " verde") +
      '">' +
      (saldo < 0 ? LP.t("pos.x") + " " + U.dinero(-saldo) : U.dinero(saldo)) +
      "</span>" +
      '<span class="det">' +
      (saldo > 0 ? LP.t("cli.1u") + " " + U.plural(dias, LP.t("cli.1v"), LP.t("ini.j")) : LP.t("cli.1w")) +
      (D.aFavorCliente(c.id) > 0 && saldo >= 0
        ? ' · <span class="verde negrita">' +
          LP.t("cli.1x") +
          " " +
          U.dinero(D.aFavorCliente(c.id)) +
          " " +
          LP.t("cli.1y") +
          "</span>"
        : "") +
      "</span>" +
      (saldo > 0 && LP.permisos.puede("cobro:registrar") && D.ventasCobrables(c.id).length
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
      compras.length +
      '</span><span class="det">' +
      (ultima ? LP.t("cli.20") + " " + U.fechaCorta(ultima.fecha) : LP.t("cli.21")) +
      "</span></div>" +
      '<div class="tarjeta indicador"><span class="etq">' +
      LP.t("cli.v") +
      '</span><span class="valor" style="font-size:1.375rem">' +
      esc(c.formaPago ? LP.t.val(c.formaPago) : "—") +
      "</span>" +
      (c.formaPago === "Solo efectivo" ? ui.insignia(LP.t("pos.y"), "peligro") : "") +
      "</div></div>";

    function dato(t, v) {
      return v ? "<dt>" + esc(t) + "</dt><dd>" + esc(v) + "</dd>" : "";
    }
    h +=
      '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>' +
      LP.t("cli.22") +
      "</h3>" +
      insigniaEstado(c.estadoCliente) +
      '</div><dl class="ficha-datos">' +
      dato(LP.t("cli.p"), [c.direccion, c.ciudad, c.estado, c.cp].filter(Boolean).join(", ")) +
      dato(LP.t("imp.y"), c.zona) +
      dato(LP.t("pers.1k"), c.telefono) +
      dato(LP.t("cli.k"), c.telefono2) +
      dato(LP.t("login.s"), c.email) +
      dato(LP.t("cli.e"), [c.contacto, c.cargoContacto].filter(Boolean).join(" · ")) +
      dato(LP.t("cli.l"), LP.t.val(c.formaContacto)) +
      dato(LP.t("cli.m"), c.horaLlamar) +
      dato(LP.t("ven.7"), c.tipo) +
      dato(LP.voc("vendedor", { mayus: true }), c.vendedor) +
      dato(LP.t("cli.23"), LP.t.val(c.frecuencia)) +
      dato(LP.t("cli.24"), (c.diasFijos || []).map(U.nombreDia).join(", ")) +
      dato(LP.t("cli.y"), c.horaRecibir) +
      dato(LP.t("cli.25"), c.avisoChofer) +
      dato(LP.t("pos.u"), LP.t.val(c.notas)) +
      dato(LP.t("fx.desde", { x: LP.voc("cliente", { mayus: true }) }), c.creado ? U.fechaCorta(c.creado) : "") +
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
    var esp = Object.keys(c.preciosEspeciales || {});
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
          (esp.length
            ? '<div class="lista-filas">' +
              esp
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
      (ventas.length
        ? '<a class="btn btn-chico" href="#/ventas?cliente=' +
          encodeURIComponent(c.nombre) +
          '">' +
          LP.t("cli.2c") +
          "</a>"
        : "") +
      "</div>" +
      (ventas.length
        ? '<div class="lista-filas">' +
          ventas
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
      (pagos.length
        ? '<div class="lista-filas">' +
          pagos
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
        var borrador = D.meta("borradorPOS");
        var confirmar =
          borrador &&
          (borrador.editandoId ||
            borrador.deCotizacionId ||
            borrador.lineas.length ||
            borrador.notas ||
            borrador.otrosCargos ||
            borrador.descuentoValor ||
            (borrador.pago && (borrador.pago.recibido != null || borrador.pago.referencia)));
        var paso = confirmar
          ? ui.confirmar(LP.t("cli.2g"), { titulo: LP.t("pos.6"), textoSi: LP.t("pos.2t") })
          : Promise.resolve(true);
        paso.then(function (si) {
          if (si) ui.ir("pos/duplicar/" + ultima.id);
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
        ).then(function (si) {
          if (si) {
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
        }).then(function (si) {
          if (si) {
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
        }).then(function (si) {
          if (si && D.borrarCliente(c.id)) {
            ui.toast(LP.t("cli.2u"));
            ui.ir("clientes");
          }
        });
      } else if (a === "precio" && LP.permisos.puede("catalogo:editar")) {
        LP.comun.elegirVariante({
          titulo: LP.t("cli.2v"),
          alElegir: function (x) {
            pedirPrecio(c, x);
          },
        });
      } else if (a === "editar-precio" && LP.permisos.puede("catalogo:editar")) {
        pedirPrecio(c, D.variante(b.getAttribute("data-v")));
      } else if (a === "quitar-precio" && LP.permisos.puede("catalogo:editar")) {
        var vid = b.getAttribute("data-v"),
          antes = c.preciosEspeciales[vid];
        delete c.preciosEspeciales[vid];
        D.guardarCliente(c);
        ui.refrescar();
        ui.toast(LP.t("cli.2w"), {
          deshacer: function () {
            c.preciosEspeciales[vid] = antes;
            D.guardarCliente(c);
            ui.refrescar();
          },
        });
      }
    });
  }

  function pedirPrecio(c, x) {
    if (!x || !LP.permisos.puede("catalogo:editar")) return;
    var actual = c.preciosEspeciales[x.variante.id];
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
        (actual !== undefined ? U.centavosATexto(actual) : "") +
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
