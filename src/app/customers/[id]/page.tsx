"use client";

import React, { use, useMemo, useState } from "react";
import Link from "next/link";
import { useApp } from "../../../context/AppProvider";
import { getCustomerBalanceCents, getCustomerOverdueDays } from "../../../lib/calculations";
import { formatCustomFieldDisplay } from "../../../lib/customFields";
import { formatDateShort, formatMoney, formatPhone, orNA, parseCents } from "../../../lib/format";
import { buildGoogleMapsUrl } from "../../../lib/bases";

export default function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { lang, t, store, upsertCustomer, showToast } = useApp();

  const customer = useMemo(
    () => store.customers.find((c) => c.id === id) || null,
    [store.customers, id]
  );

  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [specialPriceInput, setSpecialPriceInput] = useState("");

  const customerSales = useMemo(
    () =>
      store.sales
        .filter((s) => s.customerId === id && !s.voided)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [store.sales, id]
  );

  const allVariants = useMemo(
    () =>
      store.products.flatMap((p) =>
        p.variants.map((v) => ({ productName: p.name, variant: v }))
      ),
    [store.products]
  );

  if (!customer) {
    return (
      <div className="card">
        <h1 className="page-title">{t("cli.noEncontrado")}</h1>
        <p className="text-muted">{orNA("")}</p>
        <Link href="/customers" className="btn">
          {t("nav.clientes")}
        </Link>
      </div>
    );
  }

  const balanceCents = getCustomerBalanceCents(customer.id, store.sales);
  const overdueDays = getCustomerOverdueDays(customer.id, store.sales);
  const mapsUrl = buildGoogleMapsUrl({
    address: customer.address,
    city: customer.city,
    state: customer.state,
    zip: customer.zip,
  });

  const handleAddSpecialPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVariantId) return;
    const priceCents = Math.max(0, parseCents(specialPriceInput));
    const filtered = customer.specialPrices.filter((sp) => sp.variantId !== selectedVariantId);
    await upsertCustomer({
      ...customer,
      specialPrices: [...filtered, { variantId: selectedVariantId, priceCents }],
      updatedAt: new Date().toISOString(),
    });
    setSelectedVariantId("");
    setSpecialPriceInput("");
    showToast(t("cli.guardado"), "ok");
  };

  const handleRemoveSpecialPrice = async (variantId: string) => {
    await upsertCustomer({
      ...customer,
      specialPrices: customer.specialPrices.filter((sp) => sp.variantId !== variantId),
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{orNA(customer.name)}</h1>
          <p className="page-subtitle">
            {orNA(customer.code)} · {customer.priceTier}
          </p>
        </div>
        <div className="btn-group">
          <Link href="/customers" className="btn">
            {t("ui.volver")}
          </Link>
          {customer.address && (
            <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="btn">
              {t("bases.abrirMapa")}
            </a>
          )}
          <Link href="/pos" className="btn btn-primary">
            + {t("nav.pos")}
          </Link>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{t("imp.saldo")}</div>
          <div className="kpi-value">{formatMoney(balanceCents, lang, store.config.currency)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("cli.limiteCredito")}</div>
          <div className="kpi-value">
            {formatMoney(customer.creditLimitCents, lang, store.config.currency)}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("cli.diasCredito")}</div>
          <div className="kpi-value">{customer.creditDays}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t("pag.diasAtraso")}</div>
          <div className="kpi-value">{overdueDays}</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "16px", marginBottom: "16px" }}>
        <section className="card">
          <h2 className="card-title">{t("cli.datos")}</h2>
          <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 16px", margin: 0 }}>
            <dt className="text-muted">{t("cli.contacto")}</dt>
            <dd style={{ margin: 0 }}>{orNA(customer.contactName)}</dd>
            <dt className="text-muted">{t("cli.telefono")}</dt>
            <dd style={{ margin: 0 }}>{formatPhone(customer.phone)}</dd>
            <dt className="text-muted">{t("login.correo")}</dt>
            <dd style={{ margin: 0 }}>{orNA(customer.email)}</dd>
            <dt className="text-muted">{t("cli.direccion")}</dt>
            <dd style={{ margin: 0 }}>
              {orNA([customer.address, customer.city, customer.state, customer.zip].filter(Boolean).join(", "))}
            </dd>
            <dt className="text-muted">{t("cli.zona")}</dt>
            <dd style={{ margin: 0 }}>{orNA(customer.zone)}</dd>
            <dt className="text-muted">{t("imp.notas")}</dt>
            <dd style={{ margin: 0 }}>{orNA(customer.notes)}</dd>
            {store.config.customFields.customers
              .filter((f) => f.active)
              .map((field) => (
                <React.Fragment key={field.id}>
                  <dt className="text-muted">{field.label}</dt>
                  <dd style={{ margin: 0 }}>
                    {formatCustomFieldDisplay(field, customer.customValues[field.id])}
                  </dd>
                </React.Fragment>
              ))}
          </dl>
        </section>

        <section className="card">
          <h2 className="card-title">{t("cli.preciosEspeciales")}</h2>
          <form onSubmit={handleAddSpecialPrice} className="btn-group" style={{ marginBottom: "12px" }}>
            <select
              className="select"
              style={{ flex: 2 }}
              value={selectedVariantId}
              onChange={(e) => setSelectedVariantId(e.target.value)}
            >
              <option value="">— {t("cat.producto")} —</option>
              {allVariants.map(({ productName, variant }) => (
                <option key={variant.id} value={variant.id}>
                  {orNA(productName)} · {orNA(variant.presentation)}
                </option>
              ))}
            </select>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="0.00"
              value={specialPriceInput}
              onChange={(e) => setSpecialPriceInput(e.target.value)}
              required
            />
            <button type="submit" className="btn btn-primary btn-sm">
              {t("ui.agregar")}
            </button>
          </form>

          {customer.specialPrices.length === 0 ? (
            <p className="text-muted" style={{ margin: 0 }}>{orNA("")}</p>
          ) : (
            <div style={{ display: "grid", gap: "6px" }}>
              {customer.specialPrices.map((sp) => {
                const match = allVariants.find((v) => v.variant.id === sp.variantId);
                return (
                  <div
                    key={sp.variantId}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "8px",
                      border: "1px solid var(--line)",
                      borderRadius: "8px",
                    }}
                  >
                    <span>
                      {orNA(match?.productName)} ({orNA(match?.variant.presentation)})
                    </span>
                    <div className="btn-group">
                      <strong>{formatMoney(sp.priceCents, lang, store.config.currency)}</strong>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleRemoveSpecialPrice(sp.variantId)}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <h2 className="card-title">{t("nav.ventas")}</h2>
        {customerSales.length === 0 ? (
          <p className="text-muted" style={{ margin: 0 }}>{t("vta.vacio")}</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t("imp.folio")}</th>
                  <th>{t("imp.fecha")}</th>
                  <th>{t("vta.estado")}</th>
                  <th>{t("imp.tot")}</th>
                  <th>{t("ui.ver")}</th>
                </tr>
              </thead>
              <tbody>
                {customerSales.map((s) => (
                  <tr key={s.id}>
                    <td>#{orNA(s.ticketNumber)}</td>
                    <td>{formatDateShort(s.date, lang)}</td>
                    <td>{s.paymentStatus}</td>
                    <td>{formatMoney(s.totalCents, lang, store.config.currency)}</td>
                    <td>
                      <Link href={`/sales/${s.id}`} className="btn btn-sm">
                        {t("ui.ver")}
                      </Link>
                    </td>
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
