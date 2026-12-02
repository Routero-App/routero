# La Popular · Ventas — LEEME

Guía para **Matías**, que va a mantener la app. Explica qué es, cómo está armada, dónde cambiar cada cosa, cómo probarla, cómo publicarla y cómo configurar la impresora Star.

> Nota, 1 dic 2026: esta guía nació con el piloto de La Popular y conserva su título. El código que describe es hoy la app de **Routero** (varias empresas, inicio de sesión y sincronización con Supabase). La vista de conjunto está en [`../docs/ARQUITECTURA.md`](../docs/ARQUITECTURA.md) y el mapa de pruebas en [`../docs/PRUEBAS.md`](../docs/PRUEBAS.md).

---

## 1. Qué es

Es una web app de punto de venta para **Distribuidora La Popular**, un mayorista de Philadelphia. Reemplaza a _Ring It Up_ en el iPad. Tiene estas pantallas: Inicio, Punto de Venta, Ventas, Clientes, Catálogo, Inventario, Entregas, Pagos y Cobros, y Configuración. Imprime recibos térmicos en impresoras **Star Micronics** a través de la app gratuita **Star PassPRNT**, o en cualquier impresora desde el navegador.

> Nota, 26 nov 2026: las rutas y los comandos de esta guía son relativos a `app/` (la web de venta está en `../venta/`, los documentos de todo el proyecto en `../docs/`, los datos reales de La Popular en `../privado/la-popular/`; el mapa completo está en el `README.md` de la raíz). Corra `node build.js`, `node pruebas/correr.js`, etc. desde `app/`, o con el prefijo `app/` desde la raíz.

- Funciona **sin internet**: los datos se guardan en el propio dispositivo (ver §9).
- Está en español y hecha para el jefe (el dueño): letra grande, botones grandes y pocos toques.
- La versión está en `js/99-arranque.js` (`LP.VERSION`) y se ve en Configuración → Acerca de.

## 2. Lenguaje y reglas del código

- **El runtime es HTML + CSS + JavaScript puro (ES2019)**: lo que corre en el navegador no usa framework, ni módulos, ni CDN, ni fuentes de internet. **El proyecto sí usa Next.js y npm**: Next.js (Pages Router, exportación estática) renderiza el esqueleto de la página, `npm ci` instala Next, React y esbuild, y `node build.js` compila lo que se publica. React no llega al navegador (`unstable_runtimeJS = false` en `src/pages/index.tsx`). Las pruebas también necesitan `npm ci`, porque renderizan la página y arman el sitio.
- Los scripts son **clásicos** (`<script src>`), no módulos. Todo cuelga de **un solo objeto global, `LP`**: `LP.util`, `LP.datos`, `LP.recibo`, `LP.ui`, `LP.comun`, `LP.impresion`, `LP.pantallas.*`, `LP.importar`, `LP.pagosUI`…
- **El dinero va siempre en centavos enteros** (2599 = $25.99). Los textos de usuario se escapan con `LP.util.esc()` antes de meterlos en `innerHTML`.
- No se usan `alert/confirm/prompt` del navegador: hay modales propios (`LP.ui.modal`, `LP.ui.confirmar`, `LP.ui.avisar`, `LP.ui.toast`).
- Para editar basta un editor de texto. Para ver los cambios use `npm run dev` (`next dev`, vista previa local en http://localhost:3000) o recargue la página después de `node herramientas/render-next.js`.

## 3. Mapa de archivos

`app/` es un proyecto **Next.js** (Pages Router, exportación estática). `src/pages/_document.tsx` es el esqueleto HTML (el antiguo `index.html`), `src/pages/index.tsx` es la ruta `/` y `src/shell/` guarda el marcado exacto y el orden de carga de los scripts. Todo el código de la app (JavaScript clásico que comparte el global `LP`, sin cambios) vive en **`public/`** y se sirve tal cual: las rutas `css/…`, `js/…`, `iconos/…`, `sw.js` y `manifest.webmanifest` de abajo están dentro de `app/public/` (las páginas legales publicadas, `legal/*.html`, también; sus textos `*.md`/`config.json` siguen en `app/legal/` y el código que las genera está en `src/legal/`, en TypeScript). `npm run dev` = `next dev` (vista previa local); `node build.js` = sitio compilado en `dist/` (igual que antes, renderiza antes con `node herramientas/render-next.js`); `out/` = la exportación estática de Next, sin minificar.

> Historia: hasta el 27 nov 2026 la página era un `app/index.html` escrito a mano. Ese archivo se ve con `git show e3b43a5:app/index.html` (la copia de referencia que había en `docs/migracion-next/` era idéntica y se quitó). Al migrar se comprobó que la página que renderiza Next tiene los mismos elementos, atributos y textos, y que `dist/sitio` conservó sus 22 archivos con cada paquete de JS y CSS idéntico byte a byte.

```
app/
  src/pages/_document.tsx Esqueleto de la página (antes index.html). Carga css/ y js/ EN ORDEN (src/shell/scripts.ts; ver abajo)
  css/app.css             Todos los estilos. Colores y medidas en variables al inicio (:root)
  css/ajustes.css         Hoja extra de ajustes (se carga después de app.css)
  js/02-util.js           LP.util: esc(), dinero, fechas, CSV, ids, días hábiles…
  js/00-datos-semilla.js  LP.semilla: semilla NEUTRA (solo el cliente genérico y una empresa vacía), generada desde la real que está en privado/la-popular/
  js/01-almacen.js        LP.datos: capa de datos (IndexedDB → localStorage → memoria), cálculos de venta,
                          pagos, inventario, numeración, respaldo/importación, datos DEMO
  js/recibo.js            LP.recibo: formato de recibos térmicos e impresión (PassPRNT / navegador)
  js/10-app.js            LP.ui: navegación por hash (#/pantalla/…), barra lateral/inferior, modales, toasts, íconos SVG
  js/11-comunes.js        LP.comun: buscador de clientes, selector tamaño → sabor, lienzo de firma, textos de precio
  js/12-impresion.js      LP.impresion: une las pantallas con LP.recibo (vista previa 3″/4″, regreso de PassPRNT,
                          hoja carta para ruta/carga/faltantes)
  js/20-inicio.js         Pantalla Inicio (resumen del día)
  js/21-pos.js            Punto de Venta (borrador que sobrevive a recargar; cotizaciones)
  js/22-ventas.js         Lista y detalle de ventas (reimprimir, anular, duplicar…)
  js/23-clientes.js       Clientes: lista, ficha y formulario
  js/24-catalogo.js       Catálogo: productos y variantes (tamaño × sabor)
  js/25-inventario.js     Existencias, movimientos, faltantes, camiones y vendedores
  js/26-entregas.js       Entregas por día y camión, hoja de ruta, lista de carga
  js/27-pagos.js          Pagos y Cobros, recibos de pago
  js/28-config.js         Configuración (empresa, impresora, numeración, impuestos, vendedores, zonas,
                          camiones, precio, respaldo, demostración, borrar todo, acerca de)
  js/29-importar.js       Importar clientes/productos desde CSV: plantilla, mapeo de columnas, errores por fila (con archivo descargable), omitir o actualizar duplicados (sku primero en productos), lotes de 500 con progreso/cancelar y Deshacer la última importación (db.meta.importacion)
  js/29-traer-piloto.js   Configuración → Traer datos del piloto: lee la base "lapopular" (solo lectura) o un respaldo .json y trae catálogo, clientes (con precios especiales), existencias y marca a la empresa por la cola normal; ids deterministas, tabla de correspondencias, lotes, reanudable
  js/99-arranque.js       Arranque: carga datos → revisa regreso de PassPRNT → dibuja → registra el service worker
  sw.js                   Service worker (modo sin internet cuando se publica en un hosting)
  manifest.webmanifest    Nombre, colores e íconos para "Agregar a pantalla de inicio"
  iconos/                 icono-180.png (iPad), icono-192.png, icono-512.png
  build.js                Empaquetador: genera dist/ (ver §6)
  dist/index.html         (generado) la app entera en UN archivo
  dist/sitio/             (generado) versión multiarchivo lista para subir a un hosting
  herramientas/           Herramientas de armado y comprobación (config-entorno.js, build-pages.js, cabeceras.js, verificar-*.js…)
  herramientas/generar-iconos.py   Genera los íconos PNG desde iconos/routero.svg (necesita rsvg-convert, paquete librsvg2-bin)
  datos/plantillas/       Plantillas de negocio (JSON; generar-plantillas.js las pasa a js/00-plantillas-datos.js)
  legal/                  Textos legales (*.md, inglés y español) y config.json. manifest.json es generado
  src/legal/              Fuente tipada de los documentos legales: documentos.ts (textos, marcadores y huellas) y render.tsx (la página).
                          herramientas/generar-legales.js la compila con esbuild y escribe legal/*.html y js/09-legal-documentos.js
  (fuera de app/) ../privado/la-popular/  Datos reales del piloto: herramientas/generar-semilla.js y semilla-privada.js, datos/productos_fuente.txt
                          (catálogo real con precios por caja), SABORES_*.md, catalogo_pdf_*.txt, lista_precios_nov2026.txt
  pruebas/                Pruebas automáticas (ver §5) y capturas
  (fuera de app/) ../docs/SPEC.md   Especificación completa
```

**Orden de carga** (está en `src/shell/scripts.ts`, que usa `src/pages/_document.tsx`): utilidades → semilla → datos → recibos → interfaz → pantallas → arranque. Para agregar un archivo JS o CSS nuevo:

1. Póngalo en `src/shell/scripts.ts` (o el marcado en `src/shell/`) en su lugar.
2. Agréguelo a la lista `ARCHIVOS` de `sw.js`. Esa lista es la que usa el service worker cuando se sirve `out/` tal cual. En lo publicado (`dist/sitio`) `build.js` la reemplaza por la lista de los archivos que de verdad emite, así que ahí no puede faltar nada.
3. No hace falta subir `VERSION` en `sw.js` para publicar: `build.js` le añade `-build-<huella>`, calculada con los archivos emitidos, y cada build distinto renueva la caché de los dispositivos. Súbala solo si quiere marcar una versión.

`build.js` no usa listas fijas: toma lo que diga la página renderizada (`out/index.html`).

Cada pantalla se registra como `LP.pantallas.<nombre> = { render(contenedor, args, query) }` y se abre con `#/<nombre>/…`.

## 4. Dónde cambiar cada cosa

| Quiero cambiar…                                                                               | Dónde                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Datos de la empresa y textos del recibo** (teléfono, aviso legal, línea del Soda Tax, pies) | En la app: Configuración → Empresa y recibo. Los valores de fábrica del piloto están en `privado/la-popular/herramientas/generar-semilla.js` (objeto de configuración); la semilla del código es neutra.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Etiquetas fijas del recibo** ("Subtotal:", "Firma del cliente", "PAGADO"…)                  | `js/recibo.js`, bloque `TEXTOS` al inicio.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Orden de los bloques del recibo**                                                           | `js/recibo.js`, función `lineasVenta()`: los bloques están numerados del 1 al 17 igual que en SPEC §5. Mueva el trozo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Columnas, ancho, fuente, márgenes del recibo**                                              | Columnas por papel: en la app, Configuración → Impresora (3″ = 42 y 4″ = 60 por defecto; avanzado). Fuente, margen y alto máximo de PassPRNT: `js/recibo.js`, bloque `AJUSTES`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Colores**                                                                                   | `css/app.css`, variables en `:root` (`--barra`, `--acento`, `--fondo`, `--ok`, `--peligro`…).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Campos del cliente**                                                                        | `js/23-clientes.js`: listas de opciones al inicio (`ESTADOS`, `FRECUENCIAS`, `CONTACTO`, `FORMAS_PAGO`), `clienteVacio()` y `formHtml()`. `leerForm` toma todos los `name=` del formulario.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Campos personalizados de clientes y productos**                                             | En la app: Configuración → Campos personalizados (solo quien tiene `config:empresa`). Código: `js/28-campos.js` (`LP.campos`). La definición vive en `config.personalizacion.campos` (viaja con la personalización de la empresa); los valores, en `registro.campos = { <id del campo>: valor }`. Servidor: `routero_private.validar_personalizacion` y `validate_custom_field_record_values` en el archivo de esquema `supabase/migrations/20261125000500_routero_esquema.sql` (originalmente migración `20261123000500`). Los campos de productos además exigen `catalogo:editar` (cliente y servidor; en el esquema, `routero_private.guardar_personalizacion`; originalmente migración `20261123000600`). |
| **Numeración** (próximo ticket, recibo)                                                       | En la app: Configuración → Numeración. No deja poner un número menor al último usado. Valores de fábrica del piloto (ticket 25370, recibo 01001) en `privado/la-popular/herramientas/generar-semilla.js` (`numeracion`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Vendedores, zonas, días de reparto, camiones, margen por caja, pedido mínimo, impuestos**   | En la app: Configuración. Valores de fábrica del piloto en `privado/la-popular/herramientas/generar-semilla.js`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Catálogo / semilla**                                                                        | Edite `privado/la-popular/datos/productos_fuente.txt` o las tablas de la sección 1 de `privado/la-popular/herramientas/generar-semilla.js` (`FILAS`, `SIN_PRECIO`, `RENOMBRAR`, `EMPAQUES`…) y corra **`node privado/la-popular/herramientas/generar-semilla.js`** (desde la raíz). Así se regenera la semilla real `privado/la-popular/00-datos-semilla.js` (y `node privado/la-popular/herramientas/semilla-privada.js` regenera la semilla neutra `js/00-datos-semilla.js`); ninguna de las dos se edita a mano. Los ids no cambian al regenerar.                                                                                                                                                          |
| **Sabores sugeridos**                                                                         | Tabla `SABORES_SUGERIDOS` en `privado/la-popular/herramientas/generar-semilla.js` (fuentes en `privado/la-popular/datos/SABORES_SUGERIDOS.md`). Para quitar un sabor, bórrelo y regenere. En la app salen con la marca "Nuevo · sugerido" y se aceptan o quitan en Catálogo.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Íconos**                                                                                    | `python3 herramientas/generar-iconos.py` (parte de `iconos/routero.svg` y necesita `rsvg-convert`) o reemplace los PNG de `iconos/` (180, 192, 512 y 1024 px, y el `maskable` de 512). Después hay que actualizar las huellas de `auditoria/imagenes.json` a mano: `prueba_legal.js` las compara.                                                                                                                                                                                                                                                                                                                                                                                                             |

> **Importante:** la semilla solo se usa **la primera vez** que se abre la app en un dispositivo, o después de "Borrar todo". Después mandan los datos guardados en ese dispositivo. Si cambia la semilla, los iPads que ya usan la app no ven el cambio; hay que hacerlo dentro de la app (Catálogo / Configuración) o importar por CSV.

## 5. Cómo probar

Todo corre en local. Antes de la primera vez: `npm ci` (las pruebas de Node renderizan la página con Next y arman el sitio). Las de Chrome usan Python + Playwright + `/usr/bin/google-chrome`. Qué protege cada suite: [`../docs/PRUEBAS.md`](../docs/PRUEBAS.md).

```bash
node pruebas/correr.js            # corre TODAS las pruebas de Node (pruebas/prueba_*.js y prueba_*.test.mjs) y resume
node pruebas/prueba_logica.js     # cálculo de ventas en centavos, pagos, numeración, inventario…
node ../privado/la-popular/pruebas/prueba_catalogo.js   # catálogo real del piloto (datos privados)
node pruebas/prueba_recibo.js     # recibos: ningún renglón pasa del ancho (32–69 columnas), PassPRNT…

python3 pruebas/e2e.py            # de punta a punta en Chrome sobre out/index.html (la página renderizada por Next) y dist/index.html
python3 pruebas/e2e.py index      #   solo out/index.html (se regenera sola con render-next.js si hace falta)
python3 pruebas/e2e.py dist       #   solo dist/index.html (antes: node build.js)
python3 pruebas/visual/recibo_visual.py  # revisión visual (grupo "visual", no bloquea): recibos en Chrome a 576/832 px + capturas pruebas/capturas/recibo_*.png
python3 pruebas/prueba_build.py   # corre build.js y prueba dist/index.html y dist/sitio/ (ver §6)
```

Cada prueba imprime ✓ / ✗ y termina con código ≠ 0 si algo falla. Las capturas quedan en `pruebas/capturas/`: **mírelas** después de cambiar estilos.

Para probar a mano en la computadora, use `npm run dev`, o sirva `out/` (`node herramientas/render-next.js`, luego `python3 -m http.server` dentro de `out/` y `http://localhost:8000`). Con el servidor también se prueba el modo sin internet.

## 6. Cómo generar `dist/`

```bash
node build.js
```

- **`dist/index.html`**: toda la app en **un solo archivo**. Lleva el CSS, el JS y los íconos en línea, sin manifest y sin service worker (antes de los scripts va `window.LP_SIN_SW = true`). Debe pesar menos de 2 MB. Sirve para abrirlo con doble clic en una computadora o para guardarlo como copia. Arriba trae un comentario con versión y fecha de build. **No lo edite**: se regenera.
- **`dist/sitio/`**: la versión multiarchivo (index.html, css/, js/, sw.js, manifest, iconos/, `.nojekyll`). **Esta carpeta es la que se sube a un hosting.**
- `build.js` se detiene con error si la página pide un archivo que no existe o carga un script de otro servidor, y avisa (y termina con código 2) si el archivo único pasa de 2 MB. La lista de precarga de `dist/sitio/sw.js` la escribe el propio build.
- `python3 pruebas/prueba_build.py` comprueba todo esto:
  - que `dist/index.html` abre por `file://`, que se navega por las 9 secciones, que no pide ningún otro archivo y que no hay errores de consola;
  - que `dist/sitio/` servido por http instala el service worker y vuelve a abrir **sin internet**.

## 7. Publicarla gratis y ponerla en el iPad

La app es estática, así que cualquier hosting de archivos sirve. Hace falta **https** para que funcionen el modo sin internet y el ícono en la pantalla de inicio; los dos de abajo lo dan gratis. **Suba siempre el contenido de `dist/sitio/`** (corra `node build.js` antes).

**Antes de publicar una versión nueva:** no hay que tocar `VERSION` en `sw.js`; el build le añade la huella de lo que publica y los dispositivos bajan la versión nueva solos. Conviene subir `LP.VERSION` en `js/99-arranque.js`, que es lo que se ve en Configuración → Acerca de.

Routero se publica en Cloudflare Pages desde GitHub (ver [`../docs/DESPLIEGUE.md`](../docs/DESPLIEGUE.md); el build publicado necesita las variables `ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY`). Estas son las formas manuales, para una copia propia.

### Opción A — GitHub Pages

1. Cree una cuenta en github.com y un repositorio nuevo, por ejemplo `lapopular`. Si es público, cualquiera puede ver el código; los datos del negocio **no** están ahí, viven en los iPads.
2. _Add file → Upload files_ → arrastre **el contenido** de `dist/sitio/` (index.html, css, js, iconos, sw.js, manifest.webmanifest, .nojekyll) → _Commit_.
3. _Settings → Pages → Build and deployment → Source: Deploy from a branch_, rama `prod`, carpeta `/ (root)` → _Save_.
4. En uno o dos minutos queda en `https://<usuario>.github.io/lapopular/`.
5. Para actualizar: suba los archivos nuevos de `dist/sitio/` (reemplazan a los anteriores).

### Opción B — Cloudflare Pages

1. Cree una cuenta en dash.cloudflare.com.
2. _Workers & Pages → Create → Pages → Upload assets_ (subir archivos directamente).
3. Ponga un nombre de proyecto y arrastre la carpeta **`dist/sitio`** → _Deploy_. Queda en `https://<proyecto>.pages.dev`.
4. Para actualizar: en el proyecto, _Create deployment_ → suba otra vez `dist/sitio`.

### Ponerla en la pantalla de inicio del iPad

1. Abra la dirección publicada en **Safari**. Tiene que ser Safari, no Chrome.
2. Toque **Compartir** (el cuadrado con la flecha hacia arriba) → **"Agregar a pantalla de inicio"** → _Agregar_. Aparece el ícono naranja "LP" con el nombre "La Popular".
3. Ábrala **siempre desde ese ícono**. En iPad, la app del ícono y Safari guardan datos **por separado**: lo que se haga en uno no aparece en el otro.
4. La primera vez, ábrala con internet para que se guarde la copia sin conexión. Después funciona sin internet.

> Si cambia de hosting (otra dirección), la app nueva empieza **vacía**: los datos están atados a la dirección. Antes de mudarse, haga un respaldo (Configuración → Respaldo → Descargar) y restáurelo en la dirección nueva.
>
> `dist/index.html` suelto está pensado para la computadora. En el iPad, abrir un `.html` desde la app Archivos no da un entorno fiable para trabajar ni para volver desde PassPRNT. Use la versión publicada.

## 8. Impresora Star con Star PassPRNT (paso a paso)

PassPRNT es una app gratuita de Star Micronics. La app de La Popular le pasa el recibo ya armado y PassPRNT lo imprime como imagen. Sirve con impresoras Star por Bluetooth, LAN o USB (por ejemplo SM-T300i de 3″, SM-T400i de 4″, SM-L200/L300, mC-Print3, TSP100/650/700/800, mPOP). La misma guía está dentro de la app: Configuración → Impresora → **Guía Star PassPRNT**.

1. **Instalar PassPRNT:** en el iPad, App Store → buscar **"Star PassPRNT"** (de Star Micronics) → Obtener. Es gratis.
2. **Emparejar la impresora por Bluetooth:** encienda la impresora. En el iPad: _Configuración → Bluetooth_ → toque la impresora (aparece como "Star Micronics" o con su modelo). Si pide código, búsquelo en el manual de la impresora; en muchas Star es `1234`.
3. **Elegir la impresora en PassPRNT:** abra PassPRNT → _Printer_ → elija la impresora → _Print test_ para comprobar.
4. **Papel:** en PassPRNT ponga el ancho de papel del rollo. En La Popular: _Configuración → Impresora → Papel_ **3 pulgadas (80 mm)** o **4 pulgadas (112 mm)**; los dos tienen que coincidir. Ahí mismo están: método (**Star PassPRNT** o **Desde el navegador**), copias (1–5), corte (parcial, completo, barra o sin corte), línea de firma, y columnas avanzadas (42 en 3″ y 60 en 4″).
5. **Imprimir prueba:** _Configuración → Impresora → Imprimir prueba_. El iPad abre PassPRNT, imprime y vuelve solo a la app. La app muestra "Impreso ✓" o el error con **Reintentar**. La página de prueba trae una regla `1234567890…`: si cabe completa en un renglón y la barra negra llega de borde a borde, el ancho está bien.
6. **Si PassPRNT no se abre** (no instalada, o la app corre dentro de otra página): la app ofrece **"Imprimir desde el navegador"**. Ese método usa el diálogo de impresión del sistema (AirPrint o la impresora de la computadora) con página de 80 mm (112 mm en 4″). La hoja de ruta, la lista de carga y los faltantes también se pueden imprimir en **hoja carta**.

**Errores que devuelve PassPRNT** (la app los muestra en español; textos en `js/recibo.js`, `MENSAJES_PASSPRNT`):

| Código | Qué significa                             | Qué hacer                                            |
| ------ | ----------------------------------------- | ---------------------------------------------------- |
| 0      | Impreso correctamente                     | —                                                    |
| 3      | Recibo demasiado largo                    | Imprima menos copias o use papel de 4″               |
| 4      | No se pudo conectar                       | Encender la impresora; revisar Bluetooth en el iPad  |
| 5      | Impresora fuera de línea                  | Cerrar la tapa; poner papel                          |
| 6      | Tiempo agotado                            | Acercar la impresora, que esté encendida; reintentar |
| 7      | Fuera de línea (tapa abierta / sin papel) | Revisar y reintentar                                 |
| 8      | Puerto / impresora no encontrada          | Volver a elegir la impresora en PassPRNT             |
| 9      | No llegaron datos                         | Reintentar desde la app                              |
| 12     | Sin memoria en la impresora               | Menos copias o recibo más corto                      |
| otro   | Error desconocido                         | Se muestra el código y el mensaje original           |

Notas técnicas:

- Se usa el esquema `starpassprnt://v1/print/nopreview` con `html`, `size` (576 puntos en 3″, 832 en 4″), `cut`, `popup` y `back`.
- PassPRNT dibuja como mucho unos 8000 px de alto. Si un recibo pasa de eso, la app avisa. Varias copias van en un solo envío, separadas por una línea de corte.
- **Todo esto no se ha podido probar con una impresora física.** Se probaron la URL, la lectura del resultado y el aspecto en Chrome. Las primeras impresiones reales conviene revisarlas con la página de prueba.

## 9. Dónde viven los datos

- **En cada dispositivo**, dentro del navegador: base **IndexedDB** `lapopular` cuando no hay inicio de sesión, y una base por empresa (`routero-emp-<id de la empresa>`) con inicio de sesión de Routero. Si IndexedDB no está disponible se usa `localStorage`, y si tampoco, solo memoria; en ese caso la app avisa que no se guardará nada (pasa en modo privado). Al iniciar se pide `navigator.storage.persist()` para que el sistema no borre los datos.
- **Sin inicio de sesión no hay servidor ni nube**: dos dispositivos tienen datos distintos, y borrar los datos de Safari o del sitio borra todo. Es lo que arma un `node build.js` sin variables.
- **Con inicio de sesión de Routero** (build con `ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY`) los datos de cada empresa se sincronizan con Supabase. La app sigue guardando primero en el dispositivo y trabaja sin internet; los cambios esperan en una cola y se envían al volver la conexión (`js/04-sync-entidad.js`). Borrar los datos del sitio borra la copia local y los cambios que no se hayan enviado.
- **Respaldo** en _Configuración → Respaldo_:
  - **Descargar respaldo completo (.json)**: guárdelo en Archivos, iCloud o correo. La app recuerda la fecha del último y avisa en Inicio si pasan 7 días.
  - **Restaurar respaldo**: reemplazar todo o combinar.
  - **Exportar CSV** de clientes, productos, ventas y pagos.
  - **Importar clientes/productos desde CSV**.
- _Configuración → Demostración_ crea o borra datos de práctica marcados DEMO. _Borrar todo_ deja la app como nueva, con doble confirmación escribiendo BORRAR.

### Sincronización entre dispositivos

Ya existe; solo funciona con inicio de sesión de Routero. Dónde leer:

- `js/15-login.js`: inicio de sesión, empresas, invitaciones y permisos.
- `js/04-sync-entidad.js`: cola de operaciones, envío, lectura por cursor y primera sincronización compacta (documento: `js/SYNC_COMPACTO.md`).
- El servidor: el esquema está en `../supabase/migrations/` y sus pruebas en `../supabase/pruebas/` (guía: [`../supabase/pruebas/LEEME.md`](../supabase/pruebas/LEEME.md)). [`../docs/CONTRIBUIR.md`](../docs/CONTRIBUIR.md), sección 7, explica qué parte del esquema es del piloto y cuál de Routero.

`js/03-sync.js` es la sincronización del piloto de una sola empresa. Está apagada en todo lo que arma este repositorio (`window.LP_SUPABASE = null`).
