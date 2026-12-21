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
    cubre: "Pruebas de Node de la web de venta (contenido y caché del sitio)",
  },

  /* ---- Browser: humo (every PR) ---- */
  {
    nombre: "armado",
    tipo: "navegador",
    humo: true,
    arma: true,
    cmd: P + "test_build.mts",
    cubre: "Empaquetado: build.js, dist/index.html, dist/sitio por http, service worker y uso sin internet",
  },
  {
    nombre: "recorrido-index",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e.mts index",
    cubre: "Recorrido de extremo a extremo sobre la página que renderiza Next (app/out)",
  },
  {
    nombre: "pos",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_pos.mts index dist",
    cmdHumo: P + "e2e_pos.mts index",
    cubre: "Punto de venta: menú y cajón, modos de captura, editor de renglones, cobro, pantalla angosta",
  },
  {
    nombre: "guia",
    tipo: "navegador",
    cmd: P + "e2e_guide.mts index",
    cubre:
      "Primeros pasos en Inicio (tarjeta, ocultar, volver a mostrar) y recorridos guiados de Punto de Venta y Catálogo",
  },
  {
    nombre: "ayuda-catalogo",
    tipo: "navegador",
    cmd: P + "e2e_catalog_help.mts",
    cubre: 'Botones "?" del editor de producto y del margen en Configuración: qué es cada dato y con qué se conecta',
  },
  {
    nombre: "vacios",
    tipo: "navegador",
    cmd: P + "e2e_empty_states.mts",
    cubre: 'Pantallas vacías amables, botones "?" de ayuda y errores de campo junto al campo (sin aviso emergente)',
  },
  {
    nombre: "avisos",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_notices.mts",
    cubre:
      "Avisos cuando una acción no hace nada: ticket vacío en el punto de venta, formularios de cliente y producto incompletos",
  },
  {
    nombre: "movimiento",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_motion.mts",
    cubre:
      "Movimiento: diálogos que entran y salen, confirmaciones compactas, cambio de pantalla y 'reducir movimiento'",
  },
  {
    nombre: "login",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_login.mts",
    cmdHumo: P + "e2e_login.mts index",
    cubre: "Inicio de sesión, empresas y roles (Supabase simulado)",
  },
  {
    nombre: "login-crear",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_login_create.mts",
    cmdHumo: P + "e2e_login_create.mts index",
    cubre: "El enlace de la web de venta que abre «Crear cuenta»",
  },
  {
    nombre: "clave",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_password.mts",
    cmdHumo: P + "e2e_password.mts index",
    cubre:
      "Contraseña nueva (crear cuenta y enlace de recuperación): fortaleza local, la línea tensa y el anillo, pegar, teclado, móvil, reducir movimiento, error del servidor",
  },
  {
    nombre: "legal",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_legal.mts",
    cubre: "Aceptación legal (Supabase simulado)",
  },
  {
    nombre: "eliminar-cuenta",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_delete_account.mts",
    cubre: "Eliminación de cuenta y empresa (Auth y Edge simulados)",
  },
  {
    nombre: "sync-compacto",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_compact_sync.mts index dist",
    cmdHumo: P + "e2e_compact_sync.mts index",
    cubre: "Primera sincronización compacta de un dispositivo nuevo",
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
    cubre: "Sitio publicado servido con sus cabeceras: 0 violaciones de CSP",
  },

  /* ---- Browser: only in the completo group ---- */
  {
    nombre: "recorrido-dist",
    tipo: "navegador",
    cmd: P + "e2e.mts dist",
    cubre: "El mismo recorrido sobre dist/index.html (archivo único)",
  },
  {
    nombre: "impresion-sistema",
    tipo: "navegador",
    arma: true,
    cmd: P + "e2e_system_printing.mts",
    cubre: "Impresión del sistema en el sitio publicado",
  },
  {
    nombre: "plantillas",
    tipo: "navegador",
    cmd: P + "e2e_templates.mts",
    cubre: "Creación de empresa y asistente por plantilla",
  },
  {
    nombre: "campos",
    tipo: "navegador",
    cmd: P + "e2e_fields.mts index dist",
    cubre: "Campos personalizados y búsqueda de clientes (en/es)",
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
    cubre: "Interfaz de suscripciones y operador",
  },
  {
    nombre: "facturacion",
    tipo: "navegador",
    cmd: P + "e2e_billing.mts",
    cubre: "Vista previa de cobro (en/es, móvil y nativo)",
  },
  {
    nombre: "extra",
    tipo: "navegador",
    cmd: P + "e2e_extra.mts",
    cubre: "Recorrido complementario: cotización a venta, editar, duplicar, precio especial, importar CSV, entregas",
  },
  {
    nombre: "iframe",
    tipo: "navegador",
    cmd: P + "e2e_iframe.mts",
    cubre: "La app (dist/index.html) dentro de un iframe con sandbox",
  },
  {
    nombre: "marca",
    tipo: "navegador",
    cmd: P + "e2e_brand.mts",
    cubre: "Asistente inicial, colores y logo por empresa",
  },
  {
    nombre: "perfiles",
    tipo: "navegador",
    cmd: P + "e2e_profiles.mts",
    cubre: "Perfiles editables y botones por permiso",
  },
  {
    nombre: "precio-sin-lista",
    tipo: "navegador",
    cmd: P + "e2e_price_without_list.mts",
    cubre: "Aviso de precio para una presentación sin precio de lista",
  },
  {
    nombre: "personalizar",
    tipo: "navegador",
    cmd: P + "e2e_customize.mts",
    cubre: "Personalización por empresa: vocabulario, módulos, POS en cuadrícula, tema",
  },
  { nombre: "splash", tipo: "navegador", cmd: P + "e2e_splash.mts", cubre: "Pantalla de arranque animada" },
  {
    nombre: "empresa-vacia",
    tipo: "navegador",
    cmd: P + "e2e_empty_company.mts",
    cubre: "Empresa nueva vacía, datos por empresa y material de prueba",
  },
  {
    nombre: "bases",
    tipo: "navegador",
    cmd: P + "e2e_bases.mts",
    cubre: "Bases de la empresa (salida y estacionamiento de los camiones)",
  },
  {
    nombre: "idioma-index",
    tipo: "navegador",
    cmd: P + "e2e_language.mts index",
    cubre: "Idiomas: inglés por defecto, español, formatos, recibo y pantalla de entrada",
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
    cubre: "Importar clientes y productos desde CSV",
  },
  {
    nombre: "fotos",
    tipo: "navegador",
    arma: true,
    cmd: P + "e2e_photos.mts",
    cubre: "Fotos de referencia: miniaturas, visor, subida y caché",
  },
  {
    nombre: "fotos-storage",
    tipo: "navegador",
    cmd: P + "e2e_photo_storage.mts",
    cubre: "Fotos privadas en dos dispositivos: cola, visor y copia sin conexión",
  },
  {
    nombre: "logo",
    tipo: "navegador",
    cmd: P + "e2e_logo.mts",
    cubre:
      "Logo de la empresa en Storage privado: subir (≤ 60 KB), referencia en la marca, encabezado y recibo desde la copia en memoria, sin bytes",
  },
  {
    nombre: "venta-navegador",
    tipo: "navegador",
    cmd: "node venta/tests/e2e_sales_site.mts --capturas",
    cubre: "Web de venta en Chrome: en/es, enlaces, CTAs, 0 peticiones externas, axe",
  },

  /* ---- Visual: informativo ---- */
  {
    nombre: "revision-visual",
    tipo: "visual",
    cmd: P + "visual/visual_review.mts",
    cubre: "Control visual de todas las pantallas y modales en cuatro tamaños",
  },
  {
    nombre: "recibo-visual",
    tipo: "visual",
    cmd: P + "visual/receipt_visual.mts",
    cubre: "Recibos dibujados en Chrome: nada se desborda a lo ancho",
  },

  /* ---- SQL ---- */
  {
    nombre: "sql",
    tipo: "sql",
    cmd: "bash supabase/tests/sql.sh",
    cubre: "Migraciones, RLS y funciones en PostgreSQL; cliente de sincronización contra el esquema real",
  },
];
