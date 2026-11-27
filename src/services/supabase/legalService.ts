import legalConfig from "../../content/legal/config.json";
import legalManifest from "../../content/legal/manifest.json";
import { getSupabaseClient } from "./client";

export type LegalDocSlug = "terms" | "privacy" | "cookies" | "refunds" | "delete-account";

export interface LegalDocumentMeta {
  slug: LegalDocSlug;
  legacyType: string;
  id: string;
  sha256: string;
  titleEn: string;
  titleEs: string;
}

export const LEGAL_DOCUMENTS: LegalDocumentMeta[] = [
  {
    slug: "terms",
    legacyType: "terminos",
    id: legalManifest.find((m) => m.tipo === "terminos")?.id || "terminos-2026-11-25",
    sha256: legalManifest.find((m) => m.tipo === "terminos")?.sha256 || "",
    titleEn: "Terms of Service",
    titleEs: "Términos de servicio",
  },
  {
    slug: "privacy",
    legacyType: "privacidad",
    id: legalManifest.find((m) => m.tipo === "privacidad")?.id || "privacidad-2026-11-25",
    sha256: legalManifest.find((m) => m.tipo === "privacidad")?.sha256 || "",
    titleEn: "Privacy Policy",
    titleEs: "Política de privacidad",
  },
  {
    slug: "cookies",
    legacyType: "cookies",
    id: legalManifest.find((m) => m.tipo === "cookies")?.id || "cookies-2026-11-25",
    sha256: legalManifest.find((m) => m.tipo === "cookies")?.sha256 || "",
    titleEn: "Cookie Notice",
    titleEs: "Aviso de cookies",
  },
  {
    slug: "refunds",
    legacyType: "reembolsos",
    id: legalManifest.find((m) => m.tipo === "reembolsos")?.id || "reembolsos-2026-11-25",
    sha256: legalManifest.find((m) => m.tipo === "reembolsos")?.sha256 || "",
    titleEn: "Refund & Cancellation Policy",
    titleEs: "Política de reembolsos y cancelación",
  },
  {
    slug: "delete-account",
    legacyType: "eliminar-cuenta",
    id: "delete-account-2026-11-25",
    sha256: "",
    titleEn: "Delete My Account",
    titleEs: "Eliminar mi cuenta",
  },
];

export const LEGAL_CONFIG = legalConfig;

export function interpolateLegalTemplate(rawMarkdown: string): string {
  return rawMarkdown
    .replace(/\{\{version\}\}/g, legalConfig.version)
    .replace(/\{\{fechaVigencia\}\}/g, legalConfig.fechaVigencia)
    .replace(/\{\{operador\}\}/g, legalConfig.operador)
    .replace(/\{\{correoPrivacidad\}\}/g, legalConfig.correoPrivacidad)
    .replace(/\{\{estadoOperador\}\}/g, legalConfig.estadoOperador);
}

export function buildLegalRegistrationMetadata(context: string): Record<string, unknown> {
  const docs: Record<string, { id: string; sha256: string }> = {};
  for (const item of LEGAL_DOCUMENTS) {
    if (item.sha256) {
      docs[item.legacyType] = { id: item.id, sha256: item.sha256 };
    }
  }
  return {
    routero_legal: {
      id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `leg_${Date.now()}`,
      contexto: context,
      documentos: docs,
      terminos: true,
      privacidad: true,
      ocurridaCliente: new Date().toISOString(),
    },
  };
}

export async function recordLegalAcceptance(params: {
  companyId: string | null;
  context: string;
  userId: string;
}): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  const docs: Record<string, { id: string; sha256: string }> = {};
  for (const item of LEGAL_DOCUMENTS) {
    if (item.sha256) docs[item.legacyType] = { id: item.id, sha256: item.sha256 };
  }
  const eventId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `leg_${Date.now()}`;
  const { error } = await sb.rpc("routero_legal_aceptar", {
    p_evento: eventId,
    p_empresa: params.companyId,
    p_contexto: params.context,
    p_documentos: docs,
    p_terminos: true,
    p_privacidad: true,
    p_ocurrida_cliente: new Date().toISOString(),
    p_usuario_esperado: params.userId,
  });
  if (error) throw error;
}

export async function exportLegalEvidence(): Promise<unknown[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data, error } = await sb.rpc("routero_legal_evidencias");
  if (error || !Array.isArray(data)) return [];
  return data;
}
