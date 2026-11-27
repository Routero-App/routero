"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import { SvgBarChart } from "../../components/SvgBarChart";
import {
  calculateAgingBuckets,
  getEstimatedSaleCostCents,
} from "../../lib/calculations";
import { addDaysISO, csvStringify, formatMoney, orNA, todayISO } from "../../lib/format";

export default function ReportsPage() {
  const { lang, t, store } = useApp();
  const today = todayISO();
  const [fromDate, setFromDate] = useState(() => addDaysISO(today, -30));
  const [toDate, setToDate] = useState(today);

  const variantMap = useMemo(() => {
    const map = new Map<string, (typeof store.products)[number]["variants"][number]>();
    for (const p of store.products) {
      for (const v of p.variants) map.set(v.id, v);
    }
    return map;
  }, [store]);

  const periodSales = useMemo(
    () =>
      store.sales.filter(
        (s) => !s.voided && s.docType === "Sale" && s.date >= fromDate && s.date <= toDate
      ),
    [store.sales, fromDate, toDate]
  );

  const totalSalesCents = useMemo(
    () => periodSales.reduce((sum, s) => sum + s.totalCents, 0),
    [periodSales]
  );

  const totalCostCents = useMemo(
    () => periodSales.reduce((sum, s) => sum + getEstimatedSaleCostCents(s, variantMap), 0),
    [periodSales, variantMap]
  );

  const totalCollectedCents = useMemo(
    () =>
      store.payments
        .filter((p) => p.date >= fromDate && p.date <= toDate)
        .reduce((sum, p) => sum + p.amountCents, 0),
    [store.payments, fromDate, toDate]
  );

  const aging = useMemo(() => calculateAgingBuckets(store.sales, today), [store.sales, today]);

  const topCustomers = useMemo(() => {
    const totals = new Map<string, number>();
    for (const s of periodSales) {
      const name = orNA(s.customerName);
      totals.set(name, (totals.get(name) || 0) + s.totalCents);
    }
    return Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, value]) => ({
        label,
        value,
        formattedValue: formatMoney(value, lang, store.config.currency),
      }));
  }, [periodSales, lang, store.config.currency]);

  const topProducts = useMemo(() => {
    const totals = new Map<string, number>();
    for (const s of periodSales) {
      for (const line of s.lines) {
        const label = orNA(line.productName);
        totals.set(label, (totals.get(label) || 0) + line.lineTotalCents);
      }
    }
    return Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, value]) => ({
        label,
        value,
        formattedValue: formatMoney(value, lang, store.config.currency),
      }));
  }, [periodSales, lang, store.config.currency]);

  const handleExportSummary = () => {
    const headers = ["Metric", "Amount"];
    const rows = [
      ["Sales Total", (totalSalesCents / 100).toFixed(2)],
      ["Estimated Cost", (totalCostCents / 100).toFixed(2)],
      ["Gross Profit", ((totalSalesCents - totalCostCents) / 100).toFixed(2)],
      ["Collections", (totalCollectedCents / 100).toFixed(2)],
      ["Receivables Total", (aging.totalReceivableCents / 100).toFixed(2)],
    ];
    const csv = csvStringify(headers, rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `routero-report-${fromDate}-to-${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("nav.reportes")}</h1>
          <p className="page-subtitle">
            {fromDate} → {toDate}
          </p>
        </div>
        <div className="btn-group">
          <button type="button" className="btn" onClick={handleExportSummary}>
            {t("ui.exportarCsv")}
          </button>
          <Link href="/executive-panel" className="btn btn-primary">
            {t("pnl.titulo")}
          </Link>
        </div>
      </div>

      <SupabaseNoticeBanner />

      <div className="card" style={{ marginBottom: "14px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end" }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="rep-from">{t("rep.desde")}</label>
            <input
              id="rep-from"
              type="date"
              className="input"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="rep-to">{t("rep.hasta")}</label>
            <input
              id="rep-to"
              type="date"
              className="input"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{t("rep.ventasPeriodo")}</div>
          <div className="kpi-value">
            {formatMoney(totalSalesCents, lang, store.config.currency)}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("rep.gananciaEst")}</div>
          <div className="kpi-value">
            {formatMoney(totalSalesCents - totalCostCents, lang, store.config.currency)}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("rep.cobrado")}</div>
          <div className="kpi-value">
            {formatMoney(totalCollectedCents, lang, store.config.currency)}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("ini.porCobrar")}</div>
          <div className="kpi-value">
            {formatMoney(aging.totalReceivableCents, lang, store.config.currency)}
          </div>
        </div>
      </div>

      <section className="card" style={{ marginBottom: "16px" }}>
        <h2 className="card-title">{t("rep.antiguedad")}</h2>
        <div className="kpi-grid" style={{ marginBottom: 0 }}>
          <div className="kpi-card">
            <div className="kpi-label">{t("rep.alDia")}</div>
            <div className="kpi-value">
              {formatMoney(aging.currentCents, lang, store.config.currency)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">1–30 d</div>
            <div className="kpi-value">
              {formatMoney(aging.days1To30Cents, lang, store.config.currency)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">31–60 d</div>
            <div className="kpi-value">
              {formatMoney(aging.days31To60Cents, lang, store.config.currency)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">61+ d</div>
            <div className="kpi-value">
              {formatMoney(aging.days61PlusCents, lang, store.config.currency)}
            </div>
          </div>
        </div>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "16px" }}>
        <SvgBarChart title={t("rep.topClientes")} items={topCustomers} />
        <SvgBarChart title={t("rep.topProductos")} items={topProducts} />
      </div>
    </div>
  );
}
