"use strict";

const assert = require("node:assert/strict");
const { runSheets, parseClients, parseWeek } = require("../integraciones/sheets");

function row(name, address, id, date) {
  const result = [name, address, "", "", "", date];
  result[26] = id;
  return result;
}

const header = row("Nombre del cliente", "Dirección", "ID La Popular", "Último pedido");
const monday = [];
monday[39] = "2026-11-09";
const columns = ["Cliente", "Dirección", "Zona", "Ordenó", "No contestó", "Otro día", "Cajas", ""];
const weekHeader = Array.from({ length: 5 }, () => columns).flat();
const order = ["Cliente Uno", "1 Main St", "Oeste", true, false, false, 5];
const now = new Date("2026-11-13T20:00:00Z");
const clients = parseClients([header, row("Cliente Uno", "1 Main St", "CL-123", "")]);

const week = parseWeek([monday, weekHeader, order], clients.byKey, "sheet", now);
assert.equal(week.orders.length, 1);
assert.deepEqual(week.orders[0], {
  id: week.orders[0].id, clientId: "CL-123", date: "2026-11-09", boxes: 5
});
assert.equal(parseWeek([monday, weekHeader, [], order], clients.byKey, "sheet", now).orders[0].id, week.orders[0].id);
assert.equal(parseWeek([monday, weekHeader, order, order], clients.byKey, "sheet", now).duplicates, 1);
assert.equal(parseWeek([monday, weekHeader, order, order], clients.byKey, "sheet", now).orders.length, 0);
assert.deepEqual(parseWeek([monday, weekHeader, ["Otro", "Otra calle", "", true]], clients.byKey, "sheet", now).unmatchedRows, [3]);
assert.equal(parseWeek([monday, weekHeader, order.map(value => value === true ? "TRUE" : value)], clients.byKey, "sheet", now).orders.length, 0);
assert.throws(() => parseWeek([monday, weekHeader], clients.byKey, "sheet", new Date("2026-11-16T16:00Z")), /fuera de la semana/);
assert.throws(() => parseClients([header, row("Cliente Uno", "1 Main St", "CL-123"), row("Otro", "2 Main St", "CL-123")]), /repetido/);

async function testWorker() {
  const date = new Date(new Date().toLocaleDateString("en-US", { timeZone: "America/New_York" }));
  date.setDate(date.getDate() - (date.getDay() + 6) % 7);
  const dateText = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(value => String(value).padStart(2, "0")).join("-");
  const current = [];
  current[39] = dateText;
  const task = { entity_id: "CL-123", revision: 3, payload: { fecha: "2026-11-13T02:00:00Z" } };
  const sheetRow = row("Cliente Uno", "1 Main St", "CL-123", "");
  const puts = [];
  const completed = [];
  const db = { query: async (sql, params) => {
    if (sql.startsWith("select entity_id")) return { rows: [task] };
    if (sql.startsWith("update lp_private.google_outbox")) completed.push(params);
    return { rows: [] };
  } };
  const google = async (url, options) => {
    if (options?.method === "PUT") { puts.push(JSON.parse(options.body)); return; }
    const range = new URL(url).searchParams.get("ranges");
    return { json: async () => ({ valueRanges: [{
      values: range.startsWith("Semana!") ? [current, weekHeader] : range.includes("A1") ? [header, sheetRow] : [sheetRow]
    }] }) };
  };
  const env = { GOOGLE_SHEET_ID: "sandbox" };
  await runSheets({ db, google, env });
  assert.deepEqual(puts, [{ range: "Clientes!F2", values: [[46338]] }]);
  assert.deepEqual(completed, [["CL-123", 3]]);
  sheetRow[5] = 50000;
  await runSheets({ db, google, env });
  assert.equal(puts.length, 1);
  sheetRow[5] = "=TODAY()";
  await assert.rejects(() => runSheets({ db, google, env }), /Revise ID, dirección y fecha/);
  assert.equal(completed.length, 2);
  console.log("✓ Marcas semanales, deduplicación, fecha local, protección de celdas y revisión de cola");
}
testWorker().catch(error => { console.error(error); process.exitCode = 1; });
