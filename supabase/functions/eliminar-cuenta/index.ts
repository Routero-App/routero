import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { crearHandler } from "../_shared/borrado.mjs";
import { borrarEnStripe } from "../_shared/stripe.mjs";
// El token del worker vive solo en Vault (routero_borrado_worker); lo valida la base (routero_borrado_worker_valido).
// Secret: STRIPE_SECRET_KEY (la misma de crear-checkout). Sin la clave de Stripe, un negocio
// con suscripción o cliente de Stripe no se borra: el worker reintenta hasta que exista, para no dejar el cobro activo.
const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const stripeClave = Deno.env.get("STRIPE_SECRET_KEY");
const appUrl = (Deno.env.get("ROUTERO_APP_URL") || "https://app.routerodispatch.com").replace(/\/+$/, "");
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
Deno.serve(crearHandler({
  admin: createClient(url, service, opciones),
  usuario: (jwt: string) => createClient(url, anon, { ...opciones, global: { headers: { Authorization: "Bearer " + jwt } } }),
  origenes: [appUrl],
  stripeBorrar: stripeClave ? (ruta: string) => borrarEnStripe(fetch, stripeClave, ruta) : null,
  huella: async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map(b => b.toString(16).padStart(2,"0")).join("")
}));
