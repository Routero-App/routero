# Línea base de la modernización

Estado del repositorio **antes** de tocar nada. Todo lo que sigue se midió sobre el commit base; ninguna cifra es estimada.

- **Fecha:** 1 de diciembre de 2026 (UTC).
- **Commit base:** `25e8ab0d50d6da7ed2908dcfd4f9378c93f68320` (= `origin/prod` = `origin/test`).
- **Rama de trabajo:** `claude/optimistic-ptolemy-a5iodj` (la que fija la sesión; el encargo proponía `modernizacion/2026-11-30`).
- **Entorno:** contenedor Linux x86-64, Node 22.23.5, npm 10.9.9, Python 3.13.18 con Playwright 1.63.0 (el mismo que usa CI),
  Chrome for Testing 158.0.8127.36 en `/usr/bin/google-chrome`, PostgreSQL 16.15 local y desechable.
- **Dónde quedó la evidencia:** el encargo pedía `C:\Users\willz\AppData\Local\Temp\routero-baseline\`; esta sesión corre en la nube,
  así que se guardó en la carpeta temporal de la sesión, **fuera del repositorio**. Esa carpeta desaparece con la sesión: por eso las
  huellas completas están copiadas abajo y las capturas se pueden volver a generar (sección 4).

## 1. Comandos y resultados

| Comando (desde la carpeta indicada)                                                                                                                             | Resultado                                                                                                 | Tiempo                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------- |
| `app/`: `npm ci`                                                                                                                                                | 29 paquetes                                                                                               | 8,8 s                       |
| `app/`: `node herramientas/render-next.js`                                                                                                                      | `out/index.html` (3 rutas: `/`, `/_app`, `/404`)                                                          | 3,6 s                       |
| `app/`: `node build.js`                                                                                                                                         | `dist/index.html` 1346 KB (54 scripts, 5 hojas) y `dist/sitio/` con 22 archivos, build `bd70085d6a9c`     | 4,0 s en limpio             |
| `app/`: `node pruebas/correr.js`                                                                                                                                | **43 archivos, 0 fallos** ("Todo en verde"), 398 comprobaciones contadas                                  | 62,9 s                      |
| `app/`: `python pruebas/e2e.py index dist`                                                                                                                      | **verde**, 18 pasos por modo, 0 errores de consola                                                        | 99,2 s                      |
| `venta/`: `npm ci`                                                                                                                                              | 27 paquetes                                                                                               | 7,0 s                       |
| `venta/`: `node build.js`                                                                                                                                       | 41 páginas, `dist/` con 64 archivos (1,2 MB)                                                              | 13,4 s                      |
| `venta/`: `node pruebas/correr.js`                                                                                                                              | **2 archivos, 0 fallos**                                                                                  | 44,6 s                      |
| `venta/`: `python pruebas/e2e_sitio_venta.py`                                                                                                                   | **verde**, 16 pasos                                                                                       | 60,9 s                      |
| raíz: `PGTZ=UTC PGURL=postgres://postgres:…@localhost:5432 bash supabase/pruebas/sql.sh`                                                                        | **verde**, 55 bloques ✓                                                                                   | 237,3 s                     |
| raíz: `node privado/la-popular/pruebas/prueba_catalogo.js`                                                                                                      | **verde**, 42 comprobaciones                                                                              | < 1 s                       |
| Job `logica` de CI (build local, build de publicación con variables falsas, fallo sin variables, clave secreta rechazada, shim de la raíz para `app` y `venta`) | **verde**; 0 fichas de clientes y 0 textos de La Popular en lo publicado; `_headers` idéntico a la fuente | —                           |
| Job nativo de CI (`app/app-nativa`: `npm ci`, `preparar-web --sin-build`, `verificar --www`, `cap add android/ios`, recursos, `verificar --www --nativo`)       | **verde**                                                                                                 | 6,0 s (sin contar `npm ci`) |
| Job `navegador` de CI completo (sus 33 comandos, uno por uno) más `e2e_importar.py`                                                                             | **33 de 34 en verde**; 1 fallo previo (sección 5.1)                                                       | 1009 s                      |
| `app/`: `python pruebas/recibo_visual.py` (fuera de CI)                                                                                                         | **falla** (sección 5.2)                                                                                   | 2,8 s                       |
| `app/`: `python pruebas/revision_visual.py` (fuera de CI)                                                                                                       | **falla**: 129 pantallas revisadas, 14 fallos (sección 5.3)                                               | 233 s                       |

`git status` quedó limpio después de cada comando: los archivos generados que están en Git (`app/public/legal/*.html`,
`app/public/js/00-plantillas-datos.js`, `app/public/js/09-legal-documentos.js`, `app/legal/manifest.json`) coinciden con lo que
vuelve a generar el build.

### Detalle del job `navegador`

| Paso                                                        | Resultado                                  | Tiempo  |
| ----------------------------------------------------------- | ------------------------------------------ | ------- |
| `e2e_plantillas.py` (con `node app/build.js`)               | ✓                                          | 17,3 s  |
| `e2e_campos.py index dist`                                  | ✓                                          | 13,7 s  |
| `e2e_panel.py`                                              | ✓                                          | 4,5 s   |
| `e2e_reportes.py index dist`                                | **✗ fallo previo**                         | 2,3 s   |
| `e2e_sync_compacto.py index dist`                           | ✓                                          | 7,7 s   |
| `e2e_eliminar_cuenta.py`                                    | ✓                                          | 4,6 s   |
| `e2e_suscripciones.py`                                      | ✓                                          | 3,7 s   |
| `e2e_facturacion.py`                                        | ✓                                          | 23,8 s  |
| `venta/pruebas/e2e_sitio_venta.py --capturas`               | ✓                                          | 88,8 s  |
| `e2e.py index`                                              | ✓                                          | 49,8 s  |
| `prueba_build.py` y `e2e.py dist`                           | ✓                                          | 58,5 s  |
| `e2e_csp.py`                                                | ✓ (0 violaciones de CSP)                   | 11,0 s  |
| `e2e_impresion_sistema.py`                                  | ✓                                          | 11,5 s  |
| `e2e_extra.py`                                              | ✓                                          | 26,6 s  |
| `e2e_iframe.py`                                             | ✓                                          | 2,2 s   |
| `e2e_login.py`                                              | ✓                                          | 39,4 s  |
| `e2e_login_crear.py`                                        | ✓                                          | 6,1 s   |
| `e2e_legal.py`                                              | ✓                                          | 8,3 s   |
| `e2e_marca.py`                                              | ✓                                          | 15,8 s  |
| `e2e_perfiles.py`                                           | ✓                                          | 7,6 s   |
| `e2e_precio_sin_lista.py`                                   | ✓                                          | 18,7 s  |
| `e2e_pos.py index dist`                                     | ✓                                          | 49,3 s  |
| `e2e_personalizar.py`                                       | ✓                                          | 18,1 s  |
| `e2e_splash.py`                                             | ✓                                          | 27,2 s  |
| `e2e_empresa_vacia.py`                                      | ✓                                          | 7,5 s   |
| `e2e_traer_piloto.py`                                       | ✓                                          | 37,9 s  |
| `e2e_bases.py`                                              | ✓                                          | 8,8 s   |
| `e2e_accesibilidad.py index dist` (con `node app/build.js`) | ✓ (0 violaciones serias o críticas de axe) | 124,4 s |
| `e2e_idioma.py index`                                       | ✓                                          | 144,3 s |
| `e2e_idioma.py dist`                                        | ✓                                          | 143,9 s |
| `privado/la-popular/pruebas/prueba_emparejar.py`            | ✓                                          | 0,1 s   |
| `e2e_fotos.py`                                              | ✓                                          | 12,2 s  |
| `e2e_fotos_storage.py`                                      | ✓                                          | 2,3 s   |
| `e2e_importar.py` (hoy no está en CI)                       | ✓                                          | 11,2 s  |

## 2. Tamaño del repositorio

| Medida                                                                                       | Valor                                                                                    |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Archivos en Git                                                                              | 737 (319 en `privado/`, 255 en `app/`, 78 en `venta/`, 62 en `supabase/`, 17 en `docs/`) |
| Tamaño de los archivos en Git                                                                | 18 693 223 bytes (17,8 MiB)                                                              |
| Runtime de la app (`app/public/js` sin `vendor/`, `sw.js`, `legal/*.js`)                     | 21 507 líneas en 56 archivos                                                             |
| Shell de Next (`app/src`)                                                                    | 256 líneas en 5 archivos                                                                 |
| Herramientas de la app (`build.js`, `herramientas/*.js`, shim de la raíz, `next.config.mjs`) | 1131 líneas                                                                              |
| Pruebas de la app                                                                            | 43 `prueba_*.js` + ayudas (8621 líneas) y 39 `.py` (7998 líneas; 30 son `e2e*.py`)       |
| Web de venta (JS, JSX y `.mjs`)                                                              | 880 líneas                                                                               |
| CSS                                                                                          | 1073 líneas (app) y 369 (venta)                                                          |
| SQL                                                                                          | 5351 líneas de migraciones y 5984 de pruebas (30 archivos `pruebas_*.sql`)               |
| `app/dist/sitio`                                                                             | 22 archivos, 1 968 653 bytes                                                             |
| `app/dist/index.html`                                                                        | 1 378 790 bytes                                                                          |
| `venta/dist`                                                                                 | 64 archivos, 1 218 166 bytes                                                             |

## 3. Huellas (SHA-256)

`app/out/index.html` (16 080 bytes): `0f04e826098cf2b6db6ab96f122649c91db7418652e903d1b41302eb2959e403`

`app/dist/sitio` con `node build.js` sin variables (inicio de sesión apagado). El build es reproducible: dos corridas dan las mismas
huellas y el mismo identificador `bd70085d6a9c`.

```
e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  .nojekyll
8f9c69fa7e7b9f94f26b9d144ae938aa62d228e2d0f03f0a65765833200178c3  css/app.8f9c69fa7e.css
f72948ee8f34f4e7d73a429df5640eda2743dc93a11aecb53e57ecb1b627e539  css/app.f72948ee8f.css
a00b80cd6b43597da7062fcb2a35a7d130b7377081b256b1b6c0397c4a45393f  iconos/icono-1024.png
fb747ea23090fff381b945e54d8a952556d80c8f32045f138c2590593b030a6f  iconos/icono-180.png
2431702745247a3697553647e17bd37a7207a1344dc1af3d165192b7687a774b  iconos/icono-192.png
f85df108bbe4fbf8bc1705c1b37603e4fe2aff4248732d2ed10c9364711817dd  iconos/icono-512.png
66c5d83b557fc51c2cae1e166edf9c519f10771dd906997e16912ab90c46abcd  iconos/icono-maskable-512.png
191b96a7d63bf3b73b40fd2a4d6127600dd4433319199bd82712e1812db3e8ef  iconos/routero.svg
74e1cad67d3693559bd82a7edc5239d09239d12ef31f17ef6d1c45768fb3e95f  index.html
5a7e96319345db97fcd617f8a9c7aae3d3ede4e8f255b14e29690419b35761e2  js/accesibilidad.5a7e963193.js
353ef8061478db306ea05576ff8fd2d873ec457ba82a70e45577bd5dda504221  js/app.353ef80614.js
a3aa16babf54938a9851fc5312437308a4b65ec30307da15522b55812770567a  js/eliminar-cuenta.a3aa16babf.js
b5964608320492757832aff978d8e1c0aa6e73827d97b7bf66fbaa8447213266  js/splash.b596460832.js
334dd6820e2eaeab2064e7c59001b810566728a28a41a7c1dbf69bbee17d0936  js/vendor/SUPABASE-LICENSE.txt
bd6156150935fe8139cda58d84d0b05d3e1f95dbd46a8cd052fb5c0210a0b618  legal/cookies.html
e064c7158fcfe1f0efc26f2e6ed7c6bbe871d2131e2dc963dd45e71793aed4b3  legal/eliminar-cuenta.html
98db0822edf13facdb5e517a250d11a18221cc45ba2e1db6d0aa12ce3bb095e7  legal/privacidad.html
834f9882478ea636569bc23d36a03f486719db82a98bba6e5827d066e915a53c  legal/reembolsos.html
a43a8a5fdef92ef48e180b4ca0eb0e351667331089fe38e1401817d7e527a382  legal/terminos.html
10d68717015f6caf5bf59641e2094ae40a5d8c092759c1acadcc56d1434fc000  manifest.webmanifest
41c671032aea5c1181dd95fe4d485f703667848c3fdddfd0fd2ce6ff8cdc3368  sw.js
```

El build de publicación (`node herramientas/build-pages.js` con las variables falsas de CI) produce los mismos archivos más
`_headers`; cambian solo los que llevan la configuración del cliente: `index.html`, `js/app.8cd8dff97d.js`,
`js/eliminar-cuenta.fc16ea33fd.js`, `legal/eliminar-cuenta.html` y `sw.js`.

También se guardaron fuera del repositorio las huellas de los 82 archivos de `app/out` (sin `_next/`), de los 23 del build de
publicación y de los 64 de `venta/dist`, y una copia de `app/out/index.html`, `app/out/legal/`, `app/dist/sitio` y `venta/dist`.

## 4. Capturas

El script `pruebas/revision_visual.py` saca capturas en los cuatro tamaños pedidos, pero escribe la fecha y la hora en pantalla, así
que dos corridas nunca son iguales píxel a píxel. Para poder comparar antes y después se tomaron capturas **deterministas** con un
script de apoyo: reloj fijo (18 nov 2026, 15:30), material de prueba con semilla fija, sin service worker, sin barras de
desplazamiento y sin animaciones.

- 176 imágenes por modo: 19 pantallas (inicio, punto de venta, ventas, clientes, cliente nuevo, catálogo, inventario, entregas,
  pagos, reportes, configuración y ocho de sus secciones) × 4 tamaños (1194×834, 1024×768, 834×1194, 390×844) × 2 idiomas, el
  asistente de primera vez en los 4 tamaños y las 5 páginas legales en los 4 tamaños.
- Dos modos: `app/out/index.html` por `file://` y `app/dist/sitio` servido por HTTP.
- **Repetibilidad comprobada:** cuatro corridas seguidas del mismo build dieron 176 de 176 imágenes iguales. La tolerancia del
  comparador es 2/255 por canal: entre corridas del mismo build aparece ruido de 1/255 en 5 a 10 píxeles del borde de un botón.
- **`out/` y `dist/sitio` se ven idénticos:** 176 de 176 imágenes iguales entre los dos modos.

## 5. Fallos conocidos antes de empezar

Ninguno de estos se arregla dentro de la limpieza. Quedan aislados y se tratan en la fase de pruebas.

### 5.1 `app/pruebas/e2e_reportes.py` falla el día 1 de cada mes

Falla en los dos modos (`index` y `dist`) en `assert pg.locator("#rep-cuerpo svg.rep-grafica rect").count() >= 1`, después de elegir
el periodo "este mes". La gráfica solo se dibuja con dos o más días (`if (dias.length < 2) return "";` en
`app/public/js/30-reportes.js`), y la línea base se midió un día 1: "este mes" tenía un solo día. No es un defecto de la app: es una
prueba que depende de la fecha del sistema. Está en el job `navegador` de CI, así que CI falla cualquier día 1.

### 5.2 `app/pruebas/recibo_visual.py` (no está en CI)

Las 9 comprobaciones de recibos pasan; después el script se cae en la parte de `LP.recibo.vistaPrevia()` con
`TypeError: Cannot read properties of null (reading 'querySelector')`: el contenedor donde espera la vista previa queda vacío.

### 5.3 `app/pruebas/revision_visual.py` (no está en CI)

129 pantallas revisadas, 14 fallos:

- `venta-detalle` no se abre en ninguno de los 4 tamaños (el selector que espera ya no existe).
- `config` y `config-impresora`, en los 4 tamaños: 4 enlaces miden 19 px de alto, menos de los 44 px de objetivo táctil
  ("Términos / Terms", "Privacidad / Privacy", "Cookies", "Reembolsos / Refunds"). Este hallazgo sí es real y entra en la fase de
  accesibilidad.
- Dos "requisitos" del recorrido a 1194 px ("la venta descontó 4 cajas del inventario" y "después de recargar todo sigue igual").

### 5.4 Consola

Los recorridos en verde terminan con "0 errores de consola". Las capturas deterministas tampoco registraron errores, avisos ni
peticiones fallidas en ninguna de las 19 pantallas ni en las páginas legales, en los dos modos. Única observación: las páginas
legales no declaran icono, así que el navegador pide `/favicon.ico` por su cuenta.

## 6. Diferencias entre el encargo y este repositorio

1. **`configDesarrollo()` no existe en esta rama.** El encargo pide tipar `configDesarrollo(): string | null` en `_document`. Esa
   función está en `origin/migrationNextClaude` (commits `c41217e` y `614fe9d`) y en `origin/reorganizar-app`, no en `prod`/`test`.
   Esas ramas salen de `89d1870` y **no** tienen los 4 últimos commits de `prod` (`d91ea19`, `d53773b`, `721fadd`, `25e8ab0`:
   borrado de cuenta con Stripe y política de privacidad 2026-11-30). Además, `614fe9d` cambia en `app/auditoria/imagenes.json` la
   huella de `iconos/routero.svg` a `7c36c4ed…`, que es la del archivo con saltos de línea CRLF (un checkout de Windows); con saltos
   LF, que es lo que hay en Git y en CI, la huella es `191b96a7…` y `prueba_legal.js` fallaría. Se trabajó sobre la base oficial y en
   verde; ese punto del encargo queda como no aplicable aquí.
2. **Carpetas y archivos locales que el encargo manda borrar no están en este clon:** `src/` y `.next/` y `dist/` en la raíz,
   `.env.local`, `app/pruebas/capturas/` y `venta/capturas-revision/`. No están en Git (o están ignorados), así que solo existen en
   la computadora de quien escribió el encargo.
3. **`next-env.d.ts`:** el encargo pide generarlo y subirlo a Git. La documentación de Next 16.4.6 incluida en
   `app/node_modules/next/dist/docs/` dice lo contrario ("Add it to `.gitignore`. If your project already tracks the file, remove it
   from Git") y `app/.gitignore` ya lo ignora. Gana el repositorio.
4. **Cantidades:** el encargo habla de "unos 55 scripts" y "~21.700 líneas"; la página carga 54 scripts y el runtime mide 21 507
   líneas.

## 7. Decisiones pendientes

- **Qué hacer con `migrationNextClaude` y `reorganizar-app`.** Tienen trabajo que no está en `prod`. Conviene integrarlas (o
  descartarlas) antes de mezclar esta modernización, porque el formato automático toca los mismos archivos.
- **Fotos repetidas en `privado/la-popular/datos-empresas/fotos/`:** hay tres pares con la misma huella. Cada par son dos
  presentaciones distintas del mismo producto que comparten foto (`V-dese-aluminum-container-round-lid-7` y `-8`,
  `V-dese-foam-container-ht-205ht1r` y `-206ht1r`, `V-dese-shop-bags-plastic-bags-1-6` y `-1-8`). El nombre del archivo es el
  identificador de la presentación, así que no se borró ninguna.
- **`.env.local` de la raíz:** nada del repositorio lo lee. `app/herramientas/config-entorno.js` solo lee `app/.env`, y solo en un
  build de publicación o con `ROUTERO_ENV_FILE=1`. Borrarlo o moverlo es una acción en la computadora local.
- **Shim de Cloudflare (`herramientas/build-pages.js`):** se conserva; su retiro depende de cambiar la configuración de los dos
  proyectos de Pages.
- **`app/app-nativa/capturas/` (8,9 MB):** se conservan; Git LFS se evalúa aparte.
