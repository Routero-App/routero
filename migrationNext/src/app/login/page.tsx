"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useApp } from "../../context/AppProvider";
import { orNA } from "../../lib/format";
import {
  acceptInvitationToken,
  createCompany,
  requestPasswordReset,
  resendVerificationEmail,
  signInWithEmail,
  signUpWithEmail,
} from "../../services/supabase/authService";
import { buildLegalRegistrationMetadata } from "../../services/supabase/legalService";

export default function LoginPage() {
  const {
    t,
    supabaseConfigured,
    authenticated,
    userEmail,
    userDisplayName,
    memberships,
    session,
    refreshAuth,
    switchCompany,
    signOut,
    showToast,
  } = useApp();

  const [tab, setTab] = useState<"signin" | "signup" | "reset">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  const [newCompanyName, setNewCompanyName] = useState("");
  const [inviteToken, setInviteToken] = useState("");

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");
    setBusy(true);
    try {
      await signInWithEmail(email, password);
      await refreshAuth();
      showToast(t("login.ok"), "ok");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("login.error"));
    } finally {
      setBusy(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");
    if (!acceptTerms || !acceptPrivacy) {
      setErrorMsg(t("leg.d"));
      return;
    }
    setBusy(true);
    try {
      const legalMetadata = buildLegalRegistrationMetadata("registro");
      const res = await signUpWithEmail({
        email,
        password,
        displayName,
        legalMetadata,
      });
      if (res.needsConfirmation) {
        setInfoMsg(t("login.revisaCorreo"));
      } else {
        await refreshAuth();
        showToast(t("login.ok"), "ok");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("login.error"));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");
    setBusy(true);
    try {
      await requestPasswordReset(email, typeof window !== "undefined" ? `${window.location.origin}/login` : undefined);
      setInfoMsg(t("login.resetEnviado"));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("login.error"));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompanyName.trim()) return;
    setBusy(true);
    setErrorMsg("");
    try {
      await createCompany(newCompanyName);
      setNewCompanyName("");
      await refreshAuth();
      showToast(t("login.empresaCreada"), "ok");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("login.error"));
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteToken.trim()) return;
    setBusy(true);
    setErrorMsg("");
    try {
      await acceptInvitationToken(inviteToken);
      setInviteToken("");
      await refreshAuth();
      showToast(t("login.invitacionOk"), "ok");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("login.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: "680px", margin: "0 auto" }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">{authenticated ? t("login.cuenta") : t("login.entrar")}</h1>
          <p className="page-subtitle">{t("login.sub")}</p>
        </div>
      </div>

      {!supabaseConfigured && (
        <div className="notice notice-warn">
          <span>
            Supabase is not configured. Add <code>ROUTERO_SUPABASE_URL</code> and{" "}
            <code>ROUTERO_SUPABASE_KEY</code> to your environment and restart the server.
          </span>
        </div>
      )}

      {errorMsg && <div className="notice notice-danger" role="alert">{errorMsg}</div>}
      {infoMsg && <div className="notice notice-info" role="status">{infoMsg}</div>}

      {authenticated ? (
        <div style={{ display: "grid", gap: "16px" }}>
          <section className="card">
            <h2 className="card-title">{t("login.sesionActiva")}</h2>
            <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 16px", margin: "0 0 14px" }}>
              <dt className="text-muted">{t("login.nombre")}</dt>
              <dd style={{ margin: 0 }}>{orNA(userDisplayName)}</dd>
              <dt className="text-muted">{t("login.correo")}</dt>
              <dd style={{ margin: 0 }}>{orNA(userEmail)}</dd>
              <dt className="text-muted">{t("login.empresaActual")}</dt>
              <dd style={{ margin: 0 }}>{orNA(session?.companyName)}</dd>
              <dt className="text-muted">{t("perf.rol")}</dt>
              <dd style={{ margin: 0 }}>{orNA(session?.roleName)}</dd>
            </dl>
            <div className="btn-group">
              <Link href="/" className="btn btn-primary">{t("nav.inicio")}</Link>
              <button type="button" className="btn btn-danger" onClick={() => signOut()}>
                {t("login.salir")}
              </button>
            </div>
          </section>

          <section className="card">
            <h2 className="card-title">{t("login.empresas")}</h2>
            {memberships.length === 0 ? (
              <p className="text-muted">{t("login.sinEmpresas")}</p>
            ) : (
              <div style={{ display: "grid", gap: "8px", marginBottom: "14px" }}>
                {memberships.map((m) => (
                  <div
                    key={m.companyId}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "10px",
                      border: "1px solid var(--line)",
                      borderRadius: "8px",
                    }}
                  >
                    <div>
                      <strong>{orNA(m.companyName)}</strong>
                      <div className="text-muted" style={{ fontSize: "0.8rem" }}>
                        {orNA(m.roleName)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm ${session?.companyId === m.companyId ? "btn-primary" : ""}`}
                      onClick={() => switchCompany(m.companyId)}
                    >
                      {session?.companyId === m.companyId ? t("ui.activo") : t("login.elegir")}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleCreateCompany} style={{ marginTop: "12px" }}>
              <div className="field">
                <label htmlFor="new-company">{t("login.crearEmpresa")}</label>
                <div className="btn-group">
                  <input
                    id="new-company"
                    className="input"
                    style={{ flex: 1 }}
                    value={newCompanyName}
                    onChange={(e) => setNewCompanyName(e.target.value)}
                    placeholder={t("cfg.nombreEmp")}
                    required
                  />
                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    {t("ui.crear")}
                  </button>
                </div>
              </div>
            </form>

            <form onSubmit={handleAcceptInvite} style={{ marginTop: "12px" }}>
              <div className="field">
                <label htmlFor="invite-token">{t("login.codigoInv")}</label>
                <div className="btn-group">
                  <input
                    id="invite-token"
                    className="input"
                    style={{ flex: 1 }}
                    value={inviteToken}
                    onChange={(e) => setInviteToken(e.target.value)}
                    placeholder={t("login.codigoInvPh")}
                    required
                  />
                  <button type="submit" className="btn" disabled={busy}>
                    {t("login.unirse")}
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>
      ) : (
        <section className="card">
          <div className="btn-group" style={{ marginBottom: "16px" }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === "signin" ? "btn-primary" : ""}`}
              onClick={() => setTab("signin")}
            >
              {t("login.entrar")}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === "signup" ? "btn-primary" : ""}`}
              onClick={() => setTab("signup")}
            >
              {t("login.crearCuenta")}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === "reset" ? "btn-primary" : ""}`}
              onClick={() => setTab("reset")}
            >
              {t("login.olvide")}
            </button>
          </div>

          {tab === "signin" && (
            <form onSubmit={handleSignIn}>
              <div className="field">
                <label htmlFor="lg-email">{t("login.correo")}</label>
                <input
                  id="lg-email"
                  type="email"
                  className="input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="username"
                />
              </div>
              <div className="field">
                <label htmlFor="lg-pass">{t("login.clave")}</label>
                <input
                  id="lg-pass"
                  type="password"
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
              </div>
              <div className="btn-group">
                <button type="submit" className="btn btn-primary" disabled={busy || !supabaseConfigured}>
                  {t("login.entrar")}
                </button>
                {email && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy || !supabaseConfigured}
                    onClick={async () => {
                      try {
                        await resendVerificationEmail(email);
                        setInfoMsg(t("login.reenviado"));
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : t("login.error"));
                      }
                    }}
                  >
                    {t("login.reenviar")}
                  </button>
                )}
              </div>
            </form>
          )}

          {tab === "signup" && (
            <form onSubmit={handleSignUp}>
              <div className="field">
                <label htmlFor="su-name">{t("login.nombre")}</label>
                <input
                  id="su-name"
                  className="input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="su-email">{t("login.correo")}</label>
                <input
                  id="su-email"
                  type="email"
                  className="input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="su-pass">{t("login.clave")}</label>
                <input
                  id="su-pass"
                  type="password"
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                />
              </div>

              <fieldset style={{ border: "1px solid var(--line)", borderRadius: "8px", padding: "12px", marginBottom: "14px" }}>
                <legend style={{ fontWeight: 700, fontSize: "0.84rem" }}>{t("leg.3")}</legend>
                <label style={{ display: "flex", gap: "8px", alignItems: "center", marginBottom: "8px" }}>
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                  />
                  <span>
                    {t("leg.4")}{" "}
                    <Link href="/legal/terms" target="_blank">
                      {t("leg.5")}
                    </Link>
                  </span>
                </label>
                <label style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  <input
                    type="checkbox"
                    checked={acceptPrivacy}
                    onChange={(e) => setAcceptPrivacy(e.target.checked)}
                  />
                  <span>
                    {t("leg.6")}{" "}
                    <Link href="/legal/privacy" target="_blank">
                      {t("leg.7")}
                    </Link>
                  </span>
                </label>
                <p className="text-muted" style={{ fontSize: "0.78rem", margin: "8px 0 0" }}>
                  {t("leg.8")} {t("leg.a")}
                </p>
              </fieldset>

              <button type="submit" className="btn btn-primary" disabled={busy || !supabaseConfigured}>
                {t("login.crearCuenta")}
              </button>
            </form>
          )}

          {tab === "reset" && (
            <form onSubmit={handleReset}>
              <div className="field">
                <label htmlFor="rs-email">{t("login.correo")}</label>
                <input
                  id="rs-email"
                  type="email"
                  className="input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={busy || !supabaseConfigured}>
                {t("login.enviarEnlace")}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
