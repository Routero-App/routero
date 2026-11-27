"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useApp } from "../context/AppProvider";
import { requestAccountDeletion } from "../services/supabase/accountService";

export function DeleteAccountForm() {
  const { t, refreshAuth, showToast } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    setStatusMessage("");
    if (confirmText.trim().toUpperCase() !== "DELETE MY ACCOUNT" && confirmText.trim().toUpperCase() !== "ELIMINAR MI CUENTA") {
      setErrorMessage("Please type DELETE MY ACCOUNT or ELIMINAR MI CUENTA to confirm.");
      return;
    }
    setBusy(true);
    try {
      const res = await requestAccountDeletion({
        email,
        password,
        confirmationText: confirmText,
      });
      setStatusMessage(res.message);
      await refreshAuth();
      showToast(res.message, "ok");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Deletion request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: "680px", margin: "0 auto" }}>
      <div className="page-header">
        <h1 className="page-title">{t("cta.eliminar")}</h1>
        <Link href="/login" className="btn">
          {t("login.entrar")}
        </Link>
      </div>

      <div className="card" style={{ marginBottom: "16px" }}>
        <p style={{ marginTop: 0 }}>
          Sign in below to verify your identity and request permanent deletion of your account and
          local cached business stores on this device. If you are the sole member of a company, that
          company and all its business records will also be scheduled for deletion.
        </p>
        {errorMessage && <div className="notice notice-danger">{errorMessage}</div>}
        {statusMessage && <div className="notice notice-info">{statusMessage}</div>}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="del-email">{t("login.correo")}</label>
            <input
              id="del-email"
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="del-pass">{t("login.clave")}</label>
            <input
              id="del-pass"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="del-confirm">Type DELETE MY ACCOUNT / ELIMINAR MI CUENTA</label>
            <input
              id="del-confirm"
              className="input"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn btn-danger" disabled={busy}>
            {t("cta.solicitarEliminar")}
          </button>
        </form>
      </div>
    </div>
  );
}
