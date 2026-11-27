"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApp } from "../../../context/AppProvider";
import { validateCustomFieldValues } from "../../../lib/customFields";
import { createEntityId, parseCents, parseStrictInt } from "../../../lib/format";
import type { Customer, PriceTierCode } from "../../../types/domain";

export default function NewCustomerPage() {
  const router = useRouter();
  const { t, store, upsertCustomer, showToast } = useApp();

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [zip, setZip] = useState("");
  const [zone, setZone] = useState("");
  const [priceTier, setPriceTier] = useState<PriceTierCode>("P1");
  const [creditDays, setCreditDays] = useState("0");
  const [creditLimit, setCreditLimit] = useState("0.00");
  const [notes, setNotes] = useState("");
  const [customValues, setCustomValues] = useState<Record<string, string | number | boolean>>({});
  const [customErrors, setCustomErrors] = useState<Record<string, string>>({});

  const activeCustomFields = store.config.customFields.customers.filter((f) => f.active);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const cfErr = validateCustomFieldValues(activeCustomFields, customValues);
    if (Object.keys(cfErr).length > 0) {
      setCustomErrors(cfErr);
      return;
    }

    const now = new Date().toISOString();
    const customer: Customer = {
      id: createEntityId("cust"),
      code: code.trim(),
      name: name.trim(),
      contactName: contactName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      address: address.trim(),
      city: city.trim(),
      state: state.trim(),
      zip: zip.trim(),
      zone: zone.trim(),
      priceTier,
      creditDays: Math.max(0, parseStrictInt(creditDays, 0)),
      creditLimitCents: Math.max(0, parseCents(creditLimit)),
      notes: notes.trim(),
      active: true,
      customValues,
      specialPrices: [],
      createdAt: now,
      updatedAt: now,
    };

    await upsertCustomer(customer);
    showToast(t("cli.guardado"), "ok");
    router.push(`/customers/${customer.id}`);
  };

  return (
    <div style={{ maxWidth: "740px", margin: "0 auto" }}>
      <div className="page-header">
        <h1 className="page-title">{t("cli.nuevo")}</h1>
        <Link href="/customers" className="btn">
          {t("ui.volver")}
        </Link>
      </div>

      <form className="card" onSubmit={handleSubmit}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: "10px" }}>
          <div className="field">
            <label htmlFor="c-code">{t("cli.codigo")}</label>
            <input id="c-code" className="input" value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-name">{t("cli.nombre")} *</label>
            <input id="c-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          <div className="field">
            <label htmlFor="c-contact">{t("cli.contacto")}</label>
            <input id="c-contact" className="input" value={contactName} onChange={(e) => setContactName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-phone">{t("cli.telefono")}</label>
            <input id="c-phone" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        </div>

        <div className="field">
          <label htmlFor="c-email">{t("login.correo")}</label>
          <input id="c-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>

        <div className="field">
          <label htmlFor="c-addr">{t("cli.direccion")}</label>
          <input id="c-addr" className="input" value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
          <div className="field">
            <label htmlFor="c-city">{t("cli.ciudad")}</label>
            <input id="c-city" className="input" value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-state">{t("cli.estado")}</label>
            <input id="c-state" className="input" value={state} onChange={(e) => setState(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-zip">ZIP</label>
            <input id="c-zip" className="input" value={zip} onChange={(e) => setZip(e.target.value)} />
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: "10px" }}>
          <div className="field">
            <label htmlFor="c-zone">{t("cli.zona")}</label>
            <input id="c-zone" className="input" value={zone} onChange={(e) => setZone(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-tier">{t("cli.lista")}</label>
            <select
              id="c-tier"
              className="select"
              value={priceTier}
              onChange={(e) => setPriceTier(e.target.value as PriceTierCode)}
            >
              <option value="P1">P1</option>
              <option value="P2">P2</option>
              <option value="P3">P3</option>
              <option value="P4">P4</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="c-days">{t("cli.diasCredito")}</label>
            <input id="c-days" type="number" min={0} className="input" value={creditDays} onChange={(e) => setCreditDays(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-limit">{t("cli.limiteCredito")}</label>
            <input id="c-limit" className="input" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} />
          </div>
        </div>

        {activeCustomFields.map((field) => (
          <div key={field.id} className="field">
            <label htmlFor={`cf-${field.id}`}>
              {field.label} {field.required ? "*" : ""}
            </label>
            {field.type === "select" ? (
              <select
                id={`cf-${field.id}`}
                className="select"
                value={String(customValues[field.id] || "")}
                onChange={(e) =>
                  setCustomValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                }
              >
                <option value="">—</option>
                {field.options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : field.type === "boolean" ? (
              <input
                id={`cf-${field.id}`}
                type="checkbox"
                checked={customValues[field.id] === true}
                onChange={(e) =>
                  setCustomValues((prev) => ({ ...prev, [field.id]: e.target.checked }))
                }
              />
            ) : (
              <input
                id={`cf-${field.id}`}
                type={field.type === "date" ? "date" : field.type === "number" ? "number" : "text"}
                className="input"
                value={String(customValues[field.id] || "")}
                onChange={(e) =>
                  setCustomValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                }
              />
            )}
            {customErrors[field.id] && (
              <span className="badge badge-danger">{customErrors[field.id]}</span>
            )}
          </div>
        ))}

        <div className="field">
          <label htmlFor="c-notes">{t("imp.notas")}</label>
          <textarea id="c-notes" className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <button type="submit" className="btn btn-primary">
          {t("ui.guardar")}
        </button>
      </form>
    </div>
  );
}
