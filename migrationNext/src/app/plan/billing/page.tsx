"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useApp } from "../../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../../components/SupabaseNoticeBanner";
import { formatMoney, orNA } from "../../../lib/format";
import {
  createCheckoutSession,
  fetchPlanCatalog,
  openBillingPortalSession,
} from "../../../services/supabase/billingService";
import { LEGAL_CONFIG } from "../../../services/supabase/legalService";
import type { PlanCatalogItem } from "../../../types/domain";

export default function BillingPage() {
  const { lang, t, session, store, planAccess, showToast } = useApp();
  const [plans, setPlans] = useState<PlanCatalogItem[]>([]);
  const [selectedPlanCode, setSelectedPlanCode] = useState("");
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [assistedSetup, setAssistedSetup] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchPlanCatalog().then((items) => {
      setPlans(items);
      if (items.length > 0) {
        const rec = items.find((i) => i.recommended) || items[0];
        setSelectedPlanCode(rec.code);
      }
    });
  }, []);

  const paymentsEnabled = LEGAL_CONFIG.pagosHabilitados === true;
  const selectedPlan = plans.find((p) => p.code === selectedPlanCode) || null;

  const handleCheckout = async () => {
    if (!session?.companyId || !selectedPlan) return;
    setBusy(true);
    try {
      const url = await createCheckoutSession({
        companyId: session.companyId,
        planId: selectedPlan.code,
        cycle,
        assistedSetup,
        useOffer: false,
      });
      if (url && typeof window !== "undefined") {
        window.location.assign(url);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Checkout unavailable", "danger");
    } finally {
      setBusy(false);
    }
  };

  const handlePortal = async () => {
    if (!session?.companyId) return;
    setBusy(true);
    try {
      const url = await openBillingPortalSession(session.companyId);
      if (url && typeof window !== "undefined") {
        window.location.assign(url);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Billing portal unavailable", "danger");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("bill.title")}</h1>
          <p className="page-subtitle">
            {orNA(store.config.companyName || session?.companyName)} · {t("bill.subtitle")}
          </p>
        </div>
        <div className="btn-group">
          <Link href="/plan" className="btn">
            {t("ui.volver")}
          </Link>
          {paymentsEnabled && session?.companyId && (
            <button type="button" className="btn" onClick={handlePortal} disabled={busy}>
              {t("plan.administrarFacturacion")}
            </button>
          )}
        </div>
      </div>

      <SupabaseNoticeBanner />

      {!paymentsEnabled && (
        <div className="notice notice-info" role="status">
          <span>{t("bill.preview")}</span>
        </div>
      )}

      <div className="btn-group" style={{ marginBottom: "14px" }}>
        <button
          type="button"
          className={`btn btn-sm ${cycle === "monthly" ? "btn-primary" : ""}`}
          onClick={() => setCycle("monthly")}
        >
          {t("bill.monthly")}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${cycle === "annual" ? "btn-primary" : ""}`}
          onClick={() => setCycle("annual")}
        >
          {t("bill.yearly")}
        </button>
      </div>

      {plans.length === 0 ? (
        <div className="card">
          <p className="text-muted" style={{ margin: 0 }}>{orNA("")}</p>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px", marginBottom: "16px" }}>
          {plans.map((p) => {
            const priceCents =
              cycle === "annual" && p.annualMonthlyCents > 0
                ? p.annualMonthlyCents
                : p.monthlyCents;
            const isSelected = p.code === selectedPlanCode;
            return (
              <div
                key={p.code}
                className="card"
                style={{
                  borderColor: isSelected ? "var(--brand)" : "var(--line)",
                  borderWidth: isSelected ? "2px" : "1px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{orNA(p.name)}</strong>
                  {p.recommended && <span className="badge badge-info">{t("bill.recommended")}</span>}
                </div>
                <div style={{ fontSize: "1.6rem", fontWeight: 800, margin: "8px 0" }}>
                  {formatMoney(priceCents, lang, store.config.currency)}
                  <span className="text-muted" style={{ fontSize: "0.8rem", fontWeight: 500 }}>
                    {" "}
                    {cycle === "annual" ? t("bill.perYear") : t("bill.perMonth")}
                  </span>
                </div>
                <div className="text-muted" style={{ fontSize: "0.82rem", marginBottom: "10px" }}>
                  {p.isCustom ? t("bill.teamCustom") : t("bill.team", { n: p.includedSeats })}
                  {p.code === planAccess.planCode && ` · ${t("bill.current")}`}
                </div>
                <button
                  type="button"
                  className={`btn btn-sm ${isSelected ? "btn-primary" : ""}`}
                  style={{ width: "100%" }}
                  onClick={() => setSelectedPlanCode(p.code)}
                >
                  {isSelected ? t("ui.activo") : t("bill.choose")}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {selectedPlan && (
        <section className="card">
          <h2 className="card-title">{t("bill.summary")}</h2>
          {selectedPlan.assistedSetupCents !== null && (
            <label style={{ display: "flex", gap: "8px", alignItems: "center", marginBottom: "12px" }}>
              <input
                type="checkbox"
                checked={assistedSetup}
                onChange={(e) => setAssistedSetup(e.target.checked)}
              />
              <span>
                {t("bill.assistedPrice", {
                  amount: formatMoney(selectedPlan.assistedSetupCents, lang, store.config.currency),
                })}
              </span>
            </label>
          )}
          <p className="text-muted" style={{ fontSize: "0.84rem" }}>{t("bill.finalTotal")}</p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!paymentsEnabled || busy || !session}
            onClick={handleCheckout}
          >
            {paymentsEnabled ? t("bill.continue") : t("bill.preview")}
          </button>
        </section>
      )}
    </div>
  );
}
