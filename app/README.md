# La Popular · Sales — README

A guide for **Matías**, who is going to maintain the app. It explains what it is, how it is built, where to change each thing, how to test it, how to publish it and how to set up the Star printer.

> Note, Dec 1 2026: this guide was born with the La Popular pilot and keeps its title. The code it describes is today the **Routero** app (several companies, sign-in and sync with Supabase). The overall view is in [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) and the test map in [`../docs/TESTING.md`](../docs/TESTING.md). Some sections below still describe the pilot's offline storage (IndexedDB); today the web app is online only (`../docs/ARCHITECTURE.md` §4).

---

## 1. What it is

It is a point-of-sale web app for **Distribuidora La Popular**, a wholesaler in Philadelphia. It replaces _Ring It Up_ on the iPad. It has these screens: Home, Point of Sale, Sales, Customers, Catalog, Inventory, Deliveries, Payments and Collections, and Settings. It prints thermal receipts on **Star Micronics** printers through the free **Star PassPRNT** app, or on any printer from the browser.

> Note, Nov 26 2026: the paths and commands in this guide are relative to `app/` (the sales website is in `../venta/`, the project-wide documents in `../docs/`, the tests' made-up company in `tests/test-data/`; the full map is in the root `README.md`). Run `node build.js`, `node tests/run.js`, etc. from `app/`, or with the `app/` prefix from the root.

- It works **without internet**: the data is stored on the device itself (see §9).
- It is in Spanish and made for the boss: large type, large buttons and few taps.
- The version is in `js/99-boot.js` (`LP.VERSION`) and shows in Settings → About.

## 2. Language and code rules

- **The runtime is plain HTML + CSS + JavaScript (ES2019)**: what runs in the browser uses no framework, no modules, no CDN and no fonts from the internet. **The project does use Next.js and npm**: Next.js (Pages Router, static export) renders the page skeleton, `npm ci` installs Next, React and esbuild, and `node build.js` compiles what is published. React does not reach the browser (`unstable_runtimeJS = false` in `src/pages/index.tsx`). The tests also need `npm ci`, because they render the page and build the site.
- The scripts are **classic** (`<script src>`), not modules. Everything hangs from **a single global object, `LP`**: `LP.util`, `LP.datos`, `LP.recibo`, `LP.ui`, `LP.comun`, `LP.impresion`, `LP.pantallas.*`, `LP.importar`, `LP.pagosUI`…
- **Money always goes in whole cents** (2599 = $25.99). Screens are built with `dom(tag, attributes, …content)` (`js/02-util.js`): text goes in as text, so nothing has to be escaped.
- The browser's `alert/confirm/prompt` are not used: there are our own modals (`LP.ui.modal`, `LP.ui.confirmar`, `LP.ui.avisar`, `LP.ui.toast`).
- Code identifiers, file names and comments are English since Dec 21 2026; some names under `LP`, the DOM ids and classes and the data keys are still Spanish ([`../docs/GLOSSARY_ES_EN.md`](../docs/GLOSSARY_ES_EN.md)).
- A text editor is enough to edit. To see the changes use `npm run dev` (`next dev`, local preview at http://localhost:3000) or reload the page after `node herramientas/render-next.js`.

## 3. File map

`app/` is a **Next.js** project (Pages Router, static export). `src/pages/_document.tsx` is the HTML skeleton (the old `index.html`), `src/pages/index.tsx` is the `/` route and `src/shell/` holds the exact markup and the load order of the scripts. All of the app's code (classic JavaScript that shares the global `LP`, unchanged) lives in **`public/`** and is served as is: the `css/…`, `js/…`, `iconos/…`, `sw.js` and `manifest.webmanifest` paths below are inside `app/public/` (the published legal pages, `legal/*.html`, too; their `*.md`/`config.json` texts stay in `app/legal/` and the code that generates them is in `src/legal/`, in TypeScript). `npm run dev` = `next dev` (local preview); `node build.js` = the compiled site in `dist/` (as before, it renders first with `node herramientas/render-next.js`); `out/` = Next's static export, not minified.

> History: until Nov 27 2026 the page was a hand-written `app/index.html`. That file can be seen with `git show 844fc55:app/index.html` (the reference copy that was in `docs/migracion-next/` was identical and was removed). During the migration it was checked that the page Next renders has the same elements, attributes and texts, and that `dist/sitio` kept its 22 files with every JS and CSS bundle identical byte for byte.

```
app/
  src/pages/_document.tsx The page skeleton (formerly index.html). Loads css/ and js/ IN ORDER (src/shell/scripts.ts; see below)
  css/app.css             All the styles. Colors and sizes in variables at the top (:root)
  css/settings.css        Extra settings sheet (loaded after app.css)
  js/02-util.js           LP.util: dom() (builds the page), money, dates, CSV, ids, working days…
  js/00-seed-data.js      LP.semilla: NEUTRAL seed (only the generic customer and an empty company)
  js/01-store.js          LP.datos: data layer (IndexedDB → localStorage → memory), sale math,
                          payments, inventory, numbering, backup/import, DEMO data
  js/receipt.js           LP.recibo: thermal receipt format and printing (PassPRNT / browser)
  js/10-app.js            LP.ui: hash navigation (#/screen/…), side/bottom bar, modals, toasts, SVG icons
  js/11-common.js         LP.comun: customer search, size → flavor picker, signature canvas, price texts
  js/12-printing.js       LP.impresion: joins the screens with LP.recibo (3″/4″ preview, return from PassPRNT,
                          letter sheet for route/load/shortages)
  js/20-home.js           Home screen (summary of the day)
  js/21-pos.js            Point of Sale (a draft that survives a reload; quotes)
  js/22-sales.js          List and detail of sales (reprint, void, duplicate…)
  js/23-customers.js      Customers: list, record and form
  js/24-catalog.js        Catalog: products and variants (size × flavor)
  js/25-inventory.js      Stock, movements, shortages, trucks and salespeople
  js/26-deliveries.js     Deliveries per day and truck, route sheet, load list
  js/27-payments.js       Payments and Collections, payment receipts
  js/28-config.js         Settings (company, printer, numbering, taxes, salespeople, zones,
                          trucks, price, backup, demo, delete everything, about)
  js/29-import.js         Import customers/products from CSV: template, column mapping, per-row errors (with a downloadable file), skip or update duplicates (sku first for products), batches of 500 with progress/cancel and Undo the last import (db.meta.importacion)
  js/29-traer-piloto.js   Settings → Bring the pilot's data: reads the "lapopular" database (read-only) or a .json backup and brings catalog, customers (with special prices), stock and brand into the company through the normal queue; deterministic ids, a mapping table, batches, resumable
  js/99-boot.js           Boot: loads data → checks the return from PassPRNT → draws → registers the service worker
  sw.js                   Service worker (offline mode when published on a host)
  manifest.webmanifest    Name, colors and icons for "Add to Home Screen"
  iconos/                 routero-small.svg and icono-32.png (under 48 px), icono-180.png (iPad), icono-192.png, icono-512.png
  build.js                Bundler: generates dist/ (see §6)
  dist/index.html         (generated) the whole app in ONE file
  dist/sitio/             (generated) the multi-file version ready to upload to a host
  herramientas/           Build and check tools (env-config.js, build-pages.js, headers.js, verify-*.js…)
  herramientas/generate-icons.py   Generates the PNG icons from iconos/routero.svg (needs rsvg-convert, package librsvg2-bin)
  data/plantillas/        Business templates (JSON; generate-templates.js turns them into js/00-template-data.js)
  legal/                  Legal texts (*.md, English and Spanish) and config.json. manifest.json is generated
  src/legal/              Typed source of the legal documents: documents.ts (texts, placeholders and hashes) and render.tsx (the page).
                          herramientas/generate-legal.js compiles it with esbuild and writes legal/*.html and js/09-legal-documents.js
  tests/test-data/        A MADE-UP company for the tests: 00-seed-data.js (full catalog, 8 customers) and reference photos
  tests/                  Automated tests (see §5) and screenshots
  (outside app/) ../docs/SPEC.md   Full specification
```

**Load order** (it is in `src/shell/scripts.ts`, which `src/pages/_document.tsx` uses): utilities → seed → data → receipts → interface → screens → boot. To add a new JS or CSS file:

1. Put it in `src/shell/scripts.ts` (or the markup in `src/shell/`) in its place.
2. Add it to the `ARCHIVOS` list in `sw.js`. That list is the one the service worker uses when `out/` is served as is. In what is published (`dist/sitio`) `build.js` replaces it with the list of files it really emits, so nothing can be missing there.
3. There is no need to bump `VERSION` in `sw.js` to publish: `build.js` adds `-build-<hash>` to it, computed from the emitted files, and each different build renews the devices' cache. Bump it only if you want to mark a version.

`build.js` uses no fixed lists: it takes what the rendered page says (`out/index.html`).

Each screen registers itself as `LP.pantallas.<name> = { render(container, args, query) }` and opens with `#/<name>/…`.

## 4. Where to change each thing

| I want to change…                                                                       | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Company details and receipt texts** (phone, legal notice, the Soda Tax line, footers) | In the app: Settings → Company and receipt. The code's seed is neutral.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Fixed receipt labels** ("Subtotal:", "Firma del cliente", "PAGADO"…)                  | `js/receipt.js`, the `TEXTS` block at the top (exported as `LP.recibo.TEXTOS`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Order of the receipt blocks**                                                         | `js/receipt.js`, function `saleLines()` (exported as `LP.recibo.lineasVenta`): the blocks are numbered from 1 to 17 as in SPEC §5. Move the piece.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Receipt columns, width, font, margins**                                               | Columns per paper: in the app, Settings → Printer (3″ = 42 and 4″ = 60 by default; advanced). PassPRNT font, margin and maximum height: `js/receipt.js`, the `SETTINGS` block (exported as `LP.recibo.AJUSTES`).                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Colors**                                                                              | `css/app.css`, variables in `:root` (`--barra`, `--acento`, `--fondo`, `--ok`, `--peligro`…).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Customer fields**                                                                     | `js/23-customers.js`: option lists at the top (`STATES`, `FREQUENCIES`, `CONTACT`, `PAYMENT_METHODS`; their values are stored data, in Spanish), `emptyCustomer()` and `formHtml()`. `LP.ui.readForm` takes every `name=` in the form.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Custom fields for customers and products**                                            | In the app: Settings → Custom fields (only whoever has `config:empresa`). Code: `js/28-fields.js` (`LP.campos`). The definition lives in `config.personalizacion.campos` (it travels with the company's customization); the values, in `registro.campos = { <field id>: value }`. Server: `routero_private.validar_personalizacion` and `validate_custom_field_record_values` in the schema file `supabase/migrations/20261125000500_routero_esquema.sql` (originally migration `20261123000500`). Product fields also require `catalogo:editar` (client and server; in the schema, `routero_private.guardar_personalizacion`; originally migration `20261123000600`). |
| **Numbering** (next ticket, receipt)                                                    | In the app: Settings → Numbering. It doesn't allow a number lower than the last one used.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Salespeople, zones, delivery days, trucks, margin per box, minimum order, taxes**     | In the app: Settings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Catalog / seed**                                                                      | In the app: Catalog (or import from CSV). The code's seed is neutral; a company's real data does not go in this repository.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Icons**                                                                               | `python3 herramientas/generate-icons.py` (it starts from `iconos/routero.svg` and needs `rsvg-convert`) or replace the PNGs in `iconos/` (180, 192, 512 and 1024 px, and the 512 `maskable`). Then the hashes in `audit/images.json` have to be updated by hand: `test_legal.js` compares them.                                                                                                                                                                                                                                                                                                                                                                        |

> **Important:** the seed is only used **the first time** the app is opened on a device. After that, the data saved on that device rules. If the seed changes, the iPads that already use the app don't see the change; it has to be done inside the app (Catalog / Settings) or imported by CSV.

## 5. How to test

Everything runs locally. Before the first time: `npm ci` (the Node tests render the page with Next and build the site). The Chrome ones use Playwright (it comes with `npm ci`, TypeScript `.mts` that Node runs directly) + `/usr/bin/google-chrome`; `npm run typecheck:pruebas` checks their types. What each suite protects: [`../docs/TESTING.md`](../docs/TESTING.md).

```bash
node tests/run.js            # runs ALL the Node tests (tests/test_*.js and test_*.test.mjs) and sums up
node tests/test_logic.js     # sale math in cents, payments, numbering, inventory…
node tests/test_receipt.js   # receipts: no line goes past the width (32–69 columns), PassPRNT…

node tests/e2e.mts           # end to end in Chrome on out/index.html (the page rendered by Next) and dist/index.html
node tests/e2e.mts index     #   only out/index.html (it regenerates itself with render-next.js if needed)
node tests/e2e.mts dist      #   only dist/index.html (before: node build.js)
node tests/visual/receipt_visual.mts  # visual review (group "visual", does not block): receipts in Chrome at 576/832 px + screenshots tests/screenshots/recibo_*.png
node tests/test_build.mts    # runs build.js and tests dist/index.html and dist/sitio/ (see §6)
```

Each test prints ✓ / ✗ and exits with a code ≠ 0 if something fails. The screenshots end up in `tests/screenshots/`: **look at them** after changing styles.

To test by hand on the computer, use `npm run dev`, or serve `out/` (`node herramientas/render-next.js`, then `python3 -m http.server` inside `out/` and `http://localhost:8000`). With the server the offline mode can be tested too.

## 6. How to generate `dist/`

```bash
node build.js
```

- **`dist/index.html`**: the whole app in **a single file**. It carries the CSS, the JS and the icons inline, without a manifest and without a service worker (`window.LP_SIN_SW = true` goes before the scripts). It must weigh less than 2 MB. It is for opening with a double click on a computer or keeping as a copy. At the top it carries a comment with the version and build date. **Don't edit it**: it is regenerated.
- **`dist/sitio/`**: the multi-file version (index.html, css/, js/, sw.js, manifest, iconos/, `.nojekyll`). **This folder is the one that is uploaded to a host.**
- `build.js` stops with an error if the page asks for a file that doesn't exist or loads a script from another server, and warns (and exits with code 2) if the single file goes over 2 MB. The build itself writes the precache list of `dist/sitio/sw.js`.
- `node tests/test_build.mts` checks all of this:
  - that `dist/index.html` opens over `file://`, that the 9 sections can be navigated, that it asks for no other file and that there are no console errors;
  - that `dist/sitio/` served over http installs the service worker and opens again **without internet**.

## 7. Publishing it for free and putting it on the iPad

The app is static, so any file host works. **https** is needed for offline mode and the home-screen icon to work; the two below give it for free. **Always upload the contents of `dist/sitio/`** (run `node build.js` first).

**Before publishing a new version:** there is no need to touch `VERSION` in `sw.js`; the build adds the hash of what it publishes and the devices download the new version on their own. It is worth bumping `LP.VERSION` in `js/99-boot.js`, which is what shows in Settings → About.

Routero is published on Cloudflare Pages from GitHub (see [`../docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md); the published build needs the `ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY` variables). These are the manual ways, for a copy of your own.

### Option A — GitHub Pages

1. Create an account on github.com and a new repository, for example `lapopular`. If it is public, anyone can see the code; the business's data is **not** there, it lives on the iPads.
2. _Add file → Upload files_ → drag **the contents** of `dist/sitio/` (index.html, css, js, iconos, sw.js, manifest.webmanifest, .nojekyll) → _Commit_.
3. _Settings → Pages → Build and deployment → Source: Deploy from a branch_, branch `prod`, folder `/ (root)` → _Save_.
4. In a minute or two it is at `https://<user>.github.io/lapopular/`.
5. To update: upload the new files from `dist/sitio/` (they replace the earlier ones).

### Option B — Cloudflare Pages

1. Create an account at dash.cloudflare.com.
2. _Workers & Pages → Create → Pages → Upload assets_ (upload the files directly).
3. Give it a project name and drag the **`dist/sitio`** folder → _Deploy_. It ends up at `https://<project>.pages.dev`.
4. To update: in the project, _Create deployment_ → upload `dist/sitio` again.

### Putting it on the iPad's home screen

1. Open the published address in **Safari**. It has to be Safari, not Chrome.
2. Tap **Share** (the square with the arrow pointing up) → **"Add to Home Screen"** → _Add_. The orange "LP" icon appears with the name "La Popular".
3. **Always open it from that icon**. On the iPad, the icon's app and Safari keep data **separately**: what is done in one doesn't show in the other.
4. The first time, open it with internet so that the offline copy is saved. After that it works without internet.

> If you change hosts (another address), the new app starts **empty**: the data is tied to the address. Before moving, make a backup (Settings → Backup → Download) and restore it at the new address.
>
> A loose `dist/index.html` is meant for the computer. On the iPad, opening an `.html` from the Files app doesn't give a reliable environment to work in or to return to from PassPRNT. Use the published version.

## 8. Star printer with Star PassPRNT (step by step)

PassPRNT is a free app from Star Micronics. The La Popular app hands it the receipt already built and PassPRNT prints it as an image. It works with Star printers over Bluetooth, LAN or USB (for example the 3″ SM-T300i, the 4″ SM-T400i, SM-L200/L300, mC-Print3, TSP100/650/700/800, mPOP). The same guide is inside the app: Settings → Printer → **Star PassPRNT guide**.

1. **Install PassPRNT:** on the iPad, App Store → search for **"Star PassPRNT"** (by Star Micronics) → Get. It is free.
2. **Pair the printer over Bluetooth:** turn the printer on. On the iPad: _Settings → Bluetooth_ → tap the printer (it shows as "Star Micronics" or with its model). If it asks for a code, look for it in the printer's manual; on many Star printers it is `1234`.
3. **Choose the printer in PassPRNT:** open PassPRNT → _Printer_ → choose the printer → _Print test_ to check.
4. **Paper:** in PassPRNT set the roll's paper width. In La Popular: _Settings → Printer → Paper_ **3 inches (80 mm)** or **4 inches (112 mm)**; both have to match. Right there are also: the method (**Star PassPRNT** or **From the browser**), copies (1–5), cut (partial, full, bar or no cut), the signature line, and the advanced options: columns (42 on 3″ and 60 on 4″), dots and **printer language** (automatic, StarPRNT or ESC/POS; only for a printer that connects and prints nothing).
5. **Print a test:** _Settings → Printer → Print test_. The iPad opens PassPRNT, prints and returns to the app on its own. In a browser the return opens a new page that says "Printed ✓" or the error: close it, and Routero is still open where you printed. The phone app shows it itself, with **Retry** on an error. The test page carries a ruler `1234567890…`: if it fits whole on one line and the black bar reaches from edge to edge, the width is right.
6. **If PassPRNT doesn't open** (not installed, or the app runs inside another page): the app offers **"Print from the browser"**. That method uses the system's print dialog (AirPrint or the computer's printer) with an 80 mm page (112 mm on 4″). The route sheet, the load list and the shortages can also be printed on a **letter sheet**.

**Errors PassPRNT returns** (the app shows them in the person's language; texts in `js/receipt.js`, `PASSPRNT_MESSAGES`):

| Code  | What it means                   | What to do                                          |
| ----- | ------------------------------- | --------------------------------------------------- |
| 0     | Printed correctly               | —                                                   |
| 3     | Receipt too long                | Print fewer copies or use 4″ paper                  |
| 4     | Could not connect               | Turn the printer on; check Bluetooth on the iPad    |
| 5     | Printer offline                 | Close the cover; load paper                         |
| 6     | Timed out                       | Bring the printer closer, make sure it is on; retry |
| 7     | Offline (cover open / no paper) | Check and retry                                     |
| 8     | Port / printer not found        | Choose the printer again in PassPRNT                |
| 9     | No data arrived                 | Retry from the app                                  |
| 12    | Out of memory on the printer    | Fewer copies or a shorter receipt                   |
| other | Unknown error                   | The code and the original message are shown         |

Technical notes:

- The `starpassprnt://v1/print/nopreview` scheme is used with `html`, `size` (576 dots on 3″, 832 on 4″), `cut`, `popup` and `back`, plus `settings` when a printer language is chosen (`portable;` = StarPRNT, `portable;escpos` = ESC/POS). `settings` wins over the model chosen in PassPRNT; on automatic it is not sent.
- PassPRNT draws at most about 8000 px tall. If a receipt goes over that, the app warns. Several copies go in a single send, separated by a cut line.
- **None of this could be tested with a physical printer.** The URL, reading the result and the look in Chrome were tested. The first real prints are worth checking with the test page.

## 9. Where the data lives

- **On each device**, inside the browser: the **IndexedDB** database `lapopular` when there is no sign-in, and one database per company (`routero-emp-<company id>`) with Routero sign-in. If IndexedDB isn't available, `localStorage` is used, and if that isn't either, only memory; in that case the app warns that nothing will be saved (it happens in private mode). On start it asks for `navigator.storage.persist()` so the system doesn't delete the data.
- **Without sign-in there is no server or cloud**: two devices have different data, and clearing Safari's or the site's data deletes everything. It is what a `node build.js` without variables builds.
- **With Routero sign-in** (a build with `ROUTERO_SUPABASE_URL` and `ROUTERO_SUPABASE_KEY`) each company's data syncs with Supabase. The app still saves on the device first and works without internet; the changes wait in a queue and are sent when the connection returns (`js/04-entity-sync.js`). Clearing the site's data deletes the local copy and the changes that weren't sent.
- **Backup** in _Settings → Backup_:
  - **Download full backup (.json)**: keep it in Files, iCloud or email. The app remembers the date of the last one and warns on Home if 7 days go by.
  - **Restore backup**: replace everything or merge.
  - **Export CSV** of customers, products, sales and payments.
  - **Import customers/products from CSV**.
- _Settings → Demo_ creates or deletes practice data marked DEMO.

### Sync between devices

It already exists; it only works with Routero sign-in. Where to read:

- `js/15-login.js`: sign-in, companies, invitations and permissions.
- `js/04-entity-sync.js`: operation queue, sending, reading by cursor and the compact first sync (document: `js/COMPACT_SYNC.md`).
- The server: the schema is in `../supabase/migrations/` and its tests in `../supabase/tests/` (guide: [`../supabase/tests/README.md`](../supabase/tests/README.md)). [`../docs/CONTRIBUTING.md`](../docs/CONTRIBUTING.md), section 7, explains why the schema file still names the pilot (migration `20261203000300` drops it).
