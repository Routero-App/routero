"use client";

import React, { useMemo, useState } from "react";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import { getStockStatus } from "../../lib/calculations";
import { formatDateTime, matchesSearchQuery, orNA, parseStrictInt } from "../../lib/format";
import type { InventoryMovement, InventoryMovementType } from "../../types/domain";

export default function InventoryPage() {
  const { lang, t, session, store, recordInventoryMovement, showToast } = useApp();

  const [search, setSearch] = useState("");
  const [stockFilter, setStockFilter] = useState<"all" | "low" | "out">("all");
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [movementType, setMovementType] = useState<InventoryMovementType>("entry");
  const [casesDeltaInput, setCasesDeltaInput] = useState("1");
  const [reason, setReason] = useState("");

  const allVariants = useMemo(
    () =>
      store.products.flatMap((p) =>
        p.variants.map((v) => ({ product: p, variant: v }))
      ),
    [store.products]
  );

  const filtered = useMemo(() => {
    return allVariants.filter(({ product, variant }) => {
      const status = getStockStatus(variant);
      if (stockFilter === "low" && status !== "low" && status !== "out") return false;
      if (stockFilter === "out" && status !== "out") return false;
      const hay = `${product.name} ${variant.presentation} ${variant.sku}`;
      return matchesSearchQuery(hay, search);
    });
  }, [allVariants, stockFilter, search]);

  const handleRegisterMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    const match = allVariants.find((item) => item.variant.id === selectedVariantId);
    if (!match) return;
    const rawQty = parseStrictInt(casesDeltaInput, 0);
    if (rawQty === 0) return;

    const delta =
      movementType === "entry" || movementType === "return"
        ? Math.abs(rawQty)
        : rawQty;
    const previousCases = match.variant.stockCases;
    const resultingCases = Math.max(0, previousCases + delta);

    const movement: InventoryMovement = {
      id: `mov_${Date.now().toString(36)}`,
      date: new Date().toISOString(),
      productId: match.product.id,
      variantId: match.variant.id,
      productName: match.product.name,
      presentation: match.variant.presentation,
      type: movementType,
      deltaCases: delta,
      previousCases,
      resultingCases,
      reason: reason.trim(),
      userId: session?.userId || "",
      userName: session?.displayName || session?.email || "",
      referenceId: "",
    };

    await recordInventoryMovement(movement);
    setCasesDeltaInput("1");
    setReason("");
    showToast(t("inv.registrado"), "ok");
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("nav.inventario")}</h1>
          <p className="page-subtitle">{filtered.length} {t("cat.variantes")}</p>
        </div>
      </div>

      <SupabaseNoticeBanner />

      <section className="card" style={{ marginBottom: "16px" }}>
        <h2 className="card-title">{t("inv.movimiento")}</h2>
        <form
          onSubmit={handleRegisterMovement}
          style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end" }}
        >
          <div className="field" style={{ flex: "2 1 220px", marginBottom: 0 }}>
            <label htmlFor="inv-var">{t("cat.producto")}</label>
            <select
              id="inv-var"
              className="select"
              value={selectedVariantId}
              onChange={(e) => setSelectedVariantId(e.target.value)}
              required
            >
              <option value="">— {t("cat.producto")} —</option>
              {allVariants.map(({ product, variant }) => (
                <option key={variant.id} value={variant.id}>
                  {orNA(product.name)} · {orNA(variant.presentation)} ({variant.stockCases})
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ width: "140px", marginBottom: 0 }}>
            <label htmlFor="inv-type">{t("vta.tipo")}</label>
            <select
              id="inv-type"
              className="select"
              value={movementType}
              onChange={(e) => setMovementType(e.target.value as InventoryMovementType)}
            >
              <option value="entry">{t("inv.entrada")}</option>
              <option value="adjustment">{t("inv.ajuste")}</option>
              <option value="return">{t("inv.devolucion")}</option>
            </select>
          </div>
          <div className="field" style={{ width: "100px", marginBottom: 0 }}>
            <label htmlFor="inv-qty">{t("pos.cajas")}</label>
            <input
              id="inv-qty"
              type="number"
              className="input"
              value={casesDeltaInput}
              onChange={(e) => setCasesDeltaInput(e.target.value)}
              required
            />
          </div>
          <div className="field" style={{ flex: "1 1 180px", marginBottom: 0 }}>
            <label htmlFor="inv-reason">{t("inv.motivo")}</label>
            <input
              id="inv-reason"
              className="input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-primary">
            {t("ui.guardar")}
          </button>
        </form>
      </section>

      <div className="card" style={{ marginBottom: "14px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
          <input
            type="search"
            className="input"
            style={{ flex: "1 1 220px" }}
            placeholder={t("cat.buscar")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t("cat.buscar")}
          />
          <select
            className="select"
            style={{ width: "auto" }}
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value as typeof stockFilter)}
            aria-label={t("cat.stock")}
          >
            <option value="all">{t("ui.todos")}</option>
            <option value="low">{t("ini.stockBajo")}</option>
            <option value="out">{t("inv.agotado")}</option>
          </select>
        </div>
      </div>

      <div className="table-wrap" style={{ marginBottom: "16px" }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>{t("cat.producto")}</th>
              <th>{t("cat.presentacion")}</th>
              <th>SKU</th>
              <th>{t("cat.stock")}</th>
              <th>{t("cat.minimo")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-muted" style={{ textAlign: "center", padding: "24px" }}>
                  {t("cat.vacio")}
                </td>
              </tr>
            ) : (
              filtered.map(({ product, variant }) => {
                const status = getStockStatus(variant);
                return (
                  <tr key={variant.id}>
                    <td><strong>{orNA(product.name)}</strong></td>
                    <td>{orNA(variant.presentation)}</td>
                    <td>{orNA(variant.sku)}</td>
                    <td>
                      <span
                        className={`badge ${
                          status === "ok"
                            ? "badge-ok"
                            : status === "low"
                            ? "badge-warn"
                            : "badge-danger"
                        }`}
                      >
                        {variant.stockCases}
                      </span>
                    </td>
                    <td>{variant.minStockCases}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <section className="card">
        <h2 className="card-title">{t("inv.historial")}</h2>
        {store.movements.length === 0 ? (
          <p className="text-muted" style={{ margin: 0 }}>{orNA("")}</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t("imp.fecha")}</th>
                  <th>{t("cat.producto")}</th>
                  <th>{t("vta.tipo")}</th>
                  <th>Delta</th>
                  <th>{t("inv.motivo")}</th>
                </tr>
              </thead>
              <tbody>
                {store.movements.slice(0, 25).map((m) => (
                  <tr key={m.id}>
                    <td>{formatDateTime(m.date, lang)}</td>
                    <td>
                      {orNA(m.productName)} ({orNA(m.presentation)})
                    </td>
                    <td>{m.type}</td>
                    <td>{m.deltaCases > 0 ? `+${m.deltaCases}` : m.deltaCases}</td>
                    <td>{orNA(m.reason)}</td>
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
