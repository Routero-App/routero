// Webhook de Stripe: verifica la firma y pasa un resumen del evento a routero_stripe_evento (service role, idempotente).
// Secrets: STRIPE_WEBHOOK_SECRET (whsec_…). verify_jwt = false en supabase/config.toml: lo autentica la firma.
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { crearHandlerWebhook } from "../_shared/stripe.mjs";
const url = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
Deno.serve(crearHandlerWebhook({
  admin: createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } }),
  secreto: Deno.env.get("STRIPE_WEBHOOK_SECRET"),
  log: (m: string) => console.error(m)
}));
