"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import { BasesAndZonesPanel } from "../../components/settings/BasesAndZonesPanel";
import { TeamAndRolesPanel } from "../../components/settings/TeamAndRolesPanel";
import { ImportPanel } from "../../components/settings/ImportPanel";
import { VOCABULARY_PRESETS } from "../../lib/customization";
import { normalizeCustomField } from "../../lib/customFields";
import { exportLegalEvidence } from "../../services/supabase/legalService";
import type { CompanyConfig, CustomFieldType, ModuleKey } from "../../types/domain";

type SettingsTab =
  | "company"
  | "bases"
  | "brand"
  | "receipt"
  | "fields"
  | "team"
  | "import"
  | "account";

export default function SettingsPage() {
  const {
    t,
    lang,
    setLang,
    store,
    saveCompanyConfig,
    saveBrand,
    saveCustomization,
    showToast,
  } = useApp();

  const [tab, setTab] = useState<SettingsTab>("company");
  const [draftConfig, setDraftConfig] = useState<CompanyConfig>(store.config);

  const [cfTarget, setCfTarget] = useState<"customers" | "products">("customers");
  const [cfLabel, setCfLabel] = useState("");
  const [cfType, setCfType] = useState<CustomFieldType>("text");
  const [cfRequired, setCfRequired] = useState(false);

  const syncDraft = () => setDraftConfig(store.config);

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveCompanyConfig(draftConfig);
    showToast(t("ui.guardado"), "ok");
  };

  const handleAddCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfLabel.trim()) return;
    const field = normalizeCustomField({
      label: cfLabel,
      type: cfType,
      required: cfRequired,
    });
    const nextConfig: CompanyConfig = {
      ...store.config,
      customFields: {
        ...store.config.customFields,
        [cfTarget]: [...store.config.customFields[cfTarget], field],
      },
    };
    await saveCompanyConfig(nextConfig);
    setCfLabel("");
    setCfRequired(false);
    showToast(t("ui.guardado"), "ok");
  };

  const handleExportLegal = async () => {
    const records = await exportLegalEvidence();
    const blob = new Blob([JSON.stringify(records, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "routero-legal-evidence.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs: { key: SettingsTab; label: string }[] = [
    { key: "company", label: t("cfg.empresa") },
    { key: "bases", label: t("bases.titulo") },
    { key: "brand", label: t("pers.titulo") },
    { key: "receipt", label: t("cfg.recibo") },
    { key: "fields", label: t("cmp.titulo") },
    { key: "team", label: t("eq.titulo") },
    { key: "import", label: t("cfg.importar") },
    { key: "account", label: t("cta.titulo") },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("nav.config")}</h1>
          <p className="page-subtitle">{t("cfg.sub")}</p>
        </div>
        <Link href="/plan" className="btn">
          {t("plan.titulo")}
        </Link>
      </div>

      <SupabaseNoticeBanner />

      <div className="btn-group" style={{ marginBottom: "16px" }} role="tablist">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`btn btn-sm ${tab === item.key ? "btn-primary" : ""}`}
            onClick={() => {
              syncDraft();
              setTab(item.key);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "company" && (
        <form className="card" onSubmit={handleSaveCompany}>
          <h2 className="card-title">{t("cfg.empresa")}</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
            <div className="field">
              <label htmlFor="cfg-name">{t("cfg.nombreEmp")}</label>
              <input
                id="cfg-name"
                className="input"
                value={draftConfig.companyName}
                onChange={(e) => setDraftConfig({ ...draftConfig, companyName: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-phone">{t("cli.telefono")}</label>
              <input
                id="cfg-phone"
                className="input"
                value={draftConfig.phone}
                onChange={(e) => setDraftConfig({ ...draftConfig, phone: e.target.value })}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="cfg-addr">{t("cli.direccion")}</label>
            <input
              id="cfg-addr"
              className="input"
              value={draftConfig.address}
              onChange={(e) => setDraftConfig({ ...draftConfig, address: e.target.value })}
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
            <div className="field">
              <label htmlFor="cfg-city">{t("cli.ciudad")}</label>
              <input
                id="cfg-city"
                className="input"
                value={draftConfig.city}
                onChange={(e) => setDraftConfig({ ...draftConfig, city: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-state">{t("cli.estado")}</label>
              <input
                id="cfg-state"
                className="input"
                value={draftConfig.state}
                onChange={(e) => setDraftConfig({ ...draftConfig, state: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-zip">ZIP</label>
              <input
                id="cfg-zip"
                className="input"
                value={draftConfig.zip}
                onChange={(e) => setDraftConfig({ ...draftConfig, zip: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
            <div className="field">
              <label htmlFor="cfg-tax">{t("cfg.impuesto")} (bps)</label>
              <input
                id="cfg-tax"
                type="number"
                min={0}
                className="input"
                value={draftConfig.taxRateBps}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, taxRateBps: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-prefix">{t("cfg.prefijo")}</label>
              <input
                id="cfg-prefix"
                className="input"
                value={draftConfig.invoicePrefix}
                onChange={(e) => setDraftConfig({ ...draftConfig, invoicePrefix: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-folio">{t("cfg.folio")}</label>
              <input
                id="cfg-folio"
                type="number"
                min={1}
                className="input"
                value={draftConfig.nextTicketNumber}
                onChange={(e) =>
                  setDraftConfig({
                    ...draftConfig,
                    nextTicketNumber: Math.max(1, Number(e.target.value) || 1),
                  })
                }
              />
            </div>
          </div>

          <button type="submit" className="btn btn-primary">
            {t("ui.guardar")}
          </button>
        </form>
      )}

      {tab === "bases" && <BasesAndZonesPanel />}

      {tab === "brand" && (
        <div style={{ display: "grid", gap: "16px" }}>
          <section className="card">
            <h2 className="card-title">{t("mar.titulo")}</h2>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px", marginBottom: "12px" }}>
              <div className="field">
                <label htmlFor="br-primary">{t("mar.barra")}</label>
                <input
                  id="br-primary"
                  type="color"
                  className="input"
                  value={store.config.brand.primaryColor}
                  onChange={(e) =>
                    saveBrand({ ...store.config.brand, primaryColor: e.target.value })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="br-accent">{t("mar.acento")}</label>
                <input
                  id="br-accent"
                  type="color"
                  className="input"
                  value={store.config.brand.accentColor}
                  onChange={(e) =>
                    saveBrand({ ...store.config.brand, accentColor: e.target.value })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="br-mode">{t("mar.modo")}</label>
                <select
                  id="br-mode"
                  className="select"
                  value={store.config.brand.themeMode}
                  onChange={(e) =>
                    saveBrand({
                      ...store.config.brand,
                      themeMode: e.target.value === "gradient" ? "gradient" : "solid",
                    })
                  }
                >
                  <option value="solid">{t("mar.solido")}</option>
                  <option value="gradient">{t("mar.degradado")}</option>
                </select>
              </div>
            </div>
          </section>

          <section className="card">
            <h2 className="card-title">{t("pers.titulo")}</h2>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px", marginBottom: "12px" }}>
              <div className="field">
                <label htmlFor="ps-theme">{t("pers.tema")}</label>
                <select
                  id="ps-theme"
                  className="select"
                  value={store.config.customization.themeMode}
                  onChange={(e) =>
                    saveCustomization({
                      ...store.config.customization,
                      themeMode: e.target.value === "dark" ? "dark" : "light",
                    })
                  }
                >
                  <option value="light">{t("pers.claro")}</option>
                  <option value="dark">{t("pers.oscuro")}</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="ps-font">{t("pers.tipografia")}</label>
                <select
                  id="ps-font"
                  className="select"
                  value={store.config.customization.fontScale}
                  onChange={(e) =>
                    saveCustomization({
                      ...store.config.customization,
                      fontScale: e.target.value as CompanyConfig["customization"]["fontScale"],
                    })
                  }
                >
                  <option value="standard">Standard</option>
                  <option value="serif">Serif</option>
                  <option value="mono">Monospace</option>
                  <option value="rounded">Rounded</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="ps-preset">{t("pers.giro")}</label>
                <select
                  id="ps-preset"
                  className="select"
                  value={store.config.customization.presetId}
                  onChange={(e) => {
                    const preset = VOCABULARY_PRESETS.find((p) => p.id === e.target.value);
                    if (!preset) return;
                    saveCustomization({
                      ...store.config.customization,
                      presetId: preset.id,
                      vocabulary: preset.vocabulary,
                    });
                  }}
                >
                  {VOCABULARY_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label>{t("pers.modulos")}</label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
                {(Object.keys(store.config.customization.modules) as ModuleKey[]).map((mod) => (
                  <label key={mod} style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={store.config.customization.modules[mod]}
                      onChange={(e) =>
                        saveCustomization({
                          ...store.config.customization,
                          modules: {
                            ...store.config.customization.modules,
                            [mod]: e.target.checked,
                          },
                        })
                      }
                    />
                    <span>{mod}</span>
                  </label>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}

      {tab === "receipt" && (
        <section className="card">
          <h2 className="card-title">{t("cfg.recibo")}</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
            <div className="field">
              <label htmlFor="rc-paper">{t("imp.papel")}</label>
              <select
                id="rc-paper"
                className="select"
                value={store.config.receipt.paperMm}
                onChange={(e) =>
                  saveCompanyConfig({
                    ...store.config,
                    receipt: {
                      ...store.config.receipt,
                      paperMm: Number(e.target.value) === 58 ? 58 : 80,
                      charsPerLine: Number(e.target.value) === 58 ? 32 : 48,
                    },
                  })
                }
              >
                <option value={80}>80mm</option>
                <option value={58}>58mm</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="rc-footer">{t("pers.pieRecibo")}</label>
              <input
                id="rc-footer"
                className="input"
                value={store.config.customization.receiptFooterMessage}
                onChange={(e) =>
                  saveCustomization({
                    ...store.config.customization,
                    receiptFooterMessage: e.target.value,
                  })
                }
              />
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "14px" }}>
            <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
              <input
                type="checkbox"
                checked={store.config.receipt.showSignature}
                onChange={(e) =>
                  saveCompanyConfig({
                    ...store.config,
                    receipt: { ...store.config.receipt, showSignature: e.target.checked },
                  })
                }
              />
              <span>{t("imp.firma")}</span>
            </label>
            <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
              <input
                type="checkbox"
                checked={store.config.receipt.showBalance}
                onChange={(e) =>
                  saveCompanyConfig({
                    ...store.config,
                    receipt: { ...store.config.receipt, showBalance: e.target.checked },
                  })
                }
              />
              <span>{t("imp.saldoCli")}</span>
            </label>
          </div>
        </section>
      )}

      {tab === "fields" && (
        <section className="card">
          <h2 className="card-title">{t("cmp.titulo")}</h2>
          <form onSubmit={handleAddCustomField} style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end", marginBottom: "14px" }}>
            <div className="field" style={{ width: "140px", marginBottom: 0 }}>
              <label htmlFor="cf-target">{t("vta.tipo")}</label>
              <select
                id="cf-target"
                className="select"
                value={cfTarget}
                onChange={(e) => setCfTarget(e.target.value as "customers" | "products")}
              >
                <option value="customers">{t("nav.clientes")}</option>
                <option value="products">{t("nav.catalogo")}</option>
              </select>
            </div>
            <div className="field" style={{ flex: "1 1 200px", marginBottom: 0 }}>
              <label htmlFor="cf-label">{t("cli.nombre")}</label>
              <input
                id="cf-label"
                className="input"
                value={cfLabel}
                onChange={(e) => setCfLabel(e.target.value)}
                required
              />
            </div>
            <div className="field" style={{ width: "130px", marginBottom: 0 }}>
              <label htmlFor="cf-type">Field Type</label>
              <select
                id="cf-type"
                className="select"
                value={cfType}
                onChange={(e) => setCfType(e.target.value as CustomFieldType)}
              >
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="date">Date</option>
                <option value="boolean">Yes / No</option>
              </select>
            </div>
            <label style={{ display: "flex", gap: "6px", alignItems: "center", minHeight: "40px" }}>
              <input
                type="checkbox"
                checked={cfRequired}
                onChange={(e) => setCfRequired(e.target.checked)}
              />
              <span>Required</span>
            </label>
            <button type="submit" className="btn btn-primary">
              + {t("ui.agregar")}
            </button>
          </form>

          <div style={{ display: "grid", gap: "8px" }}>
            {store.config.customFields[cfTarget].map((f) => (
              <div
                key={f.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "8px",
                  border: "1px solid var(--line)",
                  borderRadius: "8px",
                }}
              >
                <span>
                  <strong>{f.label}</strong> ({f.type})
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    saveCompanyConfig({
                      ...store.config,
                      customFields: {
                        ...store.config.customFields,
                        [cfTarget]: store.config.customFields[cfTarget].filter((x) => x.id !== f.id),
                      },
                    })
                  }
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === "team" && <TeamAndRolesPanel />}

      {tab === "import" && <ImportPanel />}

      {tab === "account" && (
        <section className="card">
          <h2 className="card-title">{t("cta.titulo")}</h2>
          <div className="field">
            <label htmlFor="acc-lang">{t("nav.idioma")}</label>
            <select
              id="acc-lang"
              className="select"
              style={{ maxWidth: "240px" }}
              value={lang}
              onChange={(e) => setLang(e.target.value as "en" | "es")}
            >
              <option value="en">English</option>
              <option value="es">Español</option>
            </select>
          </div>
          <div className="btn-group">
            <button type="button" className="btn" onClick={handleExportLegal}>
              {t("leg.2")}
            </button>
            <Link href="/plan" className="btn">
              {t("plan.titulo")}
            </Link>
            <Link href="/admin" className="btn">
              Operator Admin
            </Link>
            <Link href="/legal/delete-account" className="btn btn-danger">
              {t("cta.eliminar")}
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
