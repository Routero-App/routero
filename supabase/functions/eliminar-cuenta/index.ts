import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { createHandler, NATIVE_ORIGINS } from "../_shared/borrado.mjs";
import { deleteInStripe } from "../_shared/stripe.mjs";
// The worker's token lives only in Vault (routero_borrado_worker); the database validates it (routero_borrado_worker_valido).
// Secret: STRIPE_SECRET_KEY (the same as crear-checkout). Without the Stripe key, a business
// with a Stripe subscription or customer isn't deleted: the worker retries until it exists, so billing isn't left active.
const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
const appUrl = (Deno.env.get("ROUTERO_APP_URL") || "https://app.routerodispatch.com").replace(/\/+$/, "");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
Deno.serve(
  createHandler({
    admin: createClient(url, service, options),
    usuario: (jwt: string) =>
      createClient(url, anon, { ...options, global: { headers: { Authorization: "Bearer " + jwt } } }),
    origenes: [appUrl, ...NATIVE_ORIGINS],
    stripeBorrar: stripeKey ? (route: string) => deleteInStripe(fetch, stripeKey, route) : null,
    huella: async (s: string) =>
      Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(""),
  })
);
