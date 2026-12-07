import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function crearNodo(tag, ns = null) {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  let textVal = "";

  const nodo = {
    tagName: String(tag).toUpperCase(),
    namespaceURI: ns,
    id: "",
    className: "",
    href: "",
    type: "",
    style: {},
    children,
    _attrs: attrs,
    get textContent() {
      if (children.length === 0) return textVal;
      return children.map((c) => (typeof c === "string" ? c : c.textContent)).join("");
    },
    set textContent(v) {
      children.length = 0;
      textVal = String(v == null ? "" : v);
    },
    innerHTML: "",
    appendChild(child) {
      if (child != null) children.push(child);
      return child;
    },
    setAttribute(k, v) {
      const val = String(v);
      attrs.set(k, val);
      if (k === "id") nodo.id = val;
      if (k === "class") nodo.className = val;
      if (k === "href") nodo.href = val;
    },
    getAttribute(k) {
      if (k === "class" && nodo.className) return nodo.className;
      if (k === "id" && nodo.id) return nodo.id;
      if (k === "href" && nodo.href) return nodo.href;
      return attrs.has(k) ? attrs.get(k) : null;
    },
    addEventListener(ev, fn) {
      const arr = listeners.get(ev) || [];
      arr.push(fn);
      listeners.set(ev, arr);
    },
    dispatch(ev, payload = {}) {
      const arr = listeners.get(ev) || [];
      for (const fn of arr) fn(payload);
    },
    click() {
      nodo.dispatch("click", { preventDefault() {} });
    },
  };
  return nodo;
}

function buscarTodos(raiz, pred, acc = []) {
  if (!raiz || typeof raiz === "string") return acc;
  if (pred(raiz)) acc.push(raiz);
  for (const ch of raiz.children || []) buscarTodos(ch, pred, acc);
  return acc;
}

function cargarDashboard(opciones = {}) {
  const hoyFijo = opciones.hoy || "2026-12-02"; // Wednesday (diaSemana = 3)
  const modulos = Object.assign(
    { cobros: true, entregas: true, camiones: true, inventario: true, pedidoMinimo: true },
    opciones.modulos || {}
  );
  const permisosPermitidos = opciones.permisos || null;
  const alcance = opciones.alcance || "todas";
  const vendedorActual = opciones.vendedorActual || "Alex";

  const clientes = opciones.clientes || [
    {
      id: "CL-0000",
      nombre: "Mostrador",
      estadoCliente: "Activo",
      diasFijos: [3],
    },
    {
      id: "CL-0001",
      nombre: "Supermercado Central",
      zona: "Norte",
      direccion: "Av. Reforma 100",
      estadoCliente: "Activo",
      diasFijos: [1, 3, 5],
      horaLlamar: "09:00",
      formaContacto: "WhatsApp",
      telefono: "5551234567",
      vendedor: "Alex",
    },
    {
      id: "CL-0002",
      nombre: "Tienda La Esquina",
      zona: "Sur",
      direccion: "Calle 8 #45",
      estadoCliente: "Activo",
      diasFijos: [3],
      horaLlamar: "11:30",
      formaContacto: "Llamada",
      telefono: "5559876543",
      vendedor: "Alex",
    },
    {
      id: "CL-0003",
      nombre: "Bodega Pausada",
      zona: "Norte",
      estadoCliente: "En Pausa",
      diasFijos: [3],
      vendedor: "Alex",
    },
    {
      id: "CL-0004",
      nombre: "Mercado Otro Vendedor",
      zona: "Centro",
      estadoCliente: "Activo",
      diasFijos: [3],
      horaLlamar: "08:30",
      vendedor: "Maria",
    },
  ];

  const ventas = opciones.ventas || [
    {
      id: "V-101",
      ticket: "101",
      tipo: "venta",
      estado: "activa",
      fecha: "2026-12-02T09:15:00",
      clienteId: "CL-0001",
      cliente: { nombre: "Supermercado Central" },
      vendedor: "Alex",
      total: 42000,
      lineas: [{ productoId: "P-1", descripcion: "Soda 2L", cajas: 12, precio: 3500 }],
      entrega: { fecha: "2026-12-02", camionId: "CAM-1", estado: "entregado" },
    },
    {
      id: "V-102",
      ticket: "102",
      tipo: "venta",
      estado: "activa",
      fecha: "2026-12-02T10:30:00",
      clienteId: "CL-0004",
      cliente: { nombre: "Mercado Otro Vendedor" },
      vendedor: "Maria",
      total: 30000,
      lineas: [{ productoId: "P-1", descripcion: "Soda 2L", cajas: 10, precio: 3000 }],
      entrega: { fecha: "2026-12-02", camionId: "", estado: "pendiente" },
    },
    {
      id: "V-100",
      ticket: "100",
      tipo: "venta",
      estado: "activa",
      fecha: "2026-12-01T14:00:00",
      clienteId: "CL-0002",
      cliente: { nombre: "Tienda La Esquina" },
      vendedor: "Alex",
      total: 20000,
      lineas: [{ productoId: "P-2", descripcion: "Agua 1L", cajas: 8, precio: 2500 }],
      entrega: { fecha: "2026-12-03", camionId: "CAM-1", estado: "pendiente" },
    },
    {
      id: "V-090",
      ticket: "090",
      tipo: "venta",
      estado: "activa",
      fecha: "2026-10-15T10:00:00",
      clienteId: "CL-0002",
      cliente: { nombre: "Tienda La Esquina" },
      vendedor: "Alex",
      total: 50000,
      lineas: [{ productoId: "P-2", descripcion: "Agua 1L", cajas: 20, precio: 2500 }],
      entrega: null,
    },
  ];

  const pagos = opciones.pagos || [
    {
      id: "PG-1",
      fecha: "2026-12-02T11:00:00",
      monto: 22000,
      metodo: "Efectivo",
      anulado: false,
      aplicaciones: [{ ventaId: "V-101", monto: 22000 }],
    },
    {
      id: "PG-0",
      fecha: "2026-12-01T15:00:00",
      monto: 10000,
      metodo: "Transferencia",
      anulado: false,
      aplicaciones: [{ ventaId: "V-100", monto: 10000 }],
    },
  ];

  const config = {
    vendedorActual,
    vendedores: ["Alex", "Maria"],
    pedidoMinimoCajas: 5,
    camiones: [
      { id: "CAM-1", nombre: "Camion Norte", capacidad: 10 },
      { id: "CAM-2", nombre: "Camion Sur", capacidad: 20 },
    ],
  };

  const pagosRegistrados = [];
  const accionesEl = crearNodo("div");
  accionesEl.id = "acciones-encabezado";

  const document = {
    getElementById: (id) => (id === "acciones-encabezado" ? accionesEl : null),
    createElement: (tag) => crearNodo(tag),
    createElementNS: (ns, tag) => crearNodo(tag, ns),
    createTextNode: (txt) => String(txt),
  };

  function saldoVenta(v) {
    if (!v || v.tipo !== "venta" || v.estado === "anulada") return 0;
    let pagado = 0;
    for (const pg of pagos) {
      if (pg.anulado) continue;
      for (const a of pg.aplicaciones || []) {
        if (a.ventaId === v.id) pagado += a.monto || 0;
      }
    }
    return Math.max(0, (v.total || 0) - pagado);
  }

  function saldoCliente(cid) {
    return ventas
      .filter((v) => v.clienteId === cid && v.tipo === "venta" && v.estado !== "anulada")
      .reduce((s, v) => s + saldoVenta(v), 0);
  }

  const LP = {
    voc: (k, op) => (op && op.plural ? `${k}s` : String(k)),
    pantallas: {},
    pers: {
      modulo: (m) => !!modulos[m],
      tarjetasInicio: () => ["ventas", "cajas", "cobrar", "entregas"],
    },
    permisos: {
      puede: (p) => (permisosPermitidos ? permisosPermitidos.includes(p) : true),
      alcance: () => alcance,
      actual: () => (alcance === "todas" ? null : { nombre: vendedorActual }),
      ventas: () => (alcance === "todas" ? ventas : ventas.filter((v) => v.vendedor === vendedorActual)),
      veVenta: (v) => alcance === "todas" || v.vendedor === vendedorActual,
    },
    datos: {
      config: () => config,
      clientes: () => clientes,
      cliente: (id) => clientes.find((c) => c.id === id) || null,
      producto: () => null,
      variante: () => null,
      ventas: () => ventas,
      pagos: () => pagos,
      meta: () => "2026-12-02",
      cajasVenta: (v) => (v.lineas || []).reduce((s, l) => s + (l.cajas || l.cantidad || 0), 0),
      saldoVenta,
      saldoCliente,
      ventasCobrables: (cid) => ventas.filter((v) => v.clienteId === cid && saldoVenta(v) > 0),
      faltantes: () =>
        opciones.faltantes || [
          {
            producto: { nombre: "Soda 2L" },
            variante: { tamano: "2L", sabor: "Cola", existencias: 0, minimo: 10 },
          },
        ],
    },
    comun: {
      bloquePrueba: () => null,
      enlazarPrueba() {},
      etiquetaVariante: (va) => `${va.tamano || ""} ${va.sabor || ""}`.trim(),
    },
    ui: {
      encabezado() {},
      refrescar() {},
    },
    pagosUI: {
      registrar(opts) {
        pagosRegistrados.push(opts);
      },
    },
  };

  const windowObj = { LP, LP_SIN_GUIA: true, localStorage: { getItem: () => null, setItem() {} } };
  const ctx = {
    LP,
    window: windowObj,
    document,
    navigator: { language: "en-US" },
    localStorage: windowObj.localStorage,
    console,
  };
  vm.createContext(ctx);
  for (const archivo of [
    "public/js/03-i18n.js",
    "public/js/i18n/en.js",
    "public/js/i18n/es.js",
    "public/js/02-util.js",
    "public/js/30-reportes.js",
    "public/js/10-guia.js",
    "public/js/20-inicio.js",
  ]) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, archivo), "utf8"), ctx);
  }
  LP.util.hoy = () => hoyFijo;

  return { LP, accionesEl, pagosRegistrados, hoyFijo };
}

test("rangoPeriodo calculates today, week, month and prior comparison ranges", () => {
  const { LP } = cargarDashboard();
  const hoy = LP.inicio.rangoPeriodo("hoy", "2026-12-02");
  assert.equal(hoy.desde, "2026-12-02");
  assert.equal(hoy.hasta, "2026-12-02");
  assert.equal(hoy.prevDesde, "2026-12-01");
  assert.equal(hoy.prevHasta, "2026-12-01");
  assert.equal(hoy.serieDesde, "2026-11-26");

  const sem = LP.inicio.rangoPeriodo("semana", "2026-12-02"); // Wed -> Mon 2026-11-30
  assert.equal(sem.desde, "2026-11-30");
  assert.equal(sem.hasta, "2026-12-02");
  assert.equal(sem.prevHasta, "2026-11-29");
  assert.equal(sem.prevDesde, "2026-11-27");

  const mes = LP.inicio.rangoPeriodo("mes", "2026-12-02");
  assert.equal(mes.desde, "2026-12-01");
  assert.equal(mes.hasta, "2026-12-02");
  assert.equal(mes.prevDesde, "2026-11-01");
  assert.equal(mes.prevHasta, "2026-11-02");
});

test("resumenFlota groups truck occupancy, over-capacity, and unassigned stops", () => {
  const { LP } = cargarDashboard();
  const flota = LP.inicio.resumenFlota("2026-12-02");

  assert.equal(flota.totalParadas, 2);
  assert.equal(flota.entregadas, 1);
  assert.equal(flota.cajasTotales, 22);
  assert.equal(flota.sinCamion.paradas, 1);
  assert.equal(flota.sinCamion.cajas, 10);

  const cam1 = flota.camiones.find((c) => c.id === "CAM-1");
  assert.ok(cam1);
  assert.equal(cam1.cajas, 12);
  assert.equal(cam1.capacidad, 10);
  assert.equal(cam1.pasado, true, "12 cases > 10 capacity should mark truck over capacity");
  assert.equal(cam1.porcentaje, 100);
});

test("agendaClientesHoy cross-references fixed weekday against today sales and seller scope", () => {
  const { LP } = cargarDashboard();
  const ag = LP.inicio.agendaClientesHoy("2026-12-02"); // Wednesday = 3

  // CL-0000 (walk-in) and CL-0003 (paused) excluded; CL-0001 and CL-0004 bought today -> atendidos; CL-0002 -> pendientes
  assert.equal(ag.total, 3);
  assert.equal(ag.atendidos.length, 2);
  assert.equal(ag.pendientes.length, 1);
  assert.equal(ag.pendientes[0].cliente.id, "CL-0002");
  assert.equal(ag.pendientes[0].saldo, 60000);

  // Restricted seller only sees their own scheduled customers
  const { LP: LPRest } = cargarDashboard({ alcance: "propias", vendedorActual: "Alex" });
  const agRest = LPRest.inicio.agendaClientesHoy("2026-12-02");
  assert.equal(agRest.total, 2, "Should exclude Maria's customer when seller scope is restricted");
  assert.equal(agRest.atendidos.length, 1);
  assert.equal(agRest.pendientes.length, 1);
});

test("dashboard renders interactive period switcher, SVG chart, aging, fleet, and 1-tap actions", () => {
  const { LP, accionesEl, pagosRegistrados } = cargarDashboard();
  const root = crearNodo("div");
  LP.pantallas.inicio.render(root);

  // Header includes New Sale + Quick Collect
  const btnCobrarCab = buscarTodos(accionesEl, (n) => n.id === "dash-btn-cobrar");
  assert.equal(btnCobrarCab.length, 1);

  // 4 symmetric KPIs
  const kpis = buscarTodos(
    root,
    (n) => (n.className.includes("dash-kpi") && n.tagName !== "DIV") || (n.id && n.id.startsWith("kpi-"))
  );
  assert.equal(kpis.filter((n) => n.id && n.id.startsWith("kpi-")).length, 4);

  // SVG chart renders interactive bar groups and updates live readout on click
  const svgs = buscarTodos(root, (n) => n.tagName === "SVG" && n.className.includes("dash-svg"));
  assert.equal(svgs.length, 1);
  const grupos = buscarTodos(svgs[0], (n) => n.tagName === "G" && n.className.includes("dash-bar-group"));
  assert.equal(grupos.length, 7);
  grupos[0].click();
  const lectura = buscarTodos(root, (n) => n.id === "dash-graf-lectura")[0];
  assert.ok(lectura.textContent.length > 0);

  // Switching period to "mes" re-renders with updated KPI totals
  const btnMes = buscarTodos(root, (n) => n.tagName === "BUTTON" && n.getAttribute("data-periodo") === "mes")[0];
  assert.ok(btnMes);
  btnMes.click();
  const kpiVentas = buscarTodos(root, (n) => n.id === "kpi-ventas")[0];
  assert.ok(kpiVentas.textContent.includes("920"), "Month total should include Dec 1 ($200) + Dec 2 ($720)");

  // Fleet unassigned warning & 1-tap Cobrar button in Agenda
  const alertaFlota = buscarTodos(root, (n) => n.className.includes("dash-alerta-inline"));
  assert.equal(alertaFlota.length, 1);

  const agenda = buscarTodos(root, (n) => n.id === "dash-agenda")[0];
  const btnCobrarAgenda = buscarTodos(agenda, (n) => n.tagName === "BUTTON" && n.className.includes("btn-ok"))[0];
  assert.ok(btnCobrarAgenda, "Pending customer with balance should expose 1-tap Collect button");
  btnCobrarAgenda.click();
  assert.equal(pagosRegistrados.length, 1);
  assert.equal(pagosRegistrados[0].clienteId, "CL-0002");

  const btnVenderAgenda = buscarTodos(
    agenda,
    (n) => n.tagName === "A" && n.href.includes("#/pos/nueva?cliente=CL-0002")
  )[0];
  assert.ok(btnVenderAgenda, "Pending customer should expose 1-tap New Sale link preselected for customer");
});

test("dashboard respects disabled modules and restricted permissions cleanly", () => {
  const { LP, accionesEl } = cargarDashboard({
    modulos: { cobros: false, entregas: false, camiones: false, inventario: false },
    permisos: ["ver:pos", "ver:clientes"],
  });
  const root = crearNodo("div");
  LP.pantallas.inicio.render(root);

  assert.equal(buscarTodos(accionesEl, (n) => n.id === "dash-btn-cobrar").length, 0);
  assert.equal(buscarTodos(root, (n) => n.id === "dash-flota").length, 0);
  assert.equal(buscarTodos(root, (n) => n.id === "dash-deudores").length, 0);
  assert.equal(buscarTodos(root, (n) => n.id === "dash-stock").length, 0);
  assert.equal(
    buscarTodos(root, (n) => n.id === "kpi-cajas").length,
    1,
    "Fallback KPI shows cases when collections are disabled"
  );
});

test("a profile that only sees its own sales of today gets no week/month switcher and no comparison", () => {
  const conTodo = cargarDashboard();
  const rootTodo = crearNodo("div");
  conTodo.LP.pantallas.inicio.render(rootTodo);
  assert.equal(
    buscarTodos(rootTodo, (n) => n.tagName === "BUTTON" && n.getAttribute("data-periodo") === "mes").length,
    1,
    "the owner keeps This month"
  );

  const { LP } = cargarDashboard({ alcance: "propias_dia", vendedorActual: "Alex" });
  const root = crearNodo("div");
  LP.pantallas.inicio.render(root);
  assert.equal(
    buscarTodos(root, (n) => n.tagName === "BUTTON" && n.getAttribute("data-periodo")).length,
    0,
    "no Today / This week / This month buttons: the device only has today's own sales"
  );
  const kpi = buscarTodos(root, (n) => n.id === "kpi-ventas")[0];
  assert.ok(kpi.textContent.includes(LP.t("dash.sinPrev")), "no comparison with a yesterday the device does not have");
  assert.ok(
    buscarTodos(root, (n) => n.className.includes("dash-alcance"))[0].textContent.includes(LP.t("dash.alcanceDia")),
    "the scope line still says it is today's own sales"
  );
});
