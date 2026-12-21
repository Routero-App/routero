# Routero

Sales and delivery app for distributors plus its sales website, published on Cloudflare Pages: the app at
https://app.routerodispatch.com and the website at https://routerodispatch.com. Back end: Supabase.

**The app is a Next.js shell around a classic-script JavaScript runtime.** Next.js (Pages Router, static export) only renders the
HTML page. The app itself is 54 classic `<script>` files in `app/public/js/` that share the global `LP` and draw every screen; they
are served as written, with no framework and no React in the browser. The web app is **online-only**: nothing is stored on the device
(no IndexedDB, no localStorage; the Auth session lives in the tab's sessionStorage), the company is loaded from Supabase on every
opening and every write goes to the server at once. Offline use is planned for the native apps. npm is needed for the shell, the
build and the tests. How the pieces fit: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

**Before working here, read [`AGENTS.md`](AGENTS.md)**: the rules and the index of the base documents (product, architecture,
database, security, design system, code style, testing).

## Repository map

| Folder                                            | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Docs                                                                                                       |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `app/`                                            | **The web app** (and its native iOS/Android wrapper). A Next.js project (Pages Router, static export): `src/pages/_document.tsx` is the HTML shell (the former `index.html`), `src/pages/index.tsx` is the route `/`, `src/shell/` holds the exact markup and the script load order; `public/` holds the plain-JavaScript app served as-is (`js/` = global `LP`, classic `<script>` files, `css/`, `iconos/`, `sw.js`, `manifest.webmanifest`, the published `legal/*.html`); `legal/` keeps the legal sources (`*.md`, `config.json`); `data/plantillas/` (business templates), `build.js`, `herramientas/` (build and check tools), `tests/` (tests), `native-app/` (Capacitor + Codemagic), `audit/images.json` | `app/README.md` (code guide), docs next to each module in `app/public/js/*.md`, `app/native-app/STORES.md` |
| `venta/`                                          | **The sales website** (static HTML/CSS, no browser JavaScript), its content (`contenido/`), build and tests (`tests/`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `venta/README.md`, `venta/EDITING_CONTENT.md`                                                              |
| `supabase/`                                       | **Database**: the whole schema in ONE file (`migrations/20261125000500_routero_esquema.sql`), Edge Functions, and the SQL tests (`tests/`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `docs/DATABASE.md`, `supabase/tests/README.md`                                                             |
| `docs/`                                           | Cross-project docs: contributing, architecture, tests, deployment, domain, the original spec, manuals, security and legal audits, the modernization record (`modernization/`) and archived working documents (`archivo/`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `docs/CONTRIBUTING.md` (start here), `docs/ARCHITECTURE.md`, `docs/TESTING.md`                             |
| `herramientas/build-pages.js`                     | Temporary Cloudflare compatibility shim (see below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | —                                                                                                          |
| `.github/workflows/pruebas.yml`, `codemagic.yaml` | CI (GitHub Actions) and native builds (Codemagic)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | —                                                                                                          |

The sales website shares two things with the app: the legal documents (`app/legal/*.md`, `app/legal/config.json`) and two icons
(`app/public/iconos/`); its plans are generated from `supabase/migrations/`.

## Build and test

Requirements: Node 22 (`.node-version`), and for browser tests Google Chrome (Playwright comes with `npm ci`; only the photo-matching test needs Python 3).

### App (`app/`)

```bash
cd app
npm ci                                   # next + react (the page shell) and esbuild (legal generator + minifies the published files)
npm run dev                              # next dev: local preview of the app (served from src/ + public/)
node herramientas/render-next.js         # Next static export -> app/out/ (unminified equivalent of the old app root; index.html + copies of public/)
node build.js                            # calls render-next.js, then dist/index.html (single file) + dist/sitio/ (compiled site); login off without the variables
node herramientas/build-pages.js         # publishing build = what Cloudflare runs: needs ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY
node tests/run.js                   # Node tests ("Todo en verde")
npm run typecheck                        # TypeScript check of the page shell (next typegen && tsc --noEmit)
npm run typecheck:runtime                # TypeScript check of the runtime modules annotated with JSDoc (tsconfig.runtime.json)
npm run format:check                     # Prettier over the whole repository (npm run format rewrites)
node tests/e2e.mts index dist        # browser walk-through (all browser tests: see the "navegador" job in .github/workflows/pruebas.yml)
cd native-app && npm ci && npm run web   # native wrapper: copies the compiled site into www/ (needs the same variables)
```

What `dist/sitio` ships: `index.html`, `sw.js`, `manifest.webmanifest`, `iconos/`, `legal/*.html`, and only **compiled, minified,
content-hashed** assets: `js/cabecera.<hash>.js` (preferences + accessibility, in `<head>`), `js/splash.<hash>.js`, `js/app.<hash>.js` (all the other scripts in their
original order, including the generated client configuration and `99-boot.js`), `css/app.<hash>.css`, plus the bundle of the
account-deletion page. The service worker's precache list and cache version are generated from the emitted files on every build.
`_headers` (written by `herramientas/write-headers.js` from `herramientas/headers.js`) keeps the strict CSP and gives the hashed
files a one-year immutable cache while `index.html` and `sw.js` are always revalidated. esbuild is required: it compiles the
generator of the legal pages (`src/legal/`) and minifies what is published; without it the build stops and says so.

### Sales website (`venta/`)

```bash
cd venta
node herramientas/generar-planes.js --verificar && node build.js --salida dist   # what Cloudflare runs
node tests/run.js                   # Node tests
node tests/e2e_sales_site.mts      # browser test
```

### Database

```bash
PGURL=postgres://postgres:PASSWORD@localhost:5432 bash supabase/tests/sql.sh   # disposable PostgreSQL only, never a hosted Supabase
```

## Environment variables

| Variable                         | Used by                                                                         | Required                                                                                                          | Value                                                                                                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ROUTERO_SUPABASE_URL`           | app build (`app/build.js`), CSP (`app/herramientas/headers.js`), native wrapper | **Yes** for publishing builds (Cloudflare project `routero`, Codemagic); optional locally (without it: login off) | `https://<project-ref>.supabase.co` of the Routero Supabase project (`prod` → `routero-produccion`, `test` → `routero-pruebas`, see `docs/SECURITY.md` §6; Supabase → Project Settings → API) |
| `ROUTERO_SUPABASE_KEY`           | same                                                                            | same                                                                                                              | That project's **publishable** key (`sb_publishable_…`). Secret keys (`sb_secret_…`) and `service_role` JWTs are refused by the build                                                         |
| `ROUTERO_TURNSTILE_SITEKEY`      | app build, CSP                                                                  | No (without it: no CAPTCHA widget)                                                                                | Cloudflare Turnstile **site** key (`0x…`) of the widget on the login screens. Enable CAPTCHA in Supabase Auth only after a build with it is live                                              |
| `APP_URL`, `SITE_URL`, `BUY_URL` | sales website build                                                             | No (default: `venta/config.json`)                                                                                 | `https://app.routerodispatch.com`, `https://routerodispatch.com`                                                                                                                              |
| `ROUTERO_PUBLICO`                | set by the build scripts                                                        | —                                                                                                                 | `1` = publishing build (requires the Supabase variables)                                                                                                                                      |
| `ROUTERO_COMERCIAL`              | native `--produccion`                                                           | —                                                                                                                 | `1` = stop if legal documents are still drafts                                                                                                                                                |

To build locally the way Cloudflare does, copy `.env.example` (repository root) to `app/.env` (git-ignored); real environment variables take precedence over it. Only a publishing build reads that file (or any build run with `ROUTERO_ENV_FILE=1`); a plain `node app/build.js` and the tests ignore it, so they behave the same on every machine.

A Supabase publishable key is **public by design**: whatever the build writes is readable in every visitor's browser. Taking it
out of the repository keeps the repository clean and lets each environment use its own project; the data is protected by Row Level
Security in Supabase, not by hiding this key. Never put a secret or `service_role` key in any of these variables.

## Cloudflare Pages

Both projects build from this repository. Until their settings are changed, the old settings keep working through the shim
`herramientas/build-pages.js` (it runs the real builds in `app/` and `venta/` and copies the output to the old folders):

| Project                   | Old settings (still working)                                                          | New settings (switch to these)                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `routero` (app)           | root `/`, command `node herramientas/build-pages.js app`, output `dist/sitio`         | root directory `app`, command `npm ci && node herramientas/build-pages.js`, output `dist/sitio`                                 |
| `routero-venta` (website) | root `/`, command `node herramientas/build-pages.js venta`, output `sitio-venta/dist` | root directory `venta`, command `node herramientas/generar-planes.js --verificar && node build.js --salida dist`, output `dist` |

Project `routero` needs the environment variables `ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY` (Settings → Variables and
Secrets, for Production and Preview) **before** the next deployment: without them the build fails on purpose. `NODE_VERSION` = `22`
can stay (each project folder also has a `.node-version`). After both projects use the new settings, retire the shim: the exact
list of what to change is in `docs/DEPLOYMENT.md`, section 6.

## Working rules

1. Two branches: `prod` is what is published and `test` is where everyone works; `git push origin test:prod` publishes
   (details in `docs/CONTRIBUTING.md`).
2. Before pushing to `test`: `node app/tests/run.js` and `node venta/tests/run.js` green and `node app/build.js` without
   errors. GitHub also runs the SQL and browser tests on every push.
3. Database changes: a new file in `supabase/migrations/`, tested on a disposable database, never on the pilot's project.
4. No secret keys in the repository (or in the build variables): only publishable keys, and those only through the environment.
5. No real company's data (customers, prices, photos, config) in this public repository. The tests use an invented company
   (`app/tests/test-data/`); `privado/` is ignored by Git for anything kept locally.
