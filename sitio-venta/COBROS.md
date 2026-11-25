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
- `routero-v1/pruebas_oferta.sql`: new-customer offer (eligibility, Distribution monthly only, fingerprints that survive deletion, webhook registration, operator switches).
- `pruebas/e2e_facturacion.py`: preview unchanged while off; live checkout with simulated functions (consents, yearly, Stripe-only redirects, portal, return notice).

## New-customer Distribution offer (approved Nov 25, 2026; automatic checkout built, switched off)

- US$69 TOTAL for the first two paid months, up to 7 people; then US$99/month. Taxes and extra people are separate. Trial remains free and optional.
- Only a business with no prior paid Routero subscription; once per business, no stacking with annual or founding plans.
- Where online payment is on, an eligible owner sees the offer in My plan → Compare plans (Distribution + Monthly only) and it is applied in Stripe Checkout. The server decides eligibility (`routero_checkout_datos` with `p_oferta`); the browser and the Edge Function only ask for it. Where online payment is off, the public website still opens an email draft and the operator checks history and confirms price, dates, renewal and cancellation in writing before payment.
- Eligible = offer switched on with a Stripe price saved, no recorded payment, no Stripe subscription, and none of three salted one-way fingerprints (business, creator account, creator email normalized as for trials) in `routero_private.ofertas_usadas`. That table has no foreign keys, so deleting and recreating the business or the account does not bring the offer back. The fingerprints are written when the first `invoice.paid` with `metadata.oferta = "nuevo"` and a charge of at least $0.01 is processed.
- Stripe mechanism (Checkout `mode=subscription`): recurring Distribution monthly price (+ extra-people line if any) PLUS a one-time Stripe price "Distribution intro, 2 months" (US$69) charged on the first invoice, and `subscription_data.trial_end` = now + 2 months (epoch seconds, computed by the database, rounded to the minute) so the first US$99 charge happens two months later. `metadata.oferta = "nuevo"` goes on the session and on the subscription.
- Ineligible requests are refused by the server (`22023`, "Offer not available for this business"); the UI never offers a discount of its own.

**MUST be verified in Stripe TEST mode before switching the offer on.** Stripe's docs do not state explicitly that a one-time line item is charged immediately when a Checkout subscription has a trial, so this exact behaviour is unproven until tested. Checklist (all in test mode, with a fresh test business and a test owner email):

1. [ ] Checkout shows the Distribution subscription with a trial and charges **$69 today** (one-time item), not $0 and not $99.
2. [ ] The subscription is `trialing` and the trial ends exactly 2 months after checkout.
3. [ ] The first **$99** invoice is created at trial end (use a test clock to advance) and is paid.
4. [ ] The webhook (`invoice.paid` for the $69 invoice) activates the plan until the trial end (`periodo_fin` = trial end) and records one $69 payment; the `ofertas_usadas` fingerprints appear (three rows); the $99 invoice then extends the period by one month.
5. [ ] A second business with the same owner email (or the same account, after deleting the first business) is NOT eligible: no offer in My plan, and a direct request is refused.
6. [ ] A business with a recorded payment, a yearly cycle, a founding plan or another plan never sees or gets the offer.
7. [ ] Cancelling during the two months stops the $99 renewal and keeps access through the paid period; the same event replayed twice changes nothing.

If any step fails (for example, the $69 is not charged immediately), keep the offer switched off and change the mechanism before launch.

Setup, after the checklist passes (test mode first, then live):

1. In Stripe create a **one-time** price of US$69 (product "Distribution intro, 2 months") and copy its `price_…` id.
2. Routero admin → Online payments → New-customer offer → save that price id, then turn the offer on. The operator can also call `select public.routero_operador_pagos(null, true, 'price_…');`. The offer needs online payments on and the Distribution monthly Stripe price saved.
3. Apply migration `20261125000300_routero_oferta_nuevos.sql` BEFORE deploying the updated `crear-checkout` function (it now sends `p_oferta`), then redeploy `crear-checkout` and `stripe-webhook`.

Known limits: eligibility is checked when the Checkout session is created; two sessions opened before the first payment could both be paid, and the second would not be stopped by the webhook. Extra people are billed from the first recurring charge (after the two months). Fingerprints cover only offer redemptions: a business deleted after a paid plan without the offer is not remembered.

- Legal text is draft 7 (checkout wording); publication gates and payment switches remain unchanged.
