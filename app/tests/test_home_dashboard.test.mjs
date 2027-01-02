import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function createNode(tag, ns = null) {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  let textVal = "";

  const node = {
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
      if (k === "id") node.id = val;
      if (k === "class") node.className = val;
      if (k === "href") node.href = val;
    },
    getAttribute(k) {
      if (k === "class" && node.className) return node.className;
      if (k === "id" && node.id) return node.id;
      if (k === "href" && node.href) return node.href;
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
      node.dispatch("click", { preventDefault() {} });
    },
  };
  return node;
}

function searchAll(root, def, acc = []) {
  if (!root || typeof root === "string") return acc;
  if (def(root)) acc.push(root);
  for (const ch of root.children || []) searchAll(ch, def, acc);
  return acc;
}

function loadDashboard(options = {}) {
  const fixedToday = options.hoy || "2026-12-02"; // Wednesday (diaSemana = 3)
  const modules = Object.assign(
    { cobros: true, entregas: true, camiones: true, inventario: true, pedidoMinimo: true },
    options.modulos || {}
  );
  const allowedPermissions = options.permisos || null;
  const scope = options.alcance || "todas";
  const currentSeller = options.vendedorActual || "Alex";

  const customers = options.clientes || [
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

  const sales = options.ventas || [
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

  const payments = options.pagos || [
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
    vendedorActual: currentSeller,
    vendedores: ["Alex", "Maria"],
    pedidoMinimoCajas: 5,
    camiones: [
      { id: "CAM-1", nombre: "Camion Norte", capacidad: 10 },
      { id: "CAM-2", nombre: "Camion Sur", capacidad: 20 },
    ],
  };

  const recordedPayments = [];
  const actionsEl = createNode("div");
  actionsEl.id = "acciones-encabezado";

  const document = {
    getElementById: (id) => (id === "acciones-encabezado" ? actionsEl : null),
    createElement: (tag) => createNode(tag),
    createElementNS: (ns, tag) => createNode(tag, ns),
    createTextNode: (txt) => String(txt),
  };

  function saleBalance(v) {
    if (!v || v.tipo !== "venta" || v.estado === "anulada") return 0;
    let paid = 0;
    for (const pg of payments) {
      if (pg.anulado) continue;
      for (const a of pg.aplicaciones || []) {
        if (a.ventaId === v.id) paid += a.monto || 0;
      }
    }
    return Math.max(0, (v.total || 0) - paid);
  }

  function customerBalance(cid) {
    return sales
      .filter((v) => v.clienteId === cid && v.tipo === "venta" && v.estado !== "anulada")
      .reduce((s, v) => s + saleBalance(v), 0);
  }

  const LP = {
    voc: (k, op) => (op && op.plural ? `${k}s` : String(k)),
    pantallas: {},
    pers: {
      modulo: (m) => !!modules[m],
      tarjetasInicio: () => ["ventas", "cajas", "cobrar", "entregas"],
    },
    permisos: {
      puede: (p) => (allowedPermissions ? allowedPermissions.includes(p) : true),
      alcance: () => scope,
      actual: () => (scope === "todas" ? null : { nombre: currentSeller }),
      ventas: () => (scope === "todas" ? sales : sales.filter((v) => v.vendedor === currentSeller)),
      veVenta: (v) => scope === "todas" || v.vendedor === currentSeller,
    },
    datos: {
      config: () => config,
      clientes: () => customers,
      cliente: (id) => customers.find((c) => c.id === id) || null,
      producto: () => null,
      variante: () => null,
      ventas: () => sales,
      pagos: () => payments,
      meta: () => "2026-12-02",
      cajasVenta: (v) => (v.lineas || []).reduce((s, l) => s + (l.cajas || l.cantidad || 0), 0),
      saldoVenta: saleBalance,
      receivables: () => (cid) => ({
        saldo: customerBalance(cid),
        cobrable: sales.some((v) => v.clienteId === cid && saleBalance(v) > 0),
      }),
      faltantes: () =>
        options.faltantes || [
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
      opens: (href) => LP.permisos.puede(`ver:${href.split(/[/?]/)[1]}`),
    },
    pagosUI: {
      registrar(opts) {
        recordedPayments.push(opts);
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
  for (const file of [
    "public/js/03-i18n.js",
    "public/js/i18n/en.js",
    "public/js/i18n/es.js",
    "public/js/02-util.js",
    "public/js/30-reports.js",
    "public/js/10-guide.js",
    "public/js/20-home.js",
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), ctx);
  }
  LP.util.hoy = () => fixedToday;

  return { LP, accionesEl: actionsEl, pagosRegistrados: recordedPayments, hoyFijo: fixedToday };
}

test("rangoPeriodo calculates today, week, month and prior comparison ranges", () => {
  const { LP } = loadDashboard();
  const today = LP.inicio.rangoPeriodo("hoy", "2026-12-02");
  assert.equal(today.desde, "2026-12-02");
  assert.equal(today.hasta, "2026-12-02");
  assert.equal(today.prevDesde, "2026-12-01");
  assert.equal(today.prevHasta, "2026-12-01");
  assert.equal(today.serieDesde, "2026-11-26");

  const week = LP.inicio.rangoPeriodo("semana", "2026-12-02"); // Wed -> Mon 2026-11-30
  assert.equal(week.desde, "2026-11-30");
  assert.equal(week.hasta, "2026-12-02");
  assert.equal(week.prevHasta, "2026-11-29");
  assert.equal(week.prevDesde, "2026-11-27");

  const month = LP.inicio.rangoPeriodo("mes", "2026-12-02");
  assert.equal(month.desde, "2026-12-01");
  assert.equal(month.hasta, "2026-12-02");
  assert.equal(month.prevDesde, "2026-11-01");
  assert.equal(month.prevHasta, "2026-11-02");
});

test("resumenFlota groups truck occupancy, over-capacity, and unassigned stops", () => {
  const { LP } = loadDashboard();
  const fleet = LP.inicio.resumenFlota("2026-12-02");

  assert.equal(fleet.totalParadas, 2);
  assert.equal(fleet.entregadas, 1);
  assert.equal(fleet.cajasTotales, 22);
  assert.equal(fleet.sinCamion.paradas, 1);
  assert.equal(fleet.sinCamion.cajas, 10);

  const cam1 = fleet.camiones.find((c) => c.id === "CAM-1");
  assert.ok(cam1);
  assert.equal(cam1.cajas, 12);
  assert.equal(cam1.capacidad, 10);
  assert.equal(cam1.pasado, true, "12 cases > 10 capacity should mark truck over capacity");
  assert.equal(cam1.porcentaje, 100);
});

test("agendaClientesHoy cross-references fixed weekday against today sales and seller scope", () => {
  const { LP } = loadDashboard();
  const ag = LP.inicio.agendaClientesHoy("2026-12-02"); // Wednesday = 3

  // CL-0000 (walk-in) and CL-0003 (paused) excluded; CL-0001 and CL-0004 bought today -> atendidos; CL-0002 -> pendientes
  assert.equal(ag.total, 3);
  assert.equal(ag.atendidos.length, 2);
  assert.equal(ag.pendientes.length, 1);
  assert.equal(ag.pendientes[0].cliente.id, "CL-0002");
  assert.equal(ag.pendientes[0].saldo, 60000);

  // Restricted seller only sees their own scheduled customers
  const { LP: LPRest } = loadDashboard({ alcance: "propias", vendedorActual: "Alex" });
  const agRest = LPRest.inicio.agendaClientesHoy("2026-12-02");
  assert.equal(agRest.total, 2, "Should exclude Maria's customer when seller scope is restricted");
  assert.equal(agRest.atendidos.length, 1);
  assert.equal(agRest.pendientes.length, 1);
});

test("dashboard renders interactive period switcher, SVG chart, aging, fleet, and 1-tap actions", () => {
  const { LP, accionesEl: actionsEl, pagosRegistrados: recordedPayments } = loadDashboard();
  const root = createNode("div");
  LP.pantallas.inicio.render(root);

  // Header includes New Sale + Quick Collect
  const btnCollectHeader = searchAll(actionsEl, (n) => n.id === "dash-btn-cobrar");
  assert.equal(btnCollectHeader.length, 1);

  // 4 symmetric KPIs
  const kpis = searchAll(
    root,
    (n) => (n.className.includes("dash-kpi") && n.tagName !== "DIV") || (n.id && n.id.startsWith("kpi-"))
  );
  assert.equal(kpis.filter((n) => n.id && n.id.startsWith("kpi-")).length, 4);

  // SVG chart renders interactive bar groups and updates live readout on click
  const svgs = searchAll(root, (n) => n.tagName === "SVG" && n.className.includes("dash-svg"));
  assert.equal(svgs.length, 1);
  const groups = searchAll(svgs[0], (n) => n.tagName === "G" && n.className.includes("dash-bar-group"));
  assert.equal(groups.length, 7);
  groups[0].click();
  const read = searchAll(root, (n) => n.id === "dash-graf-lectura")[0];
  assert.ok(read.textContent.length > 0);

  // Switching period to "mes" re-renders with updated KPI totals
  const btnMonth = searchAll(root, (n) => n.tagName === "BUTTON" && n.getAttribute("data-periodo") === "mes")[0];
  assert.ok(btnMonth);
  btnMonth.click();
  const salesKpi = searchAll(root, (n) => n.id === "kpi-ventas")[0];
  assert.ok(salesKpi.textContent.includes("920"), "Month total should include Dec 1 ($200) + Dec 2 ($720)");

  // Fleet unassigned warning & 1-tap Cobrar button in Agenda
  const fleetAlert = searchAll(root, (n) => n.className.includes("dash-alerta-inline"));
  assert.equal(fleetAlert.length, 1);

  const agenda = searchAll(root, (n) => n.id === "dash-agenda")[0];
  const btnCollectAgenda = searchAll(agenda, (n) => n.tagName === "BUTTON" && n.className.includes("btn-ok"))[0];
  assert.ok(btnCollectAgenda, "Pending customer with balance should expose 1-tap Collect button");
  btnCollectAgenda.click();
  assert.equal(recordedPayments.length, 1);
  assert.equal(recordedPayments[0].clienteId, "CL-0002");

  const btnSellAgenda = searchAll(
    agenda,
    (n) => n.tagName === "A" && n.href.includes("#/pos/nueva?cliente=CL-0002")
  )[0];
  assert.ok(btnSellAgenda, "Pending customer should expose 1-tap New Sale link preselected for customer");
});

test("dashboard respects disabled modules and restricted permissions cleanly", () => {
  const { LP, accionesEl: actionsEl } = loadDashboard({
    modulos: { cobros: false, entregas: false, camiones: false, inventario: false },
    permisos: ["ver:pos", "ver:clientes"],
  });
  const root = createNode("div");
  LP.pantallas.inicio.render(root);

  assert.equal(searchAll(actionsEl, (n) => n.id === "dash-btn-cobrar").length, 0);
  assert.equal(searchAll(root, (n) => n.id === "dash-flota").length, 0);
  assert.equal(searchAll(root, (n) => n.id === "dash-deudores").length, 0);
  assert.equal(searchAll(root, (n) => n.id === "dash-stock").length, 0);
  assert.equal(
    searchAll(root, (n) => n.id === "kpi-cajas").length,
    1,
    "Fallback KPI shows cases when collections are disabled"
  );
});

test("a profile that only sees its own sales of today gets no week/month switcher and no comparison", () => {
  const withAll = loadDashboard();
  const rootAll = createNode("div");
  withAll.LP.pantallas.inicio.render(rootAll);
  assert.equal(
    searchAll(rootAll, (n) => n.tagName === "BUTTON" && n.getAttribute("data-periodo") === "mes").length,
    1,
    "the owner keeps This month"
  );

  const { LP } = loadDashboard({ alcance: "propias_dia", vendedorActual: "Alex" });
  const root = createNode("div");
  LP.pantallas.inicio.render(root);
  assert.equal(
    searchAll(root, (n) => n.tagName === "BUTTON" && n.getAttribute("data-periodo")).length,
    0,
    "no Today / This week / This month buttons: the device only has today's own sales"
  );
  const kpi = searchAll(root, (n) => n.id === "kpi-ventas")[0];
  assert.ok(kpi.textContent.includes(LP.t("dash.sinPrev")), "no comparison with a yesterday the device does not have");
  assert.ok(
    searchAll(root, (n) => n.className.includes("dash-alcance"))[0].textContent.includes(LP.t("dash.alcanceDia")),
    "the scope line still says it is today's own sales"
  );
});
