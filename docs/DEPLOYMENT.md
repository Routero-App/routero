# Deployment on Cloudflare Pages

Netlify paused publishing (credits used up). Now everything is published on **Cloudflare Pages** (free plan), connected to GitHub
(`VBonsai7/routero`). There are **two Pages projects from the same repository**. Netlify is no longer used (its `netlify.toml`
files were removed on Nov 25 2026).

## 1. Project `routero` (the app) → `app.routerodispatch.com`

> **Reorganization (Nov 2026):** the app now lives in `app/` and the sales site in `venta/`. The settings below keep working through
> the compatibility shim `herramientas/build-pages.js`; the new settings to switch to (root directory `app` / `venta`) and the
> required variables `ROUTERO_SUPABASE_URL` / `ROUTERO_SUPABASE_KEY` (project `routero`) are in the root `README.md`, "Cloudflare Pages".

Workers & Pages → Create → Pages → Connect to Git → this repository:

| Field                     | Value                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project name              | `routero`                                                                                                                                              |
| Production branch         | `prod`                                                                                                                                                 |
| Framework preset          | `None`                                                                                                                                                 |
| Build command             | `node herramientas/build-pages.js app`                                                                                                                 |
| Build output directory    | `dist/sitio`                                                                                                                                           |
| Root directory (advanced) | _(empty: the repository root)_                                                                                                                         |
| Environment variables     | `NODE_VERSION` = `22` (`.node-version` sets it too), `ROUTERO_SUPABASE_URL`, `ROUTERO_SUPABASE_KEY` (Production and Preview; see the root `README.md`) |

The build (see `app/herramientas/build-pages.js`; the root one is only a shim that calls it): `node build.js` (it first renders the
page with Next through `herramientas/render-next.js` -> `app/out/`; with `ROUTERO_PUBLICO=1`: it requires `ROUTERO_SUPABASE_URL`
and `ROUTERO_SUPABASE_KEY`, refuses secret keys, requires the neutral seed and compiles the hashed files) → writes
`dist/sitio/_headers` → `herramientas/verify-published-site.js`. If the checker finds something (the pilot's key, internal files,
inline scripts, a `_headers` different from the source…) or the variables are missing, the build fails and **nothing is
published**.

**Security headers:** Cloudflare Pages uses `dist/sitio/_headers`. Its only source is `app/herramientas/headers.js` (strict CSP,
`nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS). To change a header, edit ONLY that file;
`app/tests/test_csp.js` and `app/tests/e2e_csp.mts` fail if `_headers` doesn't match. No `_redirects` is needed: the app navigates
with `#/routes`.

**CAPTCHA (Cloudflare Turnstile, Dec 9 2026 audit):** optional. The order to switch it on without locking anyone out:

1. Cloudflare → Turnstile → _Add widget_ (_Managed_ mode), with the app's domains (`app.routerodispatch.com` and the project's
   `*.pages.dev` preview one). It gives a **site** key (`0x…`, public) and a **secret** one.
2. Variable `ROUTERO_TURNSTILE_SITEKEY` = the site key (Production and Preview). The build validates it (it refuses the secret
   one), puts it in `window.ROUTERO.captchaSiteKey` and the CSP allows exactly `https://challenges.cloudflare.com` in `script-src`
   and `frame-src`. From that build on, Sign in, Create account, Forgot my password and Resend the email show the widget and send
   its token (`app/public/js/15-captcha.js`). While Supabase doesn't require it, the token is ignored.
3. With that build published: Supabase → Authentication → Attack Protection → _Enable CAPTCHA protection_, Turnstile provider, the
   **secret** key. From then on, a request without a valid token fails with our message (`login.captcha`).

Native app: Turnstile needs an `https://` origin and the iOS app runs on `capacitor://localhost`, so the store apps show the widget
in a frame of our website, `https://app.routerodispatch.com/native/captcha` (`src/native/captchaPage.tsx`, `js/15-captcha.js`). It is
the only page that may be framed, and only by `https://localhost` and `capacitor://localhost` (rule in `herramientas/headers.js`).
Order: that page must be on `prod` before a native build against production can sign anyone in, and the Codemagic groups need
`ROUTERO_TURNSTILE_SITEKEY`. Not tried on a real iPhone yet.

## 2. Project `routero-venta` (sales website) → `routerodispatch.com`

| Field                     | Value                                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Project name              | `routero-venta`                                                                                                  |
| Production branch         | `prod`                                                                                                           |
| Framework preset          | `None`                                                                                                           |
| Build command             | `node herramientas/build-pages.js venta`                                                                         |
| Build output directory    | `sitio-venta/dist`                                                                                               |
| Root directory (advanced) | _(empty: the repository root)_                                                                                   |
| Environment variables     | `NODE_VERSION` = `22`, `APP_URL` = `https://app.routerodispatch.com`, `SITE_URL` = `https://routerodispatch.com` |

This is the recommended form (it also checks that the plans match the schema in `supabase/migrations/`). An equivalent
alternative: Root directory `venta`, Build command `node build.js --salida dist`, Build output directory `dist`. `APP_URL` decides
where the "Create account"/"Sign in" buttons point (if it's missing, the value in `venta/config.json` is used). `venta/build.js`
already writes its `_headers` (a Pages-compatible format, checked in `app/tests/test_csp.js`) and a `404.html`, which Pages serves
only for routes that don't exist.

## 3. Custom domains

In each project: **Custom domains → Set up a custom domain**.

- `routero` → `app.routerodispatch.com` (CNAME record `app` → `routero-wws.pages.dev`).
- `routero-venta` → `routerodispatch.com` (root domain: the domain must be in Cloudflare as a zone for the flattened CNAME).
- `www.routerodispatch.com` is also attached to `routero-venta`, so it would serve a second copy of every page: the redirect rule
  "www to root" sends it to the root. A `_redirects` file can't do it: it doesn't match by host name. In Cloudflare, zone `routerodispatch.com` →
  Rules → Redirect Rules: wildcard `http*://www.routerodispatch.com/*` → `https://routerodispatch.com/${2}`, 301, preserve query
  string. Created on Dec 23, 2026 (ET).

Cloudflare issues the certificates on its own. The `*.pages.dev` addresses keep working.

## 4. Branch previews and the free plan's limits

Each push to another branch (today only `test`) creates a preview (`<branch>.routero-wws.pages.dev`, e.g.
`test.routero-wws.pages.dev`). They can be kept (useful to try on the iPad) or turned off in Settings → Builds & deployments →
_Preview deployments_ (or limited to some branches). On the free plan they **use no credits**, but they count toward the limits
([developers.cloudflare.com/pages/platform/limits](https://developers.cloudflare.com/pages/platform/limits/), checked on Nov 23
2026):

- **500 builds a month** per account (adding up both projects and every preview); **1 build at a time**; 20 min per build.
- 20,000 files per site, 25 MiB per file, 100 custom domains per project.
- `_headers`: at most 100 rules and 2000 characters per header. `_redirects`: 2000 static + 100 dynamic.

With two projects, each push to `prod` uses 2 builds. If they get close to the limit: turn off previews in `routero-venta` or use
_Build watch paths_ (e.g. `venta/*`, `app/legal/*`, `app/public/iconos/*` for the sales site).

## 5. Trying locally the same thing Pages publishes

```bash
node herramientas/build-pages.js app        # needs ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (environment or app/.env)
node herramientas/build-pages.js venta
node app/tests/e2e_csp.mts                  # app/dist/sitio served with its _headers, in Chrome (fake Supabase)
node app/tests/pages_server.mts             # local server with the headers from app/dist/sitio/_headers
```

## 6. State of the `herramientas/build-pages.js` shim and how to retire it

**State (Dec 1 2026):** the shim is still in the repository and CI exercises it in two steps. It exists because both Pages projects
were created with the repository root as the working folder. The repository can't know how they are configured today in
Cloudflare: until the change is confirmed, the shim stays.

What it does: `node herramientas/build-pages.js app` installs `app/`'s dependencies if they are missing, runs
`app/herramientas/build-pages.js` and copies `app/dist/sitio` to `dist/sitio`. `node herramientas/build-pages.js venta` runs
`venta/herramientas/generar-planes.js --verificar` and `venta/build.js --salida dist`, and copies `venta/dist` to
`sitio-venta/dist`.

To retire it, in this order:

1. **Cloudflare, project `routero`:** Root directory `app`, Build command `npm ci && node herramientas/build-pages.js`, Build output
   directory `dist/sitio`. The `ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY` variables stay the same (Production and Preview).
2. **Cloudflare, project `routero-venta`:** Root directory `venta`, Build command
   `node herramientas/generar-planes.js --verificar && node build.js --salida dist`, Build output directory `dist`.
   `venta/build.js` installs its dependencies only if they are missing.
3. **One correct deployment of each project** with the new configuration, in preview and in production. Without this nothing is
   deleted.
4. **In the repository, in a single commit:**
   - delete `herramientas/build-pages.js` (the root `herramientas/` folder is left empty);
   - `.github/workflows/pruebas.yml`: in the step "Lo publicado - mismo comando de Cloudflare Pages (shim de la raíz)" change
     `node herramientas/build-pages.js app` to `(cd app && node herramientas/build-pages.js)` and check `app/dist/sitio` instead of
     `dist/sitio`; in the step "Web de venta - mismo comando de Cloudflare Pages" use the new command inside `venta/` and check
     `venta/dist/_headers`;
   - `app/tests/test_csp.js`: remove the two lines that read the shim and check that it copies to the old folders;
   - `.gitignore`: remove `sitio-venta/dist/`;
   - documentation: the shim's row and the "Cloudflare Pages" section of `README.md`, the tables in sections 1 and 2 and the
     commands in section 5 of this document, the "Published" point of `docs/CONTRIBUTING.md` and the "Publishing it" section of
     `venta/README.md`;
   - comments that name it: `app/herramientas/build-pages.js` and `venta/build.js`.
5. `node app/tests/run.js` and CI's `logica` job green.

## 7. Publishing `test` → `prod` (every time)

It replaces the one-off checklist `LAUNCH_2026-12-18.md`. Only with Matías's explicit OK (rule 3 of `AGENTS.md`).

1. `node herramientas/before-publishing.js` (read-only). It shows the commits that go out, whether it is a fast-forward, the CI of
   `test`'s tip and the manual steps this publish needs. If it ends in ✗, nothing is published.
2. Do the manual steps it listed **at the same moment** as the push: new migrations on `routero-produccion`, Edge Functions, legal
   texts (lawyer + `app/legal/activar-legales.sql`), `pagosHabilitados`, native app (Codemagic).
3. `git push origin test:prod` (fast-forward; never forced).
4. Afterwards: both Cloudflare Pages deployments (`routero`, `routero-venta`) at "success", and sign in once at
   https://app.routerodispatch.com with a real account.
5. Record the publish in `docs/STATUS.md` ("Done") and in Notion.

### The next publish: two migrations before the push

`20261227160000` and `20261227160100` go on `routero-produccion` **before** `git push origin test:prod`, not after: with the new app on the
old database the stock figures are wrong (recent movements are not added). Delete this section once they are published.

Between the migrations and the new app, someone using the old one:

- **Already inside:** nothing changes. Their stock, sales and updates stay right.
- **Opens or reloads the company:** the stock is right. Inventory → Movements and the backup lack the movements of the last 90 days, and
  a product with loaded stock and no sales can't be deleted, until they reload with the new app.
- **In the middle of opening a large company at that very moment:** it can stop with an error; reloading fixes it.

### Measurement without third-party scripts

The sales website carries no JavaScript (a product decision), so Cloudflare Web Analytics is not used (it injects a script). It is
measured like this:

- **Visits:** Cloudflare → zone `routerodispatch.com` → Analytics & Logs → Traffic. It comes from the server, with nothing on the
  page. Cloudflare's proxy (orange cloud) has to be on in the DNS record.
- **Funnel** (accounts → companies → trial → first sale → payment): `node herramientas/trial-summary.js` every week
  (`herramientas/README.md`).

### Search Console (only once, Matías does it)

1. https://search.google.com/search-console → Add property → **Domain** → `routerodispatch.com`.
2. Google shows a TXT record. In Cloudflare → DNS → Records → Add record: type `TXT`, name `@`, content the one Google gave.
3. Back in Search Console → Verify. Then: Sitemaps → submit the **full** address `https://routerodispatch.com/sitemap.xml` (on a
   Domain property, only `sitemap.xml` gives "Invalid sitemap address").
4. Wait 4 to 6 weeks of data before P19 (long questions for SEO, `docs/STATUS.md`).

## 8. When an alert arrives

`.github/workflows/vigilancia.yml` runs `herramientas/watch-service.js` every 15 minutes: the app's page and code, the sales website,
the sign-in service and the database. Three failures in a row open an issue, "Routero is not answering", which GitHub emails to whoever
watches the repository (Watch → All activity, or Custom → Issues); it closes by itself when everything answers.

**What makes it 15 minutes.** GitHub runs a schedule only from `prod` and only when it has room: between Dec 24 and 27 2026 it ran every
2.5 to 7 hours. So each run starts the next one after the wait timer of the `vigilancia` environment, and the schedule only starts the
chain again if it stops. Waiting uses no machine and costs nothing while the repository is public. **It needs one setting, once** (repository
admin): GitHub → Settings → Environments → `vigilancia` (create it if it isn't there) → Wait timer: 15 → Save protection rules. Without it
the runs end with a warning and only the schedule is left. To stop it: Actions → Vigilancia → ⋯ → Disable workflow.

| Part named in the alert   | Look at                                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| App page, Sales website   | Cloudflare → Workers & Pages → the project → last deployment; go back with "Rollback to this deployment". https://www.cloudflarestatus.com |
| Sign-in service, Database | Supabase → `routero-produccion`: paused project (Free pauses it after a week without use: Restore), then Logs. https://status.supabase.com |

It doesn't see: an error inside one screen (the person can write to support from the notice), a slow app, emails that don't arrive, or
somebody guessing passwords (`SECURITY.md` §6).
