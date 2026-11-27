"use client";

import React, { use, useMemo, useState } from "react";
import Link from "next/link";
import { useApp } from "../../../context/AppProvider";
import { ReceiptPreviewModal } from "../../../components/ReceiptPreviewModal";
import { getSaleBalanceCents } from "../../../lib/calculations";
import { formatDateShort, formatMoney, orNA } from "../../../lib/format";
import { hasPermission } from "../../../lib/permissions";
import { buildSaleReceiptLines } from "../../../lib/receipt";

export default function SaleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { lang, t, session, store, confirmSale, voidSale, showToast } = useApp();

  const [receiptOpen, setReceiptOpen] = useState(false);
  const [voidModalOpen, setVoidModalOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");

  const sale = useMemo(() => store.sales.find((s) => s.id === id) || null, [store.sales, id]);
  const customer = useMemo(
    () => (sale ? store.customers.find((c) => c.id === sale.customerId) || null : null),
    [store.customers, sale]
  );

  if (!sale) {
    return (
      <div className="card">
        <h1 className="page-title">{t("vta.noEncontrada")}</h1>
        <p className="text-muted">{orNA("")}</p>
        <Link href="/sales" className="btn">
          {t("nav.ventas")}
        </Link>
      </div>
    );
  }

  const balanceCents = getSaleBalanceCents(sale);
  const canConvert =
    sale.docType === "Quote" &&
    !sale.voided &&
    (!session || hasPermission(session, "cotizacion:convertir"));
  const canVoid = !sale.voided && (!session || hasPermission(session, "venta:anular"));

  const handleConvertToSale = async () => {
    const converted = {
      ...sale,
      docType: "Sale" as const,
      updatedAt: new Date().toISOString(),
    };
    const deltas = sale.lines.map((l) => ({
      productId: l.productId,
      variantId: l.variantId,
      deltaCases: -l.cases,
    }));
    await confirmSale(converted, deltas);
    showToast(t("vta.convertida"), "ok");
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidReason.trim()) return;
    await voidSale(sale.id, voidReason.trim());
    setVoidModalOpen(false);
    showToast(t("vta.anuladaOk"), "ok");
  };

  const receiptLines = buildSaleReceiptLines(sale, customer, store.config, store.sales, lang);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">
            {sale.docType === "Quote" ? t("imp.cot") : t("imp.rec")} #{orNA(sale.ticketNumber)}
          </h1>
          <p className="page-subtitle">
            {formatDateShort(sale.date, lang)} · {orNA(customer?.name || sale.customerName)}
          </p>
        </div>
        <div className="btn-group">
          <Link href="/sales" className="btn">
            {t("ui.volver")}
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => setReceiptOpen(true)}>
            {t("imp.verRecibo")}
          </button>
          {canConvert && (
            <button type="button" className="btn" onClick={handleConvertToSale}>
              {t("vta.convertir")}
            </button>
          )}
          {canVoid && (
            <button type="button" className="btn btn-danger" onClick={() => setVoidModalOpen(true)}>
              {t("vta.anular")}
            </button>
          )}
        </div>
      </div>

      {sale.voided && (
        <div className="notice notice-danger" role="alert">
          <strong>{t("imp.anulado")}:</strong> {orNA(sale.voidReason)}
        </div>
      )}

      {sale.hasPriceAlert && (
        <div className="notice notice-warn" role="status">
          <span>{t("psl.detalle")}</span>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{t("imp.tot")}</div>
          <div className="kpi-value">{formatMoney(sale.totalCents, lang, store.config.currency)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("imp.pagado")}</div>
          <div className="kpi-value">{formatMoney(sale.paidCents, lang, store.config.currency)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("imp.saldo")}</div>
          <div className="kpi-value">{formatMoney(balanceCents, lang, store.config.currency)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("nav.entregas")}</div>
          <div className="kpi-value" style={{ fontSize: "1.1rem" }}>
            {orNA(sale.delivery.status)}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: "16px" }}>
        <h2 className="card-title">{t("vta.detalle")}</h2>
        <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 18px", margin: 0 }}>
          <dt className="text-muted">{t("imp.cliente")}</dt>
          <dd style={{ margin: 0 }}>{orNA(customer?.name || sale.customerName)}</dd>
          <dt className="text-muted">{t("imp.vend")}</dt>
          <dd style={{ margin: 0 }}>{orNA(sale.sellerName)}</dd>
          <dt className="text-muted">{t("imp.metodo")}</dt>
          <dd style={{ margin: 0 }}>{orNA(sale.paymentMethod)}</dd>
          <dt className="text-muted">{t("ent.chofer")}</dt>
          <dd style={{ margin: 0 }}>{orNA(sale.delivery.driverName)}</dd>
          <dt className="text-muted">{t("imp.notas")}</dt>
          <dd style={{ margin: 0 }}>{orNA(sale.notes)}</dd>
        </dl>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t("cat.producto")}</th>
              <th>SKU</th>
              <th>{t("pos.cajas")}</th>
              <th>{t("pos.precio")}</th>
              <th>{t("imp.tot")}</th>
            </tr>
          </thead>
          <tbody>
            {sale.lines.map((line, idx) => (
              <tr key={`${line.variantId}_${idx}`}>
                <td>
                  <strong>{orNA(line.productName)}</strong>
                  <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                    {orNA(line.presentation)}
                  </div>
                </td>
                <td>{orNA(line.sku)}</td>
                <td>{line.cases}</td>
                <td>{formatMoney(line.unitPriceCents, lang, store.config.currency)}</td>
                <td>
                  <strong>{formatMoney(line.lineTotalCents, lang, store.config.currency)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ReceiptPreviewModal
        open={receiptOpen}
        title={`${t("imp.rec")} #${orNA(sale.ticketNumber)}`}
        lines={receiptLines}
        onClose={() => setReceiptOpen(false)}
      />

      {voidModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t("vta.anular")}>
          <div className="modal-dialog">
            <h2 className="card-title">{t("vta.anular")}</h2>
            <form onSubmit={handleConfirmVoid}>
              <div className="field">
                <label htmlFor="void-reason">{t("vta.motivoAnular")}</label>
                <input
                  id="void-reason"
                  className="input"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  required
                />
              </div>
              <div className="btn-group" style={{ justifyContent: "flex-end" }}>
                <button type="button" className="btn" onClick={() => setVoidModalOpen(false)}>
                  {t("ui.cancelar")}
                </button>
                <button type="submit" className="btn btn-danger">
                  {t("ui.confirmar")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
