# Paquete de datos de La Popular: fotos de referencia

Las fotos de producto son **datos de esta empresa** (como su catálogo), no parte de la app. Una empresa nueva arranca sin ellas y sube las suyas
desde la ficha del producto (botón "Tomar o elegir foto"). La app solo conoce el mecanismo: campo opcional `foto` en producto y presentación
(`js/07-fotos.js`) y rutas del tipo `datos-empresas/<empresa>/fotos/<archivo>.webp`.

## Qué hay aquí
- `fotos/` — una miniatura WebP por producto/presentación (máx. 160 px, calidad ~70, menos de 8 KB c/u). El nombre es el id de la presentación
  (`V-soda-coca-cola-latas-12-oz-original.webp`); la foto del producto reutiliza el archivo de su presentación principal (no se duplica).
- `fotos.json` — manifiesto `{ productos: {id: ruta}, variantes: {id: ruta}, origen: {ruta: "PDF p.N «leyenda»"} }`.
- Lo que no se pudo emparejar con confianza está en `datos/fotos_sin_emparejar.md`.

## Cómo se regeneran (los PDF no se suben al repo)
```bash
pip install pymupdf pillow
python3 herramientas/extraer-fotos-pdf.py --salida /tmp/fotos-bruto  CATALOGO.pdf MENU_PLASTICOS.pdf
python3 herramientas/emparejar-fotos.py --bruto /tmp/fotos-bruto     # escribe fotos/, fotos.json y el reporte
node herramientas/generar-semilla.js                                 # mete las rutas en js/00-datos-semilla.js
```
Para asociar una leyenda dudosa: agregarla a `ALIAS` en `herramientas/emparejar-fotos.py` (o a `herramientas/fotos-alias.json`) y repetir.

## Cómo se publica (Cloudflare Pages, ver DESPLIEGUE.md)
- `node herramientas/build-pages.js app` corre `node herramientas/semilla-privada.js && node build.js` (y luego el login, `_headers` y la verificación). `semilla-privada.js` solo reduce los **clientes** de la semilla; las rutas
  de foto de productos se conservan.
- `build.js` copia **solo** `datos-empresas/*/fotos/` a `dist/sitio/` (el manifiesto y esta nota se quedan en el repo). Son fotos de catálogo, no datos de clientes.
- El service worker no las precarga: las guarda al vuelo, la primera vez que se piden (`fotos-referencia-v1`, cache-first), y sobreviven a las actualizaciones de la app.
- `dist/index.html` (archivo único) no lleva las fotos y se ve igual con el marcador neutro (`window.LP_SIN_FOTOS`).
- Equipos que ya tenían datos: al abrir la versión nueva, la fusión de la semilla completa la foto **solo** donde el producto/presentación no tiene foto propia
  (ni la quitó a propósito).
