/* Load order of the app's classic scripts (they share the global LP). Same order as the old index.html:
   utilidades → semilla → datos → recibos → interfaz → pantallas → arranque. Paths are relative to public/.
   THIS LIST IS THE ONLY SOURCE OF THE ORDER: the folders of public/js/ group files by topic, not by load order.
     arranque/  splash, accessibility, start-up        nucleo/    util, i18n, permissions, native bridge
     datos/     data layer, seed, sample data, photos  empresa/   brand, customization, templates, custom fields, bases
     sync/      Supabase sync and client config        cuenta/    login, team, account, subscriptions, billing, legal
     interfaz/  UI shell and shared pieces             impresion/ receipts and printing
     pantallas/ one file per screen                    i18n/      dictionaries        vendor/ supabase-js */
export const SCRIPT_ACCESIBILIDAD = "js/arranque/accesibilidad.js";   // in <head>: applies saved accessibility settings before paint
export const SCRIPT_SPLASH = "js/arranque/splash.js";                 // right after the splash markup (CSP: no inline scripts)
export const SCRIPTS = [
  // core: languages and utilities
  "js/nucleo/i18n.js",
  "js/i18n/en.js",
  "js/i18n/es.js",
  "js/nucleo/util.js",
  // data: seed, sample data and the data layer
  "js/datos/semilla.js",
  "js/datos/ejemplo.js",
  "js/datos/almacen.js",
  // company: brand, customization, templates; permissions
  "js/empresa/marca.js",
  "js/empresa/personalizar.js",
  "js/empresa/plantillas-datos.js",
  "js/empresa/plantillas.js",
  "js/nucleo/permisos.js",
  // photos and legal documents
  "js/datos/fotos.js",
  "js/datos/fotos-storage.js",
  "js/cuenta/legal-documentos.js",
  "js/cuenta/legal.js",
  // receipts, UI shell and printing
  "js/impresion/recibo.js",
  "js/interfaz/app.js",
  "js/interfaz/comunes.js",
  "js/impresion/impresion.js",
  "js/impresion/impresion-sistema.js",
  "js/datos/lista.js",
  // screens
  "js/pantallas/inicio.js",
  "js/pantallas/panel.js",
  "js/pantallas/pos.js",
  "js/pantallas/ventas.js",
  "js/pantallas/clientes.js",
  "js/pantallas/catalogo.js",
  "js/pantallas/inventario.js",
  "js/pantallas/entregas.js",
  "js/empresa/bases.js",
  "js/pantallas/pagos.js",
  "js/pantallas/config.js",
  "js/pantallas/config-personalizar.js",
  "js/empresa/campos.js",
  "js/pantallas/importar.js",
  "js/pantallas/traer-piloto.js",
  "js/pantallas/reportes.js",
  // first-run assistant
  "js/interfaz/asistente.js",
  // Supabase: client, config and pilot sync
  "js/vendor/supabase.js",
  "js/sync/supabase-config.js",
  "js/sync/sync.js",
  "js/sync/routero-config.js",
  // native bridge, login, team, account, subscriptions, billing
  "js/nucleo/nativo.js",
  "js/cuenta/login.js",
  "js/cuenta/perfiles.js",
  "js/cuenta/borrado-local.js",
  "js/cuenta/cuenta.js",
  "js/cuenta/suscripciones.js",
  "js/cuenta/facturacion.js",
  // Routero sync and start-up (last)
  "js/sync/sync-entidad.js",
  "js/arranque/arranque.js"
];
