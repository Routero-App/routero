/* =====================================================================
   pruebas/grupos.js — El mapa de las pruebas: qué hay, cómo se corre cada una y en qué grupo va.
   Lo lee correr.js (--grupo, --lista) y lo explica docs/PRUEBAS.md. Lo que no esté aquí no corre en CI.

   Grupos
     humo      lo que corre en cada pull request: todas las pruebas de Node y los recorridos marcados con `humo`
     completo  lo que bloquea el paso de test a prod: todas las pruebas de Node y TODOS los recorridos de navegador
     visual    revisiones visuales; informativas, no bloquean
     sql       pruebas SQL en un PostgreSQL desechable (necesita PGURL)

   Cada entrada
     nombre    identificador corto: sale en la lista y es el nombre de su registro
     tipo      "node" (solo Node) · "navegador" (Node + Playwright + Chrome; TypeScript .mts) · "visual" · "sql"
     cmd       el comando, desde la raíz del repositorio. Solo fotos-emparejar sigue en Python (prueba una herramienta en Python, sin
               dependencias): su "python" se cambia por el intérprete de la variable PYTHON (python3)
     humo      true = también va en el grupo humo. `cmdHumo` es el comando reducido para ese grupo (un solo modo) cuando existe
     arma      true = la prueba vuelve a armar out/ o dist/: corre siempre sola, nunca a la vez que otra
     cubre     qué protege, en una línea

   Las pruebas de Node de la app (pruebas/prueba_*.js y prueba_*.test.mjs) no se listan una por una: correr.js las descubre, como siempre.
   ===================================================================== */
"use strict";

var P = "node app/pruebas/";

module.exports = [
  /* ---- Node, fuera de app/pruebas ---- */
  {
    nombre: "venta-node",
    tipo: "node",
    humo: true,
    cmd: "node venta/pruebas/correr.js",
    cubre: "Pruebas de Node de la web de venta (contenido y caché del sitio)",
  },
  {
    nombre: "piloto-catalogo",
    tipo: "node",
    humo: true,
    cmd: "node privado/la-popular/pruebas/prueba_catalogo.js",
    cubre: "Catálogo semilla contra la hoja de precios real del piloto (datos privados)",
  },

  /* ---- Navegador: humo (cada PR) ---- */
  {
    nombre: "armado",
    tipo: "navegador",
    humo: true,
    arma: true,
    cmd: P + "prueba_build.mts",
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
    cmd: P + "e2e_guia.mts index",
    cubre:
      "Primeros pasos en Inicio (tarjeta, ocultar, volver a mostrar) y recorridos guiados de Punto de Venta y Catálogo",
  },
  {
    nombre: "ayuda-catalogo",
    tipo: "navegador",
    cmd: P + "e2e_ayuda_catalogo.mts",
    cubre: 'Botones "?" del editor de producto y del margen en Configuración: qué es cada dato y con qué se conecta',
  },
  {
    nombre: "vacios",
    tipo: "navegador",
    cmd: P + "e2e_vacios.mts",
    cubre: 'Pantallas vacías amables, botones "?" de ayuda y errores de campo junto al campo (sin aviso emergente)',
  },
  {
    nombre: "avisos",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_avisos.mts",
    cubre:
      "Avisos cuando una acción no hace nada: ticket vacío en el punto de venta, formularios de cliente y producto incompletos",
  },
  {
    nombre: "movimiento",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_movimiento.mts",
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
    cmd: P + "e2e_login_crear.mts",
    cmdHumo: P + "e2e_login_crear.mts index",
    cubre: "El enlace de la web de venta que abre «Crear cuenta»",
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
    cmd: P + "e2e_eliminar_cuenta.mts",
    cubre: "Eliminación de cuenta y empresa (Auth y Edge simulados)",
  },
  {
    nombre: "sync-compacto",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_sync_compacto.mts index dist",
    cmdHumo: P + "e2e_sync_compacto.mts index",
    cubre: "Primera sincronización compacta de un dispositivo nuevo",
  },
  {
    nombre: "accesibilidad",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_accesibilidad.mts index dist",
    cmdHumo: P + "e2e_accesibilidad.mts index",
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

  /* ---- Navegador: solo en el grupo completo ---- */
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
    cmd: P + "e2e_impresion_sistema.mts",
    cubre: "Impresión del sistema en el sitio publicado",
  },
  {
    nombre: "plantillas",
    tipo: "navegador",
    cmd: P + "e2e_plantillas.mts",
    cubre: "Creación de empresa y asistente por plantilla",
  },
  {
    nombre: "campos",
    tipo: "navegador",
    cmd: P + "e2e_campos.mts index dist",
    cubre: "Campos personalizados y búsqueda de clientes (en/es)",
  },
  {
    nombre: "panel",
    tipo: "navegador",
    cmd: P + "e2e_panel.mts",
    cubre: "Panel del dueño: permisos, periodos, módulos, foco y errores",
  },
  {
    nombre: "reportes",
    tipo: "navegador",
    cmd: P + "e2e_reportes.mts index dist",
    cubre: "Pantalla Reports: periodos, CSV, vendedor restringido",
  },
  {
    nombre: "suscripciones",
    tipo: "navegador",
    cmd: P + "e2e_suscripciones.mts",
    cubre: "Interfaz de suscripciones y operador",
  },
  {
    nombre: "facturacion",
    tipo: "navegador",
    cmd: P + "e2e_facturacion.mts",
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
    cmd: P + "e2e_marca.mts",
    cubre: "Asistente inicial, colores y logo por empresa",
  },
  {
    nombre: "perfiles",
    tipo: "navegador",
    cmd: P + "e2e_perfiles.mts",
    cubre: "Perfiles editables y botones por permiso",
  },
  {
    nombre: "precio-sin-lista",
    tipo: "navegador",
    cmd: P + "e2e_precio_sin_lista.mts",
    cubre: "Aviso de precio para una presentación sin precio de lista",
  },
  {
    nombre: "personalizar",
    tipo: "navegador",
    cmd: P + "e2e_personalizar.mts",
    cubre: "Personalización por empresa: vocabulario, módulos, POS en cuadrícula, tema",
  },
  { nombre: "splash", tipo: "navegador", cmd: P + "e2e_splash.mts", cubre: "Pantalla de arranque animada" },
  {
    nombre: "empresa-vacia",
    tipo: "navegador",
    cmd: P + "e2e_empresa_vacia.mts",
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
    cmd: P + "e2e_idioma.mts index",
    cubre: "Idiomas: inglés por defecto, español, formatos, recibo y pantalla de entrada",
  },
  { nombre: "idioma-dist", tipo: "navegador", cmd: P + "e2e_idioma.mts dist", cubre: "Lo mismo sobre dist/index.html" },
  {
    nombre: "importar",
    tipo: "navegador",
    cmd: P + "e2e_importar.mts",
    cubre: "Importar clientes y productos desde CSV",
  },
  {
    nombre: "fotos-emparejar",
    tipo: "navegador",
    cmd: "python privado/la-popular/pruebas/prueba_emparejar.py",
    cubre: "Lógica de emparejamiento de fotos del piloto (sin navegador)",
  },
  {
    nombre: "fotos",
    tipo: "navegador",
    arma: true,
    cmd: P + "e2e_fotos.mts",
    cubre: "Fotos de referencia: miniaturas, visor, subida y caché",
  },
  {
    nombre: "fotos-storage",
    tipo: "navegador",
    cmd: P + "e2e_fotos_storage.mts",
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
    cmd: "node venta/pruebas/e2e_sitio_venta.mts --capturas",
    cubre: "Web de venta en Chrome: en/es, enlaces, CTAs, 0 peticiones externas, axe",
  },

  /* ---- Visual: informativo ---- */
  {
    nombre: "revision-visual",
    tipo: "visual",
    cmd: P + "visual/revision_visual.mts",
    cubre: "Control visual de todas las pantallas y modales en cuatro tamaños",
  },
  {
    nombre: "recibo-visual",
    tipo: "visual",
    cmd: P + "visual/recibo_visual.mts",
    cubre: "Recibos dibujados en Chrome: nada se desborda a lo ancho",
  },

  /* ---- SQL ---- */
  {
    nombre: "sql",
    tipo: "sql",
    cmd: "bash supabase/pruebas/sql.sh",
    cubre: "Migraciones, RLS y funciones en PostgreSQL; cliente de sincronización contra el esquema real",
  },
];
