# Web de venta de Routero (`venta/`)

Sitio estático (HTML + CSS, **sin JavaScript en el navegador**) para vender Routero, generado con **Next.js** (`output: "export"`, Pages Router; solo se usa como generador: ninguna página incluye el runtime de React): inicio, precios, preguntas frecuentes, contacto y los documentos legales. En inglés, con selector a español (`/es/…`). Arquitectura prevista:

| Dirección                 | Qué es                                       |
| ------------------------- | -------------------------------------------- |
| `routerodispatch.com`     | **Esta web de venta**                        |
| `app.routerodispatch.com` | La app web (https://app.routerodispatch.com) |
| Apps de las tiendas       | Solo para iniciar sesión                     |

Las direcciones son **configuración** (`config.json`), no están escritas en las páginas. `config.json` ya apunta al dominio propio; lo que falta hacer a mano en los paneles está en [`../docs/DOMINIO.md`](../docs/DOMINIO.md).

## Carpeta

```
venta/
  config.json          APP_URL (https://app.routerodispatch.com), SITE_URL, parámetro de alta, soporte (correo y TELEFONO para llamadas y WhatsApp), pagosHabilitados:false
  package.json         next@16.4.6, react y react-dom 19.2.9 (versiones exactas; package-lock.json con commit). Instalar: npm ci
  tsconfig.json        TypeScript estricto para src/ (las páginas son componentes React en TypeScript; no hay HTML en cadenas). Comprobar: npm run typecheck
  next.config.mjs      output: "export", trailingSlash: true
  src/pages/           [[...ruta]].tsx (todas las páginas), 404.tsx y _document.tsx (escribe el documento completo con los componentes de src/sitio/).
                       Cada página lleva unstable_runtimeJS = false: Next no escribe ningún <script>
  src/sitio/           datos.ts (lee config, i18n, planes, contenido y documentos legales y describe cada página; TypeScript sin JSX que Node carga directo, lo usa build.js),
                       colecciones.ts, legal.ts (convierte ../app/legal/*.md en datos tipados: títulos, párrafos, listas), textos.ts, tipos.ts, envoltura.ts (doctype y comentarios email_off),
                       y los componentes TSX: armazon.tsx (html, head, cabecera, pie), paginas.tsx (inicio, precios, FAQ, legales, 404), experiencia.tsx (producto, guías, demo, formularios), piezas.tsx, render.tsx
  build.js             node build.js  ->  dist/   (también: --salida carpeta). Ejecuta `next build` y convierte out/ en la carpeta publicada:
                       minifica HTML y CSS (minificar.js), escribe el CSS con hash, sitemap.xml, robots.txt, _headers y copia public/. Lo de Next (_next/…) no se publica.
                       Si falta node_modules, ejecuta `npm ci` solo (Cloudflare corre node herramientas/build-pages.js venta, que no lo instala).
  i18n/en.json es.json Diccionarios propios de la web (no usa los de la app); el armado falla si no tienen las mismas claves
  public/css/sitio.css Estilos (fuentes propias, sin recursos externos)
  public/fonts/        Bricolage Grotesque y Routero Mono (recorte de IBM Plex Mono con cero con raya; licencia OFL)
  public/img/          Capturas (app-*-en/es.webp), og.png, favicon.ico
  datos/planes.json    Planes y precios GENERADOS del esquema consolidado (`supabase/migrations/20261125000500_routero_esquema.sql`; no editar a mano)
  herramientas/        generar-planes.js, capturas.mts, og.py
  COBROS.md            Diseño del cobro con Stripe Checkout (no implementado)
  capturas-revision/   Capturas de la página para revisión (las genera la prueba con --capturas)
  pruebas/             prueba_*.js (node venta/pruebas/correr.js) y e2e_sitio_venta.mts
  (shared with the web app: ../app/legal/ documents and config.json, ../app/public/iconos/; plans come from ../supabase/migrations)
```

## Comandos

```bash
cd venta && npm ci                                 # instala Next.js (una vez)
npm run dev                                        # vista previa con next dev (http://localhost:3000; copia los iconos compartidos a public/, ignorados por git)
node venta/build.js                                # arma venta/dist/  (next build + preparar la carpeta publicada)
node venta/herramientas/generar-planes.js          # regenera datos/planes.json desde el esquema en supabase/migrations (--verificar para solo comprobar)
node venta/herramientas/capturas.mts               # regenera public/img/app-*.webp (y su tamaño en contenido/demos/*.json) con una cuenta de prueba con sesión iniciada, Supabase simulado y material inventado (semilla fija)
python3 venta/herramientas/og.py                   # regenera public/img/og.png (después de armar)
node venta/pruebas/correr.js                       # pruebas de Node
node venta/pruebas/e2e_sitio_venta.mts [--capturas]      # prueba en Chrome (Playwright viene con npm ci; necesita Google Chrome)
```

`APP_URL`, `SITE_URL` y `BUY_URL` también se pueden pasar como variables de entorno al armar (pisan a `config.json`); deben ser `https://` sin ruta.

## Botones y enlaces a la app

- **Start free trial** y **Buy a plan** -> `APP_URL/?crear=1`. La app (`app/public/js/15-login.js`) abre directo la pestaña **Crear cuenta**, quita el parámetro de la dirección y respeta las sesiones ya iniciadas (prueba: `app/pruebas/e2e_login_crear.py`). También acepta `#crear`.
- **Sign in** -> `APP_URL/`. **Delete account** (pie) -> `APP_URL/legal/eliminar-cuenta.html`.
- "Buy a plan" hoy lleva al alta porque el cobro está apagado; la página de precios lo explica. Ver `COBROS.md`.

## Precios

Salen de `datos/planes.json`, generado por `herramientas/generar-planes.js` desde la tabla `routero_private.planes` del esquema consolidado `supabase/migrations/20261125000500_routero_esquema.sql`: Essential USD 49 / 3 personas, Distribution USD 99 / 7, Business USD 179 / 15; anual = 10 meses; persona extra USD 15; puesta en marcha USD 99; prueba de 7 días; oferta Distribution US$69 los 2 primeros meses para negocios nuevos. **Definitivos** (aprobados el 25 nov 2026, `definitivo: true`): la página de precios ya no muestra el aviso de propuesta. Si cambia el esquema, CI falla hasta regenerar el JSON.

## Cobro en línea en la web

`config.json` → `pagosHabilitados` decide los textos de compra: apagado (hoy), "Ready to buy?" y la pregunta de pago dicen que el cobro se acuerda por correo; encendido, dicen que se paga con tarjeta en Stripe desde Mi plan (`price.buy.p.online`, `faq.pay.online`). Encenderlo junto con el interruptor del servidor (`COBROS.md`, paso 6).

## Legales

`app/legal/*.md` se convierte en `/legal/terms|privacy|refunds|cookies/` (y `/es/…`): inglés y español por separado. **Publicados** (versión 2026-11-25, vigentes desde el 25 nov 2026): sin aviso de borrador, indexables y en el sitemap. Con `publicado:false` vuelven a mostrar el aviso, `noindex` y salen del sitemap.

## Seguridad y privacidad

`_headers` (generado) pone una CSP estricta (`default-src 'none'`, sin scripts, estilos solo propios, sin conexiones), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, HSTS. No hay cookies, analítica ni peticiones a terceros (ni siquiera fuentes: viajan en `/fonts`). Las capturas usan solo datos inventados.

## Publicarla (Cloudflare Pages, proyecto `routero-venta`, dominio raíz)

Se publica en Cloudflare Pages. La configuración exacta está en
[`../docs/DESPLIEGUE.md`](../docs/DESPLIEGUE.md): raíz = repositorio, build `node herramientas/build-pages.js venta`, salida `sitio-venta/dist` (compatibility shim; new settings in the root `README.md`),
variables `NODE_VERSION=22`, `APP_URL=https://app.routerodispatch.com`, `SITE_URL=https://routerodispatch.com`.
Además: en Supabase (Authentication -> URL Configuration) agregar `https://app.routerodispatch.com` a _Site URL / Redirect URLs_, y
actualizar el enlace de eliminar cuenta que usan las tiendas cuando cambie la dirección de la app.

## Pruebas y CI

`venta/pruebas/e2e_sitio_venta.mts` arma el sitio y recorre todas las páginas en en/es: sin errores ni avisos de consola, 0 peticiones externas, enlaces internos y anclas válidos, CTAs hacia `APP_URL`, sin "La Popular" ni marcas reales, sin contenido en línea, axe-core WCAG A/AA, sin desbordes en móvil, CSP, sitemap y cambio de `APP_URL`/`SITE_URL` por entorno. Corre en `.github/workflows/pruebas.yml` (job `navegador`; el armado y `generar-planes.js --verificar` en el job `logica`).

## Pendientes (Matías)

- Encender el cobro en línea: cuenta de Stripe, precios, funciones y webhook (`COBROS.md`), y después `pagosHabilitados: true` aquí y en `app/legal/config.json`.
- Impuestos sobre ventas con un contador (NY y PA gravan el software por suscripción; NJ en general no).
- Apps de las tiendas: la web dice "coming soon" hasta que estén publicadas.
- Recomendado: revisión de un abogado de los documentos legales (NJ/NY/PA).
