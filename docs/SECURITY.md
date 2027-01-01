# Routero's security

The rules and the permission model. **This repository is public**: no secret values and no lists of exploitable flaws go here. A
security problem is reported privately to Matías (support email in `venta/config.json`), not in an issue.

## 1. Who gets in and how

- **Accounts:** Supabase Auth, **email + password** only. There is no Google, magic link, SMS, one-time codes or second factor
  (`app/public/js/15-login.js`).
- **Trying without an account (`/?probar=1`, `15-guest.js`):** made-up data in the tab's memory. No request to the server and nothing
  written on the device, so there is nothing to abuse or delete. The work moves to an account only from that tab and only after signing in
  there: typing an email never joins anything to an account.
- **Password after the mailbox:** sign-up asks only for the email; the password is chosen after opening the link. A database trigger
  (`20261227000100`) also erases, when an email gets confirmed, any password set before that: whoever typed somebody else's address in a
  form does not keep a key to the account. A user created by hand in Supabase already confirmed also has to use "Forgot my password".
- **Sign-up:** email confirmation through a link ("Confirm email" must be on in Supabase Auth; invitations depend on it). Password
  recovery: also through a link. The strength that `15-password.js` shows is only a local guide; Supabase Auth decides the policy.
- **Session:** in a browser it lives in the tab's `sessionStorage` (`15-login.js`): it dies when the tab closes
  and does not stay on the disk of a shared computer. The iPhone and Android apps keep it in the app's own `localStorage` until the
  person signs out (Matías, 2026-12-26), and Android's cloud backup is off. None of the company's data is stored on the device, except
  the picture of the last receipt shared from the app, in its temporary folder: erased on the next share, on opening the app and on
  sign-out (`17-native.js`).
- **Invitations:** by email, with a profile; they are accepted only if the session's confirmed email matches
  (`20261205000800_routero_invitacion_por_correo.sql`). There is no code or token to steal or forward.
- **Routero operator:** table `routero_private.operadores`; the `routero_operador_*` functions check it on the server. No operators
  are added without Matías (rule 4 of `AGENTS.md`).

## 2. What each role can see and touch

A **role** is a company **profile**: a list of permissions from the catalog (`app/public/js/06-permissions.js` =
`routero_private.permisos_catalogo`), a **sales scope** and a start screen. Factory templates:

| Template   | In short                                                                                                  |
| ---------- | --------------------------------------------------------------------------------------------------------- |
| `dueno`    | Everything, including team, profiles, plan and deleting the company                                       |
| `despacho` | Routes of any driver, trucks, inventory, payments; broad sales scope                                      |
| `vendedor` | Point of sale, customers, quotes; sees their own sales (`propias_dia` or `propias`)                       |
| `chofer`   | `ruta:ver_propias`: only their routes and the sales on those routes; delivers, collects, gets a signature |

The server defines each template's exact permissions (`routero_private.crear_plantillas`). The client **only hides** what a person
cannot do; **the server is the one that decides**.

## 3. How other people's data is protected

1. **Isolation per company.** Every row carries `empresa_id`; foreign keys are composite `(empresa_id, id)`, so nothing can point
   to another company. RLS requires an active membership on every read.
2. **The client does not write tables.** `authenticated` only has `SELECT` on `public`; every write goes through
   `security definer` functions with `search_path ''` that check membership, permission, plan module and scope again
   (`routero_private.exigir_permiso`). See [`DATABASE.md`](DATABASE.md) §6.
3. **Money is validated on the server:** whole cents, quantities > 0, amounts ≥ 0, paid ≤ total, tickets and receipts numbered by
   the server (`CHECK` constraints on `ventas`, `lineas_venta`, `pagos`).
4. **Routero billing:** the server decides the price and the plan (`routero_checkout_datos`); the payment status only changes
   through the Stripe webhook with a verified signature (`supabase/functions/_shared/stripe.mjs`) and idempotent events
   (`routero_private.stripe_eventos`). The card is typed only on Stripe's page.
5. **Photos:** private bucket `routero-fotos`, no public URL, limited size and types, path per company.
6. **User text:** escaped before it is shown (`LP.util.esc`), and rule 9 of `AGENTS.md` forbids new HTML in text.
7. **Browser:** strict CSP with no inline scripts or `unsafe-eval`, no CDN, `connect-src` only to the configured Supabase project
   (`app/herramientas/headers.js`); the sales website ships with `script-src 'none'` (`venta/build.js`).
8. **Account and company deletion:** typed confirmation, session check on the server, a queue with a lease, and legal evidence kept
   for 730 days (`app/public/js/DELETE_ACCOUNT.md`).
9. **Real data stays out of the repo:** no real company (customers, prices, photos, settings) is stored here; the tests use a made-up
   company (`app/tests/test-data/`). `privado/` is in `.gitignore`.

## 4. Where the secrets live (by name only)

| Name                                                                               | Where it lives                                                                               | Notes                                                                                                                                            |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ROUTERO_SUPABASE_URL`, `ROUTERO_SUPABASE_KEY`                                     | Cloudflare Pages variables (project `routero`), Codemagic, local `app/.env`                  | **Publishable** key: public by design. The build refuses secret keys (`env-config.js`, `esClaveSecreta`)                                         |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                                       | Edge Function secrets in Supabase                                                            | Never in the repo or in the browser                                                                                                              |
| `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_URL`                   | Supabase injects them into the Edge Functions                                                | `service_role` only on the server                                                                                                                |
| `ROUTERO_APP_URL`, `ROUTERO_TERMINOS`                                              | Edge Function secrets                                                                        | Configuration, not keys                                                                                                                          |
| `routero_borrado_worker`, `routero_borrado_url`                                    | Supabase Vault                                                                               | The deletion worker's token lives only in Vault                                                                                                  |
| `sal_usuarios`, `sal_ip`                                                           | `routero_private.secretos`                                                                   | Generated at random when migrating; closed even to `service_role`                                                                                |
| `ROUTERO_BACKUP_DB_URL`, `ROUTERO_BACKUP_STORAGE_KEY`, `ROUTERO_BACKUP_PASSPHRASE` | Matias's PC, `C:\Users\<user>\Routero backup\secrets.xml`, encrypted by Windows for his user | For the daily backup. The passphrase is also in his password manager. If the PC is lost: delete the `backup` key and reset the database password |
| iOS/Android signing credentials                                                    | Codemagic                                                                                    | Full inventory in the access list outside the repo (prompt 2)                                                                                    |

## 5. Rules that are never broken

1. No secret value in the repo, in a document, in a commit, in a screenshot or in the frontend. If one leaks: it is rotated and
   treated as compromised; deleting it from the file does not take it out of the history. CI enforces it on everything in git:
   `app/herramientas/verify-no-secrets.js` (test `test_no_secrets.js`) refuses `.env*` files (except `.env.example`), keys and
   certificates, and values shaped like secrets, without showing them. The history is covered by GitHub's secret
   scanning with push protection (on since Dec 20 2026) and by `node app/herramientas/verify-no-secrets.js --historial` (§7). Also, `.claude/settings.json` denies Claude reading `.env` and `privado/` and doing a
   `git push` to `prod` or a forced one (a second-level barrier; the `prod` rule on GitHub is what really blocks).
2. `service_role` and `sb_secret_` keys never reach the browser or a build variable.
3. Every access rule is implemented on the server (RLS or a function). Hiding a button is not security.
4. No change to Auth, roles, permissions, RLS, payments, DNS or data without Matías's OK (rule 6 of `AGENTS.md`).
5. The SQL security tests (`supabase/tests/test_security*.sql`, `test_findings.sql`) are not removed or weakened.
6. Tests never touch a real server: Supabase and Stripe are simulated; the SQL ones run on a disposable PostgreSQL.
7. No data from a real company in this public repository.

## 6. Gaps: what is an aspiration today, not reality

- **Separate projects since Dec 19 2026 (Matías's OK):** `prod` (app.routerodispatch.com) uses `routero-produccion` (every migration,
  4 legal texts 2026-12-03, deletion policy, deletion secrets in Vault, daily deletion task, Edge Function `eliminar-cuenta`; Auth
  with email confirmation, `app.routerodispatch.com` URLs, SMTP and Turnstile). `test` stays on `routero-pruebas`. Production
  started empty: the test accounts were not copied. The payment functions and their secrets are added when payments are switched
  on.
- **CAPTCHA (Cloudflare Turnstile):** the code exists (`app/public/js/15-captcha.js`, on sign-in, create account, recover password
  and resend) and is switched on with `ROUTERO_TURNSTILE_SITEKEY` (steps in [`DEPLOYMENT.md`](DEPLOYMENT.md)). Since Dec 19 2026 it
  is **on in `prod`** (key in Cloudflare Pages' Production environment; Bot Protection with Turnstile in `routero-produccion`) and
  **off in `test`** (no key in Preview; `routero-pruebas` does not require it). The store apps show it in a frame of our website
  (`/native/captcha`), the only page that may be framed, and only by the two apps' own addresses.
- **Supabase leaked-password protection:** off (it needs the Pro plan). The minimum length is Supabase Auth's.
- **`prod` does not wait for CI:** since Dec 20 2026 the GitHub rulesets `prod`, `test` and `sin-ramas-nuevas` are active (only the
  organization owner and the Claude app update `prod`; no delete, no force push), but none of them requires green checks. Whoever
  publishes looks at CI with `herramientas/before-publishing.js`.
- **Nobody is told about failed sign-ins:** Supabase Auth keeps them only in its log, one day on the Free plan. Checked on Dec 27 2026
  what would tell us, and nothing free does: the hook that runs on each password attempt is for the Team and Enterprise plans; sending
  the log elsewhere (log drains) needs Pro and is billed apart; and asking for the log on a timer needs a key to the whole Supabase account
  in GitHub and goes against rules 4 and 10. Counting them in the app would miss whoever matters: an attacker doesn't use our screen.
  What stands in the way today is the CAPTCHA and Supabase Auth's own limits. Revisit with Supabase Pro.
- **An error inside a screen reaches us only if the person writes:** the app says that something failed and opens an email to support
  with the screen, the error and its place in the code (`js/11-screen-error.js`). Nothing is sent or stored by itself: the privacy policy
  says there are no trackers, and an automatic report would need a place to keep it, a way to tell us and a new line in that policy.
- **HTML written as text:** all the app's screens build the page with DOM calls since Dec 26 2026 (`dom()` in `js/02-util.js`), so a
  person's text can't become markup by a slip. What is left as text: the receipt document for the Star printer and system printing
  (`receipt.js`, `12-system-printing.js`, 21 marks, every text escaped) and one mark in `src/legal/render.tsx`
  (`app/herramientas/html-debt.json`; the count can only go down).
- **Defensive Zero-Trust hardening (2026-12-21):**
  - Edge Functions (`stripe.mjs`, `borrado.mjs`, `eliminar-cuenta`): `Allow` on `405`, CORS by allow list (no `*`), `nosniff` and
    `cache-control: no-store`, a byte cap before JSON/HMAC (`16 KB` JSON / `256 KB` webhook → `413`), refusal of unknown keys and
    of `__proto__`/`constructor`/`prototype`, UUID validation and `AbortSignal.timeout` (10 s → `504` on Stripe).
  - Client (`02-util.js`, `10-app.js`, `12-printing.js`, `19-billing.js`, `28-config.js`, `29-import.js`): `decodeURISeguro`,
    `claveSegura`, `rutaHashSegura`, `urlHttpsPermitida`, `leerJsonSeguro`, limits on CSV/JSON backups and neutralizing CSV/DDE
    formulas (even with leading spaces).
  - Database (`20261221000100_routero_hardening_defensivo.sql`): 15 additive size `CHECK` constraints (`octet_length` /
    `char_length`) on JSONB and free-text columns; tested in `supabase/tests/test_defensive_hardening.sql`.
  - An adversarial suite with no network: `app/tests/test_adversarial_security.js`.
- **Review of the Auth configuration** (confirmation email, templates, sending limits) done by hand in the dashboard, with no
  record in the repo. **Decided:** it is reviewed (by Claude, with the Supabase tool, read-only) before every publish to `prod`, and
  the result goes in that publish's launch checklist.
- The Dec 9 audit (14 tests) and its report are outside the repo, on purpose.

## 7. Threat map (Dec 23 2026)

Who would want to get in, what for, through where, and what stops them. "Proof" is a test that CI runs on every push unless it says
otherwise. This repository is public: an open hole is reported privately, never listed here.

What is worth stealing or breaking, in order: (1) each company's **customers, balances, prices and costs**; (2) the **record of sales
and payments**, which is money; (3) **accounts** and the operator's account, which sees every company; (4) the **`prod` branch** and the
server keys, which give all of the above; (5) the **domain and the email address** people trust.

| Who                                            | What they would try                                                        | What stops them                                                                                             | Proof                                                                                                   |
| ---------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Anyone, without an account                     | Read tables or call functions with the public key                          | No grants for `anon`: only the published legal texts and the deletion policy                                | `test_closed_doors.sql`; live attempt on `routero-pruebas`: 401                                         |
| Anyone, without an account                     | Guess passwords, or make the app send thousands of emails                  | Turnstile on the 4 forms and Supabase Auth's own limits                                                     | Configuration, checked by hand (`prod` only). No automatic proof                                        |
| Anyone, without an account                     | Sign up with a victim's email and wait for them to confirm it              | The password set before confirming is erased; the owner chooses theirs from the link                        | `test_password_after_email.sql`; `supabase/tests/load/signup.sh paths` on the real Supabase Auth server |
| Another customer (a competitor with a trial)   | Read or change another company's data by changing an id                    | RLS by active membership, composite foreign keys, permission checked in every function                      | `test_closed_doors.sql` (every table), `test_security.sql` (every function), `test_unique_key.sql`      |
| A salesperson or driver of the company         | See costs or other people's sales, void sales, give themselves permissions | Profile and scope decided by the server; the Owner profile is only touched by the owner                     | `test_profiles.sql`, `test_security_2.sql`, `test_security_3.sql`, `e2e_profiles.mts`                   |
| Someone who no longer works there              | Keep reading with the session still open on their phone                    | Every read and write asks for an **active** membership again                                                | `test_login.sql`, `test_claude.sql`, `test_logo_storage.sql`, `test_dispatch_credits.sql`               |
| Whoever finds or steals a phone                | Open the app and see the customers                                         | The session dies with the tab and no company data is stored on the device. An unlocked phone is not covered | `e2e_login.mts` (nothing in `localStorage`, ever). To cut access from afar: deactivate the person       |
| Whoever wants the plan for free                | Send another price, forge "paid", repeat an event                          | Price from the server, signed webhook with 5-minute tolerance, each event once                              | `test_stripe.js`, `test_stripe.sql`; live attempt on `routero-pruebas`: unsigned and forged both 400    |
| Whoever plants code in a name or a file        | Run JavaScript in another person's session, upload a script as a photo     | Escaping, CSP with no inline scripts, private bucket that only accepts `<uuid>.webp/jpeg/png`               | `e2e_csp.mts`, `test_no_html.js`, `test_photo_storage.sql`, `test_adversarial_security.js`              |
| Whoever gets into a developer's GitHub account | Publish changed code, look for keys                                        | Rulesets, minimum roles, no keys in the repo or its history, CI actions pinned by commit                    | Rulesets read by API on Dec 23; `test_no_secrets.js`. Organization 2FA: **not verified**                |
| A poisoned npm package                         | Run in the build or reach the browser                                      | Few direct dependencies, exact versions with a lock, `npm ci`; the only library in the browser is vendored  | `herramientas/check-packages.js`, a CI job on every push and every night (§9)                           |
| Whoever impersonates Routero by email          | Ask customers for their password from `@routerodispatch.com`               | DMARC record with `p=reject` since Dec 23 (`STATUS_HISTORY.md`, "Waiting on Matías" 13)                     | Covered                                                                                                 |

**Break-in attempt of Dec 23 2026.** Two companies with sales on a disposable database with the same migrations: the owner of one read
all the tables and got 0 rows of the other. The new test was proved by opening 7 doors on purpose (RLS off, a write grant, a leaky
policy, a private table readable…): it caught all 7. Over the internet, on `routero-pruebas`: table without a session 401, operator
function 401, checkout without a session 401, unsigned and forged webhook 400. On the public sites, only safe reads: `/.env` and
`/.git/config` give 404 on the website and the app's own page on the app; both send CSP, HSTS and `X-Frame-Options: DENY`.
**Not attempted:** password guessing and the production database's API.

**History scan of Dec 23 2026:** 5,377 file versions from every branch and pull request, 0 real keys (only the fake ones in tests). To
repeat it: `git fetch origin 'refs/pull/*/head:refs/pull/*/head' && node app/herramientas/verify-no-secrets.js --historial`.

## 8. Each rule and its proof

**Proved:** a test in CI breaks if the rule stops being true. **Configuration:** true on the date given, but nothing warns if somebody
changes it. **Intention:** depends on people remembering it.

| Rule                                                             | State                           | Proof                                                                                                                |
| ---------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| §1 Only email and password; confirmation required                | Configuration (Dec 19)          | Supabase Auth logs; `e2e_login_create.mts` only against a simulated Supabase                                         |
| §1 Invitation only for the confirmed email                       | Proved                          | `test_email_invitation.sql`                                                                                          |
| §1 Operator functions refuse everyone else                       | Proved                          | `test_subscriptions.sql`, `test_security.sql`                                                                        |
| §2 The server decides what each profile can do                   | Proved                          | `test_profiles.sql`, `test_permissions.js` (same catalog on both sides)                                              |
| §3.1 Isolation per company                                       | Proved                          | `test_closed_doors.sql`, `test_security.sql`                                                                         |
| §3.2 The client writes no table; `search_path` fixed             | Proved                          | `test_closed_doors.sql`                                                                                              |
| §3.3 Money validated on the server                               | Proved                          | `test_v2.sql`, `test_dispatch_credits.sql`                                                                           |
| §3.4 Price and payment status decided by the server              | Proved                          | `test_stripe.js`, `test_stripe.sql`                                                                                  |
| §3.5 Private photos, limited name and company path               | Proved                          | `test_photo_storage.sql`, `test_logo_storage.sql`                                                                    |
| §3.6 No new HTML in text                                         | Proved                          | `test_no_html.js`                                                                                                    |
| §3.7 CSP and headers                                             | Proved, and read live on Dec 23 | `test_csp.js`, `e2e_csp.mts`, `e2e_sales_site.mts`                                                                   |
| §3.8 Deletion deletes what it promises                           | Proved                          | `test_delete_account.sql`, `test_event_deletion.sql`                                                                 |
| §5.1 No secrets in the repo                                      | Proved                          | `test_no_secrets.js`; GitHub push protection (read by API on Dec 23)                                                 |
| §5.2 Secret keys never reach the browser                         | Proved                          | `verify-published-site.js` in the build, `test_csp.js`                                                               |
| §5.4 No change to Auth, RLS, payments or DNS without Matías's OK | Intention                       | A rule of conduct: a migration on `test` is only stopped by whoever reviews it                                       |
| §5.6 Tests never touch a real server                             | Proved for the browser          | The walkthroughs fail on any request outside. The SQL ones depend on what `PGURL` is given                           |
| §6 CAPTCHA on in `prod`                                          | Configuration (Dec 19)          | The live CSP carries the Turnstile origin only when the build has the key (read on Dec 23)                           |
| §6 Auth settings reviewed before each publish                    | Intention                       | No record of it on the Dec 22 publish                                                                                |
| `routero-pruebas` equal to production                            | Configuration (Dec 27)          | Same migrations and payment functions as the repository; `eliminar-cuenta` is older on purpose (`STATUS_HISTORY.md`) |

## 9. Packages with known vulnerabilities

`node herramientas/check-packages.js` asks npm about the three lock files and the two copies of `supabase-js` that are in none of them (the
browser's and the Edge Functions'). CI runs it on every push and every night (job "Paquetes con fallas de seguridad conocidas"), and it
fails from moderate severity up. It can turn red without any change of ours. Then:

1. `npm audit fix --package-lock-only` in the folder it names, without `--force`, and run the tests.
2. If there is no fixed version, read the advisory. Only if the package can't receive anything from outside (a build tool that reads our own
   files), add it to `ACCEPTED` in the script with its exact version and the reason. If it reaches customers, tell Matías.

Dependabot stays off on purpose: it works by opening branches, and only `test` and `prod` exist. Accepted today, all three only while
building the mobile app: `css-what`, `domutils` (they draw its icons) and `tar` (it unpacks Capacitor's templates; Capacitor 8.7 fixes it).
