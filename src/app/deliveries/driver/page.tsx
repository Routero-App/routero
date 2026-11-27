"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useApp } from "../../../context/AppProvider";
import { SignatureModal } from "../../../components/SignatureModal";
import { buildGoogleMapsUrl, resolveTruckBase } from "../../../lib/bases";
import { formatMoney, orNA, todayISO } from "../../../lib/format";
import type { Sale } from "../../../types/domain";

export default function DriverRoutePage() {
  const { lang, t, session, store, saveDeliveryUpdate, showToast } = useApp();
  const [selectedTruckId, setSelectedTruckId] = useState("");
  const [signingSale, setSigningSale] = useState<Sale | null>(null);

  const activeTruck = useMemo(() => {
    if (selectedTruckId) return store.trucks.find((tr) => tr.id === selectedTruckId) || null;
    if (session?.userId) {
      const assigned = store.trucks.find((tr) => tr.driverUserId === session.userId);
      if (assigned) return assigned;
    }
    return store.trucks[0] || null;
  }, [selectedTruckId, store.trucks, session]);

  const departureBase = useMemo(
    () => resolveTruckBase(store.config, activeTruck, "departure"),
    [store.config, activeTruck]
  );

  const parkingBase = useMemo(
    () => resolveTruckBase(store.config, activeTruck, "parking"),
    [store.config, activeTruck]
  );

  const routeStops = useMemo(() => {
    return store.sales
      .filter((s) => {
        if (s.voided || s.docType !== "Sale") return false;
        if (activeTruck && s.delivery.truckId !== activeTruck.id) return false;
        return s.delivery.status === "To dispatch" || s.delivery.status === "Out for delivery";
      })
      .sort((a, b) => (a.delivery.routeOrder || 999) - (b.delivery.routeOrder || 999));
  }, [store.sales, activeTruck]);

  const handleSaveSignature = async (signatureDataUrl: string | null, receivedBy: string) => {
    if (!signingSale) return;
    await saveDeliveryUpdate({
      ...signingSale,
      delivery: {
        ...signingSale.delivery,
        status: "Delivered",
        deliveredDate: todayISO(),
        signatureDataUrl,
        receivedBy,
      },
      updatedAt: new Date().toISOString(),
    });
    setSigningSale(null);
    showToast(t("ent.entregadaOk"), "ok");
  };

  return (
    <div style={{ maxWidth: "760px", margin: "0 auto" }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("ent.modoChofer")}</h1>
          <p className="page-subtitle">
            {orNA(activeTruck?.name)} · {orNA(activeTruck?.driver)}
          </p>
        </div>
        <div className="btn-group">
          <select
            className="select"
            style={{ width: "auto" }}
            value={activeTruck?.id || ""}
            onChange={(e) => setSelectedTruckId(e.target.value)}
            aria-label={t("imp.camion")}
          >
            <option value="">{orNA("")}</option>
            {store.trucks.map((tr) => (
              <option key={tr.id} value={tr.id}>
                {orNA(tr.name)}
              </option>
            ))}
          </select>
          <Link href="/deliveries" className="btn">
            {t("ui.volver")}
          </Link>
        </div>
      </div>

      {departureBase && (
        <section className="card" style={{ marginBottom: "12px", borderLeft: "4px solid var(--brand)" }}>
          <strong>
            {t("bases.salidaDe")}: {orNA(departureBase.name)}
          </strong>
          <div className="text-muted" style={{ fontSize: "0.84rem" }}>
            {orNA(departureBase.address)}
          </div>
          {departureBase.notes && (
            <div className="text-muted" style={{ fontSize: "0.82rem", marginTop: "4px" }}>
              {departureBase.notes}
            </div>
          )}
          <div style={{ marginTop: "8px" }}>
            <a
              href={buildGoogleMapsUrl(departureBase)}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm"
            >
              {t("bases.abrirMapa")}
            </a>
          </div>
        </section>
      )}

      {routeStops.length === 0 ? (
        <div className="card" style={{ marginBottom: "12px" }}>
          <p className="text-muted" style={{ margin: 0 }}>{t("ent.vacio")}</p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "10px", marginBottom: "12px" }}>
          {routeStops.map((stop, idx) => {
            const customer = store.customers.find((c) => c.id === stop.customerId);
            const mapsHref = customer?.address
              ? buildGoogleMapsUrl({
                  address: customer.address,
                  city: customer.city,
                  state: customer.state,
                  zip: customer.zip,
                })
              : "";
            return (
              <article key={stop.id} className="card">
                <div style={{ display: "flex", justifyContent: "space-between", gap: "10px" }}>
                  <div>
                    <strong>
                      {idx + 1}. {orNA(customer?.name || stop.customerName)}
                    </strong>
                    <div className="text-muted" style={{ fontSize: "0.84rem" }}>
                      #{orNA(stop.ticketNumber)} · {orNA(customer?.address)}
                    </div>
                  </div>
                  <strong>{formatMoney(stop.totalCents, lang, store.config.currency)}</strong>
                </div>
                <div className="btn-group" style={{ marginTop: "10px" }}>
                  {mapsHref && (
                    <a
                      href={mapsHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-sm"
                    >
                      {t("bases.abrirMapa")}
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => setSigningSale(stop)}
                  >
                    {t("ent.marcarEntregado")}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {parkingBase && (
        <section className="card" style={{ borderLeft: "4px solid var(--info)" }}>
          <strong>
            {t("bases.estacionaEn")}: {orNA(parkingBase.name)}
          </strong>
          <div className="text-muted" style={{ fontSize: "0.84rem" }}>
            {orNA(parkingBase.address)}
          </div>
          {parkingBase.notes && (
            <div className="text-muted" style={{ fontSize: "0.82rem", marginTop: "4px" }}>
              {parkingBase.notes}
            </div>
          )}
          <div style={{ marginTop: "8px" }}>
            <a
              href={buildGoogleMapsUrl(parkingBase)}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm"
            >
              {t("bases.abrirMapa")}
            </a>
          </div>
        </section>
      )}

      <SignatureModal
        open={!!signingSale}
        initialReceiver={signingSale?.delivery.receivedBy || ""}
        onCancel={() => setSigningSale(null)}
        onSave={handleSaveSignature}
      />
    </div>
  );
}
