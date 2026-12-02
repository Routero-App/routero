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
     tipo      "node" (solo Node) · "navegador" (Python + Playwright + Chrome) · "visual" · "sql"
     cmd       el comando, desde la raíz del repositorio. "python" se cambia por el intérprete de la variable PYTHON (python3)
     humo      true = también va en el grupo humo. `cmdHumo` es el comando reducido para ese grupo (un solo modo) cuando existe
     arma      true = la prueba vuelve a armar out/ o dist/: corre siempre sola, nunca a la vez que otra
     cubre     qué protege, en una línea

   Las pruebas de Node de la app (pruebas/prueba_*.js y prueba_*.test.mjs) no se listan una por una: correr.js las descubre, como siempre.
   ===================================================================== */
"use strict";

var P = "python app/pruebas/";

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
    cmd: P + "prueba_build.py",
    cubre: "Empaquetado: build.js, dist/index.html, dist/sitio por http, service worker y uso sin internet",
  },
  {
    nombre: "recorrido-index",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e.py index",
    cubre: "Recorrido de extremo a extremo sobre la página que renderiza Next (app/out)",
  },
  {
    nombre: "pos",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_pos.py index dist",
    cmdHumo: P + "e2e_pos.py index",
    cubre: "Punto de venta: menú y cajón, modos de captura, editor de renglones, cobro, pantalla angosta",
  },
  {
    nombre: "login",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_login.py",
    cmdHumo: P + "e2e_login.py index",
    cubre: "Inicio de sesión, empresas y roles (Supabase simulado)",
  },
  {
    nombre: "login-crear",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_login_crear.py",
    cmdHumo: P + "e2e_login_crear.py index",
    cubre: "El enlace de la web de venta que abre «Crear cuenta»",
  },
  {
    nombre: "legal",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_legal.py",
    cubre: "Aceptación legal (Supabase simulado)",
  },
  {
    nombre: "eliminar-cuenta",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_eliminar_cuenta.py",
    cubre: "Eliminación de cuenta y empresa (Auth y Edge simulados)",
  },
  {
    nombre: "sync-compacto",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_sync_compacto.py index dist",
    cmdHumo: P + "e2e_sync_compacto.py index",
    cubre: "Primera sincronización compacta de un dispositivo nuevo",
  },
  {
    nombre: "accesibilidad",
    tipo: "navegador",
    humo: true,
    cmd: P + "e2e_accesibilidad.py index dist",
    cmdHumo: P + "e2e_accesibilidad.py index",
    cubre: "Accesibilidad: axe-core, texto al 150 %, movimiento reducido, botones grandes",
  },
  {
    nombre: "csp",
    tipo: "navegador",
    humo: true,
    arma: true,
    cmd: P + "e2e_csp.py",
    cubre: "Sitio publicado servido con sus cabeceras: 0 violaciones de CSP",
  },

  /* ---- Navegador: solo en el grupo completo ---- */
  {
    nombre: "recorrido-dist",
    tipo: "navegador",
    cmd: P + "e2e.py dist",
    cubre: "El mismo recorrido sobre dist/index.html (archivo único)",
  },
  {
    nombre: "impresion-sistema",
    tipo: "navegador",
    arma: true,
    cmd: P + "e2e_impresion_sistema.py",
    cubre: "Impresión del sistema en el sitio publicado",
  },
  {
    nombre: "plantillas",
    tipo: "navegador",
    cmd: P + "e2e_plantillas.py",
    cubre: "Creación de empresa y asistente por plantilla",
  },
  {
    nombre: "campos",
    tipo: "navegador",
    cmd: P + "e2e_campos.py index dist",
    cubre: "Campos personalizados y búsqueda de clientes (en/es)",
  },
  {
    nombre: "panel",
    tipo: "navegador",
    cmd: P + "e2e_panel.py",
    cubre: "Panel del dueño: permisos, periodos, módulos, foco y errores",
  },
  {
    nombre: "reportes",
    tipo: "navegador",
    cmd: P + "e2e_reportes.py index dist",
    cubre: "Pantalla Reports: periodos, CSV, vendedor restringido",
  },
  {
    nombre: "suscripciones",
    tipo: "navegador",
    cmd: P + "e2e_suscripciones.py",
    cubre: "Interfaz de suscripciones y operador",
  },
  {
    nombre: "facturacion",
    tipo: "navegador",
    cmd: P + "e2e_facturacion.py",
    cubre: "Vista previa de cobro (en/es, móvil y nativo)",
  },
  {
    nombre: "extra",
    tipo: "navegador",
    cmd: P + "e2e_extra.py",
    cubre: "Recorrido complementario: cotización a venta, editar, duplicar, precio especial, importar CSV, entregas",
  },
  {
    nombre: "iframe",
    tipo: "navegador",
    cmd: P + "e2e_iframe.py",
    cubre: "La app (dist/index.html) dentro de un iframe con sandbox",
  },
  {
    nombre: "marca",
    tipo: "navegador",
    cmd: P + "e2e_marca.py",
    cubre: "Asistente inicial, colores y logo por empresa",
  },
  {
    nombre: "perfiles",
    tipo: "navegador",
    cmd: P + "e2e_perfiles.py",
    cubre: "Perfiles editables y botones por permiso",
  },
  {
    nombre: "precio-sin-lista",
    tipo: "navegador",
    cmd: P + "e2e_precio_sin_lista.py",
    cubre: "Aviso de precio para una presentación sin precio de lista",
  },
  {
    nombre: "personalizar",
    tipo: "navegador",
    cmd: P + "e2e_personalizar.py",
    cubre: "Personalización por empresa: vocabulario, módulos, POS en cuadrícula, tema",
  },
  { nombre: "splash", tipo: "navegador", cmd: P + "e2e_splash.py", cubre: "Pantalla de arranque animada" },
  {
    nombre: "empresa-vacia",
    tipo: "navegador",
    cmd: P + "e2e_empresa_vacia.py",
    cubre: "Empresa nueva vacía, datos por empresa y material de prueba",
  },
  {
    nombre: "traer-piloto",
    tipo: "navegador",
    cmd: P + "e2e_traer_piloto.py",
    cubre: "Configuración → Traer datos del piloto",
  },
  {
    nombre: "bases",
    tipo: "navegador",
    cmd: P + "e2e_bases.py",
    cubre: "Bases de la empresa (salida y estacionamiento de los camiones)",
  },
  {
    nombre: "idioma-index",
    tipo: "navegador",
    cmd: P + "e2e_idioma.py index",
    cubre: "Idiomas: inglés por defecto, español, formatos, recibo y pantalla de entrada",
  },
  { nombre: "idioma-dist", tipo: "navegador", cmd: P + "e2e_idioma.py dist", cubre: "Lo mismo sobre dist/index.html" },
  {
    nombre: "importar",
    tipo: "navegador",
    cmd: P + "e2e_importar.py",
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
    cmd: P + "e2e_fotos.py",
    cubre: "Fotos de referencia: miniaturas, visor, subida y caché",
  },
  {
    nombre: "fotos-storage",
    tipo: "navegador",
    cmd: P + "e2e_fotos_storage.py",
    cubre: "Fotos privadas en dos dispositivos: cola, visor y copia sin conexión",
  },
  {
    nombre: "venta-navegador",
    tipo: "navegador",
    cmd: "python venta/pruebas/e2e_sitio_venta.py --capturas",
    cubre: "Web de venta en Chrome: en/es, enlaces, CTAs, 0 peticiones externas, axe",
  },

  /* ---- Visual: informativo ---- */
  {
    nombre: "revision-visual",
    tipo: "visual",
    cmd: P + "visual/revision_visual.py",
    cubre: "Control visual de todas las pantallas y modales en cuatro tamaños",
  },
  {
    nombre: "recibo-visual",
    tipo: "visual",
    cmd: P + "visual/recibo_visual.py",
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
