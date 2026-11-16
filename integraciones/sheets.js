"use strict";

const { createHash } = require("node:crypto");

const NAME = "Nombre del cliente";
const KEY = "ID La Popular";
const LAST = "Último pedido";
const DAY_HEADERS = ["Cliente", "Dirección", "Zona", "Ordenó", "No contestó", "Otro día", "Cajas"];
const DAY_MS = 86400000;
const EPOCH = Date.UTC(1899, 11, 30);
const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
});

function clientKey(row) {
  return JSON.stringify(row.slice(0, 2).map(value =>
    String(value ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("es")
  ));
}

function dateValue(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const ms = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : NaN;
}

function parseClients(rows) {
  const [header = [], ...body] = rows;
  if (header[0] !== NAME || header[1] !== "Dirección" || header[5] !== LAST || header[26] !== KEY) {
    throw new Error("Clientes debe tener Nombre del cliente en A1, Dirección en B1, Último pedido en F1 e ID La Popular en AA1.");
  }
  const byKey = new Map();
  const byId = new Map();
  body.forEach((row, index) => {
    const id = String(row[26] ?? "").trim();
    const key = clientKey(row);
    if (row[0] && row[1]) byKey.set(key, byKey.has(key) ? null : id || null);
    if (!id) return;
    if (!/^CL-[A-Za-z0-9-]+$/.test(id) || id === "CL-0000" || !row[0] || !row[1]) {
      throw new Error("ID o ficha incompleta en Clientes, fila " + (index + 2) + ".");
    }
    if (byId.has(id)) throw new Error("ID La Popular repetido en Clientes.");
    byId.set(id, { row: index + 2, key });
  });
  return { byKey, byId };
}

function parseWeek(rows, clients, sheetId, now = new Date()) {
  const [top = [], header = [], ...body] = rows;
  const monday = dateValue(top[39]);
  if (!Number.isFinite(monday) || new Date(monday).getUTCDay() !== 1) {
    throw new Error("Semana!AN1 debe contener la fecha del lunes como texto AAAA-MM-DD.");
  }
  const today = dateValue(localDate.format(now));
  if (today < monday || today >= monday + 7 * DAY_MS) {
    throw new Error("Semana!AN1 está fuera de la semana vigente en Philadelphia.");
  }
  const orders = new Map();
  const unmatchedRows = [];
  const ambiguous = new Set();
  for (let day = 0; day < 5; day++) {
    const start = day * 8;
    if (!DAY_HEADERS.every((title, i) => header[start + i] === title)) {
      throw new Error("Encabezados cambiaron en Semana, bloque " + (day + 1) + ".");
    }
    const date = new Date(monday + day * DAY_MS).toISOString().slice(0, 10);
    body.forEach((row, index) => {
      if (row[start + 3] !== true) return;
      const clientId = clients.get(clientKey(row.slice(start, start + 2)));
      if (!clientId) {
        unmatchedRows.push(index + 3);
        return;
      }
      const boxes = row[start + 6];
      const id = createHash("sha256").update(JSON.stringify([sheetId, date, clientId])).digest("hex");
      const order = { id, clientId, date, boxes: Number.isSafeInteger(boxes) && boxes > 0 && boxes <= 2147483647 ? boxes : null };
      if (orders.has(id)) ambiguous.add(id);
      orders.set(id, order);
    });
  }
  for (const id of ambiguous) orders.delete(id);
  return { orders: [...orders.values()], unmatchedRows: [...new Set(unmatchedRows)], duplicates: ambiguous.size };
}

async function runSheets({ db, google, env }) {
  const id = env.GOOGLE_SHEET_ID;
  if (!id) return;
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("GOOGLE_SHEET_ID debe contener solo el ID.");
  const base = "https://sheets.googleapis.com/v4/spreadsheets/" + id + "/values";
  async function read(ranges, mode) {
    const query = new URLSearchParams({ valueRenderOption: mode });
    for (const range of ranges) query.append("ranges", range);
    const response = await google(base + ":batchGet?" + query);
    const result = await response.json();
    if (result.valueRanges?.length !== ranges.length) throw new Error("Respuesta incompleta de Sheets.");
    return result.valueRanges.map(range => range.values || []);
  }

  const [clientRows] = await read(["Clientes!A1:AA"], "UNFORMATTED_VALUE");
  const clients = parseClients(clientRows);
  const tasks = await db.query(
    "select entity_id, revision, payload from lp_private.google_outbox where kind = 'sheet_last_order' and completed_at is null order by revision, entity_id"
  );
  const issues = [];
  let processed = 0;
  for (const task of tasks.rows) {
    const client = clients.byId.get(task.entity_id);
    if (task.payload.fecha && !client) {
      issues.push("Hay ventas pendientes con clientes sin ID en la hoja.");
      continue;
    }
    if (task.payload.fecha) {
      const date = new Date(task.payload.fecha);
      if (!Number.isFinite(date.valueOf())) throw new Error("Fecha de venta inválida.");
      const serial = (dateValue(localDate.format(date)) - EPOCH) / DAY_MS;
      const [rows] = await read(["Clientes!A" + client.row + ":AA" + client.row], "FORMULA");
      const row = rows[0] || [];
      if (row[26] !== task.entity_id || clientKey(row) !== client.key ||
          (row[5] !== "" && row[5] != null && !Number.isFinite(row[5]))) {
        issues.push("Revise ID, dirección y fecha en Clientes, fila " + client.row + ".");
        continue;
      }
      if (!Number.isFinite(row[5]) || row[5] < serial) {
        const range = "Clientes!F" + client.row;
        await google(base + "/" + encodeURIComponent(range) + "?valueInputOption=RAW", {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ range, values: [[serial]] })
        });
      }
    }
    await db.query(
      "update lp_private.google_outbox set completed_at = now() where kind = 'sheet_last_order' and entity_id = $1 and revision = $2",
      [task.entity_id, task.revision]
    );
    if (++processed === 25) break;
  }

  const [weekRows] = await read(["Semana!A1:AN"], "UNFORMATTED_VALUE");
  const week = parseWeek(weekRows, clients.byKey, id);
  if (week.orders.length) {
    await db.query(`
      insert into lp_private.sheet_orders (id, client_id, order_date, boxes)
      select id, "clientId", date, boxes
      from jsonb_to_recordset($1::jsonb) as orders(id text, "clientId" text, date date, boxes integer)
      on conflict (id) do update set boxes = excluded.boxes where lp_private.sheet_orders.sale_id is null
    `, [JSON.stringify(week.orders)]);
  }
  if (week.unmatchedRows.length) issues.push("Marcas sin correspondencia en Semana, filas " + week.unmatchedRows.join(", ") + ".");
  if (week.duplicates) issues.push("Marcas duplicadas para el mismo cliente y día en Semana: " + week.duplicates + ".");
  if (issues.length) throw new Error([...new Set(issues)].join(" "));
}

module.exports = { runSheets, parseClients, parseWeek };
