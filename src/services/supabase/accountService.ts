import { getSupabaseClient } from "./client";
import { clearAllLocalCompanyStores } from "./syncService";

export async function wipeLocalDeviceData(): Promise<void> {
  await clearAllLocalCompanyStores();
  if (typeof window === "undefined") return;
  try {
    const toDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith("routero:") || k.startsWith("lp_"))) {
        toDelete.push(k);
      }
    }
    for (const key of toDelete) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage wipe errors
  }
}

export async function requestAccountDeletion(params: {
  email: string;
  password: string;
  confirmationText: string;
}): Promise<{ ok: boolean; message: string }> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error("Supabase is not configured.");
  }

  const { error: authErr } = await sb.auth.signInWithPassword({
    email: params.email.trim(),
    password: params.password,
  });
  if (authErr) throw authErr;

  const { data, error } = await sb.functions.invoke("eliminar-cuenta", {
    body: {
      confirmacion: params.confirmationText.trim(),
    },
  });
  if (error) throw error;

  await wipeLocalDeviceData();
  await sb.auth.signOut();

  return {
    ok: true,
    message:
      (data as { mensaje?: string; message?: string })?.message ||
      (data as { mensaje?: string })?.mensaje ||
      "Deletion request accepted.",
  };
}
