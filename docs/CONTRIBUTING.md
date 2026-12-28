# Guide to working on Routero

For whoever joins the project (Luis). The long guide to the code is [`README.md`](../app/README.md); this is the minimum to get
started.

## 1. What is here

- **The app**: a page skeleton that Next.js renders and a classic JavaScript runtime that draws every screen (no framework in the browser, a single global object `LP`). It stores on the device (IndexedDB) and syncs with Supabase. The version is in `app/public/js/99-boot.js` (`LP.VERSION`). How the pieces fit: [`ARCHITECTURE.md`](ARCHITECTURE.md).
- **Published** on Cloudflare Pages (https://app.routerodispatch.com), which builds it on its own from `prod` with `node herramientas/build-pages.js app` (see [`DEPLOYMENT.md`](DEPLOYMENT.md)); that build needs the `ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY` variables (see the root [`README.md`](../README.md)).
- **The pilot's Supabase** (`dmvcnhnuklhkujtlykjv`): a project for ONE company, no longer used by the code in this repository. **It is not touched.**
- **The test Supabase** (`routero-pruebas`, ref `fixeyuiplrixbinauwlg`): for the multi-company schema. It is connected to this repository.
- **Multi-company design** (ChatGPT): the schema in `supabase/migrations/` and its SQL tests in `supabase/tests/`. Tasks and decisions: the "Routero — Tasks" table and the Notion log.

## 2. Running it on your computer

You need Node 22+ (and for the browser tests: Google Chrome; Playwright comes with `npm ci`).

```bash
git clone https://github.com/VBonsai7/routero && cd routero
npm ci --prefix app      # next + react (page shell) and esbuild (legal generator + minifies the published files)
node app/build.js        # renders the page with Next (app/out/) and builds app/dist/index.html (one file) and app/dist/sitio/
(cd app && npm run dev)  # local preview with `next dev`
```

- To see the app without sync: open `app/dist/index.html` with a double click.
- There is no Supabase URL or key in the repository (`app/public/js/routero-config.js` carries no values) and a normal `node app/build.js` leaves sign-in switched off. To try Routero's sign-in, export `ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY` (the _publishable_ key of the test project) before building, or copy `.env.example` (repository root) to `app/.env` (ignored by git) and build with `ROUTERO_ENV_FILE=1`; sync requires HTTPS, or `http://localhost` serving `app/dist/sitio/`.

## 3. Tests (the same ones GitHub runs on every push to `test` and `prod`)

What each suite protects and how long it takes: [`TESTING.md`](TESTING.md).

```bash
node app/tests/run.js                   # logic, receipts, sync, permissions, templates…
(cd app && npm run typecheck && npm run format:check)   # types of the Next skeleton and format of the whole repository
(cd app && npm run typecheck:runtime)   # types of the runtime modules already annotated with JSDoc (section 10)
node venta/tests/run.js                 # sales website
PGURL=postgres://postgres:PASSWORD@localhost:5432 bash supabase/tests/sql.sh   # SQL on a DISPOSABLE PostgreSQL
node app/tests/e2e.mts index dist       # full walkthrough in Chrome
node app/tests/e2e_login.mts && node app/tests/e2e_profiles.mts   # login, profiles and buttons per permission (simulated Supabase)
node app/tests/test_build.mts           # build + site without internet
```

`supabase/tests/sql.sh` creates and drops its own databases. Never pass it the URL of a real Supabase. Each database is built with ALL the files in `supabase/migrations/` in name order (the consolidated schema and then each new migration); the `*_pg.js` Node tests do the same.

## 4. How to work without stepping on each other

There are only two branches: **`prod`** (what is published) and **`test`** (where we all work). **No pull requests are opened** for each change.

1. Before starting: `git checkout test && git pull --rebase`.
2. Work and commit straight to `test`. Before pushing: `node app/tests/run.js` green, and `git pull --rebase` again to bring in the others' work.
3. `git push`. Cloudflare Pages publishes `test` at its fixed preview address (**https://test.routero-wws.pages.dev**) to try it on the iPad.
4. Nothing is ever pushed straight to `prod`. When Matías decides to publish: `node herramientas/before-publishing.js` and then `git push origin test:prod` (done by Matías, or by Claude with his authorization; steps in [`DEPLOYMENT.md`](DEPLOYMENT.md) §7). It publishes itself on app.routerodispatch.com.
5. Database: each change is a **new** file, with a number after `20261125000500`, in `supabase/migrations/` (never edit one already applied; `20261125000500_routero_esquema.sql` is the consolidated schema of the 40 earlier migrations). It is applied on **routero-pruebas** when it reaches `test`, and on **routero-produccion** at the same moment `prod` is published.
6. Keys: neither the URL nor the _publishable_ Supabase key goes in the repository: they are read from the `ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY` variables at build time. No `service_role`, passwords or Google OAuth in the repository.
7. Leave a short entry in the Notion log ("Bitácora Claude ↔ ChatGPT – La Popular") with what you did.

## 5. Quick map of the code (paths inside `app/`)

`app/` is a Next.js project (Pages Router, static export): `src/pages/_document.tsx` is the HTML skeleton (the old `index.html`), `src/pages/index.tsx` is the `/` route, `src/shell/` holds the exact markup and the load order of the scripts. All of the app's code (classic JavaScript that shares the global `LP`, unchanged) lives in `public/` and is served as is: **the `js/…`, `css/…`, `iconos/…` and `sw.js` paths in the table below are in `app/public/`**. `app/out/` is Next's static export (not minified; the `index` mode tests open `app/out/index.html`, which `node herramientas/render-next.js` regenerates).

| File                                         | What it does                                                                                                                                                                                                                        |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `js/00-seed-data.js`                         | Initial configuration (a NEUTRAL seed; the tests use a made-up company, `app/tests/test-data/`, which is never published)                                                                                                           |
| `js/01-store.js`                             | Data: IndexedDB, sale math (cents), payments, inventory, numbering                                                                                                                                                                  |
| `js/07-photos.js`                            | Reference photos of products: safe validation, thumbnails, viewer and shrinking of one's own photos. A company's photos are its data (the test company's: `app/tests/test-data/datos-empresas/`)                                    |
| `js/10-app.js`                               | Interface boot, menu and routes (`#/screen`)                                                                                                                                                                                        |
| `js/11-common.js`                            | Shared pieces: modals, search boxes, signature                                                                                                                                                                                      |
| `js/11-screen-error.js`                      | An error in our own code is told to the person, with an email to support                                                                                                                                                            |
| `js/2x-*.js`                                 | One screen per file: home, point of sale, sales, customers, catalog, inventory, deliveries, payments, settings, import                                                                                                              |
| `js/receipt.js` · `js/12-printing.js`        | 3″/4″ thermal receipts and Star PassPRNT                                                                                                                                                                                            |
| `js/12-system-printing.js`                   | System printing (second print method, per-device setting): `window.print()` on the web, AirPrint / Android printing through `@capgo/capacitor-printer` in the native app; 58 mm / 80 mm / Letter                                    |
| `js/12-direct-printing.js`                   | Receipts straight to a Bluetooth printer, without another app (Android app only): builds the printer commands for `native-app/assets/android/ReceiptPrinterPlugin.java`                                                             |
| `css/app.css` · `css/settings.css`           | Styles (colors in the variables at the top of `app.css`)                                                                                                                                                                            |
| `js/06-permissions.js` · `js/16-profiles.js` | Profiles and permissions: permission catalog (the SAME as the server's), the session's profile, sales scope; and the Settings → Team → Profiles screen                                                                              |
| `js/28-fields.js`                            | Custom fields for customers and products (`LP.campos`): editor in Settings, forms with validation, detail, CSV columns and import by label. Definition in `config.personalizacion.campos`; values in `registro.campos` by stable id |
| `js/29-traer-piloto.js`                      | Bringing the pilot's data (IndexedDB database "lapopular" or a .json backup) into a Routero company: deterministic ids (UUID v5), idempotent, in batches, without touching the pilot. Sales and payments are only downloaded        |
| `supabase/migrations/`                       | The complete schema in ONE file, which **mixes two things** (see the notice below): the pilot's schema and Routero's                                                                                                                |
| `supabase/tests/`                            | SQL tests of the schema (companies, memberships, invitations, RLS…), with `sql.sh`                                                                                                                                                  |

## 6. Your part: where to start

- **Login and roles.** Today each iPad signs in with a test user (`prueba1@routero.app`, `prueba2@routero.app`) registered as a member of a company. Access goes through `public.membresias` with roles (owner, dispatch, salesperson, driver) and the RLS policies already filter by company. The new login must read the user's membership and show/hide screens by role.
- **Databases.** Start from `supabase/migrations/20261125000500_routero_esquema.sql`. What is missing according to the Nov 14 review: writes for sales, lines, payments, movements, routes, memberships and invitations (transactional RPCs), and that each company keeps at least one active owner. SQL tests in `supabase/tests/` that fail if anything leaks between companies.
- **Interface touch-ups.** The app is used on a landscape iPad (1194×834) and a phone (390×844). Touch areas ≥ 44 px; it is designed for an older, non-technical user: large type, few steps. `python3 app/tests/visual/revision_visual.py` takes screenshots of every screen (manual review, outside CI; today it reports failures from old selectors: see [`TESTING.md`](TESTING.md), section 8).

## 7. Important notice: the schema file still names the pilot

The single file `20261125000500_routero_esquema.sql` (the 40 earlier migrations `20261113…` to `20261125…`, consolidated on Nov 26 2026) still creates the `lp_private` schema and the `lp_*` functions of the one-company pilot (La Popular). They are history: the migration `20261203000300_routero_sin_piloto.sql` drops them (the pilot's sync was removed from the code on Dec 3 2026; `supabase/tests/test_no_pilot.sql` checks that nothing remains). Everything else is the multi-company **Routero** schema (`routero_private` and the `public.*` tables/RPCs).

**NEVER run `supabase db push` (or `db reset`, or paste a migration by hand) against the pilot's project.**
The schema file and Routero's new migrations create the `routero_private` schema, change the `public.*` tables and drop/replace functions: on the pilot they would break the sync that La Popular uses today. If you are not sure which project your CLI points at, apply nothing and ask.
The schema and the migrations are tested on a disposable database with `supabase/tests/sql.sh`.

## 8. Profiles and permissions (how to add a new permission)

Each person has a **profile** of their company (table `perfiles`): a list of permissions, a sales scope (`propias_dia`,
`propias`, `todas`) and a start screen. The real security is on the server (`routero_private.puede(empresa, permiso)` in the RLS
policies and in the RPC functions); the client only hides what cannot be done.

To add a permission: (1) a NEW migration that inserts it into `routero_private.permisos_catalogo` and requires it where it belongs;
(2) add it to `CATALOG` in `js/06-permissions.js` (same key, same order: `app/tests/test_profiles.js` fails if they drift apart);
(3) hide the button or the route on the screen with `LP.permisos.puede("key")`; (4) a test that fails without the change.
It is never decided by the role's name or by the salesperson's name: sales are filtered by the PERSON who created them
(`creada_por`).

## 9. Code format

**Prettier** sets the format (exact version in `app/package.json` and `venta/package.json`; rules in the root `.prettierrc`: 2
spaces, double quotes, semicolons, 120 columns). Style is not argued by hand.

```bash
cd app && npm run format          # formats the whole repository
cd app && npm run format:check    # only checks (exits with an error if something is not formatted)
cd venta && npm run format        # the same, only for venta/
```

What Prettier does **not** touch (`.prettierignore`, with the reason for each group): generated files, third-party code, the legal
texts (`app/legal/*.md`: their SHA-256 hash is what the user accepts), `supabase/`, `privado/`, `docs/archive/`, the sales
website's HTML and CSS (the name it is published under is a hash of the source).

Two cases carry a `prettier-ignore` comment and it must be respected:

- **The CSS color tables** (the rules that declare `--acento`, `--fondo`…). Prettier lowercases hexadecimal colors, and JavaScript
  can read a custom property's value as is (`tests/e2e_brand.mts` checks `--acento`). When adding a new color table, put
  `/* prettier-ignore */` above it.
- **The SHA-1 constants in `public/js/29-traer-piloto.js`.** With lowercase digits the code does the same, but esbuild picks other
  short names for the variables and the published file is no longer identical.

A format change always goes in its own commit, with no logic changes. The commits that only format are listed in
`.git-blame-ignore-revs` so that `git blame` skips them (`git config blame.ignoreRevsFile .git-blame-ignore-revs`; GitHub does it
on its own).

## 10. Types in the runtime (JSDoc)

The runtime (`app/public/js`) is classic JavaScript and it stays that way. The modules that already have types carry them in JSDoc
comments and are checked with `npm run typecheck:runtime` (from `app/`). The list is in `app/tsconfig.runtime.json`.

To add a file:

1. Add it to `include` in `tsconfig.runtime.json` and put `// @ts-check` on its first line.
2. Run `npm run typecheck:runtime` and solve what comes up **with comments only**: `@param`, `@returns`, `@type`, `@typedef`. The
   check requires a type on every parameter (`noImplicitAny`). If a warning only goes away by changing code, don't change it in the
   same commit: use `// @ts-expect-error` with the reason, or leave the file out.
3. Check that what is published did not change: `node build.js` must give the same hashed names in `dist/sitio/js/` as before.
4. Run `node tests/run.js`.

Types have to tell the truth: look at what the functions really receive (who calls them, what the tests pass them) before writing
`{number}`. `LP` is `any` on purpose (`src/types/lp.d.ts`), so TypeScript does not warn if a type is wrong for a caller in another
file.

## 11. No HTML in the source (rule 9 of [`AGENTS.md`](../AGENTS.md))

Since 2026-12-01 the repository has no HTML: no `.html` file is committed, and code does not write markup as text (no HTML in
strings or template literals, no `innerHTML`, `insertAdjacentHTML`, `document.write`). Write UI as TypeScript `.tsx` components
(JSX) or, in the app's screens, with `dom()` and `dom.fill()` (`js/02-util.js`); the HTML only appears in the build output.

- The app's screens were converted on Dec 26 2026. What is left is listed in `app/herramientas/html-debt.json`: `deuda` (to convert; its count may only go
  down) or `excepcion` (XML, error messages that name a tag, build steps that process the built page, or the doctype and
  `<!--email_off-->` comments React cannot write). Never raise a count or add a file; a new exception needs Matias's OK.
- Check it: `cd app && node herramientas/verify-no-html.js`. CI runs it through `app/tests/test_no_html.js`.
- When you convert a file, lower its count in `html-debt.json` in the same commit (the check fails until you do), and remove
  the entry when it reaches zero.

## 12. Replace, don't keep the old way around (rule 10 of [`AGENTS.md`](../AGENTS.md))

Since 2026-12-01: no polling, no fallbacks, no backwards compatibility.

- Don't check for changes on a timer (`setInterval` / `setTimeout` re-fetch loops). Use Supabase Realtime, webhooks, or a refetch
  after the user's own action.
- When you change a feature, the new version replaces the old one in the same commit: delete the old code, routes, columns, flags,
  settings and their tests. No shims, adapters, dual reads/writes, "legacy" paths or try-new-then-old chains.
- The change is done only when the new feature has its own tests and they pass. If it can't be made to work, stop and report it;
  don't restore the old one. Any exception needs Matias's OK.
