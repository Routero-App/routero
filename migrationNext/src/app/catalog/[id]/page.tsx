"use client";

import React, { use, useMemo, useState } from "react";
import Link from "next/link";
import { useApp } from "../../../context/AppProvider";
import { getStockStatus } from "../../../lib/calculations";
import { formatMoney, orNA, parseCents, parseStrictInt } from "../../../lib/format";
import { uploadProductPhoto } from "../../../services/supabase/storageService";

export default function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { lang, t, session, store, saveProduct, showToast } = useApp();

  const product = useMemo(
    () => store.products.find((p) => p.id === id) || null,
    [store.products, id]
  );

  const [newPres, setNewPres] = useState("");
  const [newSku, setNewSku] = useState("");
  const [newPrice, setNewPrice] = useState("0.00");
  const [newStock, setNewStock] = useState("0");

  if (!product) {
    return (
      <div className="card">
        <h1 className="page-title">{t("cat.noEncontrado")}</h1>
        <p className="text-muted">{orNA("")}</p>
        <Link href="/catalog" className="btn">
          {t("nav.catalogo")}
        </Link>
      </div>
    );
  }

  const handleAddVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPres.trim()) return;
    const p1 = Math.max(0, parseCents(newPrice));
    const next = {
      ...product,
      variants: [
        ...product.variants,
        {
          id: `var_${Date.now().toString(36)}`,
          sku: newSku.trim(),
          barcode: "",
          presentation: newPres.trim(),
          unitsPerCase: 1,
          pricesCents: { P1: p1, P2: p1, P3: p1, P4: p1 },
          costCents: 0,
          stockCases: Math.max(0, parseStrictInt(newStock, 0)),
          minStockCases: 0,
          photoUrl: null,
          active: true,
        },
      ],
      updatedAt: new Date().toISOString(),
    };
    await saveProduct(next);
    setNewPres("");
    setNewSku("");
    setNewPrice("0.00");
    setNewStock("0");
    showToast(t("cat.guardado"), "ok");
  };

  const handlePhotoUpload = async (variantId: string, file: File | undefined) => {
    if (!file || !session?.companyId) {
      showToast(t("login.entrar"), "warn");
      return;
    }
    try {
      const path = await uploadProductPhoto(session.companyId, variantId, file);
      await saveProduct({
        ...product,
        variants: product.variants.map((v) =>
          v.id === variantId ? { ...v, photoUrl: path } : v
        ),
      });
      showToast(t("cat.fotoOk"), "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Upload error", "danger");
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{orNA(product.name)}</h1>
          <p className="page-subtitle">
            {orNA(product.category)} · {orNA(product.brand)}
          </p>
        </div>
        <Link href="/catalog" className="btn">
          {t("ui.volver")}
        </Link>
      </div>

      <section className="card" style={{ marginBottom: "16px" }}>
        <h2 className="card-title">{t("cat.variantes")}</h2>
        <div className="table-wrap" style={{ marginBottom: "14px" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>{t("cat.presentacion")}</th>
                <th>SKU</th>
                <th>P1</th>
                <th>P2</th>
                <th>{t("cat.stock")}</th>
                <th>{t("cat.foto")}</th>
              </tr>
            </thead>
            <tbody>
              {product.variants.map((v) => {
                const status = getStockStatus(v);
                return (
                  <tr key={v.id}>
                    <td><strong>{orNA(v.presentation)}</strong></td>
                    <td>{orNA(v.sku)}</td>
                    <td>{formatMoney(v.pricesCents.P1, lang, store.config.currency)}</td>
                    <td>{formatMoney(v.pricesCents.P2, lang, store.config.currency)}</td>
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
                    <td>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handlePhotoUpload(v.id, e.target.files?.[0])}
                        aria-label={`Photo for ${v.presentation}`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAddVariant} style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "flex-end" }}>
          <div className="field" style={{ flex: "1 1 160px", marginBottom: 0 }}>
            <label htmlFor="nv-pres">{t("cat.presentacion")}</label>
            <input id="nv-pres" className="input" value={newPres} onChange={(e) => setNewPres(e.target.value)} required />
          </div>
          <div className="field" style={{ flex: "1 1 120px", marginBottom: 0 }}>
            <label htmlFor="nv-sku">SKU</label>
            <input id="nv-sku" className="input" value={newSku} onChange={(e) => setNewSku(e.target.value)} />
          </div>
          <div className="field" style={{ width: "110px", marginBottom: 0 }}>
            <label htmlFor="nv-p1">P1</label>
            <input id="nv-p1" className="input" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} />
          </div>
          <div className="field" style={{ width: "90px", marginBottom: 0 }}>
            <label htmlFor="nv-stock">{t("cat.stock")}</label>
            <input id="nv-stock" type="number" min={0} className="input" value={newStock} onChange={(e) => setNewStock(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary">
            + {t("cat.agregarVariante")}
          </button>
        </form>
      </section>
    </div>
  );
}
