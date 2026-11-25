// Crea la sesión de Stripe Checkout para la empresa de la persona (JWT). Lógica en ../_shared/stripe.mjs.
// Secrets: STRIPE_SECRET_KEY (sk_test_… primero), ROUTERO_APP_URL (https://app.routerodispatch.com), opcional ROUTERO_TERMINOS (versión aceptada).
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { crearHandlerPersona } from "../_shared/stripe.mjs";
const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const appUrl = (Deno.env.get("ROUTERO_APP_URL") || "https://app.routerodispatch.com").replace(/\/+$/, "");
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
Deno.serve(crearHandlerPersona({
  tipo: "checkout",
  usuario: (jwt: string) => createClient(url, anon, { ...opciones, global: { headers: { Authorization: "Bearer " + jwt } } }),
  stripeClave: Deno.env.get("STRIPE_SECRET_KEY"),
  fetcher: fetch, appUrl, origenes: [appUrl],
  terminos: Deno.env.get("ROUTERO_TERMINOS") || "",
  log: (m: string) => console.error(m)
}));
