# Arquitectura de Routero

Cómo está armado el repositorio hoy (documento base **ARCHITECTURE**; índice de los documentos base en
[`../AGENTS.md`](../AGENTS.md)). Para trabajar en él, empiece por [`CONTRIBUIR.md`](CONTRIBUIR.md); para el detalle del código de la
app, [`../app/LEEME.md`](../app/LEEME.md). Producto: [`PRD.md`](PRD.md). Base de datos: [`DATABASE.md`](DATABASE.md).

## 1. En una frase

La app es **un esqueleto de página que renderiza Next.js y un runtime de JavaScript clásico que dibuja todas las pantallas**. No es
una aplicación React: React corre al armar el sitio y no llega al navegador.

## 2. Mapa

| Carpeta                       | Qué es                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| `app/`                        | La app web y su envoltorio nativo (`app/app-nativa/`, Capacitor)                             |
| `venta/`                      | La web de venta: HTML y CSS estáticos, sin JavaScript en el navegador                        |
| `supabase/`                   | El esquema (`migrations/`), las Edge Functions (`functions/`) y las pruebas SQL (`pruebas/`) |
| `docs/`                       | Documentos de todo el proyecto                                                               |
| `herramientas/build-pages.js` | Shim temporal para Cloudflare Pages ([`DESPLIEGUE.md`](DESPLIEGUE.md), sección 6)            |

## 3. Esqueleto y runtime

### El esqueleto (`app/src/`)

- `src/pages/_document.tsx` escribe la página entera: el `<head>`, la pantalla de arranque, los contenedores vacíos (`#splash`,
  `#cargando`, `#app`, `#capa-modales`, `#toasts`) y una etiqueta `<script src>` por cada archivo del runtime.
- `src/shell/scripts.ts` es la lista de esos archivos **en orden de carga**. `src/shell/AppShell.tsx` (barra lateral, encabezado,
  barra inferior) y `src/shell/Splash.tsx` (pantalla de arranque) guardan el marcado del esqueleto.
- `src/pages/index.tsx` es la ruta `/`. No dibuja nada y declara `unstable_runtimeJS: false`: la página exportada no lleva el
  runtime de React ni ningún script de Next.
- `src/pages/_app.tsx` solo pone la etiqueta `viewport`.
- `src/types/lp.d.ts` declara los nombres globales que comparten el esqueleto y el runtime (`window.LP`, `window.ROUTERO`
  y los interruptores de las pruebas).
- `src/legal/` no es parte de la página: es la fuente de los documentos legales (sección 8). Next no la publica; la usa el
  generador al armar.

Todo `src/` está en TypeScript estricto (`tsconfig.json`). `npm run typecheck` lo comprueba (`next typegen && tsc --noEmit`) y
`next build` también: un error de tipos detiene el build. `pruebas/prueba_shell.js` vigila la lista de scripts: que existan, que no
se repitan, que el orden sea el esperado, que la página exportada los cargue así y que el service worker los precargue.

`next.config.mjs` usa `output: "export"`: `next build` deja en `app/out/` un `index.html` y una copia de todo `app/public/`.

### El runtime (`app/public/`)

- `public/js/`: unos 53 scripts clásicos (no módulos; la lista exacta es `src/shell/scripts.ts`) que comparten un solo objeto global, `LP` (`LP.util`, `LP.datos`, `LP.ui`,
  `LP.recibo`, `LP.pantallas.*`…). Se sirven tal como están escritos; no pasan por React ni por un empaquetador al desarrollar.
- El **orden de carga es parte del contrato**: cada archivo usa lo que definieron los anteriores (utilidades → semilla → datos →
  recibos → interfaz → pantallas → arranque).
- Cada pantalla se registra como `LP.pantallas.<nombre>` y se abre con una ruta de hash (`#/pos`, `#/clientes/nuevo`). No hay
  rutas de servidor.
- `public/css/` (5 hojas), `public/iconos/`, `public/sw.js`, `public/manifest.webmanifest` y `public/legal/` completan lo que se
  sirve.
- Tres archivos de `public/js/` son generados y no se editan a mano: `00-datos-semilla.js` (semilla neutra),
  `00-plantillas-datos.js` (de `datos/plantillas/*.json`) y `09-legal-documentos.js` (de `legal/*.md`).

### Tipos en el runtime (gradual)

El runtime sigue siendo JavaScript: no se compila y los archivos se sirven como están escritos. Lo que hay es una comprobación de
tipos sobre los módulos que ya se anotaron con JSDoc, sin tocar su código:

- `tsconfig.runtime.json` lista esos archivos uno por uno (`include`). Hoy son los módulos hoja: `02-util.js`, `03-i18n.js`,
  `i18n/en.js`, `i18n/es.js` y `recibo.js`. Cada uno empieza con `// @ts-check`.
- `npm run typecheck:runtime` (`tsc -p tsconfig.runtime.json`) los comprueba contra ES2019 y el DOM: avisa de un método que no
  existe, de una API posterior a ES2019, de una clave repetida en un diccionario, de un parámetro sin tipo o de un tipo que no
  cuadra con su JSDoc.
- `src/types/lp.d.ts` declara los nombres globales (`LP` es `any` a propósito: describirlo entero sería describir todo el
  runtime) y `src/types/runtime.d.ts`, lo que solo necesita el runtime.

Para sumar un archivo a la lista: [`CONTRIBUIR.md`](CONTRIBUIR.md), sección 10.

### Qué no hacer

No reescribir pantallas en React, no convertir los scripts en módulos ES y no cambiar el orden de carga. Los identificadores,
clases y atributos `data-*` del DOM los usan las pruebas y el propio runtime.

## 4. Flujo de datos

La web es **solo en línea**. La capa de datos es `LP.datos` (`public/js/01-almacen.js`): una copia **en memoria** de la empresa
elegida. Nada de la empresa se guarda en el dispositivo (ni IndexedDB ni localStorage); la sesión de Auth y las preferencias sin
sesión viven en `sessionStorage` de la pestaña (`02-preferencias.js`). El dinero va siempre en centavos enteros.

| Modo    | Cuándo                                                    | Dónde viven los datos                                                   |
| ------- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
| Local   | `node build.js` sin variables: inicio de sesión apagado   | Semilla neutra en memoria; se pierde al recargar (pruebas y desarrollo) |
| Routero | Build con `ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY` | En Supabase; el dispositivo solo tiene la copia en memoria              |

En modo Routero (`15-login.js` y `04-sync-entidad.js`):

1. Al elegir empresa el almacén nace vacío y se llena del servidor: primera lectura compacta (`routero_sync_compacto`,
   `public/js/SYNC_COMPACTO.md`) y luego por cursor (`routero_cambios_desde`).
2. Cada escritura se envía **en el momento** como una operación con identificador propio a `routero_aplicar` o a la función de
   esa acción (`routero_venta_confirmar`, `routero_abono_registrar`…). Los reintentos usan el mismo identificador, así que el
   servidor no aplica nada dos veces (`routero_private.operaciones_aplicadas`).
3. Los cambios de otros llegan por **evento**: una sola suscripción de Realtime a `routero_senal` (solo la revisión, nunca los
   datos), la vuelta a la pestaña, la reconexión o la acción de la persona. No hay sondeo (regla 10 de `AGENTS.md`).
4. La seguridad real está en el servidor (RLS de solo lectura + funciones; ver [`SECURITY.md`](SECURITY.md)). El cliente solo oculta
   lo que no se puede hacer.

La URL y la clave de Supabase **no están en el repositorio**: `herramientas/config-entorno.js` las lee de variables de entorno al
armar y rechaza claves secretas.

### Servicios externos

| Servicio         | Para qué                                                       | Desde dónde                                           |
| ---------------- | -------------------------------------------------------------- | ----------------------------------------------------- |
| Supabase         | Auth, PostgreSQL, Storage (fotos), Realtime, Edge Functions    | Navegador (clave publishable) y Edge Functions        |
| Stripe           | Checkout, portal de facturación, webhook (cobro apagado)       | Solo Edge Functions (`supabase/functions/`)           |
| Cloudflare Pages | Hospeda la app y la web de venta; DNS de `routerodispatch.com` | Build desde GitHub ([`DESPLIEGUE.md`](DESPLIEGUE.md)) |
| Codemagic        | Compila las apps iOS/Android                                   | `codemagic.yaml`                                      |
| GitHub Actions   | CI (`.github/workflows/pruebas.yml`)                           | —                                                     |

No hay analítica, CDN, fuentes externas ni otro servicio en el código.

## 5. Build

| Paso                            | Comando (desde `app/`)             | Resultado                                                                                                                           |
| ------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Fuentes generadas y exportación | `node herramientas/render-next.js` | Regenera las plantillas y los legales, corre `next build` y deja `out/` (sin minificar)                                             |
| Sitio compilado                 | `node build.js`                    | Corre el paso anterior y escribe `dist/index.html` (un solo archivo, para abrir sin servidor) y `dist/sitio/`                       |
| Publicación                     | `node herramientas/build-pages.js` | `build.js` con `ROUTERO_PUBLICO=1` (exige las variables y la semilla neutra), escribe `dist/sitio/_headers` y verifica lo publicado |

`build.js` no tiene listas fijas: lee `out/index.html`. Cada grupo de `<script src>` seguidos se convierte en un archivo minificado
y cada grupo de hojas de estilo en otro, con la huella de su contenido en el nombre (`js/app.<huella>.js`, `css/app.<huella>.css`).
Cada script se minifica por separado con esbuild y luego se concatenan en el orden original; no hay empaquetado ni se renombran
los nombres globales.

esbuild es obligatorio: además de minificar, compila la fuente de los documentos legales, que es el primer paso del build. Sin él
(`npm ci` lo instala) el build se detiene con un mensaje que lo dice.

El build de publicación falla, y Cloudflare no publica, si `verificar-sitio-publicado.js` encuentra claves, archivos internos,
datos de una empresa real, scripts en línea o un `_headers` distinto de la fuente.

## 6. Service worker

`public/sw.js` precarga los archivos de la app (lista `ARCHIVOS`) y responde **primero desde la red** y, si falla, desde la copia
guardada: la app abre más rápido y muestra su pantalla aunque se caiga la conexión, pero **sin servidor no hay datos** (la web es
solo en línea, sección 4). `99-arranque.js` lo registra solo por http o https (no en la app nativa) y, cuando una versión nueva del service worker toma el
control, **nunca recarga la página por su cuenta**: muestra un aviso fijo con el botón "Recargar" y la página se recarga solo
si la persona lo toca (una venta a medias no se pierde).

- En `out/` vale la lista `ARCHIVOS` escrita a mano en `public/sw.js`.
- En `dist/sitio/`, `build.js` reemplaza esa lista por la de los archivos que emite y añade a `VERSION` la huella del build. No
  hay que subir la versión a mano para que los dispositivos se actualicen (el comentario de cabecera de `sw.js` que pide cambiarla
  a mano es viejo).
- `dist/index.html` (archivo único) y la app nativa no llevan service worker.

## 7. Seguridad de contenido (CSP)

La única fuente de las cabeceras de la app es `app/herramientas/cabeceras.js`; el build de publicación las escribe en
`dist/sitio/_headers`. La política es estricta:

- `script-src 'self'`: sin scripts en línea y sin `unsafe-eval`. Por eso el esqueleto no tiene ningún `<script>` con código dentro
  y la pantalla de arranque vive en su propio archivo (`js/00-splash.js`).
- `connect-src` e `img-src` nombran exactamente el proyecto de Supabase configurado, sin comodines.
- `style-src` sí permite `unsafe-inline`; el motivo está explicado en el propio archivo.
- No hay CDN ni recursos de otros servidores. El cliente de Supabase está copiado en `public/js/vendor/supabase.js`.

La app nativa no recibe cabeceras: lleva la misma política en una etiqueta `<meta>` (`app-nativa/scripts/csp-meta.js`). La web de
venta tiene su propia política, más estricta (`script-src 'none'`), en `venta/build.js`.

## 8. Documentos legales

Los textos son `app/legal/*.md` (inglés y español en el mismo archivo) y `app/legal/config.json`. El código que los convierte
está en TypeScript, en `app/src/legal/`:

- `documentos.ts` lee los textos y la configuración, rellena los marcadores (`{{operador}}`…), calcula la huella SHA-256 de cada
  texto y lo convierte a HTML. Es el modelo tipado: `DocumentoLegal`, `ConfigLegal`, `TipoLegal`.
- `render.tsx` arma la página de cada documento. El cuerpo (navegación, texto y pie con la huella) es un componente de React que
  se convierte en HTML al armar; React no llega al navegador.

`herramientas/generar-legales.js` compila esos archivos con esbuild, en memoria, y escribe en cada build:

- `public/legal/terminos.html`, `privacidad.html`, `cookies.html` y `reembolsos.html`, páginas estáticas sin scripts que la app
  enlaza y el service worker precarga;
- `public/legal/eliminar-cuenta.html`, la página de borrado de cuenta (componente `src/legal/eliminarCuenta.tsx`), que carga su
  propio script (`public/legal/eliminar-cuenta.js`);
- `public/js/09-legal-documentos.js`, con el texto exacto y su huella SHA-256, que es lo que la app muestra y registra al aceptar;
- `legal/manifest.json`, con las huellas.

Las páginas `.html` NO están en Git (`app/.gitignore`): la fuente es TypeScript y se generan en cada build y antes de `npm run dev`.
`09-legal-documentos.js` y `manifest.json` sí están en Git. `pruebas/prueba_legal_paginas.js` comprueba que esos dos coincidan byte a
byte con lo que calcula el generador, que ninguna página `.html` vuelva a Git, que las páginas legales sigan sin scripts, que la
página de borrado conserve lo que usa su script y que la huella publicada sea la del texto.

La huella se calcula sobre el texto: cambiar una coma cambia el documento que el usuario aceptó. La web de venta convierte los
mismos `.md` en sus páginas (`venta/src/sitio/legal.ts` los lee como datos tipados; los componentes los muestran).

Las páginas no son rutas de Next (`src/pages/legal/...`) a propósito: Next escribe otro HTML (con `<head>`, `<body>` y
`<div id="__next">`) y las páginas publicadas dejarían de ser idénticas. La prueba de esa opción está en
[`modernizacion/INFORME.md`](modernizacion/INFORME.md), fase 5.

## 9. Web de venta (`venta/`)

Next.js se usa solo como generador. Cada página es un componente de React en TypeScript (`src/sitio/`: `armazon.tsx`,
`paginas.tsx`, `experiencia.tsx`, `piezas.tsx`); los datos (configuración, textos de `i18n/`, contenido de `contenido/`, planes y
documentos legales) los lee `src/sitio/datos.ts`, que Node carga sin compilar. `src/pages/` renderiza esos componentes y deja una
copia de referencia de cada página en `.next/referencia/`; `build.js` convierte `out/` en la carpeta publicada (`dist/`), comprueba
que cada página coincida byte a byte con su referencia, minifica y escribe el CSS con huella, el mapa del sitio y `_headers`. En el
código fuente no hay HTML escrito como texto (salvo el doctype y los comentarios `email_off` de `src/sitio/envoltura.ts`, que React
no puede escribir). Ninguna página lleva JavaScript.

## 10. App nativa (`app/app-nativa/`)

Un envoltorio Capacitor para Android e iOS. `scripts/preparar-web.js` corre el build de publicación y copia `dist/sitio` a `www/`
sin el service worker. Los proyectos nativos se generan; no están en Git. Las compilaciones se hacen en Codemagic
(`codemagic.yaml`).

## 11. Pruebas

El mapa completo está en [`PRUEBAS.md`](PRUEBAS.md). En resumen: pruebas de Node que cargan los archivos reales del runtime,
recorridos de navegador con Playwright y Chrome (con Supabase simulado), pruebas SQL en un PostgreSQL desechable, y verificadores
de lo que se publica.

## 12. Despliegue

`test` y `prod` son las dos únicas ramas. Cloudflare Pages arma cada push: `test` en su vista previa fija y `prod` en
`app.routerodispatch.com` y `routerodispatch.com`. Solo Matías decide publicar (`git push origin test:prod`). Detalle:
[`DESPLIEGUE.md`](DESPLIEGUE.md) y [`DOMINIO.md`](DOMINIO.md).

## 13. Decisiones tomadas (no reabrir sin preguntar a Matías)

- El runtime es JavaScript clásico con un global `LP`; no se reescribe en React ni en módulos ES (sección 3).
- Next.js solo como generador estático (`output: "export"`, sin JavaScript de React en el navegador).
- Web solo en línea; nada de la empresa en el dispositivo. Trabajo sin conexión, solo en las apps nativas y más adelante.
- Supabase es el back end entero; no hay servidor propio. Escrituras solo por funciones del servidor, lecturas con RLS.
- Sin HTML en el código fuente (regla 9) y sin sondeos, alternativas de respaldo ni compatibilidad hacia atrás (regla 10).
- Sin CDN, analítica ni recursos de otros servidores; CSP estricta.
- La web de venta no lleva JavaScript.
- Pagos solo en la web, con Stripe Checkout; las apps nativas no muestran precios ni compras.
- Dos ramas, `test` y `prod`; sin ramas nuevas.
- Dinero en centavos enteros en todas las capas.
