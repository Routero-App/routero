# Routero's sales website (`venta/`)

A static site (HTML + CSS, **no JavaScript in the browser**) to sell Routero, generated with **Next.js** (`output: "export"`, Pages Router; it is only used as a generator: no page includes the React runtime): home, pricing, frequently asked questions, contact and the legal documents. In English, with a switch to Spanish (`/es/…`). Planned architecture:

| Address                   | What it is                                    |
| ------------------------- | --------------------------------------------- |
| `routerodispatch.com`     | **This sales website**                        |
| `app.routerodispatch.com` | The web app (https://app.routerodispatch.com) |
| Store apps                | Only for signing in                           |

The addresses are **configuration** (`config.json`), not written into the pages. `config.json` already points to our own domain; what is left to do by hand in the dashboards is in [`../docs/DOMAIN.md`](../docs/DOMAIN.md).

## Folder

```
venta/
  config.json          APP_URL (https://app.routerodispatch.com), SITE_URL, sign-up parameter, support (email and TELEFONO for calls and WhatsApp), pagosHabilitados:false
  package.json         next@16.4.6, react and react-dom 19.2.9 (exact versions; package-lock.json committed). Install: npm ci
  tsconfig.json        Strict TypeScript for src/ (the pages are React components in TypeScript; there is no HTML in strings). Check: npm run typecheck
  next.config.mjs      output: "export", trailingSlash: true
  src/pages/           [[...ruta]].tsx (every page), 404.tsx and _document.tsx (writes the whole document with the components in src/site/).
                       Each page carries unstable_runtimeJS = false: Next writes no <script>
  src/site/            data.ts (reads config, i18n, plans, content and legal documents and describes each page; TypeScript without JSX that Node loads directly, used by build.js),
                       collections.ts, legal.ts (turns ../app/legal/*.md into typed data: titles, paragraphs, lists), texts.ts, types.ts, wrapper.ts (doctype and email_off comments),
                       and the TSX components: frame.tsx (html, head, header, footer), pages.tsx (home, pricing, FAQ, legal, 404), experience.tsx (product, guides, demo, forms), pieces.tsx, render.tsx
  build.js             node build.js  ->  dist/   (also: --salida folder). Runs `next build` and turns out/ into the published folder:
                       minifies HTML and CSS (minify.js), writes the hashed CSS, sitemap.xml, robots.txt, _headers and copies public/. Next's own files (_next/…) are not published.
                       If node_modules is missing, it runs `npm ci` on its own (Cloudflare runs node herramientas/build-pages.js venta, which doesn't install it).
  i18n/en.json es.json The website's own dictionaries (it doesn't use the app's); the build fails if they don't have the same keys
  public/css/sitio.css Styles (our own fonts, no external resources)
  public/fonts/        Bricolage Grotesque and Routero Mono (a subset of IBM Plex Mono with a slashed zero; OFL license)
  public/img/          Screenshots (app-*-en/es: AVIF, a 1080 px AVIF for phones, WebP behind), og.png, favicon.ico
  data/planes.json     Plans and prices GENERATED from the consolidated schema (`supabase/migrations/20261125000500_routero_esquema.sql`; don't edit by hand)
  herramientas/        generar-planes.js, screenshots.mts, og.py
  PAYMENTS.md          Design of billing with Stripe Checkout (not implemented)
  capturas-revision/   Screenshots of the page for review (the test generates them with --capturas)
  tests/               test_*.js (node venta/tests/run.js) and e2e_sales_site.mts
  (shared with the web app: ../app/legal/ documents and config.json, ../app/public/iconos/; plans come from ../supabase/migrations)
```

`generar-planes.js` and `capturas-revision/` keep their Spanish names: the Cloudflare build command and CI's artifact upload call them by those names.

## Commands

```bash
cd venta && npm ci                                 # installs Next.js (once)
npm run dev                                        # preview with next dev (http://localhost:3000; copies the shared icons to public/, ignored by git)
node venta/build.js                                # builds venta/dist/  (next build + preparing the published folder)
node venta/herramientas/generar-planes.js          # regenerates data/planes.json from the schema in supabase/migrations (--verificar to only check)
node venta/herramientas/screenshots.mts            # regenerates public/img/app-*.webp and .avif (and their size in content/demos/*.json) with a signed-in test account, simulated Supabase and made-up material (fixed seed)
python3 venta/herramientas/og.py                   # regenerates public/img/og.png (after building)
node venta/tests/run.js                            # Node tests
node venta/tests/e2e_sales_site.mts [--capturas]   # test in Chrome (Playwright comes with npm ci; needs Google Chrome)
```

`APP_URL`, `SITE_URL` and `BUY_URL` can also be passed as environment variables at build time (they override `config.json`); they must be `https://` without a path.

## Buttons and links to the app

- **Make my first receipt** (home page: hero and closing band) -> `APP_URL/?probar=1`: the app on a new receipt with sample products and no account (`app/public/js/15-guest.js`, test: `app/tests/e2e_guest.mts`).
- **Start free trial**, on every page -> `APP_URL/?crear=1`. The app (`app/public/js/15-login.js`) opens the **Create account** tab directly, removes the parameter from the address and respects sessions already started (test: `app/tests/e2e_login_create.mts`). It also accepts `#crear`.
- **Sign in** -> `APP_URL/`. **Delete account** (footer) -> `APP_URL/legal/eliminar-cuenta.html`.
- The button under "Ready to buy?" also says **Start free trial** and leads to sign-up, because billing is off; the text beside it explains how a plan is invoiced after the trial. See `PAYMENTS.md`.

## Prices

They come from `data/planes.json`, generated by `herramientas/generar-planes.js` from the `routero_private.planes` table of the consolidated schema `supabase/migrations/20261125000500_routero_esquema.sql`: Essential USD 49 / 3 people, Distribution USD 99 / 7, Business USD 179 / 15; yearly = 10 months; extra person USD 15; setup USD 99; a 7-day trial; a Distribution offer of $69 per month for the first 2 months ($138 total) for new businesses. **Final** (approved on Nov 25 2026, `definitivo: true`): the pricing page no longer shows the proposal notice. If the schema changes, CI fails until the JSON is regenerated.

## Online payment on the website

`config.json` → `pagosHabilitados` decides the purchase texts: off (today), "Ready to buy?" and the payment question say that billing is agreed by email; on, they say you pay by card on Stripe from My plan (`price.buy.p.online`, `faq.pay.online`). Switch it on together with the server's switch (`PAYMENTS.md`, step 6).

## Legal

`app/legal/*.md` becomes `/legal/terms|privacy|refunds|cookies/` (and `/es/…`): English and Spanish separately. **Published** (version 2026-12-26, in force since Dec 26 2026): no draft notice, indexable and in the sitemap. With `publicado:false` they show the notice again, `noindex`, and leave the sitemap.

## Security and privacy

`_headers` (generated) sets a strict CSP (`default-src 'none'`, no scripts, only our own styles, no connections), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, HSTS. There are no cookies, analytics or requests to third parties (not even fonts: they travel in `/fonts`). The screenshots use only made-up data.

## Publishing it (Cloudflare Pages, project `routero-venta`, root domain)

It is published on Cloudflare Pages. The exact configuration is in [`../docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md): root = repository, build `node herramientas/build-pages.js venta`, output `sitio-venta/dist` (compatibility shim; new settings in the root `README.md`), variables `NODE_VERSION=22`, `APP_URL=https://app.routerodispatch.com`, `SITE_URL=https://routerodispatch.com`. Also: in Supabase (Authentication -> URL Configuration) add `https://app.routerodispatch.com` to _Site URL / Redirect URLs_, and update the delete-account link the stores use when the app's address changes.

## Tests and CI

`venta/tests/e2e_sales_site.mts` builds the site and walks every page in en/es: no console errors or warnings, 0 external requests, valid internal links and anchors, CTAs to `APP_URL`, no "La Popular" or real brands, no inline content, axe-core WCAG A/AA, no overflow on mobile, CSP, sitemap and `APP_URL`/`SITE_URL` changed per environment. It runs in `.github/workflows/pruebas.yml` (job `navegador`; the build and `generar-planes.js --verificar` in the `logica` job).

## Pending (Matías)

- Switch online billing on: Stripe account, prices, functions and webhook (`PAYMENTS.md`), and then `pagosHabilitados: true` here and in `app/legal/config.json`.
- Sales tax with an accountant (NY and PA tax subscription software; NJ generally doesn't).
- Store apps: the website says "coming soon" until they are published.
- Recommended: a lawyer's review of the legal documents (NJ/NY/PA).
