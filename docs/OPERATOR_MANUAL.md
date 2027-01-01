# Routero — Operator Manual

Last updated: Nov 25, 2026 · Live version: [Routero — Operator Manual](https://claude.ai/artifact/HcNe7vF1n9hWiV67AkYCTS) · Internal: do not publish.

## Purpose and scope

This manual is for the Routero operator: Matias Velasquez, who runs Routero as an individual, plus anyone he later authorizes. It covers running the service for all customer companies: accounts, plans, payments, releases, support and incidents. How companies use the app is in the [User Manual](USER_MANUAL.md).

**Ground rules**

- **Customer data is the customer's.** The operator looks at a company's data only to give support it asked for, or to fix a security problem.
- **La Popular's data is confidential.** Its prices, catalog, customers, phone, email and receipt notes never go into the published app, demos, screenshots or store listings. Demos use made-up sample data only.
- **Operator access stays narrow.** Only routero.support@gmail.com is registered as operator. Add another operator only on purpose, and remove them when they no longer need it.
- **Public materials name the operator only as "Matias Velasquez"**, with no city or ZIP.
- **Payments happen only on the website.** The iOS and Android apps never show prices, plans or buy buttons.
- **The pilot Supabase project is never touched.** No migrations, no pushes.

## System map

```mermaid
flowchart TB
  gh["GitHub: VBonsai7/routero<br/>Push test to prod with green tests"] --> cf["Cloudflare Pages<br/>Hosts the site and the app"]
  gh --> cm["Codemagic<br/>Builds the iOS and Android apps"]
  cf --> site["Sales website<br/>routerodispatch.com"]
  cf --> app["Web app<br/>app.routerodispatch.com"]
  cm --> native["iOS and Android apps<br/>No prices or purchases inside"]
  site -- "sign-up / sign-in links" --> app
  app --> sb["Supabase routero-pruebas<br/>Sign-in, database, photos, Edge Functions"]
  native --> sb
  sb <--> stripe["Stripe<br/>Checkout, billing portal, webhook"]
```

A push to `prod` on GitHub publishes the sales website and the web app through Cloudflare Pages; Codemagic builds the store apps. All apps sign in and sync through Supabase, and Stripe handles card payments.

| Piece                        | Where                                                         | Account                          |
| ---------------------------- | ------------------------------------------------------------- | -------------------------------- |
| Sales website                | routerodispatch.com                                           | Cloudflare Pages                 |
| Web app                      | app.routerodispatch.com                                       | Cloudflare Pages                 |
| Domain and DNS               | routerodispatch.com                                           | Cloudflare                       |
| Code and tests               | github.com/VBonsai7/routero (private)                         | GitHub                           |
| Database, sign-in, functions | Supabase project `routero-pruebas` (ref fixeyuiplrixbinauwlg) | Supabase                         |
| Pilot database               | Supabase ref dmvcnhnuklhkujtlykjv                             | Supabase — never touched         |
| Payments                     | Stripe                                                        | Stripe (individual account)      |
| iOS builds                   | Codemagic                                                     | Personal Apple Developer account |
| Android                      | Google Play                                                   | Personal Google Play account     |
| Support and operator login   | routero.support@gmail.com                                     | Gmail                            |
| Work log                     | Notion "Bitácora Claude ↔ ChatGPT"                            | Notion                           |

## Routero admin panel

Routero admin is where the operator manages every company's subscription. Operator rights live in a private server table (`routero_private.operadores`), and every admin action checks that table, so nobody else can use the panel even if they find it.

**Open it**

1. Sign in at app.routerodispatch.com as routero.support@gmail.com.
2. Tap your account at the top and choose **Routero admin**. If you just got operator rights, reload the app once.

**What you see:** every company with its plan, status, people, and last activity.

| Action                             | When to use it                                                                                                                                                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Change subscription / extend trial | Upgrades or downgrades by email; assigning a founding price; giving a prospect a few more days                                                                                                       |
| Grant free trial                   | A company shows the line "no free trial" (denied: the account already used its trial, or its network reached 5 trials in 30 days). Starts a 7-day trial; a manual exception, recorded in its history |
| Change status                      | Activate, set read-only, or mark cancelled                                                                                                                                                           |
| Record manual payment              | Customer paid outside Stripe (for example during the pilot)                                                                                                                                          |
| Suspend / reactivate               | Abuse, a security problem, or a resolved dispute. Suspend only as much as needed                                                                                                                     |
| Manage plans                       | Edit plan prices, included people, extra-person price and Stripe price ids                                                                                                                           |
| Online payments switch             | Turns card payments on or off for everyone. Off by default                                                                                                                                           |

Every change asks for confirmation and leaves an audit row.

**Adding another operator**

Only from the Supabase SQL editor, for an account that already exists:

```sql
insert into routero_private.operadores(usuario_id, activo)
select id, true from auth.users where lower(email) = '<their email>'
on conflict (usuario_id) do update set activo = true;
```

To remove one, set `activo = false` for that user.

## Plans, pricing and payments

Card payments run through Stripe and stay **off** until the operator turns them on in Routero admin. Until then, payment is arranged directly with the customer. Plan data lives in `venta/data/planes.json` (generated from the schema file `supabase/migrations/20261125000500_routero_esquema.sql`): trial 7 days on Distribution with no card; grace period 7 days on every plan.

| Plan                      | Monthly | Yearly (10 months) | People | Founding price (first 10 companies) |
| ------------------------- | ------- | ------------------ | ------ | ----------------------------------- |
| Essential                 | $49     | $490               | 3      | $39                                 |
| Distribution              | $99     | $990               | 7      | $69                                 |
| Business                  | $179    | $1,790             | 15     | $119                                |
| Extra person              | $15     | $180 (12 × $15)    | —      | $10 / month, $120 / year            |
| Assisted setup (one time) | $99     | —                  | —      | —                                   |

- **Extra people on yearly plans** cost 12 × the monthly rate ($180, founding $120): plans get two months free on yearly billing, extra people don't (Matias, Dec 2 2026).
- **Founding prices** are hidden plans. Assign one in Routero admin → Change subscription; the company then sees it as "Your price". It lasts while the subscription stays active without a break.
- **New-customer offer:** Distribution at $69 per month for the first 2 months ($138 total), then $99/month; new customers only (a business whose creator or email already has a recorded payment does not qualify). Applied automatically at Stripe checkout.

**How a payment flows**

1. The owner picks a plan in My plan and ticks Terms, Privacy and auto-renewal.
2. The `crear-checkout` function checks permission, plan and consents, then opens a Stripe Checkout page.
3. Stripe charges the card and calls the `stripe-webhook` function (signature checked; each event processed once).
4. `invoice.paid` activates the plan until the end of the paid period. `customer.subscription.deleted` sets the company to read-only; data is kept.
5. **Manage billing** (`portal-facturacion`) opens Stripe's portal for card changes, invoices and cancellation.

**Turning payments on (one time)**

1. Open a Stripe account as an individual and start in test mode.
2. Create a monthly and a yearly price for each plan, plus extra-person prices and the one-time assisted-setup price.
3. Paste each `price_…` id into its plan in Routero admin → Manage plans.
4. The three functions (`crear-checkout`, `portal-facturacion`, `stripe-webhook`) are already deployed and answer 503 "not configured" until the keys exist. Set the secrets (redeploy only after changing a function):

   ```bash
   supabase secrets set STRIPE_SECRET_KEY=sk_test_… ROUTERO_APP_URL=https://app.routerodispatch.com
   ```

5. In Stripe → Developers → Webhooks, add `https://<project>.supabase.co/functions/v1/stripe-webhook` with the events `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`.
6. Turn on Stripe's payment and receipt emails, and the 15-day reminder for yearly renewals.
7. Pay with Stripe's test card end to end, then switch to live keys and turn payments on in Routero admin.

Full steps are in [`venta/PAYMENTS.md`](../venta/PAYMENTS.md).

**Refunds**

- Monthly: cancel anytime, effective at the end of the paid period; no partial-month refunds unless the law requires it or Routero was down for a long time by our fault.
- Yearly: full refund if cancelled within 14 days of the yearly charge; after that, no refund but access continues to the end of the year.
- Assisted setup: full refund within 14 days if onboarding hasn't been completed.
- Billing errors are always refunded. Refunds go back to the card through Stripe and take 5–10 business days.
- Answer refund requests within 10 business days.

**Manual duties Stripe doesn't do:** warn an owner before charging for extra people, and when a company that paid by card is deleted, cancel its subscription and delete the customer in Stripe.

## Releasing changes

There are only two branches: `prod` (what's live) and `test` (where everyone works). No pull request per change: people commit straight to `test`. Pushing `test` to `prod` publishes the app and the sales site automatically on Cloudflare Pages.

1. **Work on `test`.** `git checkout test && git pull --rebase`, commit there, `git pull --rebase` again before `git push`. Never push to `prod` directly. Check the Notion log first so two people don't edit the same files at once.
2. **Change.** All UI text goes through `LP.t('key')` with the key in both `app/public/js/i18n/en.js` and `es.js`. No La Popular names, prices or data in generic code; no real company's data in this public repository (the tests use an invented company in `app/tests/test-data/`).
3. **Test locally.** `node app/tests/run.js` and `node venta/tests/run.js` for logic; `PGTZ=UTC bash supabase/tests/sql.sh` for database tests; then build with `node app/build.js` and check `app/dist/index.html` stays under 1.5 MB.
4. **Push to `test`.** CI (`.github/workflows/pruebas.yml`) runs logic, PostgreSQL and the full Chrome walkthrough on every push. Cloudflare publishes `test` at its fixed preview address, https://test.routero-wws.pages.dev.
5. **Release** when Matías decides and `test` is green: `git push origin test:prod`. Claude is authorized to do this when asked.
6. **Database changes go live separately.** Releasing updates the app only. New migrations in `supabase/migrations` and Edge Functions must be applied to the right Supabase project.
7. **Log it** in the Notion page "Bitácora Claude ↔ ChatGPT": branch, files, result.

**Migration rules**

- Always a new file with a unique, later version number. Check `test` for the latest number.
- Never edit a migration that was already applied.
- Additive first: add the new column or table, migrate, and only later remove the old one.

**Rolling back**

In Cloudflare Pages, open the project's deployments and roll back to the last good one; that takes effect in about a minute. Then revert the bad commit on `test` and push `test` to `prod` again so `prod` matches. A database migration cannot be rolled back this way: write a new migration that undoes it.

**Native apps**

iOS builds run on Codemagic (no Mac needed). Store listings and the checklist live in [`native-app/STORES.md`](../app/native-app/STORES.md) and [`app/native-app/STORE_LISTING.md`](../app/native-app/STORE_LISTING.md). Store screenshots use sample data only.

## Customer support

All support goes through **routero.support@gmail.com**. Act only on requests sent from the account email of the company's owner, and never ask for or accept passwords or card numbers.

**Onboarding a new company**

1. The owner signs up at routerodispatch.com → Start free trial (one trial per account for life; at most 5 trials per network in 30 days, so a shared office or phone network is not blocked). If a company was denied a trial, open Routero admin and press **Grant free trial** on it (see below).
2. If they bought assisted setup: walk them through the wizard, brand, modules and profiles, and import their products and customers from CSV.
3. If they get a founding price, assign it in Routero admin → Change subscription.
4. Help them pair the printer and print a test receipt.
5. Before the trial ends, check in and point them to My plan.

**Common requests**

| Request                                                       | What to do                                                                                                                                                                                                       |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Locked out / forgot password                                  | Point them to the reset link on the sign-in screen. Never reset by hand.                                                                                                                                         |
| Owner left the company                                        | Verify identity carefully before changing who can manage the team.                                                                                                                                               |
| More time to decide                                           | Routero admin → Change subscription / extend trial.                                                                                                                                                              |
| Company has no free trial (read-only, "no free trial" banner) | Routero admin → find the company → **Grant free trial** → confirm. It starts a 7-day trial and keeps no other changes; the button only appears for companies that were denied a trial and never had a paid plan. |
| Paid outside Stripe                                           | Routero admin → Record manual payment.                                                                                                                                                                           |
| Wants to cancel                                               | Manage billing, or cancel for them in Stripe; access lasts to the end of the paid period.                                                                                                                        |
| Refund                                                        | Apply the refund rules in Plans, pricing and payments; refund in Stripe.                                                                                                                                         |
| Export data                                                   | Settings → export to CSV; it works even when read-only.                                                                                                                                                          |
| Delete company                                                | Owner uses Delete company in Settings. If they paid by card, also cancel and delete them in Stripe. Data is removed within 30 days and from backups within a further 30.                                         |
| Printing problem                                              | Bluetooth receipt printers use Star PassPRNT; regular or Wi-Fi printers use System printer.                                                                                                                      |

Reply to every email within 2 business days, and to refund requests within 10.

**Support hours.** Email routero.support@gmail.com: any time; we reply within 2 business days (10 for refunds). Calls, SMS or WhatsApp: Monday to Sunday, 8 am to 11 pm (ET). No phone number is published yet; add it here, on the website and in the app when one is chosen.

## Security and incidents

**Secrets**

- No secrets in the repo, ever. Stripe and other keys live only in Supabase secrets.
- Only the public (publishable) Supabase key goes in the app, and it comes from the build environment (`ROUTERO_SUPABASE_URL` / `ROUTERO_SUPABASE_KEY` in Cloudflare Pages and Codemagic), not from the repository. The service-role key never leaves the server.
- Turn on two-factor sign-in for GitHub, Supabase, Cloudflare, Stripe and routero.support@gmail.com.
- Each company's data is isolated by row-level security; every write goes through server functions that check the person's profile permissions.

**Backups**

Supabase does **not** back up our database: production is on its Free plan, which has no backups (this manual said otherwise until Dec 28, 2026). Our own backup is `herramientas/backup.js`.

> **Running since Jan 1, 2027.** The first copy of the live database (50 tables, 6 files) restored with 1,108 checks equal.

_What it does._ Every day at 1 PM, or as soon as the PC is on, Matias's Windows PC saves one encrypted file with the whole database, the accounts with their passwords (hashed), and the photos, signatures and logos, in `D:\Routero Backup\Database` (Matias: his PC, not a private GitHub repository, Dec 28; on disk D, Jan 1). Then it restores the file on a throwaway database and compares every table, function and permission. If anything fails, a window says so. `C:\Users\<user>\Routero backup\last-run.txt` says how the last run went; the scripts and the encrypted secrets are in that folder too, so a run without disk D can still say that it failed. On days when the PC stays off or disk D is not connected there is no copy.

_Thirty days, no more._ Each file is deleted after 30 days, because the Privacy Policy promises that deleted data leaves the backups within that time. Don't keep copies for longer, and don't move the folder into Dropbox or OneDrive: they keep deleted files for a while.

_Not in it:_ open sessions (people sign in again), Vault secrets, Edge Function secrets, and the Auth settings and email templates.

_Setting it up_ (once, or again if a password or key changes). The PC needs Node 20 or newer and PostgreSQL 17 or newer. Put the files that `herramientas/README.md` lists in one folder and double-click `Set up Routero backup.cmd`. It asks for:

| What              | Where it comes from                                                                                                                                                                             |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connection string | Supabase → `routero-produccion` → Connect → Session pooler, as it is                                                                                                                            |
| Database password | Matias's. If it is lost: Database → Settings → Reset database password (the app doesn't use it)                                                                                                 |
| A secret key      | Supabase → `routero-produccion` → Settings → API keys → a new secret key called `backup`. It opens everything on the server: if the PC is lost, delete it there and reset the database password |

It then makes the first backup and shows a **passphrase**: save it in the password manager. Windows keeps a copy that only that user on that PC can read; without the passphrase, no backup opens anywhere else.

_Changing the passphrase._ Delete `secrets.xml` in `C:\Users\<user>\Routero backup` and open the setup again: it makes a new passphrase and a new copy. Older copies still open with the old passphrase only; delete them if the reason was that someone saw it.

_Backing up right now_ (before a risky migration): Windows Task Scheduler → `Routero backup` → Run, and look at `last-run.txt`.

_Restoring._ Always into a **new, empty** Supabase project; the script refuses one that has data, so it can't overwrite anything.

1. Create the project (same region, PostgreSQL 17) and turn on the `pg_cron` and `pg_net` extensions. If production still answers, stop people from using it first: what they save after the backup is not in it.
2. Take the newest file in `D:\Routero Backup\Database` and the passphrase.
3. On that PC, or any computer with Node 20 and PostgreSQL 17 or newer, set the four variables named at the top of `herramientas/restore-backup.js` and run `node herramientas/restore-backup.js FILE --into-project`. The database goes in whole or not at all.
4. By hand, with what the script prints at the end: the daily deletion job, the two Vault secrets (`app/public/js/DELETE_ACCOUNT.md`), the Edge Functions and their secrets, and the Auth settings (addresses, SMTP, captcha, email templates).
5. Delete again every company and account deleted after the date of the backup: they come back with it.
6. Point the app at the new project (`ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY` in Cloudflare Pages and Codemagic) and publish.

**When something breaks**

1. **Confirm it.** Reproduce it on app.routerodispatch.com and check Supabase logs and Cloudflare deployments.
2. **Stop the damage.** If the last release caused it, roll back in Cloudflare Pages. If payments misbehave, turn off the payments switch in Routero admin. If an account is compromised, suspend that company and rotate the affected keys.
3. **Fix forward** with a commit on `test` and green tests, as in Releasing changes.
4. **Tell affected customers** by email what happened, what data was involved, and what they should do. If personal data was exposed, follow the notice duties in the Privacy Policy and applicable law, and get legal advice.
5. **Write it down** in the Notion log: date, cause, fix, and how to stop it happening again.

Remember: the web app is online only (nothing is kept on the device), so during a server outage nobody can sell until it is back. A change made just as the connection dropped waits in that tab and goes out when the connection returns; tell users not to close the tab while the chip shows pending changes.

## Routine checklists

**Daily (10 minutes)**

- [ ] Read and answer routero.support@gmail.com
- [ ] Check Stripe for failed payments and disputes
- [ ] Glance at Supabase logs for errors

**Weekly**

- [ ] Review Routero admin: trials ending, read-only companies, inactive companies
- [ ] Check that Cloudflare deployments and the last CI runs are green
- [ ] Update the Notion log
- [ ] Run Supabase's security and performance advisors

**Monthly**

- [ ] Reconcile Stripe payouts with paying companies in Routero admin
- [ ] Check extra-person counts and warn owners before charging for them
- [ ] On Matias's PC, check that `Routero backup\last-run.txt` says OK with a recent date (it proves that day's file restores) and that the passphrase is still in the password manager
- [ ] Update dependencies and re-run the full test suite
- [ ] Review who has access to GitHub, Supabase, Cloudflare, Stripe and the operator panel

**Before each yearly renewal**

- [ ] Make sure the 15-day renewal reminder went out

## Open items to verify before launch

Labels, trial and grace values in both manuals were checked against the code on Nov 25, 2026.

- [ ] Re-check manual labels after any change to UI text (last checked against `app/public/js/i18n/en.js` on Nov 25, 2026)
- [ ] Confirm the trial (7 days on Distribution, no card) and the 7-day grace period are the values you want to launch with
- [x] `prod` runs on the production Supabase project `routero-produccion` since Dec 19, 2026 (`test` stays on `routero-pruebas`)
- [ ] Set up Stripe in test mode, run a full test payment, then go live (steps in Plans, pricing and payments)
- [ ] Activate the published legal documents (version 2026-12-27) on the server: run `app/legal/activar-legales.sql` in the Supabase SQL editor, then set `aceptacionServidor: true` in `app/legal/config.json`
- [ ] **Hard requirement:** in Supabase → Authentication → Providers → Email, **Confirm email must be ON**. Invitations are matched by the confirmed email of the signed-in person; with confirmation off (auto-confirm), anyone who registers someone else's address would see that address's invitations. The server also refuses to list or accept invitations while `email_confirmed_at` is empty, but only Confirm email makes that field mean something.
- [ ] Fix GitHub billing / spending limit so GitHub Actions runs CI again
- [ ] Ask an accountant about sales tax: New York and Pennsylvania tax this kind of software; New Jersey generally doesn't
- [x] Confirm the old `routero.netlify.app` site, which still had La Popular's data, is taken down (done Nov 23, 2026: all Netlify sites deleted)
- [ ] In Supabase → Authentication → URL Configuration, confirm Site URL `https://app.routerodispatch.com` and redirect `app.routero://**`
- [ ] Test on a real iPad and phone: sign in, sell, see the sale on a second device, print with Star PassPRNT and with System printer, deliveries with signature, what happens when the signal drops mid-sale
- [ ] Agree on support response times (this manual suggests 2 business days for email, 10 for refunds)
- [ ] Add screenshots to the User Manual using sample data only
