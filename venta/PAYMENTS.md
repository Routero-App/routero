# Online payments with Stripe Checkout

Status: **built, switched off.** Nothing is charged until the operator turns payments on (step 6), and only after the Stripe prices exist and the legal documents are published.

- Card details are typed on Stripe's hosted page. They never touch Routero, this website or the apps.
- Payment happens only on the web app. The iPhone/Android apps never show prices or purchase links (the billing route is blocked in native builds).
- No keys in the repository. Stripe keys live only as Supabase secrets.
- A late payment never deletes data: after the plan's grace days the company becomes read-only (`app/public/js/SUBSCRIPTIONS.md`).

## Prices (table `routero_private.planes` in `supabase/migrations/20261125000500_routero_esquema.sql`; originally migration `20261125000100_routero_planes_membresia_2`)

| Plan                                  | People | Monthly          | Yearly (10 months) | Extra person / month | Extra person / year (12 × monthly) |
| ------------------------------------- | ------ | ---------------- | ------------------ | -------------------- | ---------------------------------- |
| Essential (`esencial`)                | 3      | $49              | $490               | $15                  | $180                               |
| Distribution (`distribucion`)         | 7      | $99              | $990               | $15                  | $180                               |
| Business (`business`)                 | 15     | $179             | $1,790             | $15                  | $180                               |
| Founding plans (`*-fundador`, hidden) | same   | $39 / $69 / $119 | 10 × monthly       | $10                  | $120                               |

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

| Stripe event                                                  | Effect                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkout.session.completed`                                  | Saves the Stripe customer and subscription on the company. Does not activate by itself.                                                                                                                                                                                                                                                                                                                                          |
| `invoice.paid`                                                | Plan active until the end of the paid period; payment recorded once (id derived from the invoice); audit row.                                                                                                                                                                                                                                                                                                                    |
| `invoice.payment_failed`                                      | Audit row only. Expiry still comes from the paid date + grace days.                                                                                                                                                                                                                                                                                                                                                              |
| `customer.subscription.updated`                               | Plan / cycle from the subscription metadata; `cancela_en` when the subscription is set to end (portal cancel or `cancel_at`), cleared when resumed. My plan then says until when access lasts.                                                                                                                                                                                                                                   |
| `customer.subscription.deleted`                               | Cancelled → read-only. Data kept, export and deletion still work.                                                                                                                                                                                                                                                                                                                                                                |
| `charge.refunded`                                             | `stripe_refund` in the history. A **full** refund of the charge that paid the **latest** invoice (found through `invoice_payments`) is `stripe_refund_end`: the webhook cancels the subscription in Stripe and `customer.subscription.deleted` makes the company read-only (Refund & Cancellation Policy: access ends when the refund is made). Partial refunds and refunds of older invoices (billing errors) are history only. |
| `charge.dispute.created`, `radar.early_fraud_warning.created` | History row (`stripe_dispute` / `stripe_fraud_warning`), no plan change. These events carry no customer, so the webhook reads it from the PaymentIntent; `riesgo_sin_empresa` only if no company matches. Answer disputes in Stripe.                                                                                                                                                                                             |

Events are matched to a company by Stripe subscription id, then customer id; the metadata/`client_reference_id` company is used only when neither is linked yet (migration `20261201000100`). Events from a different Stripe customer than the one already linked to the company are ignored. Unknown subscriptions are recorded and ignored.

Every Stripe call pins API version `2026-11-18.endive` (`STRIPE_VERSION` in `supabase/functions/_shared/stripe.mjs`); create the webhook endpoint with the same version.

**Sales tax (Stripe Tax).** Checkout always sends `automatic_tax[enabled]=true`, asks for the full billing address and lets businesses add a tax ID. Prices are tax-exclusive (tax is added on top, decided Nov 30, 2026). An existing Stripe customer gets `customer_update[address|name]=auto` (without it Stripe rejects automatic tax when the customer has no address). Tax codes: plans, extra people and the offer `txcd_10103001` (SaaS, business use); assisted setup `txcd_20120001` (SaaS implementation and setup, optional). Stripe only collects tax where a registration exists: without one it charges $0 tax and shows no error.

"Manage billing" (Edge Function `portal-facturacion`) opens Stripe's billing portal: change card, invoices, cancel. It shows on **My plan** (where Stripe Checkout returns) and at the top of **Compare plans**, once the company has a Stripe customer (`facturacion` from `routero_mi_plan` / `routero_catalogo_planes`; migration `20261201000200`). Web only, never in the native apps.

## Cancelling: the rule

Leaving has to be as easy as signing up. This holds from the first charge on, whatever a tool, a template or a growth idea suggests. Tests: `app/tests/e2e_billing.mts`, `app/tests/test_stripe.js`.

| Rule                                       | How it is met                                                                                                                              | Check                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| Found without searching                    | **Cancel subscription** on My plan, beside Manage billing, same size and style                                                             | `e2e_billing.mts`       |
| Few steps                                  | One tap, then one Stripe page that confirms (`flow_data[type]=subscription_cancel`)                                                        | `test_stripe.js`        |
| Online, with no call, email or chat needed | Stripe's page does it alone                                                                                                                | Try it with a test card |
| No question before cancelling              | The app asks nothing. Stripe's reason survey, if switched on, is optional                                                                  | Dashboard, below        |
| No guilt                                   | No "are you sure you want to lose…", no hidden or grey exit, no countdown                                                                  | Review by eye           |
| Retention offers                           | None (Matías, Dec 27 2026). If he ever wants one: a single honest offer, beside an equally visible button that cancels. Never a second one | Dashboard, below        |
| Says what happens                          | Access until the end of the paid period, then read-only with export; My plan shows the end date                                            | `e2e_billing.mts`       |
| Pausing                                    | Not offered: there is no pause in the database                                                                                             | —                       |

**Before the first charge, in Stripe → Settings → Billing → Customer portal:** cancellation on, at the end of the period; **retention coupon off**; cancellation reasons off, or on and optional. Then cancel once with a test card, on a phone, and count: My plan → Cancel subscription → confirm.

**Notices to send** (the strictest state rules we know of, California's, used as the floor everywhere: Matías, Dec 27 2026):

- The Distribution offer lasts 2 months, over 31 days, so it needs a notice 3 to 21 days before the full price starts, with the price and how to cancel. Stripe's "Send emails about expiring trials" covers the timing (7 days before); check that its text says how to cancel.
- Yearly plans: a notice 15 to 45 days before each renewal. Stripe's upcoming-renewal email has a configurable number of days: set 30.
- Every plan: a reminder once a year with the price, how often it is charged and how to cancel.
- A price change: a notice 7 to 30 days before it applies.
- Keep the proof of consent for 3 years, or 1 year after the subscription ends if that is longer (`crear-checkout` already records the acceptances).

**What the law says, December 2026.** The federal "click-to-cancel" rule of 2024 is not in force: a court annulled it in July 2025, and in March 2026 the FTC only asked for comments on a new one ([Jones Day, May 2026](https://www.jonesday.com/de/insights/2026/05/ftc-revives-clicktocancel-rule-new-risks-for-subscription-businesses)). What does apply is ROSCA (clear terms, consent before charging, a simple way to stop) and the state automatic-renewal laws, with California's as the strict reference ([Cooley, June 2025](https://www.cooley.com/news/insight/2025/2025-06-04-california-automatic-renewal-law-amendments-take-effect-on-july-1-2025)). These laws are written for consumers and Routero sells to businesses; following them anyway costs little. This is not legal advice: a lawyer confirms it before billing is switched on.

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
5. **Webhook** in Stripe → Developers → Webhooks → endpoint `https://<project>.supabase.co/functions/v1/stripe-webhook`, API version `2026-11-18.endive`, events `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`, `radar.early_fraud_warning.created`. Then `supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_…`. The webhook also uses `STRIPE_SECRET_KEY` (the restricted key) to read payments / invoice payments and to cancel a subscription after a full refund. Also enable the **Customer portal** in Stripe settings (allow card update, invoices, cancel at period end).
   5b. **Emails the Terms promise** (checked in Stripe's docs on Nov 25, 2026):
   - Renewal reminders: Settings → Billing → "Email notifications and customer management" → turn on **"Send emails about upcoming renewals"**, and under "Prevent failed payments" → "Upcoming renewal events" set the days before renewal to **at least 15** (Terms §5 promises this for yearly plans). Only works for subscriptions charged automatically, which is what Checkout creates. [docs](https://docs.stripe.com/billing/revenue-recovery/customer-emails)
   - Receipts: Settings → Business → Customer emails → Payments → **"Successful payments"** and **"Refunds"**. [docs](https://docs.stripe.com/receipts)
   - Failed payments: Revenue recovery → Emails → **"Send emails when card payments fail"**.
   - Customer portal: Settings → Billing → Customer portal (dashboard.stripe.com/settings/billing/portal): keep **Payment methods**, **Invoice history** and **Cancel subscription** on, with cancellation at the end of the billing period. [docs](https://docs.stripe.com/customer-management/configure-portal)
   - Refunds go back through Stripe (Payments → the payment → Refund).
     Manual duties the documents also promise: tell an owner before adding extra people to the next charge, and when a business or account that paid by card is deleted, cancel its subscription and delete its customer in Stripe (Privacy §8).
6. **Switch on**, as the operator: `select public.routero_operador_pagos(true);` (or `false` to switch off). Test with Stripe's test cards (4242 4242 4242 4242), a declined card, a repeated webhook, and cancelling from the portal.
7. **Go live**: same steps with live keys (`sk_live_…`, a live webhook secret and live price ids). Before charging real customers:
   - [x] Terms and Refund policy updated for online card payments and published (`app/legal/config.json` → `publicado: true`, version 2026-11-25, Nov 25, 2026).
   - [ ] Sales tax decision with an accountant (NY and PA tax SaaS; NJ generally does not). Then in **live** Tax Settings: full head office address, preset tax code `txcd_10103001`, default tax behavior exclusive, and a registration for each state where Routero must collect (sandbox registrations do not carry over).
   - [ ] Use a **restricted key** (`rk_live_…`) instead of `sk_live_…` in `STRIPE_SECRET_KEY`: write on Checkout Sessions, Customer portal, Customers and Subscriptions; **read on Invoices** (the webhook looks up which invoice a refunded charge paid).
   - [ ] `pagosHabilitados: true` in `venta/config.json` and `app/legal/config.json` so the public site and legal texts say online payment is available.

## Tests

- `app/tests/test_stripe.js` (Node): signature, event summaries (old and new invoice shapes), checkout session, CORS/JWT/errors, portal, webhook retries.
- `supabase/tests/test_stripe.sql`: prices and founding plans, switch, permissions, consents, own plan, extra people, webhook idempotency and effects, and the new-customer offer (eligibility, ledger, deletion, operator RPC).
- `app/tests/e2e_billing.mts`: preview unchanged while off; live checkout with simulated functions (consents, yearly, Stripe-only redirects, portal, return notice).

## New-customer Distribution offer (approved Nov 25, 2026; tables `routero_private.ofertas` / `ofertas_canjeadas` in the consolidated schema file; originally migration `20261125000300_routero_oferta_distribucion`)

US$69 PER MONTH instead of US$99 for the first two months of Distribution (up to 7 people): US$138 paid once up front covers both months; then US$99/month renews automatically unless the owner cancels. Taxes and extra people are separate. The free trial stays free and optional. Status: **built, switched off** until you do the steps below.

### How it works

- On the billing screen (web app only, never in the iPhone/Android apps), an owner of an eligible business choosing Distribution + Monthly sees the offer checkbox (on by default). The server decides eligibility; the browser only asks.
- The Checkout Session is a normal monthly subscription for Distribution plus a one-time line with the offer price (US$138 = 2 × US$69), and `trial_end` set to two calendar months from now. Stripe charges one-time lines right away and starts the US$99 monthly billing at `trial_end`.
- If the business has more than 7 active people, the extra people for those two months are added as a one-time line (monthly extra price x 2, per person); from the third month they bill at the normal monthly extra price.
- Promotion codes are not offered on an offer checkout (Stripe cannot combine them with this setup).
- Because of `trial_end`, Stripe shows the subscription as **trialing** for the first two months. The webhook handles it: the US$138 invoice activates the plan until `trial_end` and records US$138 as the payment; the first US$99 invoice extends it.

### Setup (once)

1. In Stripe (test mode first), create a **one-time** Price of US$138 on a product named "Distribution - first 2 months (new customers, US$69/month)". Copy the `price_...` id.
   - Sandbox: done Dec 3 2026 — `price_1UimzqABcoUjDmhEhLyacvOi` (lookup key `routero_oferta_distribucion_2m_69xmes`, product `routero_distribucion_oferta_2m`), registered on the offer in routero-pruebas; the old US$69 price `price_1UhiLY…` is archived. Live mode needs the same price again.
2. The Distribution plan must already have its monthly (and extra-person monthly) Stripe prices (step 3 above).
3. As the operator, in the SQL editor: `select public.routero_operador_oferta('distribucion-2m-69','price_...',true);` (use `false` as the third value to switch the offer off; the price id is kept).
4. In Stripe, turn on the **trial-ending reminder email** (Settings > Billing > Subscriptions and emails: "Send emails about expiring trials"), so customers are warned before the first US$99 charge. In the Customer portal settings, allow customers to **cancel subscriptions** (also during the trial).
5. Test with test cards: an eligible new business pays US$138 today and Stripe shows `trialing` until two months later; a second business of the same account sees no offer.

### Eligibility rules (enforced in the database, not in the browser)

The offer is shown and accepted only when all of these hold:

- the offer is active and has its Stripe price, and online payments are on;
- the business has never had a paid subscription (no recorded payment, no Stripe subscription); a free trial does not count against it;
- the business is not on a founding plan (`*-fundador`), and the checkout is Distribution, monthly;
- neither the signed-in user nor the business creator (account or normalized email) has used the offer before;
- no other business created by the same person has a paid history.

"Once per business, even if deleted or recreated": when the checkout completes, the server stores one-way hashes (account and normalized email, no readable email) in `routero_private.ofertas_canjeadas`. That table is never cleared by company or account deletion; only the link to the deleted company is removed. Privacy Policy section on the offer says so, and keeps the record as long as the free-trial fingerprints.

### Limits to know

- The ledger is written when `checkout.session.completed` arrives. If a customer pays and the webhook is delayed, they could start a second checkout meanwhile; the second would also be treated as new until the first event is processed.
- A business that cancels during the two months keeps access until the paid period ends (Stripe cancellation at period end); no refund of promotional time except as the Refund policy says.
- Legal text is published (version 2026-11-25, `app/legal/config.json`); payment switches are unchanged.
