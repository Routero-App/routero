"use client";

import React from "react";
import Link from "next/link";
import { useApp } from "../context/AppProvider";

export function SupabaseNoticeBanner() {
  const { supabaseConfigured, authenticated, session, authLoading, t } = useApp();

  if (authLoading) return null;

  if (!supabaseConfigured) {
    return (
      <div className="notice notice-warn" role="status">
        <div>
          <strong>{t("login.titulo")}:</strong>{" "}
          <span>
            Supabase credentials are not configured in environment variables. Connect{" "}
            <code>ROUTERO_SUPABASE_URL</code> and <code>ROUTERO_SUPABASE_KEY</code> to load live
            company data.
          </span>
        </div>
        <Link href="/login" className="btn btn-sm">
          {t("login.entrar")}
        </Link>
      </div>
    );
  }

  if (!authenticated || !session) {
    return (
      <div className="notice notice-info" role="status">
        <div>
          <strong>{t("login.entrar")}:</strong>{" "}
          <span>{t("login.sub")}</span>
        </div>
        <Link href="/login" className="btn btn-sm btn-primary">
          {t("login.entrar")}
        </Link>
      </div>
    );
  }

  return null;
}
