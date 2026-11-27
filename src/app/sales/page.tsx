"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import { csvStringify, formatDateShort, formatMoney, matchesSearchQuery, orNA } from "../../lib/format";
import { getSalesVisibilityScope, hasPermission } from "../../lib/permissions";

export default function SalesPage() {
  const { lang, t, tv, session, store } = useApp();
  const [search, setSearch] = useState("");
  const [docFilter, setDocFilter] = useState<"all" | "Sale" | "Quote">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "Paid" | "Partial" | "Pending" | "Void">("all");
  const [priceAlertOnly, setPriceAlertOnly] = useState(false);

  const scope = getSalesVisibilityScope(session);

  const filtered = useMemo(() => {
    return store.sales
      .filter((s) => {
        if (scope === "own" && session && s.sellerId !== session.userId) return false;
        if (docFilter !== "all" && s.docType !== docFilter) return false;
        if (statusFilter === "Void" && !s.voided) return false;
        if (statusFilter !== "all" && statusFilter !== "Void" && (s.voided || s.paymentStatus !== statusFilter)) {
          return false;
        }
        if (priceAlertOnly && !s.hasPriceAlert) return false;
        const hay = `${s.ticketNumber} ${s.customerName} ${s.sellerName} ${s.notes}`;
        return matchesSearchQuery(hay, search);
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.ticketNumber.localeCompare(a.ticketNumber));
  }, [store.sales, scope, session, docFilter, statusFilter, priceAlertOnly, search]);

  const handleExportCsv = () => {
    const headers = ["Ticket", "Type", "Date", "Customer", "Seller", "Payment", "Status", "Total", "Paid"];
    const rows = filtered.map((s) => [
      orNA(s.ticketNumber),
      s.docType,
      orNA(s.date),
      orNA(s.customerName),
      orNA(s.sellerName),
      orNA(s.paymentMethod),
      s.voided ? "Void" : s.paymentStatus,
      (s.totalCents / 100).toFixed(2),
      (s.paidCents / 100).toFixed(2),
    ]);
    const csv = csvStringify(headers, rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "routero-sales.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("nav.ventas")}</h1>
          <p className="page-subtitle">{filtered.length} {t("ui.registros")}</p>
        </div>
        <div className="btn-group">
          {(!session || hasPermission(session, "empresa:exportar")) && (
            <button type="button" className="btn" onClick={handleExportCsv}>
              {t("ui.exportarCsv")}
            </button>
          )}
          <Link href="/pos" className="btn btn-primary">
            + {t("nav.pos")}
          </Link>
        </div>
      </div>

      <SupabaseNoticeBanner />

      <div className="card" style={{ marginBottom: "14px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
          <input
            type="search"
            className="input"
            style={{ flex: "1 1 220px" }}
            placeholder={t("vta.buscar")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t("vta.buscar")}
          />
          <select
            className="select"
            style={{ width: "auto" }}
            value={docFilter}
            onChange={(e) => setDocFilter(e.target.value as typeof docFilter)}
            aria-label={t("vta.tipo")}
          >
            <option value="all">{t("ui.todos")}</option>
            <option value="Sale">{t("pos.venta")}</option>
            <option value="Quote">{t("pos.cotizacion")}</option>
          </select>
          <select
            className="select"
            style={{ width: "auto" }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            aria-label={t("vta.estado")}
          >
            <option value="all">{t("ui.todos")}</option>
            <option value="Paid">{tv("Pagado")}</option>
            <option value="Partial">{tv("Parcial")}</option>
            <option value="Pending">{tv("Pendiente")}</option>
            <option value="Void">{tv("Anulado")}</option>
          </select>
          <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.85rem" }}>
            <input
              type="checkbox"
              checked={priceAlertOnly}
              onChange={(e) => setPriceAlertOnly(e.target.checked)}
            />
            <span>{t("psl.insignia")}</span>
          </label>
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t("imp.folio")}</th>
              <th>{t("imp.fecha")}</th>
              <th>{t("imp.cliente")}</th>
              <th>{t("imp.vend")}</th>
              <th>{t("vta.estado")}</th>
              <th>{t("imp.tot")}</th>
              <th>{t("ui.acciones")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-muted" style={{ textAlign: "center", padding: "24px" }}>
                  {t("vta.vacio")}
                </td>
              </tr>
            ) : (
              filtered.map((s) => (
                <tr key={s.id}>
                  <td>
                    <strong>#{orNA(s.ticketNumber)}</strong>
                    {s.hasPriceAlert && (
                      <span className="badge badge-warn" style={{ marginLeft: "6px" }}>
                        {t("psl.insignia")}
                      </span>
                    )}
                  </td>
                  <td>{formatDateShort(s.date, lang)}</td>
                  <td>{orNA(s.customerName)}</td>
                  <td>{orNA(s.sellerName)}</td>
                  <td>
                    <span
                      className={`badge ${
                        s.voided
                          ? "badge-danger"
                          : s.paymentStatus === "Paid"
                          ? "badge-ok"
                          : s.paymentStatus === "Partial"
                          ? "badge-info"
                          : "badge-warn"
                      }`}
                    >
                      {s.voided ? t("imp.anulado") : s.paymentStatus}
                    </span>
                  </td>
                  <td>
                    <strong>{formatMoney(s.totalCents, lang, store.config.currency)}</strong>
                  </td>
                  <td>
                    <Link href={`/sales/${s.id}`} className="btn btn-sm">
                      {t("ui.ver")}
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
