"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useApp } from "../../context/AppProvider";
import { SupabaseNoticeBanner } from "../../components/SupabaseNoticeBanner";
import { getCustomerBalanceCents } from "../../lib/calculations";
import { getSearchableCustomText } from "../../lib/customFields";
import {
  csvStringify,
  formatMoney,
  formatPhone,
  matchesSearchQuery,
  orNA,
} from "../../lib/format";
import { hasPermission } from "../../lib/permissions";

export default function CustomersPage() {
  const { lang, t, session, store } = useApp();
  const [search, setSearch] = useState("");
  const [zoneFilter, setZoneFilter] = useState("");
  const [onlyWithBalance, setOnlyWithBalance] = useState(false);

  const zones = useMemo(() => {
    const set = new Set<string>();
    for (const c of store.customers) {
      if (c.zone) set.add(c.zone);
    }
    return Array.from(set).sort();
  }, [store.customers]);

  const filtered = useMemo(() => {
    return store.customers.filter((c) => {
      if (zoneFilter && c.zone !== zoneFilter) return false;
      const balance = getCustomerBalanceCents(c.id, store.sales);
      if (onlyWithBalance && balance <= 0) return false;
      const customSearch = getSearchableCustomText(
        store.config.customFields.customers,
        c.customValues
      );
      const hay = `${c.code} ${c.name} ${c.contactName} ${c.phone} ${c.address} ${c.city} ${c.zone} ${customSearch}`;
      return matchesSearchQuery(hay, search);
    });
  }, [store.customers, store.sales, store.config.customFields.customers, zoneFilter, onlyWithBalance, search]);

  const handleExportCsv = () => {
    const headers = ["Code", "Name", "Contact", "Phone", "Address", "Zone", "Tier", "Balance"];
    const rows = filtered.map((c) => [
      orNA(c.code),
      orNA(c.name),
      orNA(c.contactName),
      orNA(c.phone),
      orNA(c.address),
      orNA(c.zone),
      c.priceTier,
      (getCustomerBalanceCents(c.id, store.sales) / 100).toFixed(2),
    ]);
    const csv = csvStringify(headers, rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "routero-customers.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("nav.clientes")}</h1>
          <p className="page-subtitle">{filtered.length} {t("ui.registros")}</p>
        </div>
        <div className="btn-group">
          {(!session || hasPermission(session, "empresa:exportar")) && (
            <button type="button" className="btn" onClick={handleExportCsv}>
              {t("ui.exportarCsv")}
            </button>
          )}
          {(!session || hasPermission(session, "cliente:crear")) && (
            <Link href="/customers/new" className="btn btn-primary">
              + {t("cli.nuevo")}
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
            placeholder={t("cli.buscar")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t("cli.buscar")}
          />
          <select
            className="select"
            style={{ width: "auto" }}
            value={zoneFilter}
            onChange={(e) => setZoneFilter(e.target.value)}
            aria-label={t("cli.zona")}
          >
            <option value="">{t("ui.todas")}</option>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
          <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.85rem" }}>
            <input
              type="checkbox"
              checked={onlyWithBalance}
              onChange={(e) => setOnlyWithBalance(e.target.checked)}
            />
            <span>{t("cli.conSaldo")}</span>
          </label>
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t("cli.codigo")}</th>
              <th>{t("cli.nombre")}</th>
              <th>{t("cli.telefono")}</th>
              <th>{t("cli.zona")}</th>
              <th>{t("cli.lista")}</th>
              <th>{t("imp.saldo")}</th>
              <th>{t("ui.acciones")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-muted" style={{ textAlign: "center", padding: "24px" }}>
                  {t("cli.vacio")}
                </td>
              </tr>
            ) : (
              filtered.map((c) => {
                const balance = getCustomerBalanceCents(c.id, store.sales);
                return (
                  <tr key={c.id}>
                    <td>{orNA(c.code)}</td>
                    <td>
                      <strong>{orNA(c.name)}</strong>
                      <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                        {orNA(c.address)}
                      </div>
                    </td>
                    <td>{formatPhone(c.phone)}</td>
                    <td>{orNA(c.zone)}</td>
                    <td>
                      <span className="badge">{c.priceTier}</span>
                    </td>
                    <td>
                      <span className={balance > 0 ? "badge badge-warn" : "badge badge-ok"}>
                        {formatMoney(balance, lang, store.config.currency)}
                      </span>
                    </td>
                    <td>
                      <Link href={`/customers/${c.id}`} className="btn btn-sm">
                        {t("ui.ver")}
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
