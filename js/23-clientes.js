/* =====================================================================
   23-clientes.js — Clientes: lista, ficha y formulario
   Rutas: #/clientes   #/clientes/nuevo   #/clientes/ID   #/clientes/ID/editar
   Para agregar un campo nuevo al cliente: añádelo en CAMPOS (abajo) y en
   la función formHtml; se guarda solo (leerForm toma todos los name=).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util, ui = LP.ui, D = LP.datos, IC = LP.ui.IC;
  var POR_PAGINA = 50;
  var ESTADOS = ["Activo", "Nuevo", "En Pausa", "Inactivo"];
  var FRECUENCIAS = ["Semanal", "Dos veces por semana", "Cada dos semanas", "Cada tres semanas"];
  var CONTACTO = ["Llamada", "WhatsApp", "Mensaje"];
  var FORMAS_PAGO = ["Cheque o efectivo", "Solo efectivo", "Crédito"];
  var filtros = { q: "", estado: "", zona: "", vendedor: "", tipo: "", conSaldo: false };
  var pagina = 0;

  function clienteVacio() {
    return { id: "", nombre: "", contacto: "", cargoContacto: "", telefono: "", telefono2: "", email: "", direccion: "",
      ciudad: (D.config().marca || {}).ciudad || "", estado: (D.config().marca || {}).estado || "", cp: "", zona: "", tipo: "", estadoCliente: "Nuevo", vendedor: D.config().vendedorActual || "",
      diasFijos: [], frecuencia: "Semanal", horaLlamar: "", formaContacto: "Llamada", formaPago: "Cheque o efectivo",
      horaRecibir: "", avisoChofer: "", notas: "", preciosEspeciales: {} };
  }
  function insigniaEstado(e) {
    return ui.insignia(e || "Activo", e === "Activo" ? "ok" : e === "Nuevo" ? "info" : e === "En Pausa" ? "aviso" : "neutro");
  }

  /* ------------------------------------------------------------------
     Formulario (se usa en página y en modal)
     ------------------------------------------------------------------ */
  function campo(nombre, etiqueta, valor, extra) {
    extra = extra || {};
    return '<div class="campo"><label for="cf-' + nombre + '"' + (extra.obligatorio ? ' class="obligatorio"' : "") + ">" + esc(etiqueta) + "</label>" +
      '<input id="cf-' + nombre + '" name="' + nombre + '" type="' + (extra.tipo || "text") + '" value="' + esc(valor) + '"' +
      (extra.ph ? ' placeholder="' + esc(extra.ph) + '"' : "") + (extra.modo ? ' inputmode="' + extra.modo + '"' : "") +
      (extra.auto ? ' autocomplete="' + extra.auto + '"' : ' autocomplete="off"') + (extra.foco ? " data-autofocus" : "") + ">" +
      (extra.ayuda ? '<span class="ayuda">' + esc(extra.ayuda) + "</span>" : "") + "</div>";
  }
  function selector(nombre, etiqueta, lista, valor, vacio) {
    return '<div class="campo"><label for="cf-' + nombre + '">' + esc(etiqueta) + '</label><select id="cf-' + nombre + '" name="' + nombre + '">' +
      ui.opciones(lista, valor, vacio) + "</select></div>";
  }
  /** Solo si la empresa asigna "chofer fijo por cliente": el chofer (por su camión) que lleva a este cliente. */
  function choferPreferido(c, cfg) {
    if (cfg.asignacionChofer !== "fijo_por_cliente") return "";
    var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    var lista = (cfg.camiones || []).filter(function (x) { return UUID.test(x.choferId || ""); }).map(function (x) { return { v: x.choferId, t: "Chofer de " + x.nombre }; });
    return selector("choferPreferido", "Chofer preferido", lista, c.choferPreferido || "", "— Sin chofer fijo —");
  }
  function formHtml(c) {
    var cfg = D.config();
    var dias = [1, 2, 3, 4, 5];
    return '<form class="form-cliente" autocomplete="off" onsubmit="return false">' +
      '<fieldset class="seccion"><legend>Identificación</legend><div class="rejilla r2">' +
      campo("nombre", "Nombre del negocio", c.nombre, { obligatorio: true, foco: !c.id, ph: "Ej.: Pizzaria Sol Naciente" }) +
      selector("tipo", "Tipo de negocio", cfg.tiposCliente || [], c.tipo, "— Elegir —") +
      selector("estadoCliente", "Estado", ESTADOS, c.estadoCliente) +
      selector("vendedor", "Vendedor", cfg.vendedores, c.vendedor, "— Sin vendedor —") +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>Contacto</legend><div class="rejilla r2">' +
      campo("contacto", "Persona de contacto", c.contacto, { ph: "Nombre" }) +
      campo("cargoContacto", "Cargo", c.cargoContacto, { ph: "Dueño, encargado…" }) +
      campo("telefono", "Teléfono", c.telefono, { tipo: "tel", modo: "tel", ph: "215-555-0142", ayuda: "Se necesita teléfono o dirección." }) +
      campo("telefono2", "Teléfono 2", c.telefono2, { tipo: "tel", modo: "tel" }) +
      campo("email", "Correo", c.email, { tipo: "email", modo: "email" }) +
      selector("formaContacto", "Forma de contacto", CONTACTO, c.formaContacto) +
      campo("horaLlamar", "Hora para llamar", c.horaLlamar, { ph: "Ej.: 10–11 a.m." }) +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>Ubicación</legend><div class="rejilla r2">' +
      campo("direccion", "Dirección", c.direccion, { ph: "100 Calle Ejemplo", auto: "street-address" }) +
      campo("ciudad", "Ciudad", c.ciudad) +
      campo("estado", "Estado", c.estado, { ph: "Estado" }) +
      campo("cp", "Código postal", c.cp, { modo: "numeric", ph: "19140" }) +
      selector("zona", "Zona de reparto", cfg.zonas, c.zona, "— Elegir zona —") +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>Comercial</legend><div class="rejilla r2">' +
      selector("formaPago", "Forma de pago", FORMAS_PAGO, c.formaPago) +
      selector("frecuencia", "Frecuencia de pedido", FRECUENCIAS, c.frecuencia) +
      '<div class="campo" style="grid-column:1/-1"><span class="etiqueta">Días fijos de pedido</span><div class="chips">' +
      dias.map(function (d) {
        return '<label class="chip"><input type="checkbox" data-lista name="diasFijos" value="' + d + '"' + ((c.diasFijos || []).indexOf(d) >= 0 ? " checked" : "") + ' style="width:20px;height:20px;accent-color:var(--acento)"> ' + U.nombreDia(d) + "</label>";
      }).join("") + "</div></div></div></fieldset>" +
      '<fieldset class="seccion"><legend>Entrega</legend><div class="rejilla r2">' +
      campo("horaRecibir", "Hora para recibir", c.horaRecibir, { ph: "Ej.: antes de las 11 a.m." }) +
      campo("avisoChofer", "Aviso para el chofer", c.avisoChofer, { ph: "Ej.: entrar por la puerta de atrás" }) +
      choferPreferido(c, cfg) +
      "</div></fieldset>" +
      '<fieldset class="seccion"><legend>Notas</legend><div class="campo"><label for="cf-notas">Notas</label><textarea id="cf-notas" name="notas" rows="3">' + esc(c.notas) + "</textarea></div></fieldset>" +
      (LP.legal && LP.login && LP.login.activo ? LP.legal.casillasHtml("cliente_guardar") : "") + "</form>";
  }

  /** Lee y valida. Devuelve el cliente listo o null (y marca los errores). */
  function leer(el, base) {
    ui.limpiarErrores(el);
    if (LP.legal && !LP.legal.validar(el)) return null;
    var f = ui.leerForm(el);
    var c = U.clonar(base);
    Object.keys(f).forEach(function (k) { c[k] = typeof f[k] === "string" ? f[k].trim() : f[k]; });
    c.diasFijos = (f.diasFijos || []).map(Number);
    c.telefono = U.formatoTelefono(c.telefono);
    c.telefono2 = U.formatoTelefono(c.telefono2);
    c.estado = (c.estado || "").toUpperCase();
    var ok = true;
    if (!c.nombre) { ui.errorCampo(el, "nombre", "Escriba el nombre del negocio."); ok = false; }
    if (ok && !c.direccion && !c.telefono) { ui.errorCampo(el, "direccion", "Escriba la dirección o el teléfono (al menos uno)."); ok = false; }
    if (ok && c.telefono && U.soloDigitos(c.telefono).length < 10) { ui.errorCampo(el, "telefono", "El teléfono debe tener 10 números (ej.: 215-555-0142)."); ok = false; }
    if (ok && c.telefono2 && U.soloDigitos(c.telefono2).length < 10) { ui.errorCampo(el, "telefono2", "El teléfono debe tener 10 números."); ok = false; }
    if (ok && c.cp && !/^\d{5}$/.test(c.cp)) { ui.errorCampo(el, "cp", "El código postal tiene 5 números."); ok = false; }
    if (ok && c.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) { ui.errorCampo(el, "email", "Revise el correo."); ok = false; }
    return ok ? c : null;
  }

  /** Guarda con aviso de posible duplicado. Devuelve Promise<cliente|null>. */
  function guardarConDuplicados(c) {
    var s=LP.login && LP.login.sesion(),actor=s?{usuarioId:s.usuarioId,empresaId:s.empresaId}:null;
    function mismaPersona(){
      var actual=LP.login && LP.login.sesion();
      if(actor && (!actual || actual.usuarioId!==actor.usuarioId || actual.empresaId!==actor.empresaId))throw new Error("La sesión cambió. Vuelva a guardar el formulario.");
    }
    var dups = D.posiblesDuplicados(c);
    var paso = dups.length ? ui.confirmar("Parece que este cliente ya existe: " + dups.map(function (d) { return d.nombre + " (" + (d.direccion || d.telefono || d.id) + ")"; }).join(", ") + ". ¿Guardar de todas formas?",
      { titulo: "Posible duplicado", textoSi: "Guardar igual", textoNo: "Revisar" }) : Promise.resolve(true);
    return paso.then(async function (si) {
      if (!si) return null;
      mismaPersona();
      if (LP.legal && LP.login && LP.login.activo) await LP.legal.registrarActual("cliente_guardar");
      mismaPersona();
      return D.guardarCliente(c);
    });
  }

  /** Formulario en ventana (lo usa el Punto de Venta para "+ Cliente nuevo" sin salir). */
  function formularioModal(c, alGuardar, preset) {
    var base = c ? U.clonar(c) : clienteVacio();
    if (preset) Object.keys(preset).forEach(function (k) { if (preset[k]) base[k] = preset[k]; });
    ui.modal({
      titulo: c ? "Editar " + LP.voc("cliente") : LP.voc("cliente", { mayus: true }) + " nuevo", tam: "grande",
      html: formHtml(base),
      botones: [{ texto: "Cancelar" }, { texto: "Guardar cliente", clase: "btn-primario", accion: function (el) {
        var x = leer(el, base);
        if (!x) return false;
        return guardarConDuplicados(x).then(function (g) {
          if (!g) return false;
          ui.toast(LP.voc("cliente", { mayus: true }) + " guardado: " + g.nombre);
          if (alGuardar) alGuardar(g);
        });
      } }]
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
    }
  };

  /* ---------------- Lista ---------------- */
  function lista(el) {
    var cfg = D.config(), todos = D.clientes();
    var activos = todos.filter(function (c) { return c.estadoCliente === "Activo" || c.estadoCliente === "Nuevo"; }).length;
    ui.encabezado(LP.voc("cliente", { plural: true, mayus: true }), U.plural(todos.length, LP.voc("cliente"), LP.voc("cliente", { plural: true })) + " · " + U.plural(activos, "activo", "activos") + " · " + (todos.length - activos) + " en pausa o inactivos",
      LP.permisos.puede("clientes:editar") ? '<a class="btn btn-primario" href="#/clientes/nuevo">' + IC.mas + esc(LP.voc.nuevo("cliente")) + "</a>" : "");
    el.innerHTML = '<div class="buscador">' + IC.buscar + '<input type="search" id="c-q" placeholder="Buscar por nombre, contacto, dirección o teléfono…" value="' + esc(filtros.q) + '"></div>' +
      '<div class="chips mt-s" id="c-filtros">' +
      '<select class="chip" data-f="estado" aria-label="Estado">' + ui.opciones(ESTADOS, filtros.estado, "Estado: todos") + "</select>" +
      '<select class="chip" data-f="tipo" aria-label="Tipo">' + ui.opciones(cfg.tiposCliente || [], filtros.tipo, "Tipo: todos") + "</select>" +
      '<select class="chip" data-f="zona" aria-label="Zona">' + ui.opciones(cfg.zonas, filtros.zona, "Zona: todas") + "</select>" +
      '<select class="chip" data-f="vendedor" aria-label="Vendedor">' + ui.opciones(cfg.vendedores, filtros.vendedor, "Vendedor: todos") + "</select>" +
      '<button type="button" class="chip' + (filtros.conSaldo ? " activo" : "") + '" id="c-saldo">Con saldo</button>' +
      (LP.pers.modulo("importar") ? '<a class="chip" href="#/config/importar-clientes">' + IC.subir + "Importar CSV</a>" : "") + "</div>" +
      '<div class="tarjeta mt" id="c-tabla"></div>';
    var hace7 = U.sumarDias(U.hoy(), -6);
    function pintar() {
      var r = todos.filter(function (c) {
        if (filtros.estado && c.estadoCliente !== filtros.estado) return false;
        if (filtros.zona && c.zona !== filtros.zona) return false;
        if (filtros.vendedor && c.vendedor !== filtros.vendedor) return false;
        if (filtros.tipo && c.tipo !== filtros.tipo) return false;
        if (filtros.conSaldo && D.saldoCliente(c.id) <= 0) return false;
        return U.coincide([c.nombre, c.contacto, c.direccion, c.telefono, c.telefono2, c.id, c.email].join(" "), filtros.q);
      }).sort(function (a, b) { return a.id === "CL-0000" ? -1 : b.id === "CL-0000" ? 1 : a.nombre.localeCompare(b.nombre); });
      var semana = {};
      D.ventas().forEach(function (v) {
        if (v.tipo === "venta" && v.estado !== "anulada" && U.fechaClave(v.fecha) >= hace7) semana[v.clienteId] = (semana[v.clienteId] || 0) + v.total;
      });
      var trozo = r.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);
      el.querySelector("#c-tabla").innerHTML = r.length ?
        '<p class="sub mb">' + U.plural(r.length, LP.voc("cliente"), LP.voc("cliente", { plural: true })) + "</p>" +
        '<div class="tabla-env"><table class="tabla"><thead><tr><th>Compañía</th><th class="ocultar-movil">Tipo</th><th class="ocultar-movil">Zona</th><th class="ocultar-movil">Vendedor</th><th>Estado</th><th class="num ocultar-movil">Ventas sem.</th><th class="num">Saldo</th></tr></thead><tbody>' +
        trozo.map(function (c) {
          var s = D.saldoCliente(c.id);
          return '<tr class="clic" data-id="' + esc(c.id) + '"><td><div class="nombre-fila">' + esc(c.nombre) + LP.comun.insigniaPrueba(c) + '</div><div class="sub">' + esc(c.direccion || c.telefono || c.id) + "</div></td>" +
            '<td class="ocultar-movil">' + esc(c.tipo || "—") + '</td><td class="ocultar-movil">' + esc(c.zona || "—") + '</td><td class="ocultar-movil">' + esc(c.vendedor || "—") + "</td>" +
            "<td>" + insigniaEstado(c.estadoCliente) + '</td><td class="num negrita ocultar-movil">' + U.dinero(semana[c.id] || 0) + "</td>" +
            '<td class="num ' + (s > 0 ? "rojo negrita" : "terc") + '">' + (s > 0 ? U.dinero(s) : s < 0 ? '<span class="verde">A favor ' + U.dinero(-s) + "</span>" : "—") + "</td></tr>";
        }).join("") + "</tbody></table></div>" + LP.comun.paginador(pagina, r.length, POR_PAGINA)
        : ui.vacio("No hay " + LP.voc("cliente", { plural: true }) + " con esos filtros", "Cambie la búsqueda o agregue " + LP.voc("cliente", { art: "un" }) + " nuevo.", LP.permisos.puede("clientes:editar") ? '<a class="btn btn-primario" href="#/clientes/nuevo">+ ' + esc(LP.voc.nuevo("cliente")) + "</a>" : "");
    }
    el.querySelector("#c-q").addEventListener("input", U.debounce(function (ev) { filtros.q = ev.target.value; pagina = 0; pintar(); }, 150));
    el.querySelector("#c-filtros").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f"); if (f) { filtros[f] = ev.target.value; pagina = 0; pintar(); }
    });
    el.querySelector("#c-saldo").onclick = function (ev) { filtros.conSaldo = !filtros.conSaldo; ev.currentTarget.classList.toggle("activo", filtros.conSaldo); pagina = 0; pintar(); };
    ui.al(el, "click", "tr[data-id]", function (tr) { ui.ir("clientes/" + tr.getAttribute("data-id")); });
    ui.al(el, "click", "[data-pagina]", function (b) { pagina = +b.getAttribute("data-pagina"); pintar(); window.scrollTo(0, 0); });
    pintar();
  }

  /* ---------------- Formulario en página ---------------- */
  function pagFormulario(el, c) {
    var base = c ? U.clonar(c) : clienteVacio();
    ui.encabezado(c ? "Editar " + LP.voc("cliente") : LP.voc.nuevo("cliente"), c ? c.nombre + " · " + c.id : "Campos con * son obligatorios. Se necesita dirección o teléfono.",
      '<a class="btn btn-secundario" href="' + (c ? "#/clientes/" + esc(c.id) : "#/clientes") + '">Cancelar</a>');
    el.innerHTML = '<div style="max-width:880px">' + formHtml(base) +
      '<div class="fila" style="justify-content:flex-end"><a class="btn btn-grande" href="' + (c ? "#/clientes/" + esc(c.id) : "#/clientes") + '">Cancelar</a>' +
      '<button type="button" class="btn btn-primario btn-grande" id="cf-guardar">Guardar ' + esc(LP.voc("cliente")) + "</button></div></div>";
    // el teléfono se formatea al salir del campo
    ["telefono", "telefono2"].forEach(function (n) {
      el.querySelector('[name="' + n + '"]').addEventListener("blur", function (ev) { ev.target.value = U.formatoTelefono(ev.target.value); });
    });
    el.querySelector("#cf-guardar").onclick = function () {
      var x = leer(el, base);
      if (!x) return;
      guardarConDuplicados(x).then(function (g) {
        if (!g) return;
        ui.toast(LP.voc("cliente", { mayus: true }) + " guardado: " + g.nombre);
        ui.ir("clientes/" + g.id);
      });
    };
  }

  /* ---------------- Ficha ---------------- */
  function ficha(el, id) {
    var c = D.cliente(id);
    if (!c) { ui.encabezado("Cliente", ""); el.innerHTML = '<div class="tarjeta">' + ui.vacio("No se encontró el cliente", "", '<a class="btn" href="#/clientes">Volver</a>') + "</div>"; return; }
    var saldo = D.saldoCliente(c.id), dias = D.antiguedadCliente(c.id);
    ui.encabezado(c.nombre, (c.demo ? "Prueba · " : "") + c.id + " · " + (c.zona ? "Zona " + c.zona : "Sin zona") + " · " + (c.estadoCliente || ""),
      '<a class="btn btn-secundario" href="#/clientes">' + IC.atras + esc(LP.voc("cliente", { plural: true, mayus: true })) + "</a>");
    var ventas = LP.permisos.ventas().filter(function (v) { return v.clienteId === c.id; }).sort(function (a, b) {
      return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : (b.ticket || 0) - (a.ticket || 0);
    });
    var compras = ventas.filter(function (v) { return v.tipo === "venta" && v.estado !== "anulada"; });
    var ultima = compras[0];
    var pagos = D.pagos().filter(function (p) { return p.clienteId === c.id; }).sort(function (a, b) { return a.fecha < b.fecha ? 1 : -1; });
    var tel = c.telefono || c.telefono2;

    var acc = '<a class="btn btn-primario btn-grande" href="#/pos/nueva?cliente=' + esc(c.id) + '">' + IC.mas + "Nueva venta</a>" +
      (ultima ? '<button type="button" class="btn btn-grande" data-a="repetir">Lo mismo de la vez pasada</button>' : "") +
      (tel ? '<a class="btn btn-grande" href="tel:' + esc(U.soloDigitos(tel)) + '">' + IC.telefono + "Llamar</a>" +
        '<a class="btn btn-grande" target="_blank" rel="noopener" href="' + esc(LP.comun.urlWhatsApp(tel)) + '">' + IC.mensaje + "WhatsApp</a>" : "") +
      (c.direccion ? '<a class="btn btn-grande" target="_blank" rel="noopener" href="' + esc(LP.comun.urlMapa(c)) + '">' + IC.mapa + "Mapa</a>" : "") +
      (c.id !== "CL-0000" && LP.permisos.puede("clientes:editar") ? '<a class="btn btn-grande" href="#/clientes/' + esc(c.id) + '/editar">' + IC.lapiz + "Editar</a>" : "");
    var h = '<div class="grupo-botones mb">' + acc + "</div>";
    h += '<div class="rejilla r3">' +
      '<div class="tarjeta indicador"><span class="etq">Saldo</span><span class="valor' + (saldo > 0 ? " rojo" : " verde") + '">' + (saldo < 0 ? "A favor " + U.dinero(-saldo) : U.dinero(saldo)) + "</span>" +
      '<span class="det">' + (saldo > 0 ? "Debe hace " + U.plural(dias, "día", "días") : "Al día") +
      (D.aFavorCliente(c.id) > 0 && saldo >= 0 ? ' · <span class="verde negrita">Tiene ' + U.dinero(D.aFavorCliente(c.id)) + " a favor sin aplicar</span>" : "") + "</span>" +
      (saldo > 0 && LP.permisos.puede("cobro:registrar") && D.ventasCobrables(c.id).length ? '<button type="button" class="btn btn-ok mt-s" data-a="pago">' + IC.pagos + "Registrar pago</button>" : "") +
      (D.aFavorCliente(c.id) > 0 && D.ventasConSaldo(c.id).length ? '<button type="button" class="btn btn-azul mt-s" data-a="afavor">Aplicar saldo a favor (' + U.dinero(D.aFavorCliente(c.id)) + ")</button>" : "") + "</div>" +
      '<div class="tarjeta indicador"><span class="etq">Tickets</span><span class="valor">' + compras.length + '</span><span class="det">' +
      (ultima ? "Último: " + U.fechaCorta(ultima.fecha) : "Sin compras todavía") + "</span></div>" +
      '<div class="tarjeta indicador"><span class="etq">Forma de pago</span><span class="valor" style="font-size:1.375rem">' + esc(c.formaPago || "—") + "</span>" +
      (c.formaPago === "Solo efectivo" ? ui.insignia("SOLO EFECTIVO", "peligro") : "") + "</div></div>";

    function dato(t, v) { return v ? "<dt>" + esc(t) + "</dt><dd>" + esc(v) + "</dd>" : ""; }
    h += '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>Datos</h3>' + insigniaEstado(c.estadoCliente) + '</div><dl class="ficha-datos">' +
      dato("Dirección", [c.direccion, c.ciudad, c.estado, c.cp].filter(Boolean).join(", ")) + dato("Zona", c.zona) +
      dato("Teléfono", c.telefono) + dato("Teléfono 2", c.telefono2) + dato("Correo", c.email) +
      dato("Contacto", [c.contacto, c.cargoContacto].filter(Boolean).join(" · ")) + dato("Forma de contacto", c.formaContacto) +
      dato("Hora para llamar", c.horaLlamar) + dato("Tipo", c.tipo) + dato(LP.voc("vendedor", { mayus: true }), c.vendedor) + dato("Frecuencia", c.frecuencia) +
      dato("Días fijos", (c.diasFijos || []).map(U.nombreDia).join(", ")) + dato("Hora para recibir", c.horaRecibir) +
      dato("Aviso al chofer", c.avisoChofer) + dato("Notas", c.notas) + dato(LP.voc("cliente", { mayus: true }) + " desde", c.creado ? U.fechaCorta(c.creado) : "") +
      "</dl>" +
      (c.id !== "CL-0000" && LP.permisos.puede("clientes:editar") ? '<div class="grupo-botones mt">' + (c.estadoCliente !== "Inactivo" ?
        '<button type="button" class="btn btn-chico btn-peligro-borde" data-a="inactivo">Pasar a Inactivo</button>' :
        '<button type="button" class="btn btn-chico" data-a="reactivar">Reactivar</button>') +
        (!D.clienteTieneMovimientos(c.id) ? '<button type="button" class="btn btn-chico btn-peligro-borde" data-a="borrar">Borrar ' + esc(LP.voc("cliente")) + "</button>" : "") + "</div>" : "") +
      "</div>";
    // Precios especiales
    var esp = Object.keys(c.preciosEspeciales || {});
    h += (!LP.pers.modulo("preciosCliente") ? "" : '<div class="tarjeta"><div class="tarjeta-cab"><h3>Precios especiales</h3>' + (LP.permisos.puede("catalogo:editar") ? '<button type="button" class="btn btn-chico" data-a="precio">' + IC.mas + "Agregar</button>" : "") + "</div>" +
      (esp.length ? '<div class="lista-filas">' + esp.map(function (vid) {
        var x = D.variante(vid);
        if (!x) return "";
        return '<div class="fila-lista"><div class="crece"><div class="nombre-fila">' + esc(x.producto.nombre) + '</div><div class="sub">' + esc(LP.comun.etiquetaVariante(x.variante)) +
          " · Lista: " + (x.variante.sinPrecio ? "por definir" : U.dinero(x.variante.precio)) + '</div></div><span class="negrita azul num">' + U.dinero(c.preciosEspeciales[vid]) + "</span>" +
          (LP.permisos.puede("catalogo:editar") ? '<button type="button" class="btn-icono" data-a="editar-precio" data-v="' + esc(vid) + '" aria-label="Cambiar precio">' + IC.lapiz + "</button>" +
          '<button type="button" class="btn-icono peligro" data-a="quitar-precio" data-v="' + esc(vid) + '" aria-label="Quitar precio especial">' + IC.basura + "</button>" : "") + "</div>";
      }).join("") + "</div>" : '<p class="sub">Este ' + esc(LP.voc("cliente")) + ' paga el precio de lista. Agregue un precio especial para ' + esc(LP.voc("producto", { art: "un" })) + ' y saldrá solo en el Punto de Venta.</p>') +
      "</div>") + "</div>";
    // Historial
    h += '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>Tickets</h3>' + (ventas.length ? '<a class="btn btn-chico" href="#/ventas?cliente=' + encodeURIComponent(c.nombre) + '">Ver en Ventas</a>' : "") + "</div>" +
      (ventas.length ? '<div class="lista-filas">' + ventas.slice(0, 15).map(function (v) {
        var s = D.saldoVenta(v);
        return '<a class="fila-lista" href="#/ventas/' + esc(v.id) + '"><div class="crece"><div class="nombre-fila">' + (v.tipo === "cotizacion" ? esc(v.cotizacion) : "#" + v.ticket) + '</div><div class="sub">' + esc(U.fechaHora(v.fecha)) + "</div></div>" +
          '<div class="derecha"><div class="negrita num">' + U.dinero(v.total) + "</div>" + (v.estado === "anulada" ? ui.insignia("Anulada", "neutro") : v.tipo === "cotizacion" ? ui.insignia("Cotización", "info") : s > 0 ? '<div class="rojo sub num">Saldo ' + U.dinero(s) + "</div>" : ui.insignia("Pagado", "ok")) + "</div></a>";
      }).join("") + "</div>" : '<p class="sub">Sin tickets todavía.</p>') + "</div>" +
      '<div class="tarjeta"><div class="tarjeta-cab"><h3>Pagos</h3></div>' +
      (pagos.length ? '<div class="lista-filas">' + pagos.slice(0, 15).map(function (p) {
        return '<a class="fila-lista" href="#/pagos/recibo/' + esc(p.id) + '"><div class="crece"><div class="nombre-fila">' + esc(p.recibo) + " · " + esc(p.metodo) + '</div><div class="sub">' + esc(U.fechaHora(p.fecha)) + "</div></div>" +
          (p.anulado ? ui.insignia("Anulado", "neutro") : '<span class="verde negrita num">' + U.dinero(p.monto) + "</span>") + "</a>";
      }).join("") + "</div>" : '<p class="sub">Sin pagos todavía.</p>') + "</div></div>";
    el.innerHTML = h;

    ui.al(el, "click", "[data-a]", function (b) {
      var a = b.getAttribute("data-a");
      if (a === "repetir") {
        var borrador = D.meta("borradorPOS");
        var confirmar = borrador && (borrador.editandoId || borrador.deCotizacionId || borrador.lineas.length || borrador.notas || borrador.otrosCargos || borrador.descuentoValor ||
          (borrador.pago && (borrador.pago.recibido != null || borrador.pago.referencia)));
        var paso = confirmar ? ui.confirmar("Hay una venta sin terminar. ¿Quiere reemplazar el borrador con el último pedido?",
          { titulo: "Venta sin terminar", textoSi: "Reemplazar borrador" }) : Promise.resolve(true);
        paso.then(function (si) { if (si) ui.ir("pos/duplicar/" + ultima.id); });
      } else if (a === "pago") LP.pagosUI.registrar({ clienteId: c.id });
      else if (a === "afavor") {
        ui.confirmar("Se usarán " + U.dinero(D.aFavorCliente(c.id)) + " a favor de " + c.nombre + " para pagar sus tickets abiertos (los más viejos primero).", { titulo: "Aplicar saldo a favor", textoSi: "Aplicar" })
          .then(function (si) { if (si) { var t = D.aplicarAFavor(c.id); ui.toast("Aplicado " + U.dinero(t) + " a sus tickets"); ui.refrescar(); } });
      }
      else if (a === "inactivo" || a === "reactivar") {
        ui.confirmar(a === "inactivo" ? "“" + c.nombre + "” pasará a Inactivo: no saldrá en las búsquedas del Punto de Venta, pero se guarda su historial." : "“" + c.nombre + "” volverá a Activo.",
          { titulo: a === "inactivo" ? "Pasar a Inactivo" : "Reactivar", textoSi: a === "inactivo" ? "Pasar a Inactivo" : "Reactivar", peligro: a === "inactivo" })
          .then(function (si) { if (si) { c.estadoCliente = a === "inactivo" ? "Inactivo" : "Activo"; D.guardarCliente(c); ui.toast("Guardado"); ui.refrescar(); } });
      } else if (a === "borrar") {
        ui.confirmar("Se borrará “" + c.nombre + "”. No tiene ventas ni pagos.", { titulo: "Borrar cliente", textoSi: "Borrar", peligro: true })
          .then(function (si) { if (si && D.borrarCliente(c.id)) { ui.toast("Cliente borrado"); ui.ir("clientes"); } });
      } else if (a === "precio" && LP.permisos.puede("catalogo:editar")) {
        LP.comun.elegirVariante({ titulo: "Precio especial: elegir producto", alElegir: function (x) { pedirPrecio(c, x); } });
      } else if (a === "editar-precio" && LP.permisos.puede("catalogo:editar")) {
        pedirPrecio(c, D.variante(b.getAttribute("data-v")));
      } else if (a === "quitar-precio" && LP.permisos.puede("catalogo:editar")) {
        var vid = b.getAttribute("data-v"), antes = c.preciosEspeciales[vid];
        delete c.preciosEspeciales[vid]; D.guardarCliente(c); ui.refrescar();
        ui.toast("Precio especial quitado", { deshacer: function () { c.preciosEspeciales[vid] = antes; D.guardarCliente(c); ui.refrescar(); } });
      }
    });
  }

  function pedirPrecio(c, x) {
    if (!x || !LP.permisos.puede("catalogo:editar")) return;
    var actual = c.preciosEspeciales[x.variante.id];
    ui.modal({
      titulo: "Precio especial",
      html: '<p class="negrita">' + esc(LP.datos.descripcion(x.producto, x.variante)) + '</p><p class="sub">Precio de lista: ' + LP.comun.precioHtml(x.variante) + "</p>" +
        '<div class="campo mt"><label for="pe-precio">Precio por caja para ' + esc(c.nombre) + '</label><div class="entrada-dinero"><input id="pe-precio" inputmode="decimal" data-autofocus value="' +
        (actual !== undefined ? U.centavosATexto(actual) : "") + '" placeholder="0.00"></div></div>',
      botones: [{ texto: "Cancelar" }, { texto: "Guardar precio", clase: "btn-primario", accion: function (el) {
        var p = U.aCentavos(el.querySelector("#pe-precio").value);
        if (p === null || p <= 0) { ui.errorCampo(el, "", ""); ui.toast("Escriba un precio mayor que cero.", { tipo: "aviso" }); return false; }
        c.preciosEspeciales = c.preciosEspeciales || {};
        c.preciosEspeciales[x.variante.id] = p;
        D.guardarCliente(c); ui.toast("Precio especial guardado"); ui.refrescar();
      } }]
    });
  }
})();

