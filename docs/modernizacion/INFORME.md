# Informe de la modernización conservadora

Registro de lo que se hizo en cada fase y de la evidencia que lo respalda. Los bloques de "Puerta" son la salida del guion de
verificación que se corrió al cerrar cada fase (reconstruye desde limpio, compara huellas con la línea base y corre las suites);
donde se resumió una línea, se dice. La línea base completa está en [`BASELINE.md`](BASELINE.md).

- **Rama:** `claude/optimistic-ptolemy-a5iodj`
- **Commit base:** `25e8ab0` (= `origin/prod` = `origin/test`)
- **Regla de trabajo:** una fase, un commit (el formato va en varios commits, uno por bloque, como pide el encargo).

## Fase 0. Línea base

Sin cambios de código. Se instaló con `npm ci`, se armó la app y la web de venta, y se corrió todo lo que corre CI más lo que no
está en CI. Resumen (detalle, tiempos y huellas en `BASELINE.md`):

| Suite                                                   | Resultado             |
| ------------------------------------------------------- | --------------------- |
| Node de la app (`node pruebas/correr.js`)               | 43 archivos, 0 fallos |
| Node de la web de venta                                 | 2 archivos, 0 fallos  |
| SQL en PostgreSQL 16 desechable                         | verde                 |
| Job `logica` de CI y job nativo                         | verde                 |
| Job `navegador` de CI (33 comandos) y `e2e_importar.py` | 33 de 34 en verde     |
| `recibo_visual.py` y `revision_visual.py` (fuera de CI) | fallan                |

**Puerta 0:** línea base documentada. Hay tres fallos previos, registrados y sin tocar:

1. `e2e_reportes.py` falla el día 1 de cada mes (la prueba depende de la fecha del sistema; la línea base se midió un día 1).
2. `recibo_visual.py` se cae en la parte de la vista previa.
3. `revision_visual.py` reporta 14 fallos en 129 pantallas (selectores viejos y cuatro enlaces de 19 px de alto en Configuración).

Para comparar antes y después se tomaron 176 capturas deterministas por modo en 1194×834, 1024×768, 834×1194 y 390×844; cuatro
corridas del mismo build dieron 176 de 176 iguales.

Lo que el encargo describe y este repositorio no tiene (`configDesarrollo()`, carpetas locales, `next-env.d.ts` en Git) está en la
sección 6 de `BASELINE.md`.

## Fase 1. Higiene del repositorio

### Borrado, con evidencia

| Ruta                                      | Evidencia                                                                                                                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/migracion-next/index.original.html` | Su propio README decía que nada lo usa. `git grep` no encontró ninguna referencia fuera de esa carpeta. Es idéntico byte a byte a `git show e3b43a5:app/index.html`, así que sigue en la historia |
| `docs/migracion-next/README.md`           | Solo documentaba el archivo anterior. Su nota pasó a `app/LEEME.md`, sección 3                                                                                                                    |

### Archivado

`app/pruebas/REVISION.md` y `app/pruebas/PARA_APP.md` pasaron a `docs/archivo/2026-11/` sin cambios de contenido (Git los registra
como renombrados). `docs/archivo/README.md` explica qué son. Los dos comentarios que citaban `REVISION.md`
(`app/public/css/ajustes.css` y `app/pruebas/revision_visual.py`) apuntan ahora a la ruta nueva.

### Arreglado

- `venta/paginas.js`: cuatro líneas de comentarios tenían seis caracteres de reemplazo (U+FFFD) donde iban vocales con tilde
  ("Páginas", "función", "armazón", "está", "prohíbe", "páginas"). No cambia ningún texto visible: `venta/dist` salió idéntico.
- `.gitignore`: se añadieron `.next/` (en cualquier carpeta), `.pytest_cache/`, `.venv/`, `.DS_Store` y `Thumbs.db`.

### Sin acción en este clon

`src/`, `.next/` y `dist/` de la raíz, `.env.local`, `app/pruebas/capturas/` y `venta/capturas-revision/` no existen aquí (no están
en Git). Los artefactos de build (`app/out`, `app/dist`, `venta/out`, `venta/dist`) se borraron antes y después de la fase.

### Conservado a propósito

`herramientas/build-pages.js`, `app/pruebas/vendor/axe.min.js`, `app/public/js/vendor/supabase.js`, `app/app-nativa/capturas/`,
`privado/la-popular/`, `app/public/legal/*.html`, los tres archivos generados de `app/public/js/` y `app/auditoria/imagenes.json`.
Las tres parejas de fotos con la misma huella no se tocaron (ver `BASELINE.md`, sección 7).

### Puerta 1

```
== app: node build.js
  ✓ app/out/index.html idéntico byte a byte al baseline
  ✓ app/dist/sitio: 22 archivos idénticos al baseline
  · app/out: 1 archivo distinto: ./css/ajustes.css
== venta: node build.js
  ✓ venta/dist: 64 archivos idénticos al baseline
== app: node pruebas/correr.js
  ✓ 43 archivos OK, 0 con fallas (60.70 s)
== venta: node pruebas/correr.js
  ✓ 2 archivos OK
== capturas deterministas (176 por modo) contra el baseline
  ✓ index: comparadas=176 iguales=176 distintas=0; consola: 0
  ✓ sitio: comparadas=176 iguales=176 distintas=0; consola: 0
== recorrido de navegador: e2e.py index dist
  ✓ e2e.py index dist (97.24 s): 2 modos con 18 pasos
```

En `app/out` (lo que Next exporta sin minificar) solo cambia `css/ajustes.css`, por el comentario; al compilar, esbuild quita los
comentarios y por eso `dist/sitio` no cambia. Las dos líneas de capturas vienen de una segunda pasada del comparador sobre las
mismas imágenes (la primera usó un intérprete de Python sin la librería de imágenes).

Ningún archivo generado salió de Git: los únicos borrados son los dos de `docs/migracion-next/`.

## Fase 2. Documentación veraz

Solo documentos (y la ruta de un comentario en `app/pruebas/semilla_la_popular.py`). Cada afirmación nueva se comprobó contra el
código antes de escribirla.

### Qué se corrigió

| Documento                          | Antes                                                                                    | Ahora                                                                                                                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `README.md`                        | "plain HTML/CSS/JavaScript PWA, no framework" y, más abajo, un proyecto Next.js          | Un esqueleto que renderiza Next.js y un runtime de JavaScript clásico; npm hace falta para el esqueleto, el build y las pruebas |
| `app/LEEME.md`, sección 2          | "No hay frameworks, ni npm, ni compilación obligatoria"                                  | El runtime no usa framework; el proyecto sí usa Next.js y npm                                                                   |
| `app/LEEME.md`, secciones 3, 6 y 7 | "`build.js` avisa si `sw.js` no lista algún JS/CSS" y "suba `VERSION` antes de publicar" | `build.js` escribe la lista de precarga de lo publicado y añade la huella del build a `VERSION`; no existe ese aviso            |
| `app/LEEME.md`, sección 5          | "sin instalar nada para las pruebas de Node"                                             | Hace falta `npm ci`: las pruebas renderizan la página y arman el sitio                                                          |
| `app/LEEME.md`, sección 9          | "No hay servidor ni nube" y "sincronizar entre dispositivos (todavía NO existe)"         | Sin inicio de sesión los datos viven solo en el dispositivo; con inicio de sesión de Routero se sincronizan con Supabase        |
| `app/LEEME.md`, íconos             | "Genera los íconos con Python + PIL"                                                     | El script parte de `routero.svg` y necesita `rsvg-convert`                                                                      |
| `docs/CONTRIBUIR.md`               | "1.2.1-piloto: HTML + CSS + JavaScript puro, sin frameworks ni compilación"              | Esqueleto de Next y runtime clásico; la versión se lee de `LP.VERSION`                                                          |
| `docs/SPEC.md`                     | Nota del 26 nov con rutas de antes de mover el código a `app/public/`                    | Marcado como documento histórico, con el mapa actual                                                                            |
| `docs/DESPLIEGUE.md`               | El retiro del shim era una frase en el README                                            | Sección 6: estado del shim y lista exacta para retirarlo                                                                        |
| `venta/README.md`                  | "El dominio aún no está comprado" (contradecía a `config.json` y a `docs/DOMINIO.md`)    | Remite a `docs/DOMINIO.md`                                                                                                      |
| 6 archivos                         | Rutas `app/js/…`, que dejaron de existir el 27 nov                                       | `app/public/js/…`                                                                                                               |
| `app/app-nativa/TIENDAS.md`        | Un enlace roto a `../js/ELIMINAR_CUENTA.md`                                              | Corregido                                                                                                                       |

Documentos nuevos: `docs/ARQUITECTURA.md` (esqueleto y runtime, flujo de datos, build, service worker, CSP, legal, web de venta,
app nativa) y `docs/PRUEBAS.md` (qué protege cada suite, tiempos medidos y fallos conocidos).

### Puerta 2

Búsqueda de afirmaciones obsoletas en los documentos vigentes (sin `docs/archivo/` ni este registro):

```
$ git grep -n -i "no framework\|sin frameworks\|no hay frameworks\|ni npm\|sin compilaci\|sin instalar nada\|plain HTML" -- '*.md'
README.md:8:   ... with no framework and no React in the browser ...      (la frase nueva, que es cierta)
docs/SPEC.md:16:  - **Web app sin dependencias ni paso de compilación obligatorio** ...   (especificación original, ahora marcada)
docs/SPEC.md:144: - `pruebas/` con Node puro (sin instalar nada) ...                       (ídem)
$ git grep -n "app/js/" -- . ':!docs/archivo' ':!docs/modernizacion' ':!docs/auditoria' ':!supabase'
(nada)
enlaces relativos revisados: 38 rotos: 0
```

Comandos documentados que se corrieron de verdad, además de los de la línea base:

| Comando                                                           | Resultado                                                               |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `app/`: `npm run dev`                                             | Responde 200 en `/`, `/js/10-app.js`, `/legal/terminos.html` y `/sw.js` |
| `venta/`: `npm run dev`                                           | Responde 200 en `/`, `/pricing/`, `/es/` y `/css/sitio.css`             |
| `app/app-nativa/`: `npm run web` (con las variables falsas de CI) | "app-nativa/www listo: 20 archivos (sin sw.js)"                         |
| `venta/`: `node herramientas/generar-planes.js --verificar`       | "planes.json al día con el esquema"                                     |
| `python3 privado/la-popular/pruebas/prueba_emparejar.py`          | 18 ✓                                                                    |
| `app/`: `node herramientas/sql-activar-legales.js` (en una copia) | Reproduce `legal/activar-legales.sql` sin diferencias                   |

Verificación de que nada más cambió:

```
== app: node build.js
  ✓ build (3.763 s): build bd70085d6a9c
  ✓ app/out/index.html idéntico byte a byte al baseline
  ✓ app/dist/sitio: 22 archivos idénticos al baseline
== venta: node build.js
  ✓ venta/dist: 64 archivos idénticos al baseline
== app: node pruebas/correr.js
  ✓ 43 archivos OK, 0 con fallas (57.11 s)
== venta: node pruebas/correr.js
  ✓ 2 archivos OK
```

### Hallazgos al probar los comandos

- **`app/herramientas/auditar-imagenes.js` borra información si se corre hoy.** Reescribe `auditoria/imagenes.json` desde cero: pone
  `licenciaComercialVerificada` en falso, vacía `pruebaLicencia` en los íconos ya verificados y quita las entradas de las fotos, que
  ya no están bajo `app/`. En una copia, el archivo pasó de 2433 líneas a 20. Ningún documento manda correrlo; no se tocó.
- **`npm run dev` avisa "`<title>` should not be used in `_document.js`'s `<Head>`".** Es previo. Moverlo a `_app` cambia el HTML
  exportado (Next le añade un atributo), así que no se hizo en esta pasada.
- **`venta/herramientas/generar-planes.js` y `venta/datos/planes.json` todavía dicen `sitio-venta/…`** en un texto y un mensaje de
  error. Es código, no documentación: se deja anotado.
- **`supabase/SUPABASE.md` describe el piloto de una empresa, no el esquema de Routero.** No se reescribió.

## Fase 3. Formato y orden

Seis commits: uno de herramientas, cuatro que solo formatean (documentos, código fuera del runtime, CSS y runtime) y uno de cierre.
Ninguno mezcla formato con lógica.

### Herramientas

- `prettier` 3.10.1 como dependencia de desarrollo exacta en `app/` y `venta/`. Los `package-lock.json` solo ganaron ese paquete.
- `.prettierrc`: lo pedido (2 espacios, comillas dobles, punto y coma, 120 columnas, `trailingComma: "es5"`) más
  `embeddedLanguageFormatting: "off"`. Sin esa opción Prettier reescribe los ejemplos de código que hay dentro de los documentos
  Markdown (en `docs/SPEC.md` y `RUTA_CHOFER.md` añadía comas y puntos y coma).
- `.prettierignore`: la lista pedida y, además, lo que se comprobó que no se puede tocar: `app/legal/*.md` (su huella SHA-256 es
  lo que acepta el usuario), los demás generados (`app/legal/manifest.json`, `activar-legales.sql`, `app/auditoria/imagenes.json`,
  `venta/datos/planes.json`, `AGENTS.md`), `privado/`, `docs/archivo/`, todo `supabase/`, el HTML y el CSS de la web de venta.
- `.editorconfig`, con excepciones para que un editor no recorte espacios en los textos legales ni convierta los archivos con CRLF
  de `supabase/`.
- Scripts `format` y `format:check` en los dos `package.json`. No se añadió ESLint: sobre 21 000 líneas de scripts clásicos
  produciría miles de avisos y es una decisión aparte. `typecheck` llega en la fase 4, con TypeScript.

### Qué se formateó

| Commit                     | Archivos                                                                                                                     | Líneas        | Cómo se comprobó que no cambia nada                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------- |
| Documentos y configuración | 23 Markdown, 7 JSON, `codemagic.yaml`                                                                                        | +714 −770     | JSON y YAML: los mismos datos al leerlos. Markdown: el mismo HTML al renderizarlo      |
| `src` y herramientas       | 78 `.js`, 3 `.jsx`, 2 `.mjs` (esqueleto de Next, `build.js`, herramientas, pruebas de Node, app nativa, shim, todo `venta/`) | +20 370 −5938 | El resultado de minificar cada archivo con esbuild es idéntico antes y después         |
| CSS de la app              | 5 hojas                                                                                                                      | +4279 −831    | Cada hoja cargada en Chrome antes y después: 6554 declaraciones comparadas una por una |
| Runtime                    | 49 archivos de `app/public/js` y `sw.js`                                                                                     | +24 839 −6434 | Lo que `build.js` publica de cada archivo es idéntico byte a byte                      |

El runtime pasó de 21 507 a 39 902 líneas: el código estaba escrito en líneas largas y Prettier pone una sentencia por línea.

### Qué quedó fuera y por qué

| Archivo                                                                                                            | Motivo                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `app/public/js/00-datos-semilla.js`, `00-plantillas-datos.js`, `09-legal-documentos.js`, `app/public/legal/*.html` | Generados                                                                                                       |
| `app/public/legal/eliminar-cuenta.js`                                                                              | El encargo excluye toda la carpeta `app/public/legal/`                                                          |
| `app/public/js/vendor/`, `app/pruebas/vendor/`                                                                     | Código de terceros                                                                                              |
| `app/legal/*.md`                                                                                                   | Cambiar un espacio cambia la huella del documento que aceptó el usuario                                         |
| `supabase/` entero                                                                                                 | El encargo excluye las migraciones; las funciones y las pruebas SQL tampoco se tocaron en esta pasada           |
| `venta/public/css/sitio.css`                                                                                       | El archivo se publica con un nombre que es la huella de esta fuente: formatearlo cambiaría la dirección del CSS |
| Todo el Python (`app/pruebas/*.py`, herramientas)                                                                  | El encargo pide no reformatearlo en masa                                                                        |
| `app/pruebas/iframe.html`                                                                                          | HTML: los espacios son significativos                                                                           |

Ningún archivo tuvo que revertirse porque el formato rompiera una prueba.

### Dos casos con `prettier-ignore`

1. **Tablas de colores del CSS (8 reglas).** Prettier pasa los colores hexadecimales a minúsculas. En una propiedad normal da igual,
   pero el valor de una propiedad personalizada lo lee JavaScript tal cual: `e2e_marca.py` comprueba que `--acento` valga
   `#C0520A`. Las 8 reglas que declaran tablas de colores quedan como estaban.
2. **Constantes de SHA-1 en `29-traer-piloto.js` (2 comentarios).** Con los dígitos hexadecimales en minúsculas el código hace lo
   mismo, pero esbuild elige los nombres cortos de las variables según la frecuencia de cada letra en el archivo, y el paquete
   publicado dejaba de ser idéntico (mismo tamaño, otras letras). Con las constantes como las escribe el estándar, es idéntico.

### Puerta 3

`format:check`:

```
$ cd app && npm run format:check
Checking formatting...
All matched files use Prettier code style!
```

Runtime, bloque por bloque (formatear un archivo, comparar lo que publica `build.js` de ese archivo, y al final del bloque armar
todo y correr la suite de Node). Los ocho bloques terminaron igual:

```
== bloque A: 7 archivos
  = js/02-util.js                       374 →   597 líneas; 7423 bytes minificados, idénticos
  = js/03-i18n.js                       200 →   288 líneas; 3593 bytes minificados, idénticos
  = js/i18n/en.js                      2554 →  2635 líneas; 102910 bytes minificados, idénticos
  = js/i18n/es.js                      2554 →  2649 líneas; 112614 bytes minificados, idénticos
  = js/00-splash.js                      26 →    49 líneas; 845 bytes minificados, idénticos
  = js/00-datos-ejemplo.js               98 →   235 líneas; 4046 bytes minificados, idénticos
  = js/18-accesibilidad.js              392 →   684 líneas; 11043 bytes minificados, idénticos
  ✓ dist/sitio: 22 archivos idénticos a la referencia (build 284ab6ad0412)
  ✓ out/index.html idéntico
  ✓ node pruebas/correr.js: 43 archivos OK, 0 con fallas
```

Qué caracteres añadió o quitó Prettier en los 49 archivos del runtime, sin contar espacios: comillas (quitó 1420 simples y 144
dobles; puso 1410 dobles y 111 simples), 569 comas finales, paréntesis (puso 290 pares y quitó 35), 31 puntos y coma, y quitó
106 barras de escape que sobraban. Las únicas letras
que cambian son tres dígitos hexadecimales de `0x6D2B79F5` en `00-datos-ejemplo.js` (el número es el mismo) y los comentarios
añadidos en `29-traer-piloto.js`.

CSS, hoja por hoja en Chrome:

```
EQUIVALENTE app.css: 451 reglas, 3963 declaraciones (32 de propiedades personalizadas, todas idénticas); 3963 idénticas, 0 iguales salvo mayúsculas de un color hex o espacios tras una coma
EQUIVALENTE ajustes.css: 131 reglas, 867 declaraciones (18 de propiedades personalizadas, todas idénticas); 867 idénticas, 0 iguales salvo mayúsculas de un color hex o espacios tras una coma
EQUIVALENTE accesibilidad.css: 150 reglas, 1029 declaraciones (79 de propiedades personalizadas, todas idénticas); 1029 idénticas, 0 iguales salvo mayúsculas de un color hex o espacios tras una coma
      solo forma: .fact-err { color: var(--peligro-texto,#7A1750)  →  var(--peligro-texto, #7a1750) }
EQUIVALENTE facturacion.css: 68 reglas, 515 declaraciones (0 de propiedades personalizadas, todas idénticas); 514 idénticas, 1 iguales salvo mayúsculas de un color hex o espacios tras una coma
      solo forma: .legal-enlaces a, .legal-casillas a { color: var(--primario,#12657a)  →  var(--primario, #12657a) }
EQUIVALENTE legal.css: 20 reglas, 180 declaraciones (0 de propiedades personalizadas, todas idénticas); 179 idénticas, 1 iguales salvo mayúsculas de un color hex o espacios tras una coma
```

Lo publicado después de toda la fase:

| Archivo de `app/dist/sitio`                                                                                             | Resultado                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `js/app.353ef80614.js`, `js/accesibilidad.5a7e963193.js`, `js/splash.b596460832.js`, `js/eliminar-cuenta.a3aa16babf.js` | **Idénticos byte a byte** a la línea base                                                                                                                                       |
| Las 4 páginas legales generadas, los iconos, `manifest.webmanifest`                                                     | Idénticos                                                                                                                                                                       |
| `css/app.<huella>.css` (dos paquetes)                                                                                   | Cambian de huella: 9 de 243 colores con otra caja y 3 espacios tras comas (73 251 → 73 254 bytes). Son iguales después de pasar los colores a minúsculas y quitar esos espacios |
| `index.html`, `legal/eliminar-cuenta.html`, `sw.js`                                                                     | Cambian solo porque nombran al CSS (y `sw.js` lleva la huella del build)                                                                                                        |

`app/out/index.html` y los 64 archivos de `venta/dist` siguen idénticos a la línea base.

Capturas (176 por modo, 4 tamaños) contra la línea base, después del commit del runtime:

```
  ✓ index: comparadas=176 iguales=176 (de ellas 2 con ruido <= 2/255) distintas=0 solo-antes=0 solo-despues=0; consola: fallidas: 0
  ✓ index: métricas del DOM idénticas (nodos, texto, ancho) en las 152 pantallas
  ✓ sitio: comparadas=176 iguales=176 (de ellas 1 con ruido <= 2/255) distintas=0 solo-antes=0 solo-despues=0; consola: fallidas: 0
  ✓ sitio: métricas del DOM idénticas (nodos, texto, ancho) en las 152 pantallas
```

Pruebas después del commit del runtime: 43 + 2 suites de Node en verde, el shim de Cloudflare produce el mismo build de publicación
(23 archivos) y los pasos del job nativo pasan. Matriz completa de navegador (los 33 comandos de CI y `e2e_importar.py`):
**mismo resultado que la línea base paso por paso**: 33 en verde y el fallo previo de `e2e_reportes.py`
(985 s; en la línea base, 1009 s).

### Para quien tenga trabajo sin mezclar

Un formateo masivo choca con cualquier rama abierta que toque los mismos archivos. La forma de traerla es formatearla primero con
la misma configuración (`cd app && npm ci && npm run format`) y mezclar después: así los dos lados tienen el mismo formato y solo
quedan los conflictos de verdad. `.git-blame-ignore-revs` lista los commits que solo formatean para que `git blame` los salte.

## Arreglo pedido durante la sesión: la franja de los recibos de prueba

Apareció al ensayar el tipado del runtime (fase 6): TypeScript avisó de que el objeto `TEXTOS` de `app/public/js/recibo.js`
definía dos veces la clave `prueba`. La primera es la franja de una venta o un pago de prueba (`rec.q`); la segunda, el título de
la página de prueba de la impresora (`rec.17`). En JavaScript gana la última, así que **los recibos de demostración salían
sellados con el título de la página de prueba**. El dueño del repositorio pidió arreglarlo en esta sesión; va en su propio commit.

Cambio: la segunda clave pasa a llamarse `paginaPrueba` y la usa la página de prueba. Nada más.

```
en antes    franja de la venta de prueba: «TEST PAGE»   | título de la página de prueba: «TEST PAGE»
en después  franja de la venta de prueba: «*** TEST - NO VALUE ***»   | título de la página de prueba: «TEST PAGE»
es antes    franja de la venta de prueba: «PAGINA DE PRUEBA»   | título de la página de prueba: «PAGINA DE PRUEBA»
es después  franja de la venta de prueba: «*** PRUEBA - SIN VALOR ***»   | título de la página de prueba: «PAGINA DE PRUEBA»
```

- **Prueba que lo cubre:** dos casos nuevos en `app/pruebas/prueba_recibo.js` (español e inglés). Comprueban la franja en ventas y
  pagos de prueba, que va centrada, en negrita y en video inverso, que cabe en 32, 42, 48, 60 y 69 columnas, que la página de
  prueba conserva su título y que un recibo normal no lleva ninguno de los dos textos. Antes del arreglo fallaban los dos
  ("TEXTOS.prueba es la franja: PAGINA DE PRUEBA"); ahora `prueba_recibo.js` da 42 ✓, 0 ✗.
- **Lo publicado:** cambia solo `js/app.<huella>.js` (12 bytes más: el nombre de la clave y su único uso) y, con él, `index.html`
  y `sw.js`. Los otros 19 archivos de `dist/sitio` son idénticos.
- **Suites:** 43 + 2 de Node en verde; `e2e.py index dist`, `e2e_idioma.py index`, `e2e_extra.py`, `e2e_empresa_vacia.py`,
  `e2e_impresion_sistema.py`, `e2e_csp.py`, `e2e_iframe.py`, `prueba_build.py` y `e2e_pos.py index dist` en verde.
- **Capturas:** 176 de 176 iguales en los dos modos (ninguna de las pantallas capturadas muestra un recibo).
- Un recibo real no cambia: la franja solo sale en ventas y pagos marcados como de prueba.

## Prueba adelantada de la fase 7: `e2e_reportes.py` deja de depender de la fecha

Se adelantó porque bloqueaba la verificación en GitHub: en la CI real del primer push, el paso de `e2e_reportes.py` falló y
GitHub **se saltó los 14 pasos de navegador que venían después**. Solo cambia la prueba.

Lo que se midió, moviendo el reloj del navegador por octubre de 2026 (modo `index`):

```
2026-10-01 →   FALLA: assert pg.locator("#rep-cuerpo svg.rep-grafica rect").count() >= 1
2026-10-02 →   FALLA: assert "Payments by method" in t and "Zelle" in t, t[:400]
2026-10-03 →   FALLA: assert "Payments by method" in t and "Zelle" in t, t[:400]
2026-10-04 → TODO EN VERDE
2026-10-05 → TODO EN VERDE
2026-10-06 → TODO EN VERDE
2026-10-07 → TODO EN VERDE
2026-10-08 → TODO EN VERDE
2026-10-10 → TODO EN VERDE
2026-10-15 → TODO EN VERDE
2026-10-18 → TODO EN VERDE
2026-10-25 → TODO EN VERDE
2026-10-31 → TODO EN VERDE
```

La prueba fallaba **los tres primeros días de cada mes**, no solo el día 1 como decía la línea base: el día 1 por la gráfica (un
solo día en "este mes") y los días 2 y 3 porque todavía no hay cobros por Zelle en "este mes". No es un defecto de la app.

Arreglo: `pg.clock.install(time=AHORA)` con `AHORA = "2026-11-18T15:30:00"` en los dos contextos de la prueba. El tiempo sigue
corriendo; solo cambia el punto de partida. La fecha fija está en el pasado a propósito: con una fecha futura respecto al reloj
real la app no llega a arrancar en esta prueba (se queda esperando `body.listo`). No se investigó la causa; lo más probable es
que la sesión que entrega el Supabase simulado, fechada con el reloj real, parezca vencida.

Resultado hoy, 1 de diciembre: `python app/pruebas/e2e_reportes.py index dist` → "TODO EN VERDE" en los dos modos (9 s).
