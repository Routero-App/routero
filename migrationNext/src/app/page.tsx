"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { useApp } from "../context/AppProvider";
import { SupabaseNoticeBanner } from "../components/SupabaseNoticeBanner";
import {
  getCustomerBalanceCents,
  getCustomerOverdueDays,
  getStockStatus,
} from "../lib/calculations";
import { formatDateShort, formatMoney, orNA, todayISO } from "../lib/format";
import { getSalesVisibilityScope, hasPermission } from "../lib/permissions";

export default function HomePage() {
  const { lang, t, tv, session, store } = useApp();
  const today = todayISO();
  const scope = getSalesVisibilityScope(session);

  const visibleSales = useMemo(() => {
    return store.sales.filter((s) => {
      if (s.voided) return false;
      if (scope === "own" && session) return s.sellerId === session.userId;
      return true;
    });
  }, [store.sales, scope, session]);

  const todaySales = useMemo(
    () => visibleSales.filter((s) => s.docType === "Sale" && s.date === today),
    [visibleSales, today]
  );

  const todayTotalCents = useMemo(
    () => todaySales.reduce((sum, s) => sum + s.totalCents, 0),
    [todaySales]
  );

  const totalReceivableCents = useMemo(
    () =>
      store.customers.reduce(
        (sum, c) => sum + getCustomerBalanceCents(c.id, store.sales),
        0
      ),
    [store.customers, store.sales]
  );

  const pendingDeliveries = useMemo(
    () =>
      store.sales.filter(
        (s) =>
          !s.voided &&
          s.docType === "Sale" &&
          (s.delivery.status === "To dispatch" || s.delivery.status === "Out for delivery")
      ),
    [store.sales]
  );

  const lowStockCount = useMemo(() => {
    let count = 0;
    for (const p of store.products) {
      if (!p.active) continue;
      for (const v of p.variants) {
        const st = getStockStatus(v);
        if (st === "low" || st === "out") count++;
      }
    }
    return count;
  }, [store.products]);

  const overdueCustomers = useMemo(() => {
    return store.customers
      .map((c) => ({
        customer: c,
        balanceCents: getCustomerBalanceCents(c.id, store.sales),
        overdueDays: getCustomerOverdueDays(c.id, store.sales, today),
      }))
      .filter((x) => x.balanceCents > 0 && x.overdueDays > 0)
      .sort((a, b) => b.overdueDays - a.overdueDays)
      .slice(0, 6);
  }, [store.customers, store.sales, today]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("ini.titulo")}</h1>
          <p className="page-subtitle">
            {session ? orNA(store.config.companyName || session.companyName) : t("nav.inicio")} ·{" "}
            {formatDateShort(today, lang)}
          </p>
        </div>
        <div className="btn-group">
          {(!session || hasPermission(session, "venta:crear")) && (
            <Link href="/pos" className="btn btn-primary">
              + {t("nav.pos")}
            </Link>
          )}
          <Link href="/deliveries" className="btn">
            {t("nav.entregas")}
          </Link>
          <Link href="/payments" className="btn">
            {t("nav.pagos")}
          </Link>
        </div>
      </div>

      <SupabaseNoticeBanner />

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{t("ini.ventasHoy")}</div>
          <div className="kpi-value">
            {formatMoney(todayTotalCents, lang, store.config.currency)}
          </div>
          <div className="text-muted" style={{ fontSize: "0.78rem", marginTop: "4px" }}>
            {todaySales.length} {t("nav.ventas").toLowerCase()}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">{t("ini.porCobrar")}</div>
          <div className="kpi-value">
            {formatMoney(totalReceivableCents, lang, store.config.currency)}
          </div>
          <div className="text-muted" style={{ fontSize: "0.78rem", marginTop: "4px" }}>
            {overdueCustomers.length} {t("ini.vencidos")}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">{t("ini.entregasPend")}</div>
          <div className="kpi-value">{pendingDeliveries.length}</div>
          <div className="text-muted" style={{ fontSize: "0.78rem", marginTop: "4px" }}>
            <Link href="/deliveries">{t("ini.verEntregas")}</Link>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">{t("ini.stockBajo")}</div>
          <div className="kpi-value">{lowStockCount}</div>
          <div className="text-muted" style={{ fontSize: "0.78rem", marginTop: "4px" }}>
            <Link href="/inventory">{t("nav.inventario")}</Link>
          </div>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "16px",
        }}
      >
        <section className="card">
          <div className="page-header" style={{ marginBottom: "10px" }}>
            <h2 className="card-title" style={{ margin: 0 }}>{t("ini.pendientesEntrega")}</h2>
            <Link href="/deliveries" className="btn btn-sm">
              {t("ui.verTodo")}
            </Link>
          </div>
          {pendingDeliveries.length === 0 ? (
            <p className="text-muted" style={{ margin: 0 }}>{t("ini.sinEntregas")}</p>
          ) : (
            <div style={{ display: "grid", gap: "8px" }}>
              {pendingDeliveries.slice(0, 6).map((sale) => (
                <Link
                  key={sale.id}
                  href={`/sales/${sale.id}`}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "10px",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                    color: "inherit",
                    textDecoration: "none",
                  }}
                >
                  <div>
                    <strong>#{orNA(sale.ticketNumber)}</strong> · {orNA(sale.customerName)}
                    <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                      {orNA(sale.delivery.driverName)} · {formatDateShort(sale.delivery.scheduledDate, lang)}
                    </div>
                  </div>
                  <span className="badge badge-warn">{tv(sale.delivery.status)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <div className="page-header" style={{ marginBottom: "10px" }}>
            <h2 className="card-title" style={{ margin: 0 }}>{t("ini.cuentasVencidas")}</h2>
            <Link href="/payments" className="btn btn-sm">
              {t("nav.pagos")}
            </Link>
          </div>
          {overdueCustomers.length === 0 ? (
            <p className="text-muted" style={{ margin: 0 }}>{t("ini.sinVencidos")}</p>
          ) : (
            <div style={{ display: "grid", gap: "8px" }}>
              {overdueCustomers.map(({ customer, balanceCents, overdueDays }) => (
                <Link
                  key={customer.id}
                  href={`/customers/${customer.id}`}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "10px",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                    color: "inherit",
                    textDecoration: "none",
                  }}
                >
                  <div>
                    <strong>{orNA(customer.name)}</strong>
                    <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                      {overdueDays} {t("pag.diasAtraso")}
                    </div>
                  </div>
                  <span className="badge badge-danger">
                    {formatMoney(balanceCents, lang, store.config.currency)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
