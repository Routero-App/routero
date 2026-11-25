# Online payments with Stripe Checkout

Status: **built, switched off.** Nothing is charged until the operator turns payments on (step 6), and only after the Stripe prices exist and the legal documents are published.

- Card details are typed on Stripe's hosted page. They never touch Routero, this website or the apps.
- Payment happens only on the web app. The iPhone/Android apps never show prices or purchase links (the billing route is blocked in native builds).
- No keys in the repository. Stripe keys live only as Supabase secrets.
- A late payment never deletes data: after the plan's grace days the company becomes read-only (`SUSCRIPCIONES.md`).

## Prices (migration `20261125000100_routero_planes_membresia_2.sql`)

| Plan | People | Monthly | Yearly (10 months) | Extra person / month |
|---|---|---|---|---|
| Essential (`esencial`) | 3 | $49 | $490 | $15 |
| Distribution (`distribucion`) | 7 | $99 | $990 | $15 |
| Business (`business`) | 15 | $179 | $1,790 | $15 |
| Founding plans (`*-fundador`, hidden) | same | $39 / $69 / $119 | 10 × monthly | $10 |

Assisted setup stays at $99 one time. Founding plans are hidden from the public comparison: the operator assigns one to a company in Routero admin (change plan), and from then on that company sees it as "Your price" and can pay it online.

## How it works

```
Owner (web app, config:empresa) → My plan → Compare plans → picks plan + Monthly/Yearly + 3 consents
  → Edge Function crear-checkout (user JWT)
      → routero_checkout_datos: permission, payments on, plan allowed, Stripe price, extra people (active members − plan people), consents
      → Stripe Checkout Session (mode=subscription, metadata empresa_id/plan_id/ciclo) → returns url → browser goes to checkout.stripe.com
  Stripe charges → webhook
  → Edge Function stripe-webhook (no JWT; Stripe signature checked over the raw body, 5-minute tolerance)
      → routero_stripe_evento (service role only, each event id processed once)
```

| Stripe event | Effect |
|---|---|
| `checkout.session.completed` | Saves the Stripe customer and subscription on the company. Does not activate by itself. |
| `invoice.paid` | Plan active until the end of the paid period; payment recorded once (id derived from the invoice); audit row. |
| `invoice.payment_failed` | Audit row only. Expiry still comes from the paid date + grace days. |
| `customer.subscription.updated` | Plan / cycle from the subscription metadata. |
| `customer.subscription.deleted` | Cancelled → read-only. Data kept, export and deletion still work. |

Events from a different Stripe customer than the one already linked to the company are ignored. Unknown subscriptions are recorded and ignored.

"Manage billing" (Edge Function `portal-facturacion`) opens Stripe's billing portal: change card, invoices, cancel.

## Turning it on (Matías)

1. **Stripe account** at stripe.com as an individual (sole proprietor) with your SSN and bank account. Start in **test mode**.
2. **Products and prices** in Stripe (test mode first). For each plan create a recurring monthly price and a recurring yearly price; also "Extra person" monthly and yearly prices, and a one-time "Assisted setup" price. Copy each `price_…` id.
3. **Put the price ids in Routero**: Routero admin → Manage plans → each plan → Stripe fields (`stripe_mensual`, `stripe_anual`, `stripe_extra_mensual`, `stripe_extra_anual`, `stripe_asistencia`).
4. **Deploy the functions** (Supabase CLI, linked to the right project):
   ```bash
   supabase functions deploy crear-checkout
   supabase functions deploy portal-facturacion
   supabase functions deploy stripe-webhook        # verify_jwt=false comes from supabase/config.toml
   supabase secrets set STRIPE_SECRET_KEY=sk_test_… ROUTERO_APP_URL=https://app.routerodispatch.com
   ```
5. **Webhook** in Stripe → Developers → Webhooks → endpoint `https://<project>.supabase.co/functions/v1/stripe-webhook`, events `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`. Then `supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_…`. Also enable the **Customer portal** in Stripe settings (allow card update, invoices, cancel at period end).
5b. **Emails the Terms promise** (checked in Stripe's docs on Nov 25, 2026):
   - Renewal reminders: Settings → Billing → "Email notifications and customer management" → turn on **"Send emails about upcoming renewals"**, and under "Prevent failed payments" → "Upcoming renewal events" set the days before renewal to **at least 15** (Terms §5 promises this for yearly plans). Only works for subscriptions charged automatically, which is what Checkout creates. [docs](https://docs.stripe.com/billing/revenue-recovery/customer-emails)
   - Receipts: Settings → Business → Customer emails → Payments → **"Successful payments"** and **"Refunds"**. [docs](https://docs.stripe.com/receipts)
   - Failed payments: Revenue recovery → Emails → **"Send emails when card payments fail"**.
   - Customer portal: Settings → Billing → Customer portal (dashboard.stripe.com/settings/billing/portal): keep **Payment methods**, **Invoice history** and **Cancel subscription** on, with cancellation at the end of the billing period. [docs](https://docs.stripe.com/customer-management/configure-portal)
   - Refunds go back through Stripe (Payments → the payment → Refund).
   Manual duties the documents also promise: tell an owner before adding extra people to the next charge, and when a business or account that paid by card is deleted, cancel its subscription and delete its customer in Stripe (Privacy §8).
6. **Switch on**, as the operator: `select public.routero_operador_pagos(true);` (or `false` to switch off). Test with Stripe's test cards (4242 4242 4242 4242), a declined card, a repeated webhook, and cancelling from the portal.
7. **Go live**: same steps with live keys (`sk_live_…`, a live webhook secret and live price ids). Before charging real customers:
   - [ ] Terms and Refund policy updated for online card payments and published (`legal/config.json` → `publicado: true`).
   - [ ] Sales tax decision with an accountant (NY and PA tax SaaS; NJ generally does not). Stripe Tax can be added later.
   - [ ] `pagosHabilitados: true` in `sitio-venta/config.json` and `legal/config.json` so the public site and legal texts say online payment is available.

## Tests

- `pruebas/prueba_stripe.js` (Node): signature, event summaries (old and new invoice shapes), checkout session, CORS/JWT/errors, portal, webhook retries.
- `routero-v1/pruebas_stripe.sql`: prices and founding plans, switch, permissions, consents, own plan, extra people, webhook idempotency and effects.
- `pruebas/e2e_facturacion.py`: preview unchanged while off; live checkout with simulated functions (consents, yearly, Stripe-only redirects, portal, return notice).

## New-customer Distribution offer (approved Nov 25, 2026)

- US$69 TOTAL for the first two paid months, up to 7 people; then US$99/month. Taxes and extra people are separate. Trial remains free and optional.
- Only a business with no prior paid Routero subscription; once per business, no stacking with annual or founding plans.
- Public website requests open an email draft. Operator checks existing account/subscription history and confirms price, two-month dates, renewal and cancellation in writing before payment.
- This website change does NOT configure a Stripe discount or subscription schedule. Never send the standard US$99 checkout as though it applied the promotion. Before enabling automated promotional billing, implement and test eligibility, the two-month total, expiry/renewal, consents, cancellation and webhook handling server-side.
- Legal text is draft 6; publication gates and payment switches remain unchanged.
