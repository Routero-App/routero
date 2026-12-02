# Guía para trabajar en Routero

Para quien entra al proyecto (Luis). La guía larga del código es [`LEEME.md`](../app/LEEME.md); esto es lo mínimo para arrancar.

## 1. Qué hay aquí

- **La app**: un esqueleto de página que renderiza Next.js y un runtime de JavaScript clásico que dibuja todas las pantallas (sin framework en el navegador, un solo objeto global `LP`). Guarda en el dispositivo (IndexedDB) y sincroniza con Supabase. La versión está en `app/public/js/99-arranque.js` (`LP.VERSION`). Cómo encajan las piezas: [`ARQUITECTURA.md`](ARQUITECTURA.md).
- **Publicada** en Cloudflare Pages (https://app.routerodispatch.com), que la arma sola desde `prod` con `node herramientas/build-pages.js app` (ver [`DESPLIEGUE.md`](DESPLIEGUE.md)); ese build necesita las variables `ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY` (ver el [`README.md`](../README.md) de la raíz).
- **Supabase del piloto** (`dmvcnhnuklhkujtlykjv`): esquema de UNA empresa (`lp_private`, que está dentro del archivo único `supabase/migrations/20261125000500_routero_esquema.sql`). **No se toca.**
- **Supabase de pruebas** (`routero-pruebas`, ref `fixeyuiplrixbinauwlg`): para el esquema multiempresa. Está conectado a este repositorio.
- **Diseño multiempresa** (ChatGPT): el esquema en `supabase/migrations/` y sus pruebas SQL en `supabase/pruebas/`. Tareas y decisiones: tabla "Routero — Tasks" y bitácora de Notion.

## 2. Correrla en tu computadora

Necesitas Node 22+ (y para las pruebas de navegador: Python 3 + `pip install playwright` + Google Chrome).

```bash
git clone https://github.com/VBonsai7/routero && cd routero
npm ci --prefix app      # next + react (page shell) and esbuild (legal generator + minifies the published files)
node app/build.js        # renderiza la página con Next (app/out/) y arma app/dist/index.html (un archivo) y app/dist/sitio/
(cd app && npm run dev)  # vista previa local con `next dev`
```

- Para ver la app sin sincronización: abre `app/dist/index.html` con doble clic.
- En el repositorio no hay URL ni clave de Supabase (`app/public/js/supabase-config.js` y `app/public/js/routero-config.js` no llevan valores) y un `node app/build.js` normal deja el inicio de sesión apagado. Para probar el inicio de sesión de Routero, exporta `ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY` (la clave _publishable_ del proyecto de pruebas) antes de armar, o copia `app/.env.example` a `app/.env` (ignorado por git) y arma con `ROUTERO_ENV_FILE=1`; la sincronización exige HTTPS, o `http://localhost` sirviendo `app/dist/sitio/`.

## 3. Pruebas (las mismas que corre GitHub en cada push a `test` y `prod`)

Qué protege cada suite y cuánto tarda: [`PRUEBAS.md`](PRUEBAS.md).

```bash
node app/pruebas/correr.js                   # lógica, recibos, sync, permisos, plantillas…
(cd app && npm run typecheck && npm run format:check)   # tipos del esqueleto de Next y formato de todo el repositorio
(cd app && npm run typecheck:runtime)        # tipos de los módulos del runtime ya anotados con JSDoc (sección 10)
node venta/pruebas/correr.js                 # web de venta
node privado/la-popular/pruebas/prueba_catalogo.js   # catálogo real del piloto (datos privados)
PGURL=postgres://postgres:CLAVE@localhost:5432 bash supabase/pruebas/sql.sh   # SQL en un PostgreSQL DESECHABLE
python3 app/pruebas/e2e.py index dist        # recorrido completo en Chrome
python3 app/pruebas/e2e_login.py && python3 app/pruebas/e2e_perfiles.py   # login, perfiles y botones por permiso (Supabase simulado)
python3 app/pruebas/prueba_build.py          # armado + sitio sin internet
```

`supabase/pruebas/sql.sh` crea y borra sus propias bases. Nunca le pases la URL de un Supabase real. Cada base se arma con TODOS los archivos de `supabase/migrations/` en orden de nombre (el esquema consolidado y luego cada migración nueva); las pruebas Node `*_pg.js` hacen lo mismo.

## 4. Cómo trabajar sin pisarnos

Solo hay dos ramas: **`prod`** (lo publicado) y **`test`** (donde todos trabajamos). **No se abren pull requests** por cada cambio.

1. Antes de empezar: `git checkout test && git pull --rebase`.
2. Trabaja y haz commits directo en `test`. Antes de subir: `node app/pruebas/correr.js` en verde, y `git pull --rebase` otra vez para traer lo de los demás.
3. `git push`. Cloudflare Pages publica `test` en su dirección fija de vista previa (**https://test.routero-wws.pages.dev**) para probarlo en el iPad.
4. Nunca se sube directo a `prod`. Cuando Matías decide publicar: `git push origin test:prod` (lo hace Matías o Claude). Se publica sola en app.routerodispatch.com.
5. Base de datos: cada cambio es un archivo **nuevo**, con número posterior a `20261125000500`, en `supabase/migrations/` (nunca editar uno ya aplicado; `20261125000500_routero_esquema.sql` es el esquema consolidado de las 40 migraciones anteriores). Al llegar a `prod` se aplica en **routero-pruebas**.
6. Claves: ni la URL ni la clave _publishable_ de Supabase van en el repositorio: se leen de las variables `ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY` al armar. Nada de `service_role`, contraseñas ni OAuth de Google en el repositorio.
7. Deja una entrada corta en la bitácora de Notion ("Bitácora Claude ↔ ChatGPT – La Popular") con lo que hiciste.

## 5. Mapa rápido del código (rutas dentro de `app/`)

`app/` es un proyecto Next.js (Pages Router, exportación estática): `src/pages/_document.tsx` es el esqueleto HTML (el antiguo `index.html`), `src/pages/index.tsx` es la ruta `/`, `src/shell/` guarda el marcado exacto y el orden de carga de los scripts. Todo el código de la app (JavaScript clásico que comparte el global `LP`, sin cambios) vive en `public/` y se sirve tal cual: **las rutas `js/…`, `css/…`, `iconos/…` y `sw.js` de la tabla de abajo están en `app/public/`**. `app/out/` es la exportación estática de Next (sin minificar; las pruebas de modo `index` abren `app/out/index.html`, que `node herramientas/render-next.js` regenera).

| Archivo                                   | Qué hace                                                                                                                                                                                                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `js/00-datos-semilla.js`                  | Configuración inicial (semilla NEUTRA; el catálogo real del piloto es `privado/la-popular/00-datos-semilla.js`, generado con `node privado/la-popular/herramientas/generar-semilla.js`, y nunca se publica)                                                       |
| `js/01-almacen.js`                        | Datos: IndexedDB, cálculos de venta (centavos), pagos, inventario, numeración                                                                                                                                                                                     |
| `js/03-sync.js`                           | Sincronización con Supabase; aquí está el inicio de sesión actual (`vincular` → `signInWithPassword`)                                                                                                                                                             |
| `js/07-fotos.js`                          | Fotos de referencia de productos: validación segura, miniaturas, visor y reducción de fotos propias. Las fotos de una empresa son datos suyos (las del piloto: `privado/la-popular/datos-empresas/`)                                                              |
| `js/10-app.js`                            | Arranque de la interfaz, menú y rutas (`#/pantalla`)                                                                                                                                                                                                              |
| `js/11-comunes.js`                        | Piezas compartidas: modales, buscadores, firma                                                                                                                                                                                                                    |
| `js/2x-*.js`                              | Una pantalla por archivo: inicio, punto de venta, ventas, clientes, catálogo, inventario, entregas, pagos, configuración, importar                                                                                                                                |
| `js/recibo.js` · `js/12-impresion.js`     | Recibos térmicos 3″/4″ y Star PassPRNT                                                                                                                                                                                                                            |
| `js/12-impresion-sistema.js`              | System printing (second print method, per-device setting): `window.print()` on the web, AirPrint / Android printing through `@capgo/capacitor-printer` in the native app; 58 mm / 80 mm / Letter                                                                  |
| `css/app.css` · `css/ajustes.css`         | Estilos (colores en las variables de arriba de `app.css`)                                                                                                                                                                                                         |
| `js/06-permisos.js` · `js/16-perfiles.js` | Perfiles y permisos: catálogo de permisos (el MISMO que el servidor), perfil de la sesión, alcance de ventas; y la pantalla Configuración → Equipo → Perfiles                                                                                                     |
| `js/28-campos.js`                         | Campos personalizados de clientes y productos (`LP.campos`): editor en Configuración, formularios con validación, detalle, columnas de CSV e importación por etiqueta. Definición en `config.personalizacion.campos`; valores en `registro.campos` por id estable |
| `js/29-traer-piloto.js`                   | Traer los datos del piloto (base IndexedDB "lapopular" o respaldo .json) a una empresa de Routero: ids deterministas (UUID v5), idempotente, por lotes, sin tocar el piloto. Las ventas y cobros solo se descargan                                                |
| `supabase/migrations/`                    | El esquema completo en UN archivo, que **mezcla dos cosas** (ver el aviso de abajo): el esquema del piloto y el de Routero                                                                                                                                        |
| `supabase/pruebas/`                       | Pruebas SQL del esquema (empresas, membresías, invitaciones, RLS…), con `sql.sh`                                                                                                                                                                                  |

## 6. Tu parte: por dónde empezar

- **Login y roles.** Hoy cada iPad entra con un usuario de prueba (`prueba1@routero.app`, `prueba2@routero.app`) registrado como dispositivo en `lp_private.devices`. En el diseño multiempresa (`supabase/migrations/`) el acceso va por `public.membresias` con roles (dueño, despacho, vendedor, chofer) y las políticas RLS ya filtran por empresa. El login nuevo debe leer la membresía del usuario y mostrar/ocultar pantallas según el rol.
- **Bases de datos.** Partir de `supabase/migrations/20261125000500_routero_esquema.sql`. Lo que falta según la revisión del 14 nov: escrituras para ventas, líneas, pagos, movimientos, rutas, membresías e invitaciones (RPC transaccionales), y que cada empresa conserve al menos un dueño activo. Pruebas SQL en `supabase/pruebas/` que fallen si algo se cuela entre empresas.
- **Retoques de interfaz.** La app se usa en iPad horizontal (1194×834) y teléfono (390×844). Áreas táctiles ≥ 44 px; está pensada para un usuario mayor y poco técnico: letra grande, pocos pasos. `python3 app/pruebas/visual/revision_visual.py` saca capturas de todas las pantallas (revisión manual, fuera de CI; hoy reporta fallos por selectores viejos: ver [`PRUEBAS.md`](PRUEBAS.md), sección 8).

## 7. Aviso importante: `supabase/migrations/` mezcla el piloto y Routero

El archivo único `20261125000500_routero_esquema.sql` (las 40 migraciones anteriores `20261113…` a `20261125…`, consolidadas el 26 nov 2026) contiene dos familias de objetos que van a **proyectos Supabase distintos**:

| Parte del archivo (migraciones de origen)                                                                                                                                                        | Qué es                                           | Dónde se aplica                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Esquema `lp_private` y funciones `lp_*` (sección "Pilot single-company app"; origen `20261113…` a `20261114…`: `sync`, `google_outbox`, `drive_payload`, `sheets_inbox`, `numeracion*`)          | Esquema del **piloto** (una empresa, La Popular) | Ya está en el proyecto del piloto (`dmvcnhnuklhkujtlykjv`). La integración con Google Sheets/Drive se quitó de Routero (multiempresa) el 25 nov 2026 (originalmente migración `20261125000500_routero_quitar_google`); el esquema del piloto (`lp_private`, `lp_sheet_orders`) sigue existiendo |
| Esquema `routero_private` y tablas/RPC `public.*` de Routero (origen `20261116…` en adelante: `routero_v1`, `routero_login`, `routero_v2`, `catalogo_chofer`, `despacho_*`, `routero_perfiles`…) | Esquema **Routero** multiempresa                 | Solo en **routero-pruebas** (y más adelante en el de producción de Routero)                                                                                                                                                                                                                     |

**NUNCA se hace `supabase db push` (ni `db reset`, ni se pega una migración a mano) contra el proyecto del piloto.**
El archivo de esquema y las migraciones nuevas de Routero crean el esquema `routero_private`, cambian las tablas `public.*` y borran/reemplazan funciones: en el piloto
estropearían la sincronización que usa La Popular hoy. Si dudas de a qué proyecto apunta tu CLI, no apliques nada y pregunta.
El esquema y las migraciones se prueban en una base desechable con `supabase/pruebas/sql.sh`.

## 8. Perfiles y permisos (cómo agregar un permiso nuevo)

Cada persona tiene un **perfil** de su empresa (tabla `perfiles`): una lista de permisos, un alcance de ventas (`propias_dia`,
`propias`, `todas`) y una pantalla inicial. La seguridad real está en el servidor (`routero_private.puede(empresa, permiso)` en las
políticas RLS y en las funciones RPC); el cliente solo oculta lo que no se puede hacer.

Para agregar un permiso: (1) una migración NUEVA que lo inserte en `routero_private.permisos_catalogo` y lo exija donde corresponda;
(2) agregarlo a `CATALOGO` en `js/06-permisos.js` (misma clave, mismo orden: `app/pruebas/prueba_perfiles.js` falla si se desalinean);
(3) ocultar en la pantalla el botón o la ruta con `LP.permisos.puede("clave")`; (4) una prueba que falle sin el cambio.
Nunca se decide por el nombre del rol ni por el nombre del vendedor: las ventas se filtran por la PERSONA que las creó (`creada_por`).

## 9. Formato del código

El formato lo pone **Prettier** (versión exacta en `app/package.json` y `venta/package.json`; reglas en `.prettierrc` de la raíz: 2
espacios, comillas dobles, punto y coma, 120 columnas). No se discute el estilo a mano.

```bash
cd app && npm run format          # formatea todo el repositorio
cd app && npm run format:check    # solo comprueba (sale con error si algo no está formateado)
cd venta && npm run format        # lo mismo, solo para venta/
```

Qué **no** toca Prettier (`.prettierignore`, con el motivo de cada grupo): los archivos generados, el código de terceros, los
textos legales (`app/legal/*.md`: su huella SHA-256 es lo que acepta el usuario), `supabase/`, `privado/`, `docs/archivo/`, el HTML
y el CSS de la web de venta (el nombre con que se publica es una huella de la fuente).

Dos casos llevan un comentario `prettier-ignore` y hay que respetarlo:

- **Tablas de colores del CSS** (las reglas que declaran `--acento`, `--fondo`…). Prettier pasa los colores hexadecimales a
  minúsculas, y el valor de una propiedad personalizada lo puede leer JavaScript tal cual (`pruebas/e2e_marca.py` comprueba
  `--acento`). Al añadir una tabla de colores nueva, póngale `/* prettier-ignore */` encima.
- **Las constantes de SHA-1 en `public/js/29-traer-piloto.js`.** Con los dígitos en minúsculas el código hace lo mismo, pero esbuild
  elige otros nombres cortos para las variables y el archivo publicado deja de ser idéntico.

Un cambio de formato va siempre en su propio commit, sin cambios de lógica. Los commits que solo formatean están listados en
`.git-blame-ignore-revs` para que `git blame` los salte (`git config blame.ignoreRevsFile .git-blame-ignore-revs`; GitHub lo hace
solo).

## 10. Tipos en el runtime (JSDoc)

El runtime (`app/public/js`) es JavaScript clásico y así se queda. Los módulos que ya tienen tipos los llevan en comentarios JSDoc
y se comprueban con `npm run typecheck:runtime` (desde `app/`). La lista está en `app/tsconfig.runtime.json`.

Para sumar un archivo:

1. Añádalo a `include` en `tsconfig.runtime.json` y póngale `// @ts-check` en la primera línea.
2. Corra `npm run typecheck:runtime` y resuelva lo que salga **solo con comentarios**: `@param`, `@returns`, `@type`, `@typedef`.
   La comprobación exige un tipo en cada parámetro (`noImplicitAny`).
   Si un aviso solo se quita cambiando código, no lo cambie en el mismo commit: use `// @ts-expect-error` con el motivo, o deje el
   archivo fuera.
3. Compruebe que lo publicado no cambió: `node build.js` debe dar los mismos nombres con huella en `dist/sitio/js/` que antes.
4. Corra `node pruebas/correr.js`.

Los tipos tienen que decir la verdad: mire qué reciben de verdad las funciones (quién las llama, qué les pasan las pruebas) antes
de escribir `{number}`. `LP` es `any` a propósito (`src/types/lp.d.ts`), así que TypeScript no avisa si un tipo está mal respecto
a quien lo usa desde otro archivo.

## 11. No HTML in the source (rule 9 of [`AGENTS.md`](../AGENTS.md))

Since 2026-12-01 the repository has no HTML: no `.html` file is committed, and code does not write markup as text (no HTML in
strings or template literals, no `innerHTML`, `insertAdjacentHTML`, `document.write`). Write UI as TypeScript `.tsx` components
(JSX) or with DOM calls (`createElement`, `textContent`, `append`); the HTML only appears in the build output.

- What existed before the rule is listed in `app/herramientas/html-pendiente.json`: `deuda` (to convert; its count may only go
  down) or `excepcion` (XML, error messages that name a tag, build steps that process the built page, or the doctype and
  `<!--email_off-->` comments React cannot write). Never raise a count or add a file; a new exception needs Matias's OK.
- Check it: `cd app && node herramientas/verificar-sin-html.js`. CI runs it through `app/pruebas/prueba_sin_html.js`.
- When you convert a file, lower its count in `html-pendiente.json` in the same commit (the check fails until you do), and remove
  the entry when it reaches zero.

## 12. Replace, don't keep the old way around (rule 10 of [`AGENTS.md`](../AGENTS.md))

Since 2026-12-01: no polling, no fallbacks, no backwards compatibility.

- Don't check for changes on a timer (`setInterval` / `setTimeout` re-fetch loops). Use Supabase Realtime, webhooks, or a refetch
  after the user's own action.
- When you change a feature, the new version replaces the old one in the same commit: delete the old code, routes, columns, flags,
  settings and their tests. No shims, adapters, dual reads/writes, "legacy" paths or try-new-then-old chains.
- The change is done only when the new feature has its own tests and they pass. If it can't be made to work, stop and report it;
  don't restore the old one. Any exception needs Matias's OK.
