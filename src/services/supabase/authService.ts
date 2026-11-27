import type {
  MembershipSummary,
  PermissionKey,
  RoleProfile,
  TeamMember,
  UserSession,
} from "../../types/domain";
import { getSupabaseClient, isSupabaseConfigured } from "./client";
import { mapRoleProfileFromDb } from "./mappers";

type RawRecord = Record<string, unknown>;

export interface AuthStateResult {
  configured: boolean;
  authenticated: boolean;
  userId: string | null;
  email: string;
  displayName: string;
  memberships: MembershipSummary[];
  activeSession: UserSession | null;
}

const ACTIVE_COMPANY_KEY = "routero:active_company";

export function readSelectedCompanyId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ACTIVE_COMPANY_KEY);
  } catch {
    return null;
  }
}

export function persistSelectedCompanyId(companyId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (companyId) window.localStorage.setItem(ACTIVE_COMPANY_KEY, companyId);
    else window.localStorage.removeItem(ACTIVE_COMPANY_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function fetchAuthState(): Promise<AuthStateResult> {
  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      authenticated: false,
      userId: null,
      email: "",
      displayName: "",
      memberships: [],
      activeSession: null,
    };
  }
  const sb = getSupabaseClient();
  if (!sb) {
    return {
      configured: false,
      authenticated: false,
      userId: null,
      email: "",
      displayName: "",
      memberships: [],
      activeSession: null,
    };
  }

  const { data: userResp, error: userErr } = await sb.auth.getUser();
  if (userErr || !userResp.user) {
    return {
      configured: true,
      authenticated: false,
      userId: null,
      email: "",
      displayName: "",
      memberships: [],
      activeSession: null,
    };
  }

  const user = userResp.user;
  const email = user.email || "";
  const displayName = String(
    (user.user_metadata && (user.user_metadata.nombre || user.user_metadata.full_name)) ||
      email.split("@")[0] ||
      ""
  );

  const memberships = await fetchMemberships();
  const preferredId = readSelectedCompanyId();
  const selected =
    memberships.find((m) => m.companyId === preferredId && m.active) ||
    memberships.find((m) => m.active) ||
    null;

  const activeSession: UserSession | null = selected
    ? {
        userId: user.id,
        email,
        displayName,
        companyId: selected.companyId,
        companyName: selected.companyName,
        roleId: selected.roleId,
        roleName: selected.roleName,
        isOwner: selected.isOwner,
        permissions: selected.permissions,
      }
    : null;

  return {
    configured: true,
    authenticated: true,
    userId: user.id,
    email,
    displayName,
    memberships,
    activeSession,
  };
}

export async function fetchMemberships(): Promise<MembershipSummary[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data, error } = await sb.rpc("routero_mis_membresias");
  if (error || !Array.isArray(data)) return [];
  return data.map((row: RawRecord) => ({
    companyId: String(row.empresa_id || row.company_id || ""),
    companyName: String(row.empresa_nombre || row.nombre_empresa || ""),
    roleId: String(row.perfil_id || row.rol_id || ""),
    roleName: String(row.perfil_nombre || row.rol_nombre || row.rol || ""),
    isOwner: Boolean(row.es_dueno || row.rol === "dueno"),
    permissions: Array.isArray(row.permisos) ? (row.permisos as PermissionKey[]) : [],
    active: row.activo !== false,
  }));
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
}

export async function signUpWithEmail(params: {
  email: string;
  password: string;
  displayName?: string;
  legalMetadata?: Record<string, unknown>;
}): Promise<{ needsConfirmation: boolean }> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { data, error } = await sb.auth.signUp({
    email: params.email.trim(),
    password: params.password,
    options: {
      data: {
        nombre: (params.displayName || "").trim(),
        ...(params.legalMetadata || {}),
      },
    },
  });
  if (error) throw error;
  return { needsConfirmation: !data.session };
}

export async function requestPasswordReset(email: string, redirectTo?: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { error } = await sb.auth.resetPasswordForEmail(email.trim(), {
    redirectTo,
  });
  if (error) throw error;
}

export async function resendVerificationEmail(email: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { error } = await sb.auth.resend({
    type: "signup",
    email: email.trim(),
  });
  if (error) throw error;
}

export async function signOutAccount(): Promise<void> {
  const sb = getSupabaseClient();
  persistSelectedCompanyId(null);
  if (!sb) return;
  await sb.auth.signOut();
}

export async function createCompany(companyName: string): Promise<string> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { data, error } = await sb.rpc("routero_crear_empresa", {
    p_nombre: companyName.trim(),
  });
  if (error) throw error;
  const companyId = typeof data === "string" ? data : String((data as RawRecord)?.empresa_id || "");
  if (companyId) persistSelectedCompanyId(companyId);
  return companyId;
}

export async function acceptInvitationToken(token: string): Promise<string> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { data, error } = await sb.rpc("routero_aceptar_invitacion", {
    p_token: token.trim(),
  });
  if (error) throw error;
  const companyId = typeof data === "string" ? data : String((data as RawRecord)?.empresa_id || "");
  if (companyId) persistSelectedCompanyId(companyId);
  return companyId;
}

export async function fetchTeamMembers(companyId: string): Promise<TeamMember[]> {
  const sb = getSupabaseClient();
  if (!sb || !companyId) return [];
  const { data, error } = await sb.rpc("routero_equipo", { p_empresa: companyId });
  if (error || !Array.isArray(data)) return [];
  return data.map((row: RawRecord) => ({
    userId: String(row.usuario_id || row.user_id || ""),
    email: String(row.correo || row.email || ""),
    displayName: String(row.nombre || row.display_name || ""),
    roleId: String(row.perfil_id || row.rol_id || ""),
    roleName: String(row.perfil_nombre || row.rol || ""),
    active: row.activo !== false,
    isOwner: Boolean(row.es_dueno || row.rol === "dueno"),
    invitedAt: typeof row.invitado_en === "string" ? row.invitado_en : undefined,
  }));
}

export async function fetchRoleProfiles(companyId: string): Promise<RoleProfile[]> {
  const sb = getSupabaseClient();
  if (!sb || !companyId) return [];
  const { data, error } = await sb.rpc("routero_perfiles", { p_empresa: companyId });
  if (error || !Array.isArray(data)) return [];
  return data.map((row: RawRecord) => mapRoleProfileFromDb(row));
}

export async function saveRoleProfile(
  companyId: string,
  profile: { id?: string; name: string; description: string; permissions: PermissionKey[] }
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { error } = await sb.rpc("routero_perfil_guardar", {
    p_empresa: companyId,
    p_perfil_id: profile.id || null,
    p_nombre: profile.name.trim(),
    p_descripcion: profile.description.trim(),
    p_permisos: profile.permissions,
  });
  if (error) throw error;
}

export async function deleteRoleProfile(companyId: string, profileId: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { error } = await sb.rpc("routero_perfil_eliminar", {
    p_empresa: companyId,
    p_perfil_id: profileId,
  });
  if (error) throw error;
}

export async function inviteTeamMember(
  companyId: string,
  email: string,
  roleId: string
): Promise<string> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { data, error } = await sb.rpc("routero_invitar_perfil", {
    p_empresa: companyId,
    p_correo: email.trim().toLowerCase(),
    p_perfil_id: roleId,
  });
  if (error) throw error;
  return typeof data === "string" ? data : String((data as RawRecord)?.token || "");
}

export async function assignTeamMemberRole(
  companyId: string,
  userId: string,
  roleId: string
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { error } = await sb.rpc("routero_asignar_perfil", {
    p_empresa: companyId,
    p_usuario: userId,
    p_perfil_id: roleId,
  });
  if (error) throw error;
}
