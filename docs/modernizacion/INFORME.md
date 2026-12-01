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

| Suite | Resultado |
|---|---|
| Node de la app (`node pruebas/correr.js`) | 43 archivos, 0 fallos |
| Node de la web de venta | 2 archivos, 0 fallos |
| SQL en PostgreSQL 16 desechable | verde |
| Job `logica` de CI y job nativo | verde |
| Job `navegador` de CI (33 comandos) y `e2e_importar.py` | 33 de 34 en verde |
| `recibo_visual.py` y `revision_visual.py` (fuera de CI) | fallan |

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

| Ruta | Evidencia |
|---|---|
| `docs/migracion-next/index.original.html` | Su propio README decía que nada lo usa. `git grep` no encontró ninguna referencia fuera de esa carpeta. Es idéntico byte a byte a `git show e3b43a5:app/index.html`, así que sigue en la historia |
| `docs/migracion-next/README.md` | Solo documentaba el archivo anterior. Su nota pasó a `app/LEEME.md`, sección 3 |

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
