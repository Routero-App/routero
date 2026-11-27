"use client";

import React, { useMemo, useState } from "react";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import { ReceiptPreviewModal } from "../../components/ReceiptPreviewModal";
import {
  allocatePaymentFIFO,
  getCustomerBalanceCents,
  getCustomerPendingSales,
} from "../../lib/calculations";
import { formatDateShort, formatMoney, orNA, parseCents, todayISO } from "../../lib/format";
import { buildPaymentReceiptLines } from "../../lib/receipt";
import type { Payment } from "../../types/domain";

export default function PaymentsPage() {
  const { lang, t, session, store, registerPayment, showToast } = useApp();

  const [customerId, setCustomerId] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [method, setMethod] = useState<Payment["method"]>("Cash");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [previewPayment, setPreviewPayment] = useState<Payment | null>(null);

  const customersWithBalance = useMemo(() => {
    return store.customers
      .map((c) => ({
        customer: c,
        balanceCents: getCustomerBalanceCents(c.id, store.sales),
      }))
      .filter((x) => x.balanceCents > 0)
      .sort((a, b) => b.balanceCents - a.balanceCents);
  }, [store.customers, store.sales]);

  const selectedCustomer = useMemo(
    () => store.customers.find((c) => c.id === customerId) || null,
    [store.customers, customerId]
  );

  const pendingSales = useMemo(
    () => (customerId ? getCustomerPendingSales(customerId, store.sales) : []),
    [customerId, store.sales]
  );

  const amountCents = Math.max(0, parseCents(amountInput));
  const fifoPreview = useMemo(
    () => allocatePaymentFIFO(amountCents, pendingSales),
    [amountCents, pendingSales]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || amountCents <= 0) return;

    const payment: Payment = {
      id: `pay_${Date.now().toString(36)}`,
      receiptNumber: `AB-${store.payments.length + 1001}`,
      date: todayISO(),
      customerId: selectedCustomer.id,
      customerName: selectedCustomer.name,
      method,
      amountCents,
      reference: reference.trim(),
      notes: notes.trim(),
      collectorId: session?.userId || "",
      collectorName: session?.displayName || session?.email || "",
      applications: fifoPreview.applications,
      createdAt: new Date().toISOString(),
    };

    await registerPayment(payment);
    setAmountInput("");
    setReference("");
    setNotes("");
    setPreviewPayment(payment);
    showToast(t("pag.registrado"), "ok");
  };

  const previewCustomer = previewPayment
    ? store.customers.find((c) => c.id === previewPayment.customerId) || null
    : null;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("nav.pagos")}</h1>
          <p className="page-subtitle">{customersWithBalance.length} {t("pag.clientesSaldo")}</p>
        </div>
      </div>

      <SupabaseNoticeBanner />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "16px", marginBottom: "16px" }}>
        <section className="card">
          <h2 className="card-title">{t("pag.registrar")}</h2>
          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="pay-cust">{t("imp.cliente")}</label>
              <select
                id="pay-cust"
                className="select"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                required
              >
                <option value="">— {t("pos.eligeCliente")} —</option>
                {store.customers.map((c) => {
                  const bal = getCustomerBalanceCents(c.id, store.sales);
                  return (
                    <option key={c.id} value={c.id}>
                      {orNA(c.name)} ({formatMoney(bal, lang, store.config.currency)})
                    </option>
                  );
                })}
              </select>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div className="field">
                <label htmlFor="pay-amount">{t("imp.monto")}</label>
                <input
                  id="pay-amount"
                  className="input"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0.00"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="pay-method">{t("imp.metodo")}</label>
                <select
                  id="pay-method"
                  className="select"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as Payment["method"])}
                >
                  <option value="Cash">Cash</option>
                  <option value="Transfer">Transfer</option>
                  <option value="Zelle">Zelle</option>
                  <option value="Check">Check</option>
                  <option value="Card">Card</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="pay-ref">{t("imp.ref")}</label>
              <input
                id="pay-ref"
                className="input"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="pay-notes">{t("imp.notas")}</label>
              <input
                id="pay-notes"
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            {fifoPreview.applications.length > 0 && (
              <div className="notice notice-info" style={{ display: "block" }}>
                <strong>FIFO:</strong>
                {fifoPreview.applications.map((a) => (
                  <div key={a.saleId} style={{ fontSize: "0.82rem" }}>
                    #{orNA(a.ticketNumber)} → {formatMoney(a.amountCents, lang, store.config.currency)}
                  </div>
                ))}
              </div>
            )}

            <button type="submit" className="btn btn-primary">
              {t("pag.registrar")}
            </button>
          </form>
        </section>

        <section className="card">
          <h2 className="card-title">{t("pag.clientesSaldo")}</h2>
          {customersWithBalance.length === 0 ? (
            <p className="text-muted" style={{ margin: 0 }}>{t("pag.sinSaldos")}</p>
          ) : (
            <div style={{ display: "grid", gap: "8px" }}>
              {customersWithBalance.map(({ customer, balanceCents }) => (
                <div
                  key={customer.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "10px",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                  }}
                >
                  <div>
                    <strong>{orNA(customer.name)}</strong>
                    <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                      {orNA(customer.phone)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setCustomerId(customer.id);
                      setAmountInput((balanceCents / 100).toFixed(2));
                    }}
                  >
                    {formatMoney(balanceCents, lang, store.config.currency)}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <h2 className="card-title">{t("pag.historial")}</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t("imp.abono")}</th>
                <th>{t("imp.fecha")}</th>
                <th>{t("imp.cliente")}</th>
                <th>{t("imp.metodo")}</th>
                <th>{t("imp.monto")}</th>
                <th>{t("ui.acciones")}</th>
              </tr>
            </thead>
            <tbody>
              {store.payments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-muted" style={{ textAlign: "center", padding: "24px" }}>
                    {orNA("")}
                  </td>
                </tr>
              ) : (
                store.payments.map((p) => (
                  <tr key={p.id}>
                    <td><strong>#{orNA(p.receiptNumber)}</strong></td>
                    <td>{formatDateShort(p.date, lang)}</td>
                    <td>{orNA(p.customerName)}</td>
                    <td>{orNA(p.method)}</td>
                    <td><strong>{formatMoney(p.amountCents, lang, store.config.currency)}</strong></td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setPreviewPayment(p)}
                      >
                        {t("imp.verRecibo")}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {previewPayment && (
        <ReceiptPreviewModal
          open={!!previewPayment}
          title={`${t("imp.abono")} #${orNA(previewPayment.receiptNumber)}`}
          lines={buildPaymentReceiptLines(
            previewPayment,
            previewCustomer,
            store.config,
            store.sales,
            lang
          )}
          onClose={() => setPreviewPayment(null)}
        />
      )}
    </div>
  );
}
