import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { crearHandler } from "../_shared/borrado.mjs";
import { borrarEnStripe } from "../_shared/stripe.mjs";
// Secrets: ROUTERO_BORRADO_WORKER_TOKEN y STRIPE_SECRET_KEY (la misma de crear-checkout). Sin la clave de Stripe, un negocio
// con suscripción o cliente de Stripe no se borra: el worker reintenta hasta que exista, para no dejar el cobro activo.
const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const stripeClave = Deno.env.get("STRIPE_SECRET_KEY");
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
Deno.serve(crearHandler({
  admin: createClient(url, service, opciones),
  usuario: (jwt: string) => createClient(url, anon, { ...opciones, global: { headers: { Authorization: "Bearer " + jwt } } }),
  workerToken: Deno.env.get("ROUTERO_BORRADO_WORKER_TOKEN"),
  stripeBorrar: stripeClave ? (ruta: string) => borrarEnStripe(fetch, stripeClave, ruta) : null,
  esperar: (p: Promise<unknown>) => EdgeRuntime.waitUntil(p),
  error: (id: string) => console.error("Borrado pendiente; reintentará el worker", id),
  huella: async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map(b => b.toString(16).padStart(2,"0")).join("")
}));
