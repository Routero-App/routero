# Despliegue en Cloudflare Pages

Netlify pausó las publicaciones (créditos agotados). Ahora todo se publica en **Cloudflare Pages** (plan gratis), conectado a GitHub
(`VBonsai7/routero`). Son **dos proyectos de Pages desde el mismo repositorio**. Los `netlify.toml` quedan como obsoletos.

## 1. Proyecto `routero` (la app) → `app.routerodispatch.com`

Workers & Pages → Create → Pages → Connect to Git → este repositorio:

| Campo | Valor |
|---|---|
| Project name | `routero` |
| Production branch | `prod` |
| Framework preset | `None` |
| Build command | `node herramientas/build-pages.js app` |
| Build output directory | `dist/sitio` |
| Root directory (advanced) | *(vacío: raíz del repositorio)* |
| Environment variables | `NODE_VERSION` = `22` (también lo fija `.node-version`) |

El build (ver `herramientas/build-pages.js`): semilla neutra sin datos de La Popular → `node build.js` → inicio de sesión de Routero
sin la clave del piloto → escribe `dist/sitio/_headers` → `herramientas/verificar-sitio-publicado.js`. Si el verificador encuentra
algo (clave del piloto, archivos internos, scripts en línea, `_headers` distinto de la fuente…) el build falla y **no se publica**.

**Cabeceras de seguridad:** Cloudflare Pages no lee `netlify.toml`; usa `dist/sitio/_headers`. Su única fuente es
`herramientas/cabeceras.js` (CSP estricta, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS). Para
cambiar una cabecera se edita SOLO ese archivo; `pruebas/prueba_csp.js` y `pruebas/e2e_csp.py` fallan si `_headers` no coincide.
No hace falta `_redirects`: el `netlify.toml` nunca tuvo `[[redirects]]` y la app navega con `#/rutas`.

## 2. Proyecto `routero-venta` (web de venta) → `routerodispatch.com`

| Campo | Valor |
|---|---|
| Project name | `routero-venta` |
| Production branch | `prod` |
| Framework preset | `None` |
| Build command | `node herramientas/build-pages.js venta` |
| Build output directory | `sitio-venta/dist` |
| Root directory (advanced) | *(vacío: raíz del repositorio)* |
| Environment variables | `NODE_VERSION` = `22`, `APP_URL` = `https://app.routerodispatch.com`, `SITE_URL` = `https://routerodispatch.com` |

Esta es la forma recomendada (comprueba además que los planes coincidan con las migraciones). Alternativa equivalente a la de
Netlify: Root directory `sitio-venta`, Build command `node build.js --salida dist`, Build output directory `dist`.
`APP_URL` es importante: sin ella los botones "Crear cuenta"/"Entrar" apuntan a `https://routero.netlify.app` (valor de
`sitio-venta/config.json`). `sitio-venta/build.js` ya escribe su `_headers` (formato compatible con Pages, comprobado en
`pruebas/prueba_csp.js`) y un `404.html`, que Pages sirve solo para las rutas que no existen.

## 3. Dominios personalizados

En cada proyecto: **Custom domains → Set up a custom domain**.

- `routero` → `app.routerodispatch.com` (registro CNAME `app` → `routero.pages.dev`).
- `routero-venta` → `routerodispatch.com` (dominio raíz: el dominio debe estar en Cloudflare como zona para el CNAME aplanado;
  si se quiere, añadir también `www.routerodispatch.com` y redirigirlo al raíz con una regla de redirección de Cloudflare).

Cloudflare emite los certificados solo. Las direcciones `*.pages.dev` siguen funcionando.

## 4. Vistas previas de ramas y límites del plan gratis

Cada push a otra rama o pull request genera una vista previa (`<rama>.routero.pages.dev`). Se pueden dejar (útiles para probar en
el iPad) o desactivar en Settings → Builds & deployments → *Preview deployments* (o limitar a ciertas ramas). En el plan gratis
**no consumen créditos**, pero cuentan para los límites
([developers.cloudflare.com/pages/platform/limits](https://developers.cloudflare.com/pages/platform/limits/), consultado el 23 nov 2026):

- **500 builds al mes** por cuenta (sumando los dos proyectos y todas las vistas previas); **1 build a la vez**; 20 min por build.
- 20 000 archivos por sitio, 25 MiB por archivo, 100 dominios personalizados por proyecto.
- `_headers`: máximo 100 reglas y 2000 caracteres por cabecera. `_redirects`: 2000 estáticas + 100 dinámicas.

Con dos proyectos, cada push a `prod` gasta 2 builds. Si se acercan al límite: desactivar vistas previas en `routero-venta` o usar
*Build watch paths* (p. ej. `sitio-venta/*`, `legal/*`, `iconos/*` para la venta).

## 5. Probar en local lo mismo que publica Pages

```bash
node herramientas/build-pages.js app && node herramientas/verificar-sitio-publicado.js
git checkout js/00-datos-semilla.js         # el build reescribe la semilla del árbol de trabajo
node herramientas/build-pages.js venta
python3 pruebas/e2e_csp.py                  # dist/sitio servido con su _headers, en Chrome
python3 pruebas/servidor_pages.py           # servidor local con las cabeceras de dist/sitio/_headers
```
