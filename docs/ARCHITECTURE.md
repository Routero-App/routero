# Routero's architecture

How the repository is built today (base document **ARCHITECTURE**; index of the base documents in [`../AGENTS.md`](../AGENTS.md)).
To work on it, start with [`CONTRIBUTING.md`](CONTRIBUTING.md); for the details of the app's code,
[`../app/README.md`](../app/README.md). Product: [`PRD.md`](PRD.md). Database: [`DATABASE.md`](DATABASE.md).

## 1. In one sentence

The app is **a page skeleton that Next.js renders and a classic JavaScript runtime that draws every screen**. It is not a React
application: React runs when the site is built and never reaches the browser.

## 2. Map

| Folder                        | What it is                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------ |
| `app/`                        | The web app and its native wrapper (`app/native-app/`, Capacitor)                          |
| `venta/`                      | The sales website: static HTML and CSS, with no JavaScript in the browser                  |
| `supabase/`                   | The schema (`migrations/`), the Edge Functions (`functions/`) and the SQL tests (`tests/`) |
| `docs/`                       | Documents for the whole project                                                            |
| `herramientas/build-pages.js` | A temporary shim for Cloudflare Pages ([`DEPLOYMENT.md`](DEPLOYMENT.md), section 6)        |

## 3. Skeleton and runtime

### The skeleton (`app/src/`)

- `src/pages/_document.tsx` writes the whole page: the `<head>`, the boot screen, the empty containers (`#splash`, `#cargando`,
  `#app`, `#capa-modales`, `#toasts`) and one `<script src>` tag for each runtime file.
- `src/shell/scripts.ts` is the list of those files **in load order**. `src/shell/AppShell.tsx` (sidebar, header, bottom bar) and
  `src/shell/Splash.tsx` (boot screen, the truck door that `js/00-splash.js` opens and the login closes) hold the skeleton's markup.
- `src/pages/index.tsx` is the `/` route. It draws nothing and declares `unstable_runtimeJS: false`: the exported page carries
  neither the React runtime nor any Next script.
- `src/pages/_app.tsx` only sets the `viewport` tag.
- `src/types/lp.d.ts` declares the global names that the skeleton and the runtime share (`window.LP`, `window.ROUTERO` and the
  test switches).
- `src/legal/` is not part of the page: it is the source of the legal documents (section 8). Next does not publish it; the
  generator uses it at build time.

All of `src/` is strict TypeScript (`tsconfig.json`). `npm run typecheck` checks it (`next typegen && tsc --noEmit`) and so does
`next build`: a type error stops the build. `tests/test_shell.js` watches the script list: that the files exist, that none repeats,
that the order is the expected one, that the exported page loads them that way and that the service worker precaches them.

`next.config.mjs` uses `output: "export"`: `next build` leaves an `index.html` and a copy of all of `app/public/` in `app/out/`.

### The runtime (`app/public/`)

- `public/js/`: about 53 classic scripts (not modules; the exact list is `src/shell/scripts.ts`) that share a single global
  object, `LP` (`LP.util`, `LP.datos`, `LP.ui`, `LP.recibo`, `LP.pantallas.*`…). They are served as written; they don't go through
  React or a bundler during development.
- The **load order is part of the contract**: each file uses what the earlier ones defined (utilities → seed → data → receipts →
  interface → screens → boot).
- Each screen registers itself as `LP.pantallas.<name>` and opens with a hash route (`#/pos`, `#/clientes/nuevo`). There are no
  server routes.
- `public/css/` (5 stylesheets), `public/iconos/`, `public/sw.js`, `public/manifest.webmanifest` and `public/legal/` complete what
  is served.
- Three files in `public/js/` are generated and not edited by hand: `00-seed-data.js` (neutral seed), `00-template-data.js` (from
  `data/plantillas/*.json`) and `09-legal-documents.js` (from `legal/*.md`).

Identifiers, file names and comments in the code are English (translated on Dec 21 2026); the names under `LP` that are still
Spanish, the DOM ids and classes, stored data keys and routes are kept on purpose (see [`GLOSSARY_ES_EN.md`](GLOSSARY_ES_EN.md)).

### Types in the runtime (gradual)

The runtime is still JavaScript: it is not compiled and the files are served as written. What exists is a type check over the
modules that have already been annotated with JSDoc, without touching their code:

- `tsconfig.runtime.json` lists those files one by one (`include`). Today they are the leaf modules: `02-util.js`, `03-i18n.js`,
  `i18n/en.js`, `i18n/es.js` and `receipt.js`. Each one starts with `// @ts-check`.
- `npm run typecheck:runtime` (`tsc -p tsconfig.runtime.json`) checks them against ES2019 and the DOM: it warns about a method that
  doesn't exist, an API newer than ES2019, a repeated key in a dictionary, a parameter without a type or a type that doesn't match
  its JSDoc.
- `src/types/lp.d.ts` declares the global names (`LP` is `any` on purpose: describing all of it would mean describing the whole
  runtime) and `src/types/runtime.d.ts`, what only the runtime needs.

To add a file to the list: [`CONTRIBUTING.md`](CONTRIBUTING.md), section 10.

### What not to do

Don't rewrite screens in React, don't turn the scripts into ES modules and don't change the load order. The DOM's ids, classes and
`data-*` attributes are used by the tests and by the runtime itself.

## 4. Data flow

The web app is **online only**. The data layer is `LP.datos` (`public/js/01-store.js`): an **in-memory** copy of the chosen
company. Nothing of the company is stored on the device (no IndexedDB, no localStorage); the Auth session and the preferences
without a session live in the tab's `sessionStorage` (`02-preferences.js`). Money always goes in whole cents.

| Mode    | When                                                           | Where the data lives                                             |
| ------- | -------------------------------------------------------------- | ---------------------------------------------------------------- |
| Local   | `node build.js` without variables: sign-in switched off        | A neutral seed in memory; lost on reload (tests and development) |
| Routero | A build with `ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY` | In Supabase; the device only has the in-memory copy              |

In Routero mode (`15-login.js` and `04-entity-sync.js`):

1. When a company is chosen the store starts empty and fills from the server: a first compact read (`routero_sync_compacto`,
   `public/js/COMPACT_SYNC.md`) and then by cursor (`routero_cambios_desde`). The first read brings the stock as totals; the list of
   stock movements is read when a screen shows it.
2. Every write is sent **right away** as an operation with its own identifier to `routero_aplicar` or to that action's function
   (`routero_venta_confirmar`, `routero_abono_registrar`…). Retries use the same identifier, so the server never applies anything
   twice (`routero_private.operaciones_aplicadas`). If the server refuses one for being overloaded, the app sends it again by itself when
   the wait between retries ends (40 s, doubling up to 5 min). That is the only timer: it exists only while this person has unsent
   work, and it never asks for other people's changes.
3. Other people's changes arrive by **event**: a single Realtime subscription to `routero_senal` (only the revision, never the
   data; one message per operation, however many rows it writes), returning to the tab, reconnecting or the person's own action. There is no polling (rule 10 of `AGENTS.md`).
4. The real security is on the server (read-only RLS + functions; see [`SECURITY.md`](SECURITY.md)). The client only hides what
   cannot be done.

The Supabase URL and key are **not in the repository**: `herramientas/env-config.js` reads them from environment variables at
build time and refuses secret keys.

### External services

| Service          | What for                                                           | From where                                           |
| ---------------- | ------------------------------------------------------------------ | ---------------------------------------------------- |
| Supabase         | Auth, PostgreSQL, Storage (photos), Realtime, Edge Functions       | Browser (publishable key) and Edge Functions         |
| Stripe           | Checkout, billing portal, webhook (billing switched off)           | Edge Functions only (`supabase/functions/`)          |
| Cloudflare Pages | Hosts the app and the sales website; DNS for `routerodispatch.com` | Build from GitHub ([`DEPLOYMENT.md`](DEPLOYMENT.md)) |
| Codemagic        | Builds the iOS/Android apps                                        | `codemagic.yaml`                                     |
| GitHub Actions   | CI (`.github/workflows/pruebas.yml`)                               | —                                                    |

There is no analytics, CDN, external fonts or any other service in the code.

## 5. Build

| Step                         | Command (from `app/`)              | Result                                                                                                                                          |
| ---------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Generated sources and export | `node herramientas/render-next.js` | Regenerates the templates and the legal texts, runs `next build` and leaves `out/` (not minified)                                               |
| Compiled site                | `node build.js`                    | Runs the previous step and writes `dist/index.html` (a single file, to open without a server) and `dist/sitio/`                                 |
| Publishing                   | `node herramientas/build-pages.js` | `build.js` with `ROUTERO_PUBLICO=1` (it requires the variables and the neutral seed), writes `dist/sitio/_headers` and checks what is published |

`build.js` has no fixed lists: it reads `out/index.html`. Each group of consecutive `<script src>` tags becomes one minified file
and each group of stylesheets another, with the hash of its content in the name (`js/app.<hash>.js`, `css/app.<hash>.css`). Each
script is minified on its own with esbuild and then they are concatenated in the original order; there is no bundling and global
names are not renamed.

esbuild is required: besides minifying, it compiles the source of the legal documents, which is the first step of the build.
Without it (`npm ci` installs it) the build stops with a message that says so.

The publishing build fails, and Cloudflare does not publish, if `verify-published-site.js` finds keys, internal files, data from a
real company, inline scripts or a `_headers` different from the source.

## 6. Service worker

`public/sw.js` precaches the app's files (the `ARCHIVOS` list) and answers **from the network first** and, if that fails, from
the saved copy: the app opens faster and shows its screen even if the connection drops, but **without the server there is no data**
(the web app is online only, section 4). `99-boot.js` registers it only over http or https (not in the native app) and, when a new
version of the service worker takes control, it **never reloads the page on its own**: it shows a fixed notice with a "Reload"
button and the page reloads only if the person taps it (a half-finished sale is not lost).

- In `out/` the `ARCHIVOS` list written by hand in `public/sw.js` applies.
- In `dist/sitio/`, `build.js` replaces that list with the files it emits and adds the build hash to `VERSION`. The version does
  not need to be bumped by hand for devices to update (the header comment in `sw.js` that asks to change it by hand is old).
- `dist/index.html` (single file) and the native app carry no service worker.

## 7. Content security (CSP)

The only source of the app's headers is `app/herramientas/headers.js`; the publishing build writes them to `dist/sitio/_headers`.
The policy is strict:

- `script-src 'self'`: no inline scripts and no `unsafe-eval`. That is why the skeleton has no `<script>` with code inside and the
  boot screen lives in its own file (`js/00-splash.js`).
- `connect-src` and `img-src` name exactly the configured Supabase project, with no wildcards.
- `style-src` does allow `unsafe-inline`; the reason is explained in the file itself.
- There is no CDN and no resources from other servers. The Supabase client is copied into `public/js/vendor/supabase.js`.

The native app gets no headers: it carries the same policy in a `<meta>` tag (`native-app/scripts/csp-meta.js`). The sales website
has its own, stricter policy (`script-src 'none'`), in `venta/build.js`.

## 8. Legal documents

The texts are `app/legal/*.md` (English and Spanish in the same file) and `app/legal/config.json`. The code that converts them is
TypeScript, in `app/src/legal/`:

- `documents.ts` reads the texts and the configuration, fills the placeholders (`{{operador}}`…), computes the SHA-256 hash of each
  text and converts it to HTML. It is the typed model: `LegalDocument`, `LegalConfig`, `LegalType`.
- `render.tsx` builds each document's page. The body (navigation, text and the footer with the hash) is a React component that is
  turned into HTML at build time; React does not reach the browser.

`herramientas/generate-legal.js` compiles those files with esbuild, in memory, and writes on every build:

- `public/legal/terminos.html`, `privacidad.html`, `cookies.html` and `reembolsos.html`, static pages without scripts that the app
  links to and the service worker precaches;
- `public/legal/eliminar-cuenta.html`, the account deletion page (component `src/legal/deleteAccount.tsx`), which loads its own
  script (`public/legal/eliminar-cuenta.js`);
- `public/js/09-legal-documents.js`, with the exact text and its SHA-256 hash, which is what the app shows and records on
  acceptance;
- `legal/manifest.json`, with the hashes.

The `.html` pages are NOT in Git (`app/.gitignore`): the source is TypeScript and they are generated on every build and before
`npm run dev`. `09-legal-documents.js` and `manifest.json` are in Git. `tests/test_legal_pages.js` checks that those two match
byte for byte what the generator computes, that no `.html` page comes back into Git, that the legal pages stay without scripts,
that the deletion page keeps what its script uses and that the published hash is the text's.

The hash is computed over the text: changing a comma changes the document the user accepted. The sales website turns the same
`.md` files into its pages (`venta/src/site/legal.ts` reads them as typed data; the components show them).

The pages are not Next routes (`src/pages/legal/...`) on purpose: Next writes different HTML (with `<head>`, `<body>` and
`<div id="__next">`) and the published pages would no longer be identical. The test of that option is in
[`modernization/REPORT.md`](modernization/REPORT.md), phase 5.

## 9. Sales website (`venta/`)

Next.js is used only as a generator. Each page is a React component in TypeScript (`src/site/`: `frame.tsx`, `pages.tsx`,
`experience.tsx`, `pieces.tsx`); the data (configuration, texts from `i18n/`, content from `content/`, plans and legal documents)
is read by `src/site/data.ts`, which Node loads without compiling. `src/pages/` renders those components and leaves a reference
copy of each page in `.next/referencia/`; `build.js` turns `out/` into the published folder (`dist/`), checks that each page matches
its reference byte for byte, minifies and writes the hashed CSS, the sitemap and `_headers`. There is no HTML written as text in the
source code (except the doctype and the `email_off` comments in `src/site/wrapper.ts`, which React cannot write). No page carries
JavaScript.

## 10. Native app (`app/native-app/`)

A Capacitor wrapper for Android and iOS. `scripts/prepare-web.js` runs the publishing build and copies `dist/sitio` to `www/`
without the service worker. The native projects are generated; they are not in Git. The builds are done in Codemagic
(`codemagic.yaml`).

Only in the store apps: sharing a receipt as a picture and short vibrations (`js/17-native.js`, official Capacitor plugins), the
phone's print sheet (`js/12-system-printing.js`), and the sign-in CAPTCHA shown in a frame of our website
(`/native/captcha`, see `DEPLOYMENT.md`).

## 11. Tests

The full map is in [`TESTING.md`](TESTING.md). In short: Node tests that load the real runtime files, browser walkthroughs with
Playwright and Chrome (with a simulated Supabase), SQL tests on a disposable PostgreSQL, and checkers for what is published.

## 12. Deployment

`test` and `prod` are the only two branches. Cloudflare Pages builds every push: `test` on its fixed preview and `prod` on
`app.routerodispatch.com` and `routerodispatch.com`. Only Matías decides to publish (`git push origin test:prod`). Details:
[`DEPLOYMENT.md`](DEPLOYMENT.md) and [`DOMAIN.md`](DOMAIN.md).

## 13. Decisions taken (don't reopen them without asking Matías)

- The runtime is classic JavaScript with a global `LP`; it is not rewritten in React or as ES modules (section 3).
- Next.js only as a static generator (`output: "export"`, no React JavaScript in the browser).
- The web app is online only; nothing of the company on the device. Offline work, only in the native apps and later on.
- Supabase is the whole back end; there is no server of our own. Writes only through server functions, reads with RLS.
- No HTML in the source code (rule 9) and no polling, fallbacks or backwards compatibility (rule 10).
- No CDN, analytics or resources from other servers; strict CSP.
- The sales website carries no JavaScript.
- Payments only on the web, with Stripe Checkout; the native apps show no prices or purchases.
- Two branches, `test` and `prod`; no new branches.
- Money in whole cents in every layer.
