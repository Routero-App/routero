// Creates the Stripe Checkout session for the person's company (JWT). Logic in ../_shared/stripe.mjs.
// Secrets: STRIPE_SECRET_KEY (sk_test_… first), ROUTERO_APP_URL (https://app.routerodispatch.com), optional ROUTERO_TERMINOS (accepted version).
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { createPersonHandler } from "../_shared/stripe.mjs";
const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const appUrl = (Deno.env.get("ROUTERO_APP_URL") || "https://app.routerodispatch.com").replace(/\/+$/, "");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
Deno.serve(
  createPersonHandler({
    tipo: "checkout",
    usuario: (jwt: string) =>
      createClient(url, anon, { ...options, global: { headers: { Authorization: "Bearer " + jwt } } }),
    stripeClave: Deno.env.get("STRIPE_SECRET_KEY"),
    fetcher: fetch,
    appUrl,
    origenes: [appUrl],
    terminos: Deno.env.get("ROUTERO_TERMINOS") || "",
    log: (m: string) => console.error(m),
  })
);
