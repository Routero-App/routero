"use strict";

const { randomUUID } = require("node:crypto");
const recibo = require("../js/recibo");
const drive = "https://www.googleapis.com/drive/v3";
const upload = "https://www.googleapis.com/upload/drive/v3/files";
const fields = "id,mimeType,parents,trashed,appProperties";
const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
});

function receiptName(venta) {
  const parts = Object.fromEntries(dateFormat.formatToParts(new Date(venta.fecha))
    .map(({ type, value }) => [type, value]));
  const address = String(venta.cliente?.direccion || "").normalize("NFKD")
    .replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")
    .slice(0, 120).replace(/-$/, "");
  return (address || "sin-direccion") + "." + parts.year + "-" + parts.month + "-" + parts.day + ".pop.pdf";
}

function receiptHtml(payload) {
  const { venta, config, pagos = [] } = payload;
  const payments = pagos.filter(p => !p.anulado).flatMap(p => p.aplicaciones
    .filter(a => a.ventaId === venta.id)
    .map(a => ({ fecha: p.fecha, metodo: p.metodo, referencia: p.referencia, recibido: p.recibido, monto: a.monto })));
  const cols = recibo.columnas(config);
  const lines = recibo.lineasVenta(venta, { config, pagos: payments, cols });
  return recibo.html(lines, { puntos: recibo.puntos(config), cols, titulo: "Ticket #" + venta.ticket });
}

async function renderReceipt(browser, payload) {
  const page = await browser.newPage({ timezoneId: "America/New_York", serviceWorkers: "block" });
  try {
    await page.route("**/*", route => route.abort());
    await page.setContent(receiptHtml(payload), { waitUntil: "load" });
    return await page.pdf({ preferCSSPageSize: true, printBackground: true });
  } finally {
    await page.close();
  }
}

function checkFile(file, id, folderId, orderId) {
  if (file.id !== id || file.mimeType !== "application/pdf" || file.trashed ||
      !file.parents?.includes(folderId) || file.appProperties?.lapopularSale !== orderId) {
    throw new Error("El ID de Drive no coincide con el recibo activo en la carpeta configurada.");
  }
}

async function deliver({ job, folderId, google, reserveId, renderPdf }) {
  let id = job.drive_file_id;
  if (id) {
    const existing = await google(drive + "/files/" + encodeURIComponent(id) +
      "?supportsAllDrives=true&fields=" + fields, { allowStatuses: [404] });
    if (existing.ok) {
      checkFile(await existing.json(), id, folderId, job.entity_id);
      return id;
    }
    await existing.body?.cancel();
  }

  const pdf = await renderPdf(job.payload);
  if (pdf.length > 5_000_000) throw new Error("El recibo PDF supera el límite de 5 MB de esta subida.");
  if (!id) {
    const ids = await google(drive + "/files/generateIds?count=1&space=drive");
    id = (await ids.json()).ids?.[0];
    if (!id) throw new Error("Drive no devolvió el identificador del archivo.");
    await reserveId(id);
  }

  const boundary = "lp-" + randomUUID();
  const metadata = { id, name: receiptName(job.payload.venta), mimeType: "application/pdf",
    parents: [folderId], appProperties: { lapopularSale: job.entity_id } };
  const body = Buffer.concat([
    Buffer.from("--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
      JSON.stringify(metadata) + "\r\n--" + boundary + "\r\nContent-Type: application/pdf\r\n\r\n"),
    pdf,
    Buffer.from("\r\n--" + boundary + "--\r\n")
  ]);
  const result = await google(upload + "?uploadType=multipart&supportsAllDrives=true&fields=" + fields, {
    method: "POST", body, allowStatuses: [409],
    headers: { "Content-Type": "multipart/related; boundary=" + boundary }
  });
  let file = result;
  if (result.status === 409) {
    await result.body?.cancel();
    file = await google(drive + "/files/" + encodeURIComponent(id) + "?supportsAllDrives=true&fields=" + fields);
  }
  checkFile(await file.json(), id, folderId, job.entity_id);
  return id;
}

async function runDrive({ db, google, env }) {
  const folderId = env.GOOGLE_DRIVE_FOLDER_ID;
  if (!folderId) throw new Error("Falta GOOGLE_DRIVE_FOLDER_ID.");
  if (!/^[\w-]+$/.test(folderId)) throw new Error("GOOGLE_DRIVE_FOLDER_ID debe ser el ID de una carpeta.");
  const { rows } = await db.query(`
    select entity_id, revision, payload, drive_file_id from lp_private.google_outbox
    where kind = 'drive_receipt' and completed_at is null
    order by revision, entity_id limit 25`);
  let browser;
  const failures = [];
  try {
    for (const job of rows) {
      try {
        const id = await deliver({
          job, folderId, google,
          reserveId: async id => {
            const result = await db.query(`
              update lp_private.google_outbox set drive_file_id = $1
              where kind = 'drive_receipt' and entity_id = $2 and revision = $3
                and completed_at is null and drive_file_id is null`, [id, job.entity_id, job.revision]);
            if (result.rowCount !== 1) throw new Error("No se pudo reservar el identificador del recibo.");
          },
          renderPdf: async payload => {
            browser ||= await require("playwright").chromium.launch();
            return renderReceipt(browser, payload);
          }
        });
        await db.query(`
          update lp_private.google_outbox set completed_at = now()
          where kind = 'drive_receipt' and entity_id = $1 and revision = $2 and drive_file_id = $3`,
        [job.entity_id, job.revision, id]);
      } catch (error) {
        failures.push(new Error("Recibo " + job.entity_id + ": " + error.message));
      }
    }
  } finally {
    if (browser) await browser.close();
  }
  if (failures.length) throw new AggregateError(failures, failures.map(e => e.message).join("; "));
}

module.exports = { runDrive, deliver, receiptName, receiptHtml, renderReceipt };
