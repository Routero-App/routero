"use client";

import React from "react";
import Link from "next/link";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import { formatDateShort, orNA } from "../../lib/format";

export default function PlanPage() {
  const { lang, t, session, planAccess } = useApp();

  return (
    <div style={{ maxWidth: "720px", margin: "0 auto" }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("plan.titulo")}</h1>
          <p className="page-subtitle">{orNA(session?.companyName)}</p>
        </div>
        <Link href="/plan/billing" className="btn btn-primary">
          {t("plan.comparar")}
        </Link>
      </div>

      <SupabaseNoticeBanner />

      <section className="card">
        <h2 className="card-title">{orNA(planAccess.planName || planAccess.planCode)}</h2>
        <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 18px", margin: 0 }}>
          <dt className="text-muted">{t("vta.estado")}</dt>
          <dd style={{ margin: 0 }}>{orNA(planAccess.status)}</dd>
          <dt className="text-muted">{t("plan.usuarios")}</dt>
          <dd style={{ margin: 0 }}>
            {planAccess.seatsUsed} / {planAccess.seatsIncluded || 0}
          </dd>
          <dt className="text-muted">{t("plan.pruebaHasta")}</dt>
          <dd style={{ margin: 0 }}>{formatDateShort(planAccess.trialEndsAt, lang)}</dd>
          <dt className="text-muted">{t("plan.vigencia")}</dt>
          <dd style={{ margin: 0 }}>{formatDateShort(planAccess.currentPeriodEnd, lang)}</dd>
          <dt className="text-muted">{t("plan.soloLectura")}</dt>
          <dd style={{ margin: 0 }}>{planAccess.readOnly ? t("ui.si") : t("ui.no")}</dd>
        </dl>
      </section>
    </div>
  );
}
