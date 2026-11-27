"use client";

import React, { useState } from "react";
import { useApp } from "../../context/AppProvider";
import { csvParse } from "../../lib/format";
import {
  autoMapCsvHeaders,
  type ImportEntityType,
  validateCustomerImportRows,
  validateProductImportRows,
} from "../../lib/csvImport";

export function ImportPanel() {
  const { t, store, upsertCustomer, saveProduct, showToast } = useApp();
  const [entity, setEntity] = useState<ImportEntityType>("customers");
  const [rawCsv, setRawCsv] = useState("");
  const [summary, setSummary] = useState("");

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setRawCsv(text);
  };

  const handleImport = async () => {
    const parsed = csvParse(rawCsv);
    if (parsed.length < 2) {
      showToast("CSV must include headers and at least one row.", "warn");
      return;
    }
    const headers = parsed[0];
    const mapping = autoMapCsvHeaders(headers, entity);

    if (entity === "customers") {
      const res = validateCustomerImportRows(rawCsv, mapping, store.customers);
      for (const c of res.validRows) {
        await upsertCustomer(c);
      }
      const msg = t("imx.res", {
        n: res.validRows.length,
        u: 0,
        d: res.duplicateCount,
        e: res.errors.length,
      });
      setSummary(msg);
      showToast(msg, "ok");
    } else {
      const res = validateProductImportRows(rawCsv, mapping, store.products);
      for (const p of res.validRows) {
        await saveProduct(p);
      }
      const msg = t("imx.res", {
        n: res.validRows.length,
        u: 0,
        d: res.duplicateCount,
        e: res.errors.length,
      });
      setSummary(msg);
      showToast(msg, "ok");
    }
  };

  return (
    <section className="card">
      <h3 className="card-title">{t("cfg.importar")}</h3>
      <div className="field">
        <label htmlFor="imp-entity">{t("vta.tipo")}</label>
        <select
          id="imp-entity"
          className="select"
          value={entity}
          onChange={(e) => setEntity(e.target.value as ImportEntityType)}
        >
          <option value="customers">{t("nav.clientes")}</option>
          <option value="products">{t("nav.catalogo")}</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="imp-file">CSV</label>
        <input
          id="imp-file"
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => handleFileChange(e.target.files?.[0])}
        />
      </div>
      <div className="field">
        <label htmlFor="imp-raw">CSV Text</label>
        <textarea
          id="imp-raw"
          className="textarea"
          value={rawCsv}
          onChange={(e) => setRawCsv(e.target.value)}
        />
      </div>
      {summary && <div className="notice notice-info">{summary}</div>}
      <button type="button" className="btn btn-primary" onClick={handleImport} disabled={!rawCsv.trim()}>
        {t("cfg.importar")}
      </button>
    </section>
  );
}
