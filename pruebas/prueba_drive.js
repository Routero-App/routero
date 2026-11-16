const assert = require("node:assert/strict");
const { deliver, receiptName, receiptHtml, renderReceipt } = require("../integraciones/drive");

async function main() {
  const payload = {
    config: {}, venta: { id: "VT-1", tipo: "venta", ticket: 42, fecha: "2026-11-14T02:00:00Z",
      cliente: { nombre: "Cliente de prueba", direccion: "100 Calle José / Piso #2" },
      lineas: [{ descripcion: "Producto de prueba", cajas: 2, precio: 500 }], total: 1000 },
    pagos: [{ metodo: "Efectivo", aplicaciones: [{ ventaId: "VT-1", monto: 400 }] }]
  };
  assert.equal(receiptName(payload.venta), "100-Calle-Jose-Piso-2.2026-11-13.pop.pdf");
  assert.match(receiptHtml(payload), /Cliente de prueba/);
  assert.match(receiptHtml(payload), /\$6\.00/);
  const job = { entity_id: "VT-1", payload };
  const file = { id: "generated-id", parents: ["folder"], mimeType: "application/pdf",
    appProperties: { lapopularSale: "VT-1" } };
  let uploaded = false;
  let lostResponse = true;
  const options = {
    job, folderId: "folder",
    reserveId: async id => { job.drive_file_id = id; },
    renderPdf: async () => Buffer.from("%PDF-fake"),
    google: async (url, req) => {
      if (url.includes("generateIds")) return Response.json({ ids: [file.id] });
      if (req?.method === "POST") {
        assert.equal(job.drive_file_id, file.id);
        assert.match(req.headers["Content-Type"], /^multipart\/related; boundary=/);
        assert.match(req.body.toString(), /"parents":\["folder"\]/);
        uploaded = true;
        if (lostResponse) throw new Error("interrupción");
        return Response.json(file);
      }
      return uploaded ? Response.json(file) : new Response(null, { status: 404 });
    }
  };
  await assert.rejects(deliver(options), /interrupción/);
  lostResponse = false;
  options.renderPdf = async () => assert.fail("El recibo ya existe en Drive.");
  assert.equal(await deliver(options), file.id);
  file.parents = ["otra-carpeta"];
  await assert.rejects(deliver(options), /carpeta configurada/);
  if (process.env.LP_TEST_PDF === "1") {
    const { chromium } = require("../integraciones/node_modules/playwright");
    const browser = await chromium.launch();
    try {
      const pdf = await renderReceipt(browser, payload);
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      assert.match(pdf.toString("latin1"), /\/Type \/Pages\s*\/Count 1\b/);
    } finally { await browser.close(); }
  }
  console.log("✓ Nombre, saldo del recibo, reserva previa y reintento sin duplicación");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
