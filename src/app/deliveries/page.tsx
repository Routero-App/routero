"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import { SignatureModal } from "../../components/SignatureModal";
import { ReceiptPreviewModal } from "../../components/ReceiptPreviewModal";
import { buildGoogleMapsUrl } from "../../lib/bases";
import { formatDateShort, formatMoney, orNA, todayISO } from "../../lib/format";
import { buildRouteManifestLines } from "../../lib/receipt";
import type { DeliveryStatus, Sale } from "../../types/domain";

export default function DeliveriesPage() {
  const { lang, t, tv, store, saveDeliveryUpdate, showToast } = useApp();

  const [statusFilter, setStatusFilter] = useState<"active" | DeliveryStatus | "all">("active");
  const [truckFilter, setTruckFilter] = useState("");
  const [signingSale, setSigningSale] = useState<Sale | null>(null);
  const [manifestOpen, setManifestOpen] = useState(false);

  const deliverySales = useMemo(() => {
    return store.sales
      .filter((s) => {
        if (s.voided || s.docType !== "Sale") return false;
        if (truckFilter && s.delivery.truckId !== truckFilter) return false;
        if (statusFilter === "active") {
          return s.delivery.status === "To dispatch" || s.delivery.status === "Out for delivery";
        }
        if (statusFilter !== "all") return s.delivery.status === statusFilter;
        return true;
      })
      .sort(
        (a, b) =>
          (a.delivery.routeOrder || 999) - (b.delivery.routeOrder || 999) ||
          a.date.localeCompare(b.date)
      );
  }, [store.sales, truckFilter, statusFilter]);

  const selectedTruck = useMemo(
    () => store.trucks.find((tr) => tr.id === truckFilter) || null,
    [store.trucks, truckFilter]
  );

  const handleAssignTruck = async (sale: Sale, nextTruckId: string) => {
    const truck = store.trucks.find((tr) => tr.id === nextTruckId) || null;
    await saveDeliveryUpdate({
      ...sale,
      delivery: {
        ...sale.delivery,
        truckId: truck?.id || "",
        driverName: truck?.driver || "",
      },
      updatedAt: new Date().toISOString(),
    });
    showToast(t("ent.actualizada"), "ok");
  };

  const handleStatusChange = async (sale: Sale, nextStatus: DeliveryStatus) => {
    if (nextStatus === "Delivered") {
      setSigningSale(sale);
      return;
    }
    await saveDeliveryUpdate({
      ...sale,
      delivery: {
        ...sale.delivery,
        status: nextStatus,
      },
      updatedAt: new Date().toISOString(),
    });
    showToast(t("ent.actualizada"), "ok");
  };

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

  const manifestLines = buildRouteManifestLines(
    selectedTruck,
    deliverySales,
    store.config,
    lang
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("nav.entregas")}</h1>
          <p className="page-subtitle">{deliverySales.length} {t("ui.registros")}</p>
        </div>
        <div className="btn-group">
          <button type="button" className="btn" onClick={() => setManifestOpen(true)}>
            {t("imp.ruta")}
          </button>
          <Link href="/deliveries/driver" className="btn btn-primary">
            {t("ent.modoChofer")}
          </Link>
        </div>
      </div>

      <SupabaseNoticeBanner />

      <div className="card" style={{ marginBottom: "14px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
          <select
            className="select"
            style={{ width: "auto" }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            aria-label={t("vta.estado")}
          >
            <option value="active">{t("ent.activas")}</option>
            <option value="all">{t("ui.todas")}</option>
            <option value="To dispatch">{tv("Por despachar")}</option>
            <option value="Out for delivery">{tv("En camino")}</option>
            <option value="Delivered">{tv("Entregado")}</option>
            <option value="Cancelled">{tv("Cancelado")}</option>
            <option value="Returned">{tv("Devuelto")}</option>
          </select>

          <select
            className="select"
            style={{ width: "auto" }}
            value={truckFilter}
            onChange={(e) => setTruckFilter(e.target.value)}
            aria-label={t("imp.camion")}
          >
            <option value="">{t("ui.todos")}</option>
            {store.trucks.map((tr) => (
              <option key={tr.id} value={tr.id}>
                {orNA(tr.name)} ({orNA(tr.driver)})
              </option>
            ))}
          </select>
        </div>
      </div>

      {deliverySales.length === 0 ? (
        <div className="card">
          <p className="text-muted" style={{ margin: 0 }}>{t("ent.vacio")}</p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "10px" }}>
          {deliverySales.map((sale) => {
            const customer = store.customers.find((c) => c.id === sale.customerId);
            const mapsHref = customer?.address
              ? buildGoogleMapsUrl({
                  address: customer.address,
                  city: customer.city,
                  state: customer.state,
                  zip: customer.zip,
                })
              : "";
            return (
              <article key={sale.id} className="card">
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "10px" }}>
                  <div>
                    <Link href={`/sales/${sale.id}`}>
                      <strong>#{orNA(sale.ticketNumber)}</strong>
                    </Link>{" "}
                    · <strong>{orNA(customer?.name || sale.customerName)}</strong>
                    <div className="text-muted" style={{ fontSize: "0.82rem" }}>
                      {orNA(customer?.address)} · {formatDateShort(sale.delivery.scheduledDate, lang)}
                    </div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                    <strong>{formatMoney(sale.totalCents, lang, store.config.currency)}</strong>
                    <select
                      className="select"
                      style={{ width: "auto", minHeight: "34px" }}
                      value={sale.delivery.truckId}
                      onChange={(e) => handleAssignTruck(sale, e.target.value)}
                      aria-label={t("imp.camion")}
                    >
                      <option value="">— {t("imp.camion")} —</option>
                      {store.trucks.map((tr) => (
                        <option key={tr.id} value={tr.id}>
                          {orNA(tr.name)}
                        </option>
                      ))}
                    </select>
                    <select
                      className="select"
                      style={{ width: "auto", minHeight: "34px" }}
                      value={sale.delivery.status}
                      onChange={(e) =>
                        handleStatusChange(sale, e.target.value as DeliveryStatus)
                      }
                      aria-label={t("vta.estado")}
                    >
                      <option value="To dispatch">To dispatch</option>
                      <option value="Out for delivery">Out for delivery</option>
                      <option value="Delivered">Delivered</option>
                      <option value="Cancelled">Cancelled</option>
                      <option value="Returned">Returned</option>
                    </select>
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
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <SignatureModal
        open={!!signingSale}
        initialReceiver={signingSale?.delivery.receivedBy || ""}
        onCancel={() => setSigningSale(null)}
        onSave={handleSaveSignature}
      />

      <ReceiptPreviewModal
        open={manifestOpen}
        title={t("imp.ruta")}
        lines={manifestLines}
        onClose={() => setManifestOpen(false)}
      />
    </div>
  );
}
