"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useApp } from "../../context/AppProvider";
import { orNA } from "../../lib/format";
import { checkIsOperator, fetchOperatorCompanies } from "../../services/supabase/billingService";

export default function OperatorAdminPage() {
  const { t, authenticated } = useApp();
  const [isOperator, setIsOperator] = useState(false);
  const [companies, setCompanies] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const ok = await checkIsOperator();
      if (!active) return;
      setIsOperator(ok);
      if (ok) {
        const list = await fetchOperatorCompanies();
        if (active) setCompanies(list);
      }
      if (active) setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, [authenticated]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Operator Console</h1>
          <p className="page-subtitle">Platform company subscriptions and trial administration</p>
        </div>
        <Link href="/settings" className="btn">
          {t("ui.volver")}
        </Link>
      </div>

      {loading ? (
        <div className="card">Loading...</div>
      ) : !isOperator ? (
        <div className="notice notice-warn">
          Operator privileges are verified server-side via Supabase (`routero_soy_operador`).
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Company</th>
                <th>Plan</th>
                <th>Status</th>
                <th>Members</th>
              </tr>
            </thead>
            <tbody>
              {companies.length === 0 ? (
                <tr>
                  <td colSpan={4} className="text-muted" style={{ textAlign: "center", padding: "24px" }}>
                    {orNA("")}
                  </td>
                </tr>
              ) : (
                companies.map((c, idx) => (
                  <tr key={String(c.id || idx)}>
                    <td><strong>{orNA(c.nombre)}</strong></td>
                    <td>{orNA(c.plan_id)}</td>
                    <td>{orNA(c.estado)}</td>
                    <td>{orNA(c.usuarios)}</td>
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
