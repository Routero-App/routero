# Routero's security

The rules and the permission model. **This repository is public**: no secret values and no lists of exploitable flaws go here. A
security problem is reported privately to Matías (support email in `venta/config.json`), not in an issue.

## 1. Who gets in and how

- **Accounts:** Supabase Auth, **email + password** only. There is no Google, magic link, SMS, one-time codes or second factor
  (`app/public/js/15-login.js`).
- **Sign-up:** email confirmation through a link ("Confirm email" must be on in Supabase Auth; invitations depend on it). Password
  recovery: also through a link. The strength that `15-password.js` shows is only a local guide; Supabase Auth decides the policy.
- **Session:** lives in the tab's `sessionStorage` (`15-login.js`, `storage: window.sessionStorage`): it dies when the tab closes
  and does not stay on the disk of a shared computer. None of the company's data is stored on the device.
- **Invitations:** by email, with a profile; they are accepted only if the session's confirmed email matches
  (`20261205000800_routero_invitacion_por_correo.sql`). The token is stored as a hash.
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

| Name                                                             | Where it lives                                                              | Notes                                                                                                    |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `ROUTERO_SUPABASE_URL`, `ROUTERO_SUPABASE_KEY`                   | Cloudflare Pages variables (project `routero`), Codemagic, local `app/.env` | **Publishable** key: public by design. The build refuses secret keys (`env-config.js`, `esClaveSecreta`) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                     | Edge Function secrets in Supabase                                           | Never in the repo or in the browser                                                                      |
| `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_URL` | Supabase injects them into the Edge Functions                               | `service_role` only on the server                                                                        |
| `ROUTERO_APP_URL`, `ROUTERO_TERMINOS`                            | Edge Function secrets                                                       | Configuration, not keys                                                                                  |
| `routero_borrado_worker`, `routero_borrado_url`                  | Supabase Vault                                                              | The deletion worker's token lives only in Vault                                                          |
| `sal_usuarios`, `sal_ip`                                         | `routero_private.secretos`                                                  | Generated at random when migrating; closed even to `service_role`                                        |
| iOS/Android signing credentials                                  | Codemagic                                                                   | Full inventory in the access list outside the repo (prompt 2)                                            |

## 5. Rules that are never broken

1. No secret value in the repo, in a document, in a commit, in a screenshot or in the frontend. If one leaks: it is rotated and
   treated as compromised; deleting it from the file does not take it out of the history. CI enforces it on everything in git:
   `app/herramientas/verify-no-secrets.js` (test `test_no_secrets.js`) refuses `.env*` files (except `.env.example`), keys and
   certificates, and values shaped like secrets, without showing them. It does not look at the history: GitHub's secret scanning
   covers that once Matías turns it on. Also, `.claude/settings.json` denies Claude reading `.env` and `privado/` and doing a
   `git push` to `prod` or a forced one (a second-level barrier; the `prod` rule on GitHub is what really blocks).
2. `service_role` and `sb_secret_` keys never reach the browser or a build variable.
3. Every access rule is implemented on the server (RLS or a function). Hiding a button is not security.
4. No change to Auth, roles, permissions, RLS, payments, DNS or data without Matías's OK (rule 6 of `AGENTS.md`).
5. The SQL security tests (`supabase/tests/test_security*.sql`, `test_findings.sql`) are not removed or weakened.
6. Tests never touch a real server: Supabase and Stripe are simulated; the SQL ones run on a disposable PostgreSQL.
7. No data from a real company in this public repository.

## 6. Gaps: what is an aspiration today, not reality

- **Separate projects since Dec 19 2026 (Matías's OK):** `prod` (app.routerodispatch.com) uses `routero-produccion` (27 migrations,
  4 legal texts 2026-12-03, deletion policy, deletion secrets in Vault, daily deletion task, Edge Function `eliminar-cuenta`; Auth
  with email confirmation, `app.routerodispatch.com` URLs, SMTP and Turnstile). `test` stays on `routero-pruebas`. Production
  started empty: the test accounts were not copied. The payment functions and their secrets are added when payments are switched
  on.
- **CAPTCHA (Cloudflare Turnstile):** the code exists (`app/public/js/15-captcha.js`, on sign-in, create account, recover password
  and resend) and is switched on with `ROUTERO_TURNSTILE_SITEKEY` (steps in [`DEPLOYMENT.md`](DEPLOYMENT.md)). Since Dec 19 2026 it
  is **on in `prod`** (key in Cloudflare Pages' Production environment; Bot Protection with Turnstile in `routero-produccion`) and
  **off in `test`** (no key in Preview; `routero-pruebas` does not require it).
- **Supabase leaked-password protection:** off (it needs the Pro plan). The minimum length is Supabase Auth's.
- **The `prod` branch has no protection** on GitHub: any account with write access can publish. Rule 3 of `AGENTS.md` is a rule of
  conduct today, not a lock. **Decided:** a ruleset that prevents deleting `prod` and rewriting its history; it does not require a
  pull request, so as not to break publishing with `git push origin test:prod`. The cloud session cannot create it (the API refuses
  it): Matías creates it in GitHub → Settings → Rules.
- **HTML written as text:** 33 files with 2618 debt marks (`app/herramientas/html-debt.json`; it went down 16 marks in
  `07-photos.js`, `10-app.js`, `12-printing.js` and `29-import.js`). Escaping protects today; converting to DOM removes the risk
  that a slip becomes XSS.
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
