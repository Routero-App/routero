# Web de venta de Routero (`sitio-venta/`)

Sitio estático (HTML + CSS, **sin JavaScript en el navegador**) para vender Routero: inicio, precios, preguntas frecuentes, contacto y los documentos legales. En inglés, con selector a español (`/es/…`). Arquitectura prevista:

| Dirección | Qué es |
|---|---|
| `routerodispatch.com` | **Esta web de venta** |
| `app.routerodispatch.com` | La app web (hoy https://routero.netlify.app) |
| Apps de las tiendas | Solo para iniciar sesión |

El dominio aún no está comprado: las direcciones son **configuración** (`config.json`), no están escritas en las páginas.

## Carpeta

```
sitio-venta/
  config.json          APP_URL (hoy https://routero.netlify.app), SITE_URL, parámetro de alta, soporte, pagosHabilitados:false
  build.js             node sitio-venta/build.js  ->  dist-venta/   (también: --salida carpeta)
  paginas.js legal.js  HTML de las páginas y conversión de legal/*.md a HTML
  i18n/en.json es.json Diccionarios propios de la web (no usa los de la app); el armado falla si no tienen las mismas claves
  css/sitio.css        Estilos (fuentes propias, sin recursos externos)
  fonts/               Bricolage Grotesque e IBM Plex Mono (licencia OFL, con sus licencias)
  img/                 Capturas (app-*-en/es.webp), og.png, favicon.ico
  datos/planes.json    Planes y precios GENERADOS de las migraciones (no editar a mano)
  herramientas/        generar-planes.js, capturas.py, og.py
  netlify.toml         Para publicarla como segundo sitio de Netlify
  COBROS.md            Diseño del cobro con Stripe Checkout (no implementado)
  capturas-revision/   Capturas de la página para revisión (las genera la prueba con --capturas)
```

## Comandos

```bash
node sitio-venta/build.js                          # arma dist-venta/
node sitio-venta/herramientas/generar-planes.js    # regenera datos/planes.json desde supabase/migrations (--verificar para solo comprobar)
python3 sitio-venta/herramientas/capturas.py       # regenera img/app-*.webp con el material de prueba aleatorio de la app (semilla fija)
python3 sitio-venta/herramientas/og.py             # regenera img/og.png (después de armar)
python3 pruebas/e2e_sitio_venta.py [--capturas]    # prueba en Chrome (necesita Playwright y Google Chrome)
```

`APP_URL`, `SITE_URL` y `BUY_URL` también se pueden pasar como variables de entorno al armar (pisan a `config.json`); deben ser `https://` sin ruta.

## Botones y enlaces a la app

- **Start free trial** y **Buy a plan** -> `APP_URL/?crear=1`. La app (`js/15-login.js`) abre directo la pestaña **Crear cuenta**, quita el parámetro de la dirección y respeta las invitaciones y las sesiones ya iniciadas (prueba: `pruebas/e2e_login_crear.py`). También acepta `#crear`.
- **Sign in** -> `APP_URL/`. **Delete account** (pie) -> `APP_URL/legal/eliminar-cuenta.html`.
- "Buy a plan" hoy lleva al alta porque el cobro está apagado; la página de precios lo explica. Ver `COBROS.md`.

## Precios

Salen de `datos/planes.json`, generado por `herramientas/generar-planes.js` desde `supabase/migrations/*planes_membresia*.sql` y `*vista_facturacion*.sql` (Essential USD 39 / 3 personas, Distribution USD 69 / 7, Business USD 119 / 15; persona extra USD 10; puesta en marcha USD 99; prueba de 14 días). El archivo y la página de precios dicen que **no son definitivos**. Si cambian las migraciones, CI falla hasta regenerar el JSON.

## Legales

`legal/*.md` se convierte en `/legal/terms|privacy|refunds|cookies/` (y `/es/…`): inglés y español por separado. Mientras `legal/config.json` tenga `publicado:false`, cada página muestra el aviso de borrador, lleva `noindex` y no entra en el sitemap.

## Seguridad y privacidad

`_headers` (generado) pone una CSP estricta (`default-src 'none'`, sin scripts, estilos solo propios, sin conexiones), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, HSTS. No hay cookies, analítica ni peticiones a terceros (ni siquiera fuentes: viajan en `/fonts`). Las capturas usan solo datos inventados.

## Publicarla como segundo sitio de Netlify (dominio raíz)

1. Netlify -> **Add new site -> Import from Git** -> el mismo repositorio. Nombre sugerido: `routero-venta`.
2. **Base directory:** `sitio-venta`. Netlify leerá `sitio-venta/netlify.toml` (build `node build.js --salida dist`, publish `dist`) y **no** el `netlify.toml` de la app. Rama de producción: `main`.
3. Domain management -> **Add a domain** -> `routerodispatch.com` (dominio principal) y `www.routerodispatch.com` (redirige al principal). En el registrador, apuntar el dominio raíz y `www` a Netlify (Netlify DNS o registros A/ALIAS y CNAME que indique). HTTPS lo emite Netlify.
4. En `sitio-venta/netlify.toml` (o en Site settings -> Environment variables) fijar `SITE_URL=https://routerodispatch.com` y `APP_URL=https://app.routerodispatch.com` cuando ese subdominio exista. Hasta entonces `APP_URL` queda en `https://routero.netlify.app`.
5. En la app: añadir el dominio `app.routerodispatch.com` al sitio de la app en Netlify; en Supabase (Authentication -> URL Configuration) agregar esa dirección a *Site URL / Redirect URLs*; y cuando cambie, actualizar el enlace de eliminar cuenta que usan las tiendas.
6. Cada pull request genera una vista previa de la web de venta en Netlify; revisar ahí antes de mezclar.

## Pruebas y CI

`pruebas/e2e_sitio_venta.py` arma el sitio y recorre todas las páginas en en/es: sin errores ni avisos de consola, 0 peticiones externas, enlaces internos y anclas válidos, CTAs hacia `APP_URL`, sin "La Popular" ni marcas reales, sin contenido en línea, axe-core WCAG A/AA, sin desbordes en móvil, CSP, sitemap y cambio de `APP_URL`/`SITE_URL` por entorno. Corre en `.github/workflows/pruebas.yml` (job `navegador`; el armado y `generar-planes.js --verificar` en el job `logica`).

## Pendientes de decisión (Matías)

- Comprar el dominio; confirmar `routerodispatch.com` y `app.routerodispatch.com`.
- Precios, límites y prueba **definitivos** (la web los muestra como propuesta).
- Publicar los documentos legales (hoy borrador y `noindex`; falta fecha de vigencia).
- Abrir o no el cobro en línea (`COBROS.md`), y el tratamiento de impuestos.
- Estado de las apps de tiendas: la web dice "coming soon".
