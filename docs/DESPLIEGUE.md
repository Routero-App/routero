# Despliegue en Cloudflare Pages

Netlify pausó las publicaciones (créditos agotados). Ahora todo se publica en **Cloudflare Pages** (plan gratis), conectado a GitHub
(`VBonsai7/routero`). Son **dos proyectos de Pages desde el mismo repositorio**. Netlify ya no se usa (sus `netlify.toml` se quitaron el 25 nov 2026).

## 1. Proyecto `routero` (la app) → `app.routerodispatch.com`

> **Reorganization (Nov 2026):** the app now lives in `app/` and the sales site in `venta/`. The settings below keep working through
> the compatibility shim `herramientas/build-pages.js`; the new settings to switch to (root directory `app` / `venta`) and the
> required variables `ROUTERO_SUPABASE_URL` / `ROUTERO_SUPABASE_KEY` (project `routero`) are in the root `README.md`, "Cloudflare Pages".

Workers & Pages → Create → Pages → Connect to Git → este repositorio:

| Campo                     | Valor                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project name              | `routero`                                                                                                                                                     |
| Production branch         | `prod`                                                                                                                                                        |
| Framework preset          | `None`                                                                                                                                                        |
| Build command             | `node herramientas/build-pages.js app`                                                                                                                        |
| Build output directory    | `dist/sitio`                                                                                                                                                  |
| Root directory (advanced) | _(vacío: raíz del repositorio)_                                                                                                                               |
| Environment variables     | `NODE_VERSION` = `22` (también lo fija `.node-version`), `ROUTERO_SUPABASE_URL`, `ROUTERO_SUPABASE_KEY` (Production y Preview; ver el `README.md` de la raíz) |

El build (ver `app/herramientas/build-pages.js`; el de la raíz es solo un shim que lo llama): `node build.js` (primero renderiza la página con Next vía `herramientas/render-next.js` -> `app/out/`; con `ROUTERO_PUBLICO=1`: exige
`ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY`, rechaza claves secretas, exige la semilla neutra y compila los archivos
con hash) → escribe `dist/sitio/_headers` → `herramientas/verificar-sitio-publicado.js`. Si el verificador encuentra
algo (clave del piloto, archivos internos, scripts en línea, `_headers` distinto de la fuente…) o faltan las variables, el build falla y **no se publica**.

**Cabeceras de seguridad:** Cloudflare Pages usa `dist/sitio/_headers`. Su única fuente es
`app/herramientas/cabeceras.js` (CSP estricta, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS). Para
cambiar una cabecera se edita SOLO ese archivo; `app/pruebas/prueba_csp.js` y `app/pruebas/e2e_csp.mts` fallan si `_headers` no coincide.
No hace falta `_redirects`: la app navega con `#/rutas`.

**CAPTCHA (Cloudflare Turnstile, auditoría 9 dic 2026):** opcional. Orden para encenderlo sin dejar a nadie fuera:

1. Cloudflare → Turnstile → _Add widget_ (modo _Managed_), con los dominios de la app (`app.routerodispatch.com` y el de los previews
   `*.pages.dev` del proyecto). Da una clave de **sitio** (`0x…`, pública) y una **secreta**.
2. Variable `ROUTERO_TURNSTILE_SITEKEY` = la clave de sitio (Production y Preview). El build la valida (rechaza la secreta), la pone en
   `window.ROUTERO.captchaSiteKey` y la CSP admite exactamente `https://challenges.cloudflare.com` en `script-src` y `frame-src`.
   Desde ese build, Entrar, Crear cuenta, Olvidé mi contraseña y Reenviar el correo muestran el widget y mandan su token
   (`app/public/js/15-captcha.js`). Mientras Supabase no lo exija, el token se ignora.
3. Con ese build publicado: Supabase → Authentication → Attack Protection → _Enable CAPTCHA protection_, proveedor Turnstile,
   la clave **secreta**. Desde ahí, un pedido sin token válido falla con nuestro mensaje (`login.captcha`).

App nativa: Turnstile necesita un origen `https://`; la app iOS corre en `capacitor://localhost`. Antes del paso 3 en el proyecto que
usan las apps nativas, comprobar el inicio de sesión en un teléfono con un build nativo que tenga la variable.

## 2. Proyecto `routero-venta` (web de venta) → `routerodispatch.com`

| Campo                     | Valor                                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Project name              | `routero-venta`                                                                                                  |
| Production branch         | `prod`                                                                                                           |
| Framework preset          | `None`                                                                                                           |
| Build command             | `node herramientas/build-pages.js venta`                                                                         |
| Build output directory    | `sitio-venta/dist`                                                                                               |
| Root directory (advanced) | _(vacío: raíz del repositorio)_                                                                                  |
| Environment variables     | `NODE_VERSION` = `22`, `APP_URL` = `https://app.routerodispatch.com`, `SITE_URL` = `https://routerodispatch.com` |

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
el iPad) o desactivar en Settings → Builds & deployments → _Preview deployments_ (o limitar a ciertas ramas). En el plan gratis
**no consumen créditos**, pero cuentan para los límites
([developers.cloudflare.com/pages/platform/limits](https://developers.cloudflare.com/pages/platform/limits/), consultado el 23 nov 2026):

- **500 builds al mes** por cuenta (sumando los dos proyectos y todas las vistas previas); **1 build a la vez**; 20 min por build.
- 20 000 archivos por sitio, 25 MiB por archivo, 100 dominios personalizados por proyecto.
- `_headers`: máximo 100 reglas y 2000 caracteres por cabecera. `_redirects`: 2000 estáticas + 100 dinámicas.

Con dos proyectos, cada push a `prod` gasta 2 builds. Si se acercan al límite: desactivar vistas previas en `routero-venta` o usar
_Build watch paths_ (p. ej. `venta/*`, `app/legal/*`, `app/public/iconos/*` para la venta).

## 5. Probar en local lo mismo que publica Pages

```bash
node herramientas/build-pages.js app        # needs ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (environment or app/.env)
node herramientas/build-pages.js venta
node app/pruebas/e2e_csp.mts              # app/dist/sitio servido con su _headers, en Chrome (Supabase falso)
node app/pruebas/servidor_pages.mts       # servidor local con las cabeceras de app/dist/sitio/_headers
```

## 6. Estado del shim `herramientas/build-pages.js` y cómo retirarlo

**Estado (1 dic 2026):** el shim sigue en el repositorio y CI lo ejercita en dos pasos. Existe porque los dos proyectos de Pages se
crearon con la raíz del repositorio como carpeta de trabajo. El repositorio no puede saber cómo están configurados hoy en
Cloudflare: mientras no se confirme el cambio, el shim se queda.

Qué hace: `node herramientas/build-pages.js app` instala las dependencias de `app/` si faltan, corre
`app/herramientas/build-pages.js` y copia `app/dist/sitio` a `dist/sitio`. `node herramientas/build-pages.js venta` corre
`venta/herramientas/generar-planes.js --verificar` y `venta/build.js --salida dist`, y copia `venta/dist` a `sitio-venta/dist`.

Para retirarlo, en este orden:

1. **Cloudflare, proyecto `routero`:** Root directory `app`, Build command `npm ci && node herramientas/build-pages.js`, Build
   output directory `dist/sitio`. Las variables `ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY` siguen igual (Production y
   Preview).
2. **Cloudflare, proyecto `routero-venta`:** Root directory `venta`, Build command
   `node herramientas/generar-planes.js --verificar && node build.js --salida dist`, Build output directory `dist`.
   `venta/build.js` instala sus dependencias solo si faltan.
3. **Un despliegue correcto de cada proyecto** con la configuración nueva, en vista previa y en producción. Sin esto no se borra
   nada.
4. **En el repositorio, en un solo commit:**
   - borrar `herramientas/build-pages.js` (la carpeta `herramientas/` de la raíz queda vacía);
   - `.github/workflows/pruebas.yml`: en el paso "Lo publicado - mismo comando de Cloudflare Pages (shim de la raíz)" cambiar
     `node herramientas/build-pages.js app` por `(cd app && node herramientas/build-pages.js)` y revisar `app/dist/sitio` en vez de
     `dist/sitio`; en el paso "Web de venta - mismo comando de Cloudflare Pages" usar el comando nuevo dentro de `venta/` y
     comprobar `venta/dist/_headers`;
   - `app/pruebas/prueba_csp.js`: quitar las dos líneas que leen el shim y comprueban que copia a las carpetas antiguas;
   - `.gitignore`: quitar `sitio-venta/dist/`;
   - documentación: la fila del shim y la sección "Cloudflare Pages" del `README.md`, las tablas de las secciones 1 y 2 y los
     comandos de la sección 5 de este documento, el punto "Publicada" de `docs/CONTRIBUIR.md` y la sección "Publicarla" de
     `venta/README.md`;
   - comentarios que lo nombran: `app/herramientas/build-pages.js` y `venta/build.js`.
5. `node app/pruebas/correr.js` y el job `logica` de CI en verde.

## 7. Publicar `test` → `prod` (cada vez)

Reemplaza la lista de un solo uso `LANZAMIENTO_2026-12-18.md`. Solo con el OK explícito de Matías (regla 3 de `AGENTS.md`).

1. `node herramientas/antes-de-publicar.js` (solo lectura). Muestra los commits que salen, si es avance rápido, el CI de la punta
   de `test` y los pasos a mano que pide esta publicación. Si termina en ✗, no se publica.
2. Hacer los pasos a mano que listó, **en el mismo momento** que el push: migraciones nuevas en `routero-produccion`, Edge
   Functions, textos legales (abogado + `app/legal/activar-legales.sql`), `pagosHabilitados`, app nativa (Codemagic).
3. `git push origin test:prod` (avance rápido; nunca forzado).
4. Después: los dos despliegues de Cloudflare Pages (`routero`, `routero-venta`) en "success", y entrar una vez en
   https://app.routerodispatch.com con una cuenta real.
5. Anotar la publicación en `docs/ESTADO.md` ("Hecho") y en Notion.

### Medición sin scripts de terceros

La web de venta no lleva JavaScript (decisión de producto), así que no se usa Cloudflare Web Analytics (inyecta un script). Se mide así:

- **Visitas:** Cloudflare → zona `routerodispatch.com` → Analytics & Logs → Traffic. Sale del servidor, sin nada en la página. Hay
  que tener el proxy de Cloudflare (nube naranja) activo en el registro DNS.
- **Embudo** (cuentas → empresas → prueba → primera venta → pago): `node herramientas/resumen-pruebas.js` cada semana
  (`herramientas/LEEME.md`).

### Search Console (una sola vez, la hace Matías)

1. https://search.google.com/search-console → Agregar propiedad → **Dominio** → `routerodispatch.com`.
2. Google muestra un registro TXT. En Cloudflare → DNS → Records → Add record: tipo `TXT`, nombre `@`, contenido el que dio Google.
3. Volver a Search Console → Verificar. Después: Sitemaps → enviar la dirección **completa** `https://routerodispatch.com/sitemap.xml` (en una propiedad de Dominio, solo `sitemap.xml` da "Invalid sitemap address").
4. Esperar 4 a 6 semanas de datos antes de P19 (preguntas largas para SEO, `docs/ESTADO.md`).
