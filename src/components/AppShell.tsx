"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp } from "../context/AppProvider";
import { orNA } from "../lib/format";
import { isModuleNavVisible } from "../lib/permissions";
import { TEXT_SCALE_STEPS } from "../lib/accessibility";
import type { ModuleKey } from "../types/domain";
import {
  AccessibilityIcon,
  CatalogIcon,
  CustomersIcon,
  DeliveriesIcon,
  HomeIcon,
  InventoryIcon,
  PaymentsIcon,
  PosIcon,
  ReportsIcon,
  SalesIcon,
  SettingsIcon,
  SyncIcon,
} from "./Icons";

interface NavEntry {
  href: string;
  labelKey: string;
  moduleKey?: ModuleKey;
  icon: React.ReactNode;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const {
    lang,
    setLang,
    t,
    authenticated,
    session,
    store,
    syncStatus,
    triggerSync,
    a11y,
    updateA11y,
    resetA11y,
    a11yModalOpen,
    setA11yModalOpen,
    syncModalOpen,
    setSyncModalOpen,
    toasts,
    dismissToast,
  } = useApp();

  const [moreOpen, setMoreOpen] = useState(false);

  const navItems: NavEntry[] = [
    { href: "/", labelKey: "nav.inicio", icon: <HomeIcon /> },
    { href: "/pos", labelKey: "nav.pos", moduleKey: "pos", icon: <PosIcon /> },
    { href: "/sales", labelKey: "nav.ventas", moduleKey: "sales", icon: <SalesIcon /> },
    { href: "/customers", labelKey: "nav.clientes", moduleKey: "customers", icon: <CustomersIcon /> },
    { href: "/catalog", labelKey: "nav.catalogo", moduleKey: "catalog", icon: <CatalogIcon /> },
    { href: "/inventory", labelKey: "nav.inventario", moduleKey: "inventory", icon: <InventoryIcon /> },
    { href: "/deliveries", labelKey: "nav.entregas", moduleKey: "deliveries", icon: <DeliveriesIcon /> },
    { href: "/payments", labelKey: "nav.pagos", moduleKey: "payments", icon: <PaymentsIcon /> },
    { href: "/reports", labelKey: "nav.reportes", moduleKey: "reports", icon: <ReportsIcon /> },
    { href: "/settings", labelKey: "nav.config", icon: <SettingsIcon /> },
  ];

  const visibleNav = navItems.filter((item) => {
    if (!item.moduleKey) return true;
    return isModuleNavVisible(item.moduleKey, store.config.customization.modules, session);
  });

  const companyDisplay = session
    ? orNA(store.config.companyName || session.companyName)
    : "Routero";

  const logoSrc = store.config.brand.logoLightDataUrl || store.config.brand.logoDataUrl;

  const isRouteActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const syncLabel =
    syncStatus.mode === "syncing"
      ? t("sync.s")
      : syncStatus.mode === "offline"
      ? t("sync.off")
      : syncStatus.pendingCount > 0
      ? `${syncStatus.pendingCount} ${t("sync.pend")}`
      : t("sync.d");

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        {t("a11y.saltar")}
      </a>

      {/* Desktop Sidebar */}
      <aside className="app-sidebar" aria-label={t("nav.menu")}>
        <div className="brand-header">
          <div className="brand-logo-box">
            {logoSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoSrc} alt={companyDisplay} width={36} height={36} className="object-contain" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/icons/routero.svg" alt="Routero" width={28} height={28} />
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="brand-title">{companyDisplay}</div>
            <div className="brand-subtitle">
              {authenticated ? orNA(session?.roleName || session?.email) : t("login.entrar")}
            </div>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label={t("nav.principal")}>
          {visibleNav.map((item) => {
            const active = isRouteActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-item ${active ? "active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                {item.icon}
                <span>{t(item.labelKey)}</span>
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="btn btn-sm"
            style={{ justifyContent: "flex-start" }}
            onClick={() => setSyncModalOpen(true)}
            aria-label={t("sync.titulo")}
          >
            <SyncIcon size={15} />
            <span>{syncLabel}</span>
          </button>

          <div style={{ display: "flex", gap: "6px" }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={() => setLang(lang === "en" ? "es" : "en")}
              aria-label={t("nav.idioma")}
            >
              {lang === "en" ? "ES" : "EN"}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={() => setA11yModalOpen(true)}
              aria-label={t("a11y.titulo")}
            >
              <AccessibilityIcon size={15} />
              <span>A11y</span>
            </button>
          </div>

          <Link
            href="/login"
            className="btn btn-sm btn-primary"
            style={{ width: "100%" }}
          >
            {authenticated ? t("login.cuenta") : t("login.entrar")}
          </Link>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="app-main-wrap">
        {/* Mobile Top Bar */}
        <header className="mobile-topbar">
          <Link href="/" style={{ display: "flex", alignItems: "center", gap: "8px", color: "inherit", textDecoration: "none", minWidth: 0 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoSrc || "/icons/routero.svg"} alt={companyDisplay} width={28} height={28} />
            <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {companyDisplay}
            </strong>
          </Link>
          <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setLang(lang === "en" ? "es" : "en")}
              aria-label={t("nav.idioma")}
            >
              {lang === "en" ? "ES" : "EN"}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setA11yModalOpen(true)}
              aria-label={t("a11y.titulo")}
            >
              <AccessibilityIcon size={15} />
            </button>
            <Link href="/login" className="btn btn-sm btn-primary">
              {authenticated ? t("login.cuenta") : t("login.entrar")}
            </Link>
          </div>
        </header>

        <main id="main-content" className="app-main" tabIndex={-1}>
          {children}
        </main>

        <footer className="app-footer">
          <div>
            <strong>Routero</strong> · {companyDisplay}
          </div>
          <nav aria-label={t("leg.1")} style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
            <Link href="/legal/terms">{t("leg.5")}</Link>
            <Link href="/legal/privacy">{t("leg.7")}</Link>
            <Link href="/legal/cookies">{t("leg.cookies")}</Link>
            <Link href="/legal/refunds">{t("leg.reembolsos")}</Link>
            <Link href="/legal/delete-account">{t("cta.eliminar")}</Link>
            <Link href="/plan">{t("plan.titulo")}</Link>
          </nav>
        </footer>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottomnav" aria-label={t("nav.movil")}>
        <Link href="/" className={`bottomnav-btn ${isRouteActive("/") ? "active" : ""}`}>
          <HomeIcon size={18} />
          <span>{t("nav.inicio")}</span>
        </Link>
        <Link href="/pos" className={`bottomnav-btn ${isRouteActive("/pos") ? "active" : ""}`}>
          <PosIcon size={18} />
          <span>{t("nav.pos")}</span>
        </Link>
        <Link href="/customers" className={`bottomnav-btn ${isRouteActive("/customers") ? "active" : ""}`}>
          <CustomersIcon size={18} />
          <span>{t("nav.clientes")}</span>
        </Link>
        <Link href="/deliveries" className={`bottomnav-btn ${isRouteActive("/deliveries") ? "active" : ""}`}>
          <DeliveriesIcon size={18} />
          <span>{t("nav.entregas")}</span>
        </Link>
        <button
          type="button"
          className={`bottomnav-btn ${moreOpen ? "active" : ""}`}
          onClick={() => setMoreOpen(true)}
          aria-expanded={moreOpen}
        >
          <SettingsIcon size={18} />
          <span>{t("nav.mas")}</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {moreOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t("nav.mas")}>
          <div className="modal-dialog">
            <div className="page-header">
              <h2 className="card-title" style={{ margin: 0 }}>{t("nav.mas")}</h2>
              <button type="button" className="btn btn-sm" onClick={() => setMoreOpen(false)}>
                {t("ui.cerrar")}
              </button>
            </div>
            <div style={{ display: "grid", gap: "8px" }}>
              {visibleNav.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="btn"
                  style={{ justifyContent: "flex-start" }}
                  onClick={() => setMoreOpen(false)}
                >
                  {item.icon}
                  <span>{t(item.labelKey)}</span>
                </Link>
              ))}
              <Link
                href="/executive-panel"
                className="btn"
                style={{ justifyContent: "flex-start" }}
                onClick={() => setMoreOpen(false)}
              >
                <ReportsIcon size={18} />
                <span>{t("pnl.titulo")}</span>
              </Link>
              <Link
                href="/plan"
                className="btn"
                style={{ justifyContent: "flex-start" }}
                onClick={() => setMoreOpen(false)}
              >
                <span>{t("plan.titulo")}</span>
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Accessibility Panel Modal */}
      {a11yModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t("a11y.titulo")}>
          <div className="modal-dialog">
            <div className="page-header">
              <h2 className="card-title" style={{ margin: 0 }}>{t("a11y.titulo")}</h2>
              <button type="button" className="btn btn-sm" onClick={() => setA11yModalOpen(false)}>
                {t("ui.cerrar")}
              </button>
            </div>
            <p className="text-muted" style={{ fontSize: "0.84rem", marginTop: 0 }}>
              {t("a11y.desc")}
            </p>
            <div className="field">
              <label>{t("a11y.texto")}</label>
              <div className="btn-group">
                {TEXT_SCALE_STEPS.map((step) => (
                  <button
                    key={step}
                    type="button"
                    className={`btn btn-sm ${a11y.textScale === step ? "btn-primary" : ""}`}
                    onClick={() => updateA11y({ textScale: step })}
                  >
                    {step}%
                  </button>
                ))}
              </div>
            </div>
            <div style={{ display: "grid", gap: "8px", marginBottom: "14px" }}>
              {(
                [
                  ["contrast", "a11y.contraste"],
                  ["reducedMotion", "a11y.movimiento"],
                  ["largeTargets", "a11y.toques"],
                  ["boldText", "a11y.negrita"],
                  ["wideSpacing", "a11y.espaciado"],
                  ["readableFont", "a11y.fuente"],
                  ["statusBorders", "a11y.estados"],
                ] as const
              ).map(([prop, labelKey]) => (
                <label key={prop} style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={a11y[prop]}
                    onChange={(e) => updateA11y({ [prop]: e.target.checked })}
                  />
                  <span>{t(labelKey)}</span>
                </label>
              ))}
            </div>
            <div className="btn-group" style={{ justifyContent: "space-between" }}>
              <button type="button" className="btn btn-sm" onClick={resetA11y}>
                {t("a11y.reiniciar")}
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setA11yModalOpen(false)}>
                {t("ui.listo")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sync Panel Modal */}
      {syncModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t("sync.titulo")}>
          <div className="modal-dialog">
            <div className="page-header">
              <h2 className="card-title" style={{ margin: 0 }}>{t("sync.titulo")}</h2>
              <button type="button" className="btn btn-sm" onClick={() => setSyncModalOpen(false)}>
                {t("ui.cerrar")}
              </button>
            </div>
            <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 16px", margin: "0 0 16px" }}>
              <dt className="text-muted">{t("sync.estado")}</dt>
              <dd style={{ margin: 0 }}>{syncLabel}</dd>
              <dt className="text-muted">{t("sync.pendientes")}</dt>
              <dd style={{ margin: 0 }}>{syncStatus.pendingCount}</dd>
              <dt className="text-muted">{t("sync.ultima")}</dt>
              <dd style={{ margin: 0 }}>{orNA(syncStatus.lastSyncedAt)}</dd>
            </dl>
            {syncStatus.lastError && (
              <div className="notice notice-danger">{syncStatus.lastError}</div>
            )}
            <div className="btn-group" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => triggerSync()}
                disabled={!session || syncStatus.mode === "syncing"}
              >
                <SyncIcon size={16} />
                <span>{t("sync.ahora")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast-item ${toast.variant}`}>
            <span>{toast.text}</span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ minHeight: "26px", padding: "2px 8px" }}
              onClick={() => dismissToast(toast.id)}
              aria-label={t("ui.cerrar")}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
