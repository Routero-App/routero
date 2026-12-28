# Routero's tests

Base document **TESTING** (index in [`../AGENTS.md`](../AGENTS.md)). Which suites exist, what each one protects, how they are run
and what must never fail (sections 10 and 11). The times are the ones measured on Dec 1 2026 in a 4-core Linux container (see
[`modernization/BASELINE.md`](modernization/BASELINE.md)).

## 1. What you need

- Node 22 and `npm ci` in `app/` (and in `venta/` for its tests). The Node tests render the page with Next and build the site, so
  they don't run without `npm ci`.
- For the browser ones: Google Chrome at `/usr/bin/google-chrome`. Playwright (`playwright` and `@playwright/test` 1.63.0, the CI
  version) is a devDependency of `app/` and `venta/`: `npm ci` installs it, with no `pip` or Python. The walkthroughs are TypeScript
  (`.mts`) that Node 22 runs directly.
- For the SQL ones: a **disposable** PostgreSQL. Never the address of a Supabase project.

No test touches a real server: Supabase and Stripe are always simulated, and the walkthroughs with a simulated Supabase block any
other network request and count it as a failure.

## 2. How to run them

```bash
# from app/
node tests/run.js                       # every Node test (tests/test_*.js and test_*.test.mjs): 54 files, ~1 min
npm run typecheck                       # types of the Next skeleton (next typegen && tsc --noEmit): < 1 s
npm run typecheck:pruebas               # types of the browser tests (tsconfig.pruebas.json)
npm run typecheck:runtime               # types of the runtime modules annotated with JSDoc (tsconfig.runtime.json): < 1 s
npm run format:check                    # format of the whole repository (Prettier)
node tests/e2e.mts index dist           # main walkthrough in Chrome, on out/ and on dist/index.html: ~1 min 40 s
node tests/test_build.mts               # build + site without internet
node tests/e2e_csp.mts                  # published site served with its headers: 0 CSP violations

# from venta/
node tests/run.js                       # 2 files, ~45 s
node tests/e2e_sales_site.mts           # ~1 min

# from the root
PGTZ=UTC PGURL=postgres://postgres:PASSWORD@localhost:5432 bash supabase/tests/sql.sh    # ~4 min
```

Each file is an independent program: it prints `✓` or `✗` per check and exits with a non-zero code if something fails. The browser
walkthroughs accept `index` (the unminified Next export, `app/out/index.html`) and `dist` (the single file, `app/dist/index.html`);
the ones that test the published site build `dist/sitio` themselves.

The CLI flags of `tests/run.js` (`--grupo`, `--trabajadores`, `--lista`, `--artefactos`) and the group names (`logica`, `humo`,
`completo`, `visual`, `sql`) are still Spanish: CI and the scripts call them by those names.

## 3. The app's Node tests (`app/tests/test_*.js` and `test_*.test.mjs`)

They load the **real** files of `app/public/js/` in an isolated context (no browser), with a simulated Supabase when needed. The
table names the main ones; `node tests/run.js` discovers all of them.

| Area                        | Files                                                                                                                                        | What they protect                                                                                                                                                                                                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Business logic              | `test_logic.js`                                                                                                                              | Sale math in cents, payments, numbering, inventory                                                                                                                                                                                                                                                        |
| Building the page           | `test_dom.js`                                                                                                                                | A person's text never becomes markup; attributes on and off; SVG drawings; every icon name used exists                                                                                                                                                                                                    |
| Receipts and printing       | `test_receipt.js`, `test_system_printing.js`, `test_direct_printing.js`                                                                      | No line goes past the paper width, PassPRNT, the page for the system printer                                                                                                                                                                                                                              |
| Sync                        | `test_entity_sync.js`, `test_compact_sync.js`, `test_bases_sync.js`, `test_retries.js`                                                       | Operation queue, idempotency, conflicts, first compact sync, backing off under overload and resending by itself                                                                                                                                                                                           |
| Permissions and profiles    | `test_permissions.js`, `test_profiles.js`                                                                                                    | Permissions per profile, the same catalog as the server, sales scope per person                                                                                                                                                                                                                           |
| Sign-in and account         | `test_login_resend.js`, `test_login_regressions.js`, `test_delete_account.js`, `test_delete_account_stripe.js`                               | Sign-up, resending the confirmation, deleting the account and its billing                                                                                                                                                                                                                                 |
| Billing                     | `test_subscriptions.js`, `test_billing.js`, `test_stripe.js`, `test_no_trial.js`                                                             | Plans, read-only on expiry, totals in cents, Stripe webhook, notice without a free trial                                                                                                                                                                                                                  |
| Customization               | `test_brand.js`, `test_customize.js`, `test_templates.js`, `test_fields.js`, `test_field_search.js`, `test_driver_route.js`, `test_bases.js` | Brand and contrast, vocabulary and modules, business templates, custom fields, driver route, bases                                                                                                                                                                                                        |
| Data                        | `test_import.js`, `test_empty_company.js`, `test_special_price.js`, `test_reports.js`                                                        | CSV import, isolation per company, special prices, reports                                                                                                                                                                                                                                                |
| Photos                      | `test_photos.js`, `test_photo_storage.js`                                                                                                    | Photo validation, upload queue, isolation                                                                                                                                                                                                                                                                 |
| Languages and accessibility | `test_i18n.js`, `test_accessibility.js`                                                                                                      | The same keys in English and Spanish, no visible text outside the dictionaries, accessibility settings                                                                                                                                                                                                    |
| Legal                       | `test_legal.js`, `test_legal_pages.js`                                                                                                       | Two checkboxes, drafts blocked, document hashes, evidence without a connection; the generated pages match their source, carry no scripts and publish the text's hash                                                                                                                                      |
| No HTML                     | `test_no_html.js`                                                                                                                            | No `.html` file in git; HTML written as text in code only where `app/herramientas/html-debt.json` lists it, counts only go down (AGENTS.md, rule 9)                                                                                                                                                       |
| No secrets                  | `test_no_secrets.js`                                                                                                                         | No credential file (`.env*` except `.env.example`, keys, certificates) and no secret-looking value in any file tracked by git; findings never print the value (AGENTS.md, rule 4)                                                                                                                         |
| "Today" at midnight         | `test_midnight.js`                                                                                                                           | In Tokyo and Los Angeles, a sale at 23:59 belongs to that calendar day and one at 00:01 to the next, for the phone's day (reports, home, routes) and the company's (`propias_dia`)                                                                                                                        |
| Publishing and security     | `test_csp.js`, `test_generic_code.js`, `test_native.js`, `test_shell.js`                                                                     | Headers and CSP, the published-site checker catches each problem, nothing generic names a company, the native wrapper, and the skeleton: the 54 scripts exist, don't repeat, go in the expected order, the exported page loads them that way with no inline scripts and the service worker precaches them |
| Against PostgreSQL          | `test_entity_sync_pg.js`, `test_bases_pg.js`, `test_compact_sync_pg.js`, `test_templates_sql.js`                                             | The real client against the real schema. Without `PGURL` they do nothing; `supabase/tests/sql.sh` runs them                                                                                                                                                                                               |

Helpers: `helper_page.js` (regenerates and reads `out/index.html`), `helper_i18n.js`, `helper_entity_sync.js`, `helper_fake_dom.js`.

## 4. The app's browser walkthroughs (`app/tests/*.mts`)

| File                                                                                         | What it protects                                                                                                                             | Time                        |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `e2e.mts`                                                                                    | The full walkthrough: customer, product, sale, receipt, payment, delivery, voiding, printing, backup and reload                              | 50 s per mode               |
| `test_build.mts`                                                                             | `dist/index.html` opens over `file://` without requesting anything else; `dist/sitio` installs the service worker and opens without internet | about 9 s                   |
| `e2e_csp.mts`                                                                                | The published site with its headers: 0 violations, and the policy really blocks an injected script                                           | 11 s                        |
| `e2e_login.mts`, `e2e_login_create.mts`, `e2e_profiles.mts`                                  | Sign-in, companies, invitations, the sign-up link from the sales website, buttons per permission                                             | 39 s, 6 s, 8 s              |
| `e2e_guest.mts`, `e2e_leaving_a_field.mts`                                                   | A receipt without an account and moving the work to one; what a field says when it is left                                                   | 1                           |
| `e2e_legal.mts`, `e2e_delete_account.mts`                                                    | Legal acceptance and account deletion                                                                                                        | 8 s, 5 s                    |
| `e2e_pos.mts`, `e2e_extra.mts`, `e2e_price_without_list.mts`                                 | Point of sale, quotes, editing sales, the alert for a price without a list                                                                   | 49 s, 27 s, 19 s            |
| `e2e_language.mts`                                                                           | English by default, switching to Spanish, formats, receipt                                                                                   | 144 s per mode              |
| `e2e_accessibility.mts`                                                                      | axe-core with no serious violations, text at 150 %, reduced motion, large buttons, focus in dialogs                                          | 124 s                       |
| `e2e_brand.mts`, `e2e_customize.mts`, `e2e_templates.mts`, `e2e_fields.mts`, `e2e_bases.mts` | Customization per company                                                                                                                    | 16 s, 18 s, 17 s, 14 s, 9 s |
| `e2e_reports.mts`                                                                            | Reports                                                                                                                                      | 9 s (both modes)            |
| `e2e_compact_sync.mts`, `e2e_empty_company.mts`, `e2e_import.mts`                            | First sync, new company, CSV import                                                                                                          | 8 s, 8 s, 11 s              |
| `e2e_subscriptions.mts`, `e2e_billing.mts`                                                   | Plans and billing                                                                                                                            | 4 s, 24 s                   |
| `e2e_photos.mts`, `e2e_photo_storage.mts`                                                    | Reference photos and private photos                                                                                                          | 12 s, 2 s                   |
| `e2e_native.mts`                                                                             | Store apps with a fake Capacitor: CAPTCHA in our website's frame, sharing a receipt, vibration                                               | 5 s                         |
| `e2e_system_printing.mts`, `e2e_splash.mts`, `e2e_iframe.mts`                                | System printer, boot screen, the app inside an `<iframe>`                                                                                    | 12 s, 27 s, 2 s             |

Helpers: `helper_page.mts`, `pos_help.mts`, `language_es.mts`, `seed_la_popular.mts` (injects the catalog of the made-up company
in section 7; the file name is historical), `helper_server.mts` (a single local server for the tests), `pages_server.mts` (serves a
folder with the headers from its `_headers`).

The tests use hooks that the runtime recognizes: `window.LP_SIN_SW`, `LP_SIN_SPLASH`, `LP_SIN_ASISTENTE`, `LP_SIN_LOGIN`,
`LP_SIN_LEGAL`, `LP_IDIOMA_INICIAL` and `LP_SEMILLA_EJEMPLO` (names kept: the build and the tests set them as globals).

## 5. Database (`supabase/tests/`)

`sql.sh` creates and drops two databases, each one with every migration in order: Routero's 48 `test_*.sql` files one after
another (isolation between companies, permissions, sales, payments, legal, profiles, customization, billing, account deletion and
three security rounds) and a real concurrency test with parallel sessions. At the end it runs the five Node tests against
PostgreSQL. Details: [`../supabase/tests/README.md`](../supabase/tests/README.md).

At the end it also runs `app/tests/test_trial_summary_pg.js`: the weekly free-trial summary (`herramientas/trial-summary.sql`)
against the real schema, with exact totals, read-only and clear failures.

And `app/tests/test_backup_pg.js`: the backup of the live database (`herramientas/backup.js`) taken from a Supabase-like database with
photos, proven with `--try`, restored into an empty one, and refused where it must be. Its PostgreSQL programs must have the server's major
version (`ROUTERO_PG_BIN` picks the folder); CI uses 17, like production.

These tests are the ones that protect Supabase's access rules. They are not removed.

**Load** (`supabase/tests/load/`, by hand, never in CI and never against production): 100 sign-ups at once and a day of use, about 6
minutes in all. Run it before an important launch; how, in its `README.md`, and the numbers to compare with, in `RESULTS.md` "Phase 3".

## 6. Sales website (`venta/tests/`)

| File                  | What it protects                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| `test_web_content.js` | Bilingual content, drafts and dates, escaped HTML, forms only by email                               |
| `test_site_cache.js`  | The CSS changes its address when its content changes                                                 |
| `test_indexing.js`    | Sitemap pages exist and are indexable, own canonical, hreflang, final internal links, `email_off`    |
| `e2e_sales_site.mts`  | The 40 pages: links, buttons to the app, axe-core, 360 px without overflow, 0 external requests, CSP |

## 7. Test company (`app/tests/test-data/`)

A MADE-UP company with the shape of a real distributor: `00-seed-data.js` (282 products, 811 presentations, 8 customers, made-up
prices) and its reference photos (`datos-empresas/`). The Node tests load it and the Chrome ones inject it with
`seed_la_popular.mts`. No build reads it. A real company's data does not go in this repository.

## 8. Known failures

- **`e2e_reports.mts` no longer depends on the date.** It failed on the first three days of each month: on day 1 because "this
  month" has a single day and the chart needs two, and on days 2 and 3 because "this month" has no Zelle payment yet in the test
  material. Now it pins the browser clock to a Wednesday in the middle of the month (`NOW`). The clock has to be in the past: with
  a future date the app doesn't start in this test (probably because the simulated Supabase session looks expired).
- **`store_screenshots.mts` is not a test:** it generates the screenshots for the app stores. It was moved to
  `app/native-app/scripts/`. It failed since the move to Next (Turbopack doesn't follow the linked `node_modules` in its temporary
  copy); now it copies the dependencies with hard links and generates the 30 screenshots.
- **`test_native.js` checks `app/native-app/www` if the folder exists.** If it was built with other Supabase variables (for
  example after `npm run web`), the test fails because the copied CSP names another project. Delete `app/native-app/www` or build
  it again with the same variables.

## 9. Groups and CI

The map of what runs where is `app/tests/groups.js` (each entry: command, group and what it protects). `tests/test_groups.js`
fails if a browser walkthrough is left out of the map, if a command names a file that doesn't exist or if CI stops using the
groups.

```bash
# from app/
node tests/run.js                                     # only the Node tests (the usual)
node tests/run.js --grupo humo --lista                # what runs on every pull request, without running it
node tests/run.js --grupo humo                        # Node + 10 browser walkthroughs: 5 min 10 s
node tests/run.js --grupo completo --trabajadores 2   # Node + the 35 walkthroughs: 10 min 44 s of browser with 2 at a time
node tests/run.js --grupo visual                      # visual reviews (informational)
node tests/run.js --grupo sql                         # supabase/tests/sql.sh (needs PGURL)
```

The walkthroughs that rebuild `out/` or `dist/` (`arma: true`) always run alone. Each test's logs stay outside the repository (a
temporary folder, or `--artefactos DIR`).

| Event                       | What runs                                                                                                                                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pull request                | `paquetes` (known vulnerabilities), `logica` (Node, types, format, local and publishing build, what is published) and the **humo** (smoke) browser group. SQL only if it touches `supabase/` or the sync client |
| PR that touches tests or CI | Everything, like a push                                                                                                                                                                                         |
| Push to `test` and `prod`   | `paquetes`, `logica` with the native app, SQL and the **completo** (full) browser group                                                                                                                         |
| Every night and by hand     | The same as a push and, also, the **visual** group (does not block)                                                                                                                                             |

The npm dependencies are cached between runs (`actions/setup-node`, `cache: npm`). The browser is the runner's system Chrome, so
there is no Playwright download to keep.

What was not done of what was asked (see the report): the screen sizes are still repeated inside each script and about 260 fixed
waits remain (`wait_for_timeout`); changing them means rewriting the walkthroughs.

Also, since Dec 17: `e2e_password.mts` (new password) and `e2e_motion.mts` (micro-interactions). The complete and current list of
walkthroughs is `app/tests/groups.js`; this table can fall behind, the map cannot.

No known flaky ones. The two there were came from the app moving the focus late, and are fixed: `e2e_pos.mts` (a dialog focused its
first field with a delay) and `e2e_brand.mts` step 7 (a dialog that finished closing took the focus from the field being filled). A
new intermittent failure is not "fixed" by running it again: it is investigated (rule 1 of `AGENTS.md`).

## 10. What must never fail

Routero's critical flows, with what protects them today. A regression in any of these blocks the move to `prod`.

| #   | Critical flow                                                                                                      | Protected today by                                                                        | Gap                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1   | A company never sees or touches another company's data                                                             | `test_closed_doors.sql`, `test_security*.sql`, `test_empty_company.js`                    | —                                                                  |
| 2   | Each person sees only what their profile and their scope allow (salesperson, driver)                               | `test_profiles.sql`, `test_permissions.js`, `e2e_profiles.mts`                            | —                                                                  |
| 3   | A sale's totals are exact in cents and the server refuses invalid amounts                                          | `test_logic.js`, `test_v2.sql`, `test_dispatch_credits.sql`, `CHECK` constraints          | —                                                                  |
| 4   | A sale, a payment or a delivery is never applied twice or lost                                                     | `test_entity_sync.js`, `test_retries.js`, `test_entity_sync_pg.js`, `e2e_network_cut.mts` | —                                                                  |
| 5   | The printed receipt says the same as the saved sale                                                                | `test_receipt.js`, `e2e.mts`                                                              | Browser: `visual/receipt_visual.mts` (every night, does not block) |
| 6   | Create an account, confirm, sign in and create the company                                                         | `e2e_login.mts`, `e2e_login_create.mts`, `test_login_regressions.js`                      | Only against a simulated Supabase                                  |
| 7   | Legal acceptance is recorded with the text's exact hash                                                            | `test_legal.js`, `test_legal_pages.js`, `test_legal.sql`                                  | —                                                                  |
| 8   | Plan billing: price decided by the server, signed webhook, read-only on expiry, data never deleted for non-payment | `test_stripe.js`, `test_stripe.sql`, `test_subscriptions.sql`, `e2e_billing.mts`          | No test against Stripe's real test mode                            |
| 9   | Deleting an account or a company deletes what it promises and nothing more                                         | `test_delete_account*.js`, `test_delete_account.sql`, `test_event_deletion.sql`           | —                                                                  |
| 10  | What is published carries no keys, real data or inline scripts                                                     | `verify-published-site.js` (in the build), `test_csp.js`, `e2e_csp.mts`                   | —                                                                  |

## 11. The reasonable minimum (a proposal, not implemented)

No big-company strategy. In order:

1. **Keep what already exists as the gate:** full CI on every push to `test` and `prod` (it already is). Nothing is removed or
   skipped.
2. **Protect `prod` on GitHub** so that only what CI approved on `test` gets through (since Dec 20 2026 a ruleset limits who
   updates it, but it does not require green checks).
3. **A smoke walkthrough against a real test Supabase** after each publish: sign in with a test account, make a sale and a payment
   and void them. Today everything is simulated and nothing warns if the hosted project's configuration changes.
4. **Network cut in the middle of a sale** (flow 4): done on Dec 26 2026, `e2e_network_cut.mts`. It loses the request, and then only the
   answer, and checks that there is one sale and that the app says it isn't sent yet.

**Decided (Dec 18 2026):** step 3 is done with a fixed test account and test company in `routero-pruebas`, which stays as the
`test` project once the production one exists. Never against the production project.
