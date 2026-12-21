// Stripe webhook: verifies the signature and passes a summary of the event to routero_stripe_evento (service role, idempotent).
// Secrets: STRIPE_WEBHOOK_SECRET (whsec_…) and STRIPE_SECRET_KEY (the restricted key: reads payments/invoice payments to complete
// disputes and refunds, cancels the subscription after a full refund of the current period). verify_jwt = false: the signature authenticates.
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { createWebhookHandler } from "../_shared/stripe.mjs";
const url = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
Deno.serve(
  createWebhookHandler({
    admin: createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } }),
    secreto: Deno.env.get("STRIPE_WEBHOOK_SECRET"),
    stripeClave: Deno.env.get("STRIPE_SECRET_KEY"),
    fetcher: fetch,
    log: (m: string) => console.error(m),
  })
);
