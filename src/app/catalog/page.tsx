"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import { getProductTotalStockCases, getStockStatus } from "../../lib/calculations";
import { getSearchableCustomText } from "../../lib/customFields";
import { csvStringify, formatMoney, matchesSearchQuery, orNA } from "../../lib/format";
import { hasPermission } from "../../lib/permissions";

export default function CatalogPage() {
  const { lang, t, session, store } = useApp();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [groupByProduct, setGroupByProduct] = useState(
    store.config.customization.catalogGroupDefault
  );

  const canEditCatalog = !session || hasPermission(session, "catalogo:editar");
  const canViewCost = !session || hasPermission(session, "catalogo:ver_costo");

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of store.products) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set).sort();
  }, [store.products]);

  const filteredProducts = useMemo(() => {
    return store.products.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      const customSearch = getSearchableCustomText(
        store.config.customFields.products,
        p.customValues
      );
      const variantSearch = p.variants
        .map((v) => `${v.sku} ${v.barcode} ${v.presentation}`)
        .join(" ");
      const hay = `${p.name} ${p.brand} ${p.category} ${variantSearch} ${customSearch}`;
      return matchesSearchQuery(hay, search);
    });
  }, [store.products, store.config.customFields.products, categoryFilter, search]);

  const handleExportCsv = () => {
    const headers = ["Product", "Category", "Brand", "Presentation", "SKU", "P1", "P2", "Stock"];
    const rows = filteredProducts.flatMap((p) =>
      p.variants.map((v) => [
        orNA(p.name),
        orNA(p.category),
        orNA(p.brand),
        orNA(v.presentation),
        orNA(v.sku),
        (v.pricesCents.P1 / 100).toFixed(2),
        (v.pricesCents.P2 / 100).toFixed(2),
        v.stockCases,
      ])
    );
    const csv = csvStringify(headers, rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "routero-catalog.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("nav.catalogo")}</h1>
          <p className="page-subtitle">{filteredProducts.length} {t("ui.registros")}</p>
        </div>
        <div className="btn-group">
          {(!session || hasPermission(session, "empresa:exportar")) && (
            <button type="button" className="btn" onClick={handleExportCsv}>
              {t("ui.exportarCsv")}
            </button>
          )}
          {canEditCatalog && (
            <Link href="/catalog/new" className="btn btn-primary">
              + {t("cat.nuevo")}
            </Link>
          )}
        </div>
      </div>

      <SupabaseNoticeBanner />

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
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label={t("cat.categoria")}
          >
            <option value="">{t("ui.todas")}</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.85rem" }}>
            <input
              type="checkbox"
              checked={groupByProduct}
              onChange={(e) => setGroupByProduct(e.target.checked)}
            />
            <span>{t("cat.agrupar")}</span>
          </label>
        </div>
      </div>

      {filteredProducts.length === 0 ? (
        <div className="card">
          <p className="text-muted" style={{ margin: 0 }}>{t("cat.vacio")}</p>
        </div>
      ) : groupByProduct ? (
        <div style={{ display: "grid", gap: "12px" }}>
          {filteredProducts.map((product) => (
            <article key={product.id} className="card">
              <div className="page-header" style={{ marginBottom: "10px" }}>
                <div>
                  <h2 className="card-title" style={{ margin: 0 }}>{orNA(product.name)}</h2>
                  <div className="text-muted" style={{ fontSize: "0.82rem" }}>
                    {orNA(product.category)} · {orNA(product.brand)} ·{" "}
                    {getProductTotalStockCases(product)} {store.config.customization.vocabulary.casePlural}
                  </div>
                </div>
                <Link href={`/catalog/${product.id}`} className="btn btn-sm">
                  {t("ui.ver")}
                </Link>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("cat.presentacion")}</th>
                      <th>SKU</th>
                      <th>P1</th>
                      {canViewCost && <th>{t("cat.costo")}</th>}
                      <th>{t("cat.stock")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {product.variants.map((v) => {
                      const status = getStockStatus(v);
                      return (
                        <tr key={v.id}>
                          <td>{orNA(v.presentation)}</td>
                          <td>{orNA(v.sku)}</td>
                          <td>{formatMoney(v.pricesCents.P1, lang, store.config.currency)}</td>
                          {canViewCost && (
                            <td>{formatMoney(v.costCents, lang, store.config.currency)}</td>
                          )}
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
                              {v.stockCases}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t("cat.producto")}</th>
                <th>{t("cat.presentacion")}</th>
                <th>SKU</th>
                <th>P1</th>
                <th>{t("cat.stock")}</th>
                <th>{t("ui.acciones")}</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.flatMap((product) =>
                product.variants.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <strong>{orNA(product.name)}</strong>
                    </td>
                    <td>{orNA(v.presentation)}</td>
                    <td>{orNA(v.sku)}</td>
                    <td>{formatMoney(v.pricesCents.P1, lang, store.config.currency)}</td>
                    <td>{v.stockCases}</td>
                    <td>
                      <Link href={`/catalog/${product.id}`} className="btn btn-sm">
                        {t("ui.ver")}
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
