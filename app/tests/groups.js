/* =====================================================================
   tests/groups.js — The map of the tests: what there is, how each one runs and which group it belongs to.
   Read by run.js (--grupo, --lista) and explained in docs/TESTING.md. Whatever isn't here doesn't run in CI.

   Groups
     humo      what runs on every pull request: every Node test and the walkthroughs marked `humo`
     completo  what blocks going from test to prod: every Node test and ALL browser walkthroughs
     visual    visual reviews; informational, they don't block
     sql       SQL tests on a disposable PostgreSQL (needs PGURL)

   Each entry
     nombre    short identifier: shown in the list and it's the name of its log
     tipo      "node" (Node only) · "navegador" (Node + Playwright + Chrome; TypeScript .mts) · "visual" · "sql"
     cmd       the command, from the repository root
     humo      true = also goes in the humo group. `cmdHumo` is the reduced command for that group (a single mode) when it exists
     arma      true = the test rebuilds out/ or dist/: always runs alone, never at the same time as another
     cubre     what it protects, in one line

   The app's Node tests (tests/test_*.js and test_*.test.mjs) aren't listed one by one: run.js discovers them, as always.
   ===================================================================== */
"use strict";

var P = "node app/tests/";

module.exports = [
  /* ---- Node, outside app/tests ---- */
  {
    nombre: "venta-node",
    tipo: "node",
    humo: true,
    cmd: "node venta/tests/run.js",
    cubre: "Node tests of the sales website (content and site cache)",
  },

  /* ---- Browser: humo (every PR) ---- */
  {
    nombre: "armado",
    tipo: "navegador",
    humo: true,
    arma: true,
    cmd: P + "test_build.mts",
    cubre: "Bundling: build.js, dist/index.html, dist/sitio over http, service worker and use without internet",
  },
  {
    nombre: "recorrido-index",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e.mts index",
    cubre: "End-to-end walkthrough on the page Next renders (app/out)",
  },
  {
    nombre: "pos",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_pos.mts index dist",
    cmdHumo: P + "e2e_pos.mts index",
    cubre: "Point of sale: menu and drawer, entry modes, line editor, collection, narrow screen",
  },
  {
    nombre: "guia",
    tipo: "navegador",
    cmd: P + "e2e_guide.mts index",
    cubre: "First steps on Home (card, hide, show again) and guided tours of Point of Sale and Catalog",
  },
  {
    nombre: "ayuda-catalogo",
    tipo: "navegador",
    cmd: P + "e2e_catalog_help.mts",
    cubre: '"?" buttons in the product editor and the margin in Settings: what each field is and what it connects to',
  },
  {
    nombre: "vacios",
    tipo: "navegador",
    cmd: P + "e2e_empty_states.mts",
    cubre: 'Friendly empty screens, "?" help buttons and field errors next to the field (no pop-up notice)',
  },
  {
    nombre: "al-salir-del-campo",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_leaving_a_field.mts",
    cubre:
      "Leaving a field: amounts, phones and emails tidied up or refused there and then; everything tapped answers at once",
  },
  {
    nombre: "sin-cuenta",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_guest.mts",
    cubre:
      "Trying Routero without an account and keeping the work: nothing sent, sign-up with a way back, the work moves only after signing in",
  },
  {
    nombre: "error-de-pantalla",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_screen_error.mts",
    cubre: "An error in the app's code is told once, and the email to support carries no customer data",
  },
  {
    nombre: "avisos",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_notices.mts",
    cubre:
      "Notices when an action does nothing: empty ticket in the point of sale, incomplete customer and product forms",
  },
  {
    nombre: "hunt",
    tipo: "navegador",
    cmd: "node app/herramientas/hunt.mts app --size small --role dueno,despacho,vendedor,chofer",
    cubre:
      "Every screen of each role on a small phone: nothing covered, cut off or too wide, and no link the role can't open",
  },
  {
    nombre: "movimiento",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_motion.mts",
    cubre: "Motion: dialogs that come in and out, compact confirmations, screen change and 'reduce motion'",
  },
  {
    nombre: "login",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_login.mts",
    cmdHumo: P + "e2e_login.mts index",
    cubre: "Sign-in, companies and roles (simulated Supabase)",
  },
  {
    nombre: "login-crear",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_login_create.mts",
    cmdHumo: P + "e2e_login_create.mts index",
    cubre: "The sales website's link that opens «Create account»",
  },
  {
    nombre: "clave",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_password.mts",
    cmdHumo: P + "e2e_password.mts index",
    cubre:
      "New password (create account and recovery link): local strength, the taut line and the ring, paste, keyboard, mobile, reduce motion, server error",
  },
  {
    nombre: "legal",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_legal.mts",
    cubre: "Legal acceptance (simulated Supabase)",
  },
  {
    nombre: "eliminar-cuenta",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_delete_account.mts",
    cubre: "Account and company deletion (simulated Auth and Edge)",
  },
  {
    nombre: "sync-compacto",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_compact_sync.mts index dist",
    cmdHumo: P + "e2e_compact_sync.mts index",
    cubre: "A new device's compact first sync",
  },
  {
    nombre: "accesibilidad",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_accessibility.mts index dist",
    cmdHumo: P + "e2e_accessibility.mts index",
    cubre: "Accesibilidad: axe-core, texto al 150 %, movimiento reducido, botones grandes",
  },
  {
    nombre: "csp",
    tipo: "navegador",
    humo: true,
    arma: true,
    cmd: P + "e2e_csp.mts",
    cubre: "Published site served with its headers: 0 CSP violations",
  },

  /* ---- Browser: only in the completo group ---- */
  {
    nombre: "recorrido-dist",
    tipo: "navegador",
    cmd: P + "e2e.mts dist",
    cubre: "The same walkthrough on dist/index.html (single file)",
  },
  {
    nombre: "impresion-sistema",
    tipo: "navegador",
    arma: true,
    cmd: P + "e2e_system_printing.mts",
    cubre: "System printing on the published site",
  },
  {
    nombre: "nativa",
    tipo: "navegador",
    cmd: P + "e2e_native.mts",
    cubre: "Store apps (fake Capacitor): CAPTCHA in our website's frame, share a receipt, vibration, direct printing",
  },
  {
    nombre: "plantillas",
    tipo: "navegador",
    cmd: P + "e2e_templates.mts",
    cubre: "Company creation and the wizard by template",
  },
  {
    nombre: "campos",
    tipo: "navegador",
    cmd: P + "e2e_fields.mts index dist",
    cubre: "Custom fields and customer search (en/es)",
  },
  {
    nombre: "reportes",
    tipo: "navegador",
    cmd: P + "e2e_reports.mts index dist",
    cubre: "Pantalla Reports: periodos, CSV, vendedor restringido",
  },
  {
    nombre: "suscripciones",
    tipo: "navegador",
    cmd: P + "e2e_subscriptions.mts",
    cubre: "Subscriptions and operator interface",
  },
  {
    nombre: "facturacion",
    tipo: "navegador",
    cmd: P + "e2e_billing.mts",
    cubre: "Billing preview (en/es, mobile and native)",
  },
  {
    nombre: "extra",
    tipo: "navegador",
    cmd: P + "e2e_extra.mts",
    cubre: "Complementary walkthrough: quote to sale, edit, duplicate, special price, CSV import, deliveries",
  },
  {
    nombre: "iframe",
    tipo: "navegador",
    cmd: P + "e2e_iframe.mts",
    cubre: "The app (dist/index.html) inside a sandboxed iframe",
  },
  {
    nombre: "marca",
    tipo: "navegador",
    cmd: P + "e2e_brand.mts",
    cubre: "Initial wizard, colors and logo per company",
  },
  {
    nombre: "perfiles",
    tipo: "navegador",
    cmd: P + "e2e_profiles.mts",
    cubre: "Editable profiles and buttons per permission",
  },
  {
    nombre: "precio-sin-lista",
    tipo: "navegador",
    cmd: P + "e2e_price_without_list.mts",
    cubre: "Price notice for a presentation without a list price",
  },
  {
    nombre: "corte-de-red",
    tipo: "navegador",
    cmd: P + "e2e_network_cut.mts",
    cubre:
      "Connection lost while a sale is being saved, before or after the server got it: one sale, and the app says so",
  },
  {
    nombre: "personalizar",
    tipo: "navegador",
    cmd: P + "e2e_customize.mts",
    cubre: "Customization per company: vocabulary, modules, grid POS, theme",
  },
  { nombre: "splash", tipo: "navegador", cmd: P + "e2e_splash.mts", cubre: "Pantalla de arranque animada" },
  {
    nombre: "empresa-vacia",
    tipo: "navegador",
    cmd: P + "e2e_empty_company.mts",
    cubre: "A new empty company, data per company and test material",
  },
  {
    nombre: "bases",
    tipo: "navegador",
    cmd: P + "e2e_bases.mts",
    cubre: "The company's bases (trucks' departure and parking)",
  },
  {
    nombre: "idioma-index",
    tipo: "navegador",
    cmd: P + "e2e_language.mts index",
    cubre: "Languages: English by default, Spanish, formats, receipt and sign-in screen",
  },
  {
    nombre: "idioma-dist",
    tipo: "navegador",
    cmd: P + "e2e_language.mts dist",
    cubre: "Lo mismo sobre dist/index.html",
  },
  {
    nombre: "importar",
    tipo: "navegador",
    cmd: P + "e2e_import.mts",
    cubre: "Import customers and products from CSV",
  },
  {
    nombre: "fotos",
    tipo: "navegador",
    arma: true,
    cmd: P + "e2e_photos.mts",
    cubre: "Reference photos: thumbnails, viewer, upload and cache",
  },
  {
    nombre: "fotos-storage",
    tipo: "navegador",
    cmd: P + "e2e_photo_storage.mts",
    cubre: "Private photos on two devices: queue, viewer and offline copy",
  },
  {
    nombre: "logo",
    tipo: "navegador",
    cmd: P + "e2e_logo.mts",
    cubre:
      "Company logo in private Storage: upload (≤ 60 KB), reference in the brand, header and receipt from the in-memory copy, no bytes",
  },
  {
    nombre: "venta-navegador",
    tipo: "navegador",
    cmd: "node venta/tests/e2e_sales_site.mts --capturas",
    cubre: "Sales website in Chrome: en/es, links, CTAs, 0 external requests, axe",
  },

  /* ---- Visual: informativo ---- */
  {
    nombre: "revision-visual",
    tipo: "visual",
    cmd: P + "visual/visual_review.mts",
    cubre: "Visual check of every screen and modal at four sizes",
  },
  {
    nombre: "recibo-visual",
    tipo: "visual",
    cmd: P + "visual/receipt_visual.mts",
    cubre: "Receipts drawn in Chrome: nothing overflows sideways",
  },

  /* ---- SQL ---- */
  {
    nombre: "sql",
    tipo: "sql",
    cmd: "bash supabase/tests/sql.sh",
    cubre: "Migrations, RLS and functions on PostgreSQL; the sync client against the real schema",
  },
];
