import type { PlanAccessState, PlanCatalogItem } from "../../types/domain";
import { getSupabaseClient } from "./client";

type RawRecord = Record<string, unknown>;

export async function fetchPlanAccess(companyId: string): Promise<PlanAccessState> {
  const sb = getSupabaseClient();
  if (!sb || !companyId) {
    return {
      status: "unconfigured",
      planCode: "",
      planName: "",
      readOnly: false,
      reason: "",
      trialEndsAt: null,
      currentPeriodEnd: null,
      seatsUsed: 0,
      seatsIncluded: 0,
      canManageBilling: false,
    };
  }
  const { data, error } = await sb.rpc("routero_acceso_plan", { p_empresa: companyId });
  if (error || !data || typeof data !== "object") {
    return {
      status: "unconfigured",
      planCode: "",
      planName: "",
      readOnly: false,
      reason: error?.message || "",
      trialEndsAt: null,
      currentPeriodEnd: null,
      seatsUsed: 0,
      seatsIncluded: 0,
      canManageBilling: false,
    };
  }
  const d = data as RawRecord;
  return {
    status: (String(d.estado || "active") as PlanAccessState["status"]),
    planCode: String(d.plan_id || d.plan || ""),
    planName: String(d.plan_nombre || d.plan_id || ""),
    readOnly: Boolean(d.solo_lectura),
    reason: String(d.motivo || ""),
    trialEndsAt: typeof d.prueba_hasta === "string" ? d.prueba_hasta : null,
    currentPeriodEnd: typeof d.vigente_hasta === "string" ? d.vigente_hasta : null,
    seatsUsed: Number(d.usuarios_activos || 0),
    seatsIncluded: Number(d.usuarios_incluidos || 0),
    canManageBilling: Boolean(d.puede_facturar),
  };
}

export async function fetchPlanCatalog(): Promise<PlanCatalogItem[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data, error } = await sb.rpc("routero_catalogo_planes");
  if (error || !data || typeof data !== "object") return [];
  const raw = (data as RawRecord).planes;
  if (!Array.isArray(raw)) return [];
  return raw.map((p) => {
    const rec = p as RawRecord;
    return {
      code: String(rec.id || ""),
      name: String(rec.nombre || rec.id || ""),
      monthlyCents: Number(rec.mensual_centavos || 0),
      annualMonthlyCents: Number(rec.anual_centavos || 0),
      includedSeats: Number(rec.usuarios || 1),
      extraSeatCents: Number(rec.persona_extra_centavos || 0),
      assistedSetupCents: rec.asistencia_centavos === null ? null : Number(rec.asistencia_centavos || 0),
      recommended: rec.id === "distribucion",
      isCustom: rec.usuarios === null,
      features: Array.isArray(rec.modulos) ? rec.modulos.map(String) : [],
    };
  });
}

export async function createCheckoutSession(params: {
  companyId: string;
  planId: string;
  cycle: "monthly" | "annual";
  assistedSetup: boolean;
  useOffer: boolean;
}): Promise<string | null> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { data, error } = await sb.functions.invoke("crear-checkout", {
    body: {
      empresa_id: params.companyId,
      plan_id: params.planId,
      ciclo: params.cycle === "annual" ? "anual" : "mensual",
      asistencia: params.assistedSetup,
      usar_oferta: params.useOffer,
    },
  });
  if (error) throw error;
  return (data as { url?: string })?.url || null;
}

export async function openBillingPortalSession(companyId: string): Promise<string | null> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const { data, error } = await sb.functions.invoke("portal-facturacion", {
    body: { empresa_id: companyId },
  });
  if (error) throw error;
  return (data as { url?: string })?.url || null;
}

export async function checkIsOperator(): Promise<boolean> {
  const sb = getSupabaseClient();
  if (!sb) return false;
  const { data, error } = await sb.rpc("routero_soy_operador");
  if (error) return false;
  return data === true;
}

export async function fetchOperatorCompanies(): Promise<RawRecord[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data, error } = await sb.rpc("routero_operador_empresas");
  if (error || !Array.isArray(data)) return [];
  return data as RawRecord[];
}
