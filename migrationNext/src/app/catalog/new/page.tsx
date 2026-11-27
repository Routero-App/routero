"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApp } from "../../../context/AppProvider";
import { parseCents, parseStrictInt } from "../../../lib/format";
import type { Product } from "../../../types/domain";

export default function NewProductPage() {
  const router = useRouter();
  const { t, store, saveProduct, showToast } = useApp();

  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  const [taxable, setTaxable] = useState(true);
  const [notes, setNotes] = useState("");

  const [presentation, setPresentation] = useState("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [unitsPerCase, setUnitsPerCase] = useState("1");
  const [p1, setP1] = useState("0.00");
  const [p2, setP2] = useState("");
  const [p3, setP3] = useState("");
  const [p4, setP4] = useState("");
  const [cost, setCost] = useState("0.00");
  const [stockCases, setStockCases] = useState("0");
  const [minStockCases, setMinStockCases] = useState("0");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const p1Cents = Math.max(0, parseCents(p1));
    const now = new Date().toISOString();
    const product: Product = {
      id: `prod_${Date.now().toString(36)}`,
      name: name.trim(),
      category: category.trim(),
      brand: brand.trim(),
      taxable,
      notes: notes.trim(),
      active: true,
      customValues: {},
      variants: [
        {
          id: `var_${Date.now().toString(36)}`,
          sku: sku.trim(),
          barcode: barcode.trim(),
          presentation: presentation.trim() || "Standard",
          unitsPerCase: Math.max(1, parseStrictInt(unitsPerCase, 1)),
          pricesCents: {
            P1: p1Cents,
            P2: p2 ? Math.max(0, parseCents(p2)) : p1Cents,
            P3: p3 ? Math.max(0, parseCents(p3)) : p1Cents,
            P4: p4 ? Math.max(0, parseCents(p4)) : p1Cents,
          },
          costCents: Math.max(0, parseCents(cost)),
          stockCases: Math.max(0, parseStrictInt(stockCases, 0)),
          minStockCases: Math.max(0, parseStrictInt(minStockCases, 0)),
          photoUrl: null,
          active: true,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    await saveProduct(product);
    showToast(t("cat.guardado"), "ok");
    router.push(`/catalog/${product.id}`);
  };

  return (
    <div style={{ maxWidth: "740px", margin: "0 auto" }}>
      <div className="page-header">
        <h1 className="page-title">{t("cat.nuevo")}</h1>
        <Link href="/catalog" className="btn">
          {t("ui.volver")}
        </Link>
      </div>

      <form className="card" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="p-name">{t("cat.producto")} *</label>
          <input id="p-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          <div className="field">
            <label htmlFor="p-cat">{t("cat.categoria")}</label>
            <input id="p-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="p-brand">{t("cat.marca")}</label>
            <input id="p-brand" className="input" value={brand} onChange={(e) => setBrand(e.target.value)} />
          </div>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "14px" }}>
          <input type="checkbox" checked={taxable} onChange={(e) => setTaxable(e.target.checked)} />
          <span>{t("cat.gravable")}</span>
        </label>

        <h2 className="card-title">{t("cat.varianteInicial")}</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
          <div className="field">
            <label htmlFor="v-pres">{t("cat.presentacion")}</label>
            <input id="v-pres" className="input" value={presentation} onChange={(e) => setPresentation(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="v-sku">SKU</label>
            <input id="v-sku" className="input" value={sku} onChange={(e) => setSku(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="v-upc">{t("cat.unidades")}</label>
            <input id="v-upc" type="number" min={1} className="input" value={unitsPerCase} onChange={(e) => setUnitsPerCase(e.target.value)} />
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: "10px" }}>
          <div className="field">
            <label htmlFor="v-p1">P1</label>
            <input id="v-p1" className="input" value={p1} onChange={(e) => setP1(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="v-p2">P2</label>
            <input id="v-p2" className="input" value={p2} onChange={(e) => setP2(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="v-p3">P3</label>
            <input id="v-p3" className="input" value={p3} onChange={(e) => setP3(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="v-p4">P4</label>
            <input id="v-p4" className="input" value={p4} onChange={(e) => setP4(e.target.value)} />
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: "10px" }}>
          <div className="field">
            <label htmlFor="v-cost">{t("cat.costo")}</label>
            <input id="v-cost" className="input" value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="v-stock">{t("cat.stock")}</label>
            <input id="v-stock" type="number" min={0} className="input" value={stockCases} onChange={(e) => setStockCases(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="v-min">{t("cat.minimo")}</label>
            <input id="v-min" type="number" min={0} className="input" value={minStockCases} onChange={(e) => setMinStockCases(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="v-bar">{t("cat.barras")}</label>
            <input id="v-bar" className="input" value={barcode} onChange={(e) => setBarcode(e.target.value)} />
          </div>
        </div>

        <div className="field">
          <label htmlFor="p-notes">{t("imp.notas")}</label>
          <textarea id="p-notes" className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <button type="submit" className="btn btn-primary">
          {t("ui.guardar")} ({store.config.currency})
        </button>
      </form>
    </div>
  );
}
