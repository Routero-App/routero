"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import { calculateAgingBuckets } from "../../lib/calculations";
import { formatDateShort, formatMoney, orNA, todayISO } from "../../lib/format";

export default function ExecutivePanelPage() {
  const { lang, t, store } = useApp();
  const today = todayISO();

  const aging = useMemo(() => calculateAgingBuckets(store.sales, today), [store.sales, today]);
  const priceAlertSales = useMemo(
    () => store.sales.filter((s) => !s.voided && s.hasPriceAlert),
    [store.sales]
  );

  const monthPrefix = today.slice(0, 7);
  const monthSalesCents = useMemo(
    () =>
      store.sales
        .filter((s) => !s.voided && s.docType === "Sale" && s.date.startsWith(monthPrefix))
        .reduce((sum, s) => sum + s.totalCents, 0),
    [store.sales, monthPrefix]
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("pnl.titulo")}</h1>
          <p className="page-subtitle">{orNA(store.config.companyName)}</p>
        </div>
        <Link href="/reports" className="btn">
          {t("nav.reportes")}
        </Link>
      </div>

      <SupabaseNoticeBanner />

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{t("pnl.ventasMes")}</div>
          <div className="kpi-value">{formatMoney(monthSalesCents, lang, store.config.currency)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("ini.porCobrar")}</div>
          <div className="kpi-value">
            {formatMoney(aging.totalReceivableCents, lang, store.config.currency)}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("psl.panel")}</div>
          <div className="kpi-value">{priceAlertSales.length}</div>
        </div>
      </div>

      <section className="card">
        <h2 className="card-title">{t("psl.panel")}</h2>
        {priceAlertSales.length === 0 ? (
          <p className="text-muted" style={{ margin: 0 }}>{orNA("")}</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t("imp.folio")}</th>
                  <th>{t("imp.fecha")}</th>
                  <th>{t("imp.cliente")}</th>
                  <th>{t("imp.vend")}</th>
                  <th>{t("imp.tot")}</th>
                  <th>{t("ui.ver")}</th>
                </tr>
              </thead>
              <tbody>
                {priceAlertSales.map((s) => (
                  <tr key={s.id}>
                    <td>#{orNA(s.ticketNumber)}</td>
                    <td>{formatDateShort(s.date, lang)}</td>
                    <td>{orNA(s.customerName)}</td>
                    <td>{orNA(s.sellerName)}</td>
                    <td>{formatMoney(s.totalCents, lang, store.config.currency)}</td>
                    <td>
                      <Link href={`/sales/${s.id}`} className="btn btn-sm">
                        {t("ui.ver")}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
