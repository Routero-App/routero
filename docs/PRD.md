# PRD — What Routero is

Product document. It describes the Routero that exists today on `test`, taken from the code. The questions the code did not answer
were decided on Dec 18 2026 (section 9). For how it is built: [`ARCHITECTURE.md`](ARCHITECTURE.md); for step-by-step use:
[`USER_MANUAL.md`](USER_MANUAL.md).

## 1. In one sentence

Routero is a sales, collections and delivery app for **small wholesale distributors**: the salesperson takes the order and prints
the receipt, dispatch builds the truck routes and the driver delivers, collects and gets a signature; the owner sees everything and
collects at the end of the month. It is sold as a monthly or yearly subscription at `routerodispatch.com`.

## 2. For whom

| Who                       | What they do in Routero                                            | Evidence                                                       |
| ------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------- |
| Distributor owner         | Sets up the company, invites the team, sees reports, pays the plan | profile template `dueno` (`perfiles_plantilla_check`)          |
| Dispatch                  | Builds routes and trucks, inventory, collects payment on any sale  | template `despacho`, `app/public/js/26-deliveries.js`          |
| Salesperson               | Point of sale, customers, quotes; sees their own sales             | template `vendedor`, scope `propias_dia` / `propias`           |
| Driver                    | Sees only their routes, delivers, collects and gets a signature    | permission `ruta:ver_propias`, `app/public/js/DRIVER_ROUTE.md` |
| Routero operator (Matías) | Internal panel: companies, plans, manual payments, granting trials | `routero_private.operadores`, `LP.pantallas.operador`          |

Starting market: beverage, grocery, disposables and bakery distributors in the US (templates in `app/data/plantillas/*.json`; USD
currency in `routero_private.planes`). The pilot was a distributor in Philadelphia. **Decided:** the US first; English is the
default language (as the app already starts, `e2e_language.mts`) and Spanish is a complete language, not a half translation: every
new text ships in both.

## 3. What problem it solves

It replaces the generic tablet POS plus paper: orders, thermal receipts, routes, partial payments and customer balances in a single
system shared by the whole team, with per-person permissions. **Decided:** the number one problem is **knowing who owes how much
and collecting it**: order → receipt → payment → balance. It is what every plan has (Essential has no deliveries); routes and
delivery are the second step (Distribution). Between two similar jobs, the one that improves that cycle wins.

## 4. Main flows (end to end)

1. **First receipt, without an account.** Sales website → "Make my first receipt" → `app.routerodispatch.com/?probar=1` → Point of Sale
   with made-up products, in that tab's memory only (`15-guest.js`). "Save my work" opens sign-up and, once the person has signed in in
   that same tab, moves their own customers, products, sales and payments to the company.
2. **Sign-up.** "Start free trial" (`/?crear=1`) or "Save my work" → email and the two legal boxes (`15-login.js`, `09-legal.js`) → the
   link in the email proves the mailbox → choose the password (`15-password.js`) → create the company → first-time wizard: business type, brand, modules, products (`14-wizard.js`). A 7-day free
   trial of the Distribution plan with no card (`20261127000200_routero_prueba_7_dias.sql`), one per account and with a per-network
   limit (`20261205000300_routero_prueba_opcion_c.sql`).
3. **Team.** The owner invites by email with a profile; the invitation is accepted with the confirmed email
   (`20261205000800_routero_invitacion_por_correo.sql`). Editable profiles with permissions from the catalog (`06-permissions.js`).
4. **Sale.** Point of sale (`21-pos.js`): customer → presentations → quantities → price (list, special per customer or changed with
   permission) → confirm → ticket number from the server → thermal receipt (`receipt.js`, Star PassPRNT, the system printer or, in the Android app, straight to the Bluetooth printer).
   Quotes, editing and voiding with a reason (`22-sales.js`).
5. **Delivery.** Dispatch builds the day's route per truck and driver, with ordered stops (`26-deliveries.js`); the driver sees
   their route, marks it delivered or an issue, takes a photo and gets a signature (`11-common.js` `firma()`).
6. **Collection.** Partial or full payments per sale, with their own receipt and voiding (`27-payments.js`); balance per customer
   (`23-customers.js`). There is no customer credit: a payment cannot exceed what the tickets owe
   (Matias, 2026-12-21), and voiding a sale voids its payments, which the voided ticket still lists. A payment's receipt shows
   the balances of that moment and what is left on each ticket.
7. **Control.** Home with indicators (`20-home.js`), reports (`30-reports.js`), inventory with receipts, adjustments and returns
   (`25-inventory.js`), CSV import (`29-import.js`).
8. **Plan payment.** Settings → Plan: compare plans and pay with Stripe Checkout; Stripe billing portal (`18-subscriptions.js`,
   `19-billing.js`, Edge Functions `crear-checkout`, `portal-facturacion`, `stripe-webhook`). If the plan expires, the company
   becomes **read-only** after the grace days; data is never deleted for non-payment (`app/public/js/SUBSCRIPTIONS.md`).
9. **Leaving.** Delete the account or the company with a typed phrase, also from a public page (`17-account.js`,
   `app/public/js/DELETE_ACCOUNT.md`).

## 5. What exists today

**Works (with tests in CI):** everything in point 4, multi-company with Supabase, profiles and permissions, brand and vocabulary per
company (`05-brand.js`, `05-customization.js`, `28-customize.js`), custom fields (`28-fields.js`), dispatch bases
(`27-bases.js`), private photos in Storage (`08-photo-storage.js`), English and Spanish (`03-i18n.js`), per-person accessibility
settings (`18-accessibility.js`), a bilingual 40-page sales website without JavaScript (`venta/`).

**Built but switched off:** Stripe billing. The app shows it only as a preview while the server answers `pagos_habilitados=false`
(`routero_private.pagos`, `19-billing.js` line 1); the website has `pagosHabilitados: false` (`venta/config.json`).

**Half done:**

- Native iOS/Android app (Capacitor + Codemagic, `app/native-app/`): it builds, it is not published in the stores. The native app
  shows no prices or purchases.
- Working without internet: the web app is **online only** (everything is saved on the server at once, `01-store.js`). Offline use
  is planned for the native apps and does not exist yet.
- CAPTCHA (Turnstile): on in production, off in `test` (see [`SECURITY.md`](SECURITY.md)).

**Retired on Dec 20 2026:** "Delete everything" (`config:borrar`) no longer exists: no button, no permission on client or server,
no texts (rule 10; decided on Dec 18). The real path is "Delete company". The **backup** stays: exporting the company to .json and
CSV is a valid feature in an online app.

## 6. Plans (source: `venta/data/planes.json`, generated from the migrations)

| Plan         | People | Monthly | Yearly  | Extra modules                               |
| ------------ | ------ | ------- | ------- | ------------------------------------------- |
| Essential    | 3      | US$49   | US$490  | —                                           |
| Distribution | 7      | US$99   | US$990  | deliveries, zones, trucks                   |
| Business     | 15     | US$179  | US$1790 | the same as Distribution + priority support |

Extra person US$15/month; assisted setup US$99 once; hidden "founder" plans that the operator assigns; a welcome offer of US$69/month
for the first 2 months of Distribution (`20261203000800_routero_oferta_69_al_mes.sql`).

## 7. Out of scope

What the code leaves out on purpose:

- Tax invoicing or accounting: tax is a configurable percentage on the sale (`config:impuestos`), there is no accounting
  integration.
- An online store or orders placed by the distributor's own customers: only the company's team uses it.
- A chatbot or AI inside the app: it does not exist.
- Google Sheets / Google Drive: removed (`20261205000600_routero_sin_pedidos_hoja.sql`). The legal texts no longer name it since
  version 2026-12-26.
- Automatic route optimization or maps: a person sets the order of the stops.
- Purchases inside the native apps.

Nothing on this list comes in over the medium term unless Matías asks for it.

## 7.1 Non-negotiables (decided on Dec 18 2026)

1. A company never sees or touches another company's data.
2. Each person sees only what their profile and their scope allow; a driver, only their routes.
3. Money is exact (whole cents) and the server decides it, never the browser.
4. A confirmed sale or payment is never lost or applied twice.
5. The receipt says exactly what was saved.
6. Data is never deleted for non-payment: the company becomes read-only.
7. No real company data in the public repository.

Each one has its row in [`TESTING.md`](TESTING.md) §10.

## 8. Today and what comes next

- **Today:** an online web app for multiple companies. `prod` uses `routero-produccion` since Dec 19 2026 and `test` stays on
  `routero-pruebas` (`SECURITY.md` §6).
- **Should:** a separate Supabase project for production before having paying customers; billing switched on once the Stripe
  prices and the final legal texts exist (`venta/PAYMENTS.md`).
- **Decided order:** 1) a separate production Supabase project, 2) switch payments on, 3) native apps. Matías sets the dates;
  creating the project and changing where `prod` points need his explicit OK (rule 6).

## 9. Decisions of Dec 18 2026

Decided on Dec 18 2026 (Matías delegated the decision: "tus decisiones, adelante"). They are recorded here so they are not asked
again: market and language (§2), number one problem (§3), "Delete everything" and backup (§5), non-negotiables (§7.1) and the order
of what comes next (§8).
