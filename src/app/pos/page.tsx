"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import {
  calculateSaleTotals,
  getStockStatus,
  getVariantPriceForCustomer,
} from "../../lib/calculations";
import {
  addDaysISO,
  formatMoney,
  matchesSearchQuery,
  nextBusinessDayISO,
  orNA,
  parseCents,
  todayISO,
} from "../../lib/format";
import { hasPermission } from "../../lib/permissions";
import type {
  Product,
  ProductVariant,
  Sale,
  SaleDocType,
  SaleLine,
  SalePaymentMethod,
} from "../../types/domain";

export default function PosPage() {
  const router = useRouter();
  const { lang, t, session, store, confirmSale, showToast } = useApp();

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [docType, setDocType] = useState<SaleDocType>("Sale");
  const [paymentMethod, setPaymentMethod] = useState<SalePaymentMethod>("Cash");
  const [discountInput, setDiscountInput] = useState("0");
  const [truckId, setTruckId] = useState("");
  const [scheduledDate, setScheduledDate] = useState(() =>
    nextBusinessDayISO(todayISO(), store.config.deliveryDays)
  );
  const [notes, setNotes] = useState("");
  const [cartLines, setCartLines] = useState<SaleLine[]>([]);

  const canChangePrice = !session || hasPermission(session, "venta:cambiar_precio");

  const productById = useMemo(
    () => new Map(store.products.map((p) => [p.id, p])),
    [store.products]
  );

  const selectedCustomer = useMemo(
    () => store.customers.find((c) => c.id === customerId) || null,
    [store.customers, customerId]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of store.products) {
      if (p.active && p.category) set.add(p.category);
    }
    return Array.from(set).sort();
  }, [store.products]);

  const variantItems = useMemo(() => {
    const list: { product: Product; variant: ProductVariant }[] = [];
    for (const prod of store.products) {
      if (!prod.active) continue;
      if (selectedCategory && prod.category !== selectedCategory) continue;
      for (const v of prod.variants) {
        if (!v.active) continue;
        const hay = `${prod.name} ${prod.brand} ${prod.category} ${v.presentation} ${v.sku} ${v.barcode}`;
        if (!matchesSearchQuery(hay, search)) continue;
        list.push({ product: prod, variant: v });
      }
    }
    return list;
  }, [store.products, selectedCategory, search]);

  const orderDiscountCents = Math.max(0, parseCents(discountInput));
  const totals = useMemo(
    () =>
      calculateSaleTotals(
        cartLines,
        orderDiscountCents,
        store.config.taxRateBps,
        productById
      ),
    [cartLines, orderDiscountCents, store.config.taxRateBps, productById]
  );

  const handleAddVariant = (product: Product, variant: ProductVariant) => {
    const resolved = getVariantPriceForCustomer(variant, selectedCustomer);
    const priceAlert = resolved.missingListPrice && !canChangePrice;

    setCartLines((prev) => {
      const existing = prev.find((l) => l.variantId === variant.id);
      if (existing) {
        return prev.map((l) =>
          l.variantId === variant.id
            ? { ...l, cases: l.cases + 1 }
            : l
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          variantId: variant.id,
          productName: product.name,
          presentation: variant.presentation,
          sku: variant.sku,
          cases: 1,
          unitPriceCents: resolved.unitPriceCents,
          listPriceCents: resolved.listPriceCents,
          discountCents: 0,
          lineTotalCents: resolved.unitPriceCents,
          costCents: variant.costCents,
          customPrice: resolved.isSpecialPrice,
          priceAlert,
        },
      ];
    });
  };

  const updateLineCases = (variantId: string, nextCases: number) => {
    if (nextCases <= 0) {
      setCartLines((prev) => prev.filter((l) => l.variantId !== variantId));
      return;
    }
    setCartLines((prev) =>
      prev.map((l) => (l.variantId === variantId ? { ...l, cases: Math.round(nextCases) } : l))
    );
  };

  const updateLinePrice = (variantId: string, rawInput: string) => {
    const cents = Math.max(0, parseCents(rawInput));
    setCartLines((prev) =>
      prev.map((l) =>
        l.variantId === variantId
          ? {
              ...l,
              unitPriceCents: cents,
              customPrice: cents !== l.listPriceCents,
              priceAlert: l.listPriceCents <= 0 && !canChangePrice,
            }
          : l
      )
    );
  };

  const handleConfirm = async () => {
    if (!selectedCustomer) {
      showToast(t("pos.eligeCliente"), "warn");
      return;
    }
    if (!cartLines.length) {
      showToast(t("pos.carritoVacio"), "warn");
      return;
    }
    const today = todayISO();
    const ticketNumber = `${store.config.invoicePrefix}${store.config.nextTicketNumber}`;
    const truck = store.trucks.find((tr) => tr.id === truckId) || null;
    const paidCents =
      docType === "Sale" && paymentMethod !== "Credit" ? totals.totalCents : 0;

    const newSale: Sale = {
      id: `sale_${Date.now().toString(36)}`,
      ticketNumber,
      docType,
      date: today,
      customerId: selectedCustomer.id,
      customerName: selectedCustomer.name,
      sellerId: session?.userId || "",
      sellerName: session?.displayName || session?.email || "",
      paymentMethod,
      paymentStatus:
        docType === "Quote"
          ? "Pending"
          : paidCents >= totals.totalCents
          ? "Paid"
          : paidCents > 0
          ? "Partial"
          : "Pending",
      dueDate: addDaysISO(today, selectedCustomer.creditDays || 0),
      subtotalCents: totals.subtotalCents,
      discountCents: totals.discountCents,
      taxCents: totals.taxCents,
      totalCents: totals.totalCents,
      paidCents,
      notes: notes.trim(),
      lines: totals.lines,
      delivery: {
        status: "To dispatch",
        truckId: truck?.id || "",
        driverName: truck?.driver || "",
        scheduledDate,
        deliveredDate: "",
        routeOrder: 0,
        signatureDataUrl: null,
        receivedBy: "",
        notes: "",
      },
      voided: false,
      voidReason: "",
      voidedAt: "",
      hasPriceAlert: totals.hasPriceAlert,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const stockDeltas =
      docType === "Sale"
        ? totals.lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            deltaCases: -l.cases,
          }))
        : [];

    await confirmSale(newSale, stockDeltas);
    showToast(`${t("pos.confirmada")} #${ticketNumber}`, "ok");
    setCartLines([]);
    setNotes("");
    setDiscountInput("0");
    router.push(`/sales/${newSale.id}`);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("nav.pos")}</h1>
          <p className="page-subtitle">{t("pos.sub")}</p>
        </div>
        <div className="btn-group">
          <button
            type="button"
            className={`btn btn-sm ${docType === "Sale" ? "btn-primary" : ""}`}
            onClick={() => setDocType("Sale")}
          >
            {t("pos.venta")}
          </button>
          <button
            type="button"
            className={`btn btn-sm ${docType === "Quote" ? "btn-primary" : ""}`}
            onClick={() => setDocType("Quote")}
          >
            {t("pos.cotizacion")}
          </button>
        </div>
      </div>

      <SupabaseNoticeBanner />

      <div className="pos-layout">
        {/* Left Catalog Panel */}
        <section className="card">
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
            <input
              type="search"
              className="input"
              style={{ flex: "1 1 220px" }}
              placeholder={t("pos.buscarProd")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t("pos.buscarProd")}
            />
            <select
              className="select"
              style={{ width: "auto", minWidth: "160px" }}
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              aria-label={t("cat.categoria")}
            >
              <option value="">{t("ui.todas")}</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {variantItems.length === 0 ? (
            <p className="text-muted" style={{ margin: "12px 0" }}>
              {t("cat.vacio")}
            </p>
          ) : (
            <div className="pos-catalog-grid">
              {variantItems.map(({ product, variant }) => {
                const resolved = getVariantPriceForCustomer(variant, selectedCustomer);
                const stockState = getStockStatus(variant);
                return (
                  <button
                    key={variant.id}
                    type="button"
                    className="pos-product-card"
                    onClick={() => handleAddVariant(product, variant)}
                  >
                    <div>
                      <strong style={{ display: "block", fontSize: "0.9rem" }}>
                        {orNA(product.name)}
                      </strong>
                      <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                        {orNA(variant.presentation)} · {orNA(variant.sku)}
                      </div>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
                      <strong>
                        {formatMoney(resolved.unitPriceCents, lang, store.config.currency)}
                      </strong>
                      <span
                        className={`badge ${
                          stockState === "ok"
                            ? "badge-ok"
                            : stockState === "low"
                            ? "badge-warn"
                            : "badge-danger"
                        }`}
                      >
                        {variant.stockCases}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Order / Cart Panel */}
        <section className="card">
          <h2 className="card-title">{t("pos.pedido")}</h2>

          <div className="field">
            <label htmlFor="pos-customer">{t("imp.cliente")}</label>
            <select
              id="pos-customer"
              className="select"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
            >
              <option value="">— {t("pos.eligeCliente")} —</option>
              {store.customers
                .filter((c) => c.active)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {orNA(c.name)} ({c.priceTier})
                  </option>
                ))}
            </select>
          </div>

          {cartLines.length === 0 ? (
            <p className="text-muted" style={{ fontSize: "0.86rem" }}>
              {t("pos.carritoVacio")}
            </p>
          ) : (
            <div style={{ display: "grid", gap: "8px", marginBottom: "12px" }}>
              {totals.lines.map((line) => (
                <div
                  key={line.variantId}
                  style={{
                    padding: "10px",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                    display: "grid",
                    gap: "6px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                    <div>
                      <strong>{orNA(line.productName)}</strong>
                      <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                        {orNA(line.presentation)}
                      </div>
                    </div>
                    <strong>
                      {formatMoney(line.lineTotalCents, lang, store.config.currency)}
                    </strong>
                  </div>

                  <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => updateLineCases(line.variantId, line.cases - 1)}
                      aria-label="Decrease quantity"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={1}
                      className="input"
                      style={{ width: "70px", minHeight: "32px", textAlign: "center" }}
                      value={line.cases}
                      onChange={(e) => updateLineCases(line.variantId, Number(e.target.value))}
                      aria-label={t("pos.cajas")}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => updateLineCases(line.variantId, line.cases + 1)}
                      aria-label="Increase quantity"
                    >
                      +
                    </button>

                    <input
                      type="text"
                      className="input"
                      style={{ width: "92px", minHeight: "32px", marginLeft: "auto" }}
                      defaultValue={(line.unitPriceCents / 100).toFixed(2)}
                      disabled={!canChangePrice && line.listPriceCents > 0}
                      onBlur={(e) => updateLinePrice(line.variantId, e.target.value)}
                      aria-label={t("pos.precio")}
                    />
                  </div>
                  {line.priceAlert && (
                    <div className="badge badge-warn">{t("psl.insignia")}</div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            <div className="field">
              <label htmlFor="pos-method">{t("imp.metodo")}</label>
              <select
                id="pos-method"
                className="select"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as SalePaymentMethod)}
              >
                <option value="Cash">Cash</option>
                <option value="Credit">Credit</option>
                <option value="Transfer">Transfer</option>
                <option value="Zelle">Zelle</option>
                <option value="Check">Check</option>
                <option value="Card">Card</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="pos-discount">{t("imp.desc")}</label>
              <input
                id="pos-discount"
                className="input"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            <div className="field">
              <label htmlFor="pos-truck">{t("imp.camion")}</label>
              <select
                id="pos-truck"
                className="select"
                value={truckId}
                onChange={(e) => setTruckId(e.target.value)}
              >
                <option value="">{orNA("")}</option>
                {store.trucks
                  .filter((tr) => tr.active)
                  .map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {orNA(tr.name)}
                    </option>
                  ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pos-date">{t("ent.fechaProg")}</label>
              <input
                id="pos-date"
                type="date"
                className="input"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="pos-notes">{t("imp.notas")}</label>
            <textarea
              id="pos-notes"
              className="textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "6px 12px", margin: "12px 0" }}>
            <dt className="text-muted">{t("imp.sub")}</dt>
            <dd style={{ margin: 0 }}>{formatMoney(totals.subtotalCents, lang, store.config.currency)}</dd>
            <dt className="text-muted">{t("imp.desc")}</dt>
            <dd style={{ margin: 0 }}>-{formatMoney(totals.discountCents, lang, store.config.currency)}</dd>
            <dt className="text-muted">{t("imp.imp")}</dt>
            <dd style={{ margin: 0 }}>{formatMoney(totals.taxCents, lang, store.config.currency)}</dd>
            <dt><strong>{t("imp.tot")}</strong></dt>
            <dd style={{ margin: 0 }}>
              <strong style={{ fontSize: "1.1rem" }}>
                {formatMoney(totals.totalCents, lang, store.config.currency)}
              </strong>
            </dd>
          </dl>

          <button
            type="button"
            className="btn btn-primary"
            style={{ width: "100%" }}
            onClick={handleConfirm}
          >
            {t("pos.confirmar")}
          </button>
        </section>
      </div>
    </div>
  );
}
