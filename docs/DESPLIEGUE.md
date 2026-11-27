# Despliegue en Cloudflare Pages

Netlify pausó las publicaciones (créditos agotados). Ahora todo se publica en **Cloudflare Pages** (plan gratis), conectado a GitHub
(`VBonsai7/routero`). Son **dos proyectos de Pages desde el mismo repositorio**. Netlify ya no se usa (sus `netlify.toml` se quitaron el 25 nov 2026).

## 1. Proyecto `routero` (la app) → `app.routerodispatch.com`

> **Reorganization (Nov 2026):** the app now lives in `app/` and the sales site in `venta/`. The settings below keep working through
> the compatibility shim `herramientas/build-pages.js`; the new settings to switch to (root directory `app` / `venta`) and the
> required variables `ROUTERO_SUPABASE_URL` / `ROUTERO_SUPABASE_KEY` (project `routero`) are in the root `README.md`, "Cloudflare Pages".

Workers & Pages → Create → Pages → Connect to Git → este repositorio:

| Campo | Valor |
|---|---|
| Project name | `routero` |
| Production branch | `prod` |
| Framework preset | `None` |
| Build command | `node herramientas/build-pages.js app` |
| Build output directory | `dist/sitio` |
| Root directory (advanced) | *(vacío: raíz del repositorio)* |
| Environment variables | `NODE_VERSION` = `22` (también lo fija `.node-version`), `ROUTERO_SUPABASE_URL`, `ROUTERO_SUPABASE_KEY` (Production y Preview; ver el `README.md` de la raíz) |

El build (ver `app/herramientas/build-pages.js`; el de la raíz es solo un shim que lo llama): `node build.js` (primero renderiza la página con Next vía `herramientas/render-next.js` -> `app/out/`; con `ROUTERO_PUBLICO=1`: exige
`ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY`, rechaza claves secretas, exige la semilla neutra sin datos de La Popular y compila los archivos
con hash) → escribe `dist/sitio/_headers` → `herramientas/verificar-sitio-publicado.js`. Si el verificador encuentra
algo (clave del piloto, archivos internos, scripts en línea, `_headers` distinto de la fuente…) o faltan las variables, el build falla y **no se publica**.

**Cabeceras de seguridad:** Cloudflare Pages usa `dist/sitio/_headers`. Su única fuente es
`app/herramientas/cabeceras.js` (CSP estricta, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS). Para
cambiar una cabecera se edita SOLO ese archivo; `app/pruebas/prueba_csp.js` y `app/pruebas/e2e_csp.py` fallan si `_headers` no coincide.
No hace falta `_redirects`: la app navega con `#/rutas`.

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

Esta es la forma recomendada (comprueba además que los planes coincidan con el esquema de `supabase/migrations/`). Alternativa equivalente:
Root directory `venta`, Build command `node build.js --salida dist`, Build output directory `dist`.
`APP_URL` decide adónde apuntan los botones "Crear cuenta"/"Entrar" (si falta, se usa el valor de `venta/config.json`). `venta/build.js` ya escribe su `_headers` (formato compatible con Pages, comprobado en
`app/pruebas/prueba_csp.js`) y un `404.html`, que Pages sirve solo para las rutas que no existen.

## 3. Dominios personalizados

En cada proyecto: **Custom domains → Set up a custom domain**.

- `routero` → `app.routerodispatch.com` (registro CNAME `app` → `routero-wws.pages.dev`).
- `routero-venta` → `routerodispatch.com` (dominio raíz: el dominio debe estar en Cloudflare como zona para el CNAME aplanado;
  si se quiere, añadir también `www.routerodispatch.com` y redirigirlo al raíz con una regla de redirección de Cloudflare).

Cloudflare emite los certificados solo. Las direcciones `*.pages.dev` siguen funcionando.

## 4. Vistas previas de ramas y límites del plan gratis

Cada push a otra rama (hoy solo `test`) genera una vista previa (`<rama>.routero-wws.pages.dev`, p. ej. `test.routero-wws.pages.dev`). Se pueden dejar (útiles para probar en
el iPad) o desactivar en Settings → Builds & deployments → *Preview deployments* (o limitar a ciertas ramas). En el plan gratis
**no consumen créditos**, pero cuentan para los límites
([developers.cloudflare.com/pages/platform/limits](https://developers.cloudflare.com/pages/platform/limits/), consultado el 23 nov 2026):

- **500 builds al mes** por cuenta (sumando los dos proyectos y todas las vistas previas); **1 build a la vez**; 20 min por build.
- 20 000 archivos por sitio, 25 MiB por archivo, 100 dominios personalizados por proyecto.
- `_headers`: máximo 100 reglas y 2000 caracteres por cabecera. `_redirects`: 2000 estáticas + 100 dinámicas.

Con dos proyectos, cada push a `prod` gasta 2 builds. Si se acercan al límite: desactivar vistas previas en `routero-venta` o usar
*Build watch paths* (p. ej. `venta/*`, `app/legal/*`, `app/public/iconos/*` para la venta).

## 5. Probar en local lo mismo que publica Pages

```bash
node herramientas/build-pages.js app        # needs ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (environment or app/.env)
node herramientas/build-pages.js venta
python3 app/pruebas/e2e_csp.py              # app/dist/sitio servido con su _headers, en Chrome (Supabase falso)
python3 app/pruebas/servidor_pages.py       # servidor local con las cabeceras de app/dist/sitio/_headers
```
