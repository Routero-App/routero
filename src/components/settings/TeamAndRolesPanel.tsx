"use client";

import React, { useEffect, useState } from "react";
import { useApp } from "../../context/AppProvider";
import { ALL_PERMISSIONS, hasPermission } from "../../lib/permissions";
import { orNA } from "../../lib/format";
import {
  assignTeamMemberRole,
  fetchRoleProfiles,
  fetchTeamMembers,
  inviteTeamMember,
  saveRoleProfile,
} from "../../services/supabase/authService";
import type { PermissionKey, RoleProfile, TeamMember } from "../../types/domain";

export function TeamAndRolesPanel() {
  const { t, session, showToast } = useApp();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [profiles, setProfiles] = useState<RoleProfile[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRoleId, setInviteRoleId] = useState("");
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [newRolePerms, setNewRolePerms] = useState<PermissionKey[]>([]);

  const loadData = async () => {
    if (!session?.companyId) return;
    const [m, p] = await Promise.all([
      fetchTeamMembers(session.companyId),
      fetchRoleProfiles(session.companyId),
    ]);
    setMembers(m);
    setProfiles(p);
    if (!inviteRoleId && p.length > 0) setInviteRoleId(p[0].id);
  };

  useEffect(() => {
    let active = true;
    const companyId = session?.companyId;
    if (!companyId) return;
    Promise.all([fetchTeamMembers(companyId), fetchRoleProfiles(companyId)]).then(([m, p]) => {
      if (!active) return;
      setMembers(m);
      setProfiles(p);
      setInviteRoleId((prev) => prev || (p[0]?.id ?? ""));
    });
    return () => {
      active = false;
    };
  }, [session?.companyId]);

  if (!session) {
    return <p className="text-muted">{t("login.entrar")}</p>;
  }

  const canInvite = session.isOwner || hasPermission(session, "equipo:invitar");
  const canEditRoles = session.isOwner || hasPermission(session, "equipo:permisos");

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !inviteRoleId) return;
    try {
      const token = await inviteTeamMember(session.companyId, inviteEmail, inviteRoleId);
      setInviteEmail("");
      await loadData();
      showToast(token ? `${t("eq.invitado")} (${token})` : t("eq.invitado"), "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error", "danger");
    }
  };

  const handleAssignRole = async (userId: string, roleId: string) => {
    try {
      await assignTeamMemberRole(session.companyId, userId, roleId);
      await loadData();
      showToast(t("ui.guardado"), "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error", "danger");
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    try {
      await saveRoleProfile(session.companyId, {
        name: newRoleName,
        description: newRoleDesc,
        permissions: newRolePerms,
      });
      setNewRoleName("");
      setNewRoleDesc("");
      setNewRolePerms([]);
      await loadData();
      showToast(t("ui.guardado"), "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error", "danger");
    }
  };

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      {canInvite && (
        <section className="card">
          <h3 className="card-title">{t("eq.invitar")}</h3>
          <form onSubmit={handleInvite} style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end" }}>
            <div className="field" style={{ flex: "2 1 200px", marginBottom: 0 }}>
              <label htmlFor="inv-email">{t("login.correo")}</label>
              <input
                id="inv-email"
                type="email"
                className="input"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                required
              />
            </div>
            <div className="field" style={{ flex: "1 1 160px", marginBottom: 0 }}>
              <label htmlFor="inv-role">{t("perf.rol")}</label>
              <select
                id="inv-role"
                className="select"
                value={inviteRoleId}
                onChange={(e) => setInviteRoleId(e.target.value)}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {orNA(p.name)}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn btn-primary">
              {t("eq.invitarBtn")}
            </button>
          </form>
        </section>
      )}

      <section className="card">
        <h3 className="card-title">{t("eq.miembros")}</h3>
        {members.length === 0 ? (
          <p className="text-muted" style={{ margin: 0 }}>{orNA("")}</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t("login.nombre")}</th>
                  <th>{t("login.correo")}</th>
                  <th>{t("perf.rol")}</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.userId}>
                    <td><strong>{orNA(m.displayName)}</strong></td>
                    <td>{orNA(m.email)}</td>
                    <td>
                      {canEditRoles && !m.isOwner ? (
                        <select
                          className="select"
                          style={{ width: "auto", minHeight: "34px" }}
                          value={m.roleId}
                          onChange={(e) => handleAssignRole(m.userId, e.target.value)}
                        >
                          {profiles.map((p) => (
                            <option key={p.id} value={p.id}>
                              {orNA(p.name)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span>{orNA(m.roleName)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canEditRoles && (
        <section className="card">
          <h3 className="card-title">{t("perf.crear")}</h3>
          <form onSubmit={handleCreateProfile}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div className="field">
                <label htmlFor="rp-name">{t("cli.nombre")}</label>
                <input
                  id="rp-name"
                  className="input"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="rp-desc">{t("perf.desc")}</label>
                <input
                  id="rp-desc"
                  className="input"
                  value={newRoleDesc}
                  onChange={(e) => setNewRoleDesc(e.target.value)}
                />
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "6px", marginBottom: "12px" }}>
              {ALL_PERMISSIONS.map((perm) => (
                <label key={perm.key} style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "0.82rem" }}>
                  <input
                    type="checkbox"
                    checked={newRolePerms.includes(perm.key)}
                    onChange={(e) =>
                      setNewRolePerms((prev) =>
                        e.target.checked
                          ? [...prev, perm.key]
                          : prev.filter((p) => p !== perm.key)
                      )
                    }
                  />
                  <span>{t(perm.labelKey)}</span>
                </label>
              ))}
            </div>
            <button type="submit" className="btn btn-primary">
              {t("ui.guardar")}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
