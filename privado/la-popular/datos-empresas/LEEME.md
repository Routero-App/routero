# Paquete de datos de La Popular: fotos de referencia

Las fotos de producto son **datos de esta empresa** (como su catálogo), no parte de la app. Una empresa nueva arranca sin ellas y sube las suyas
desde la ficha del producto (botón "Tomar o elegir foto"). La app solo conoce el mecanismo: campo opcional `foto` en producto y presentación
(`app/public/js/07-fotos.js`) y rutas del tipo `datos-empresas/<empresa>/fotos/<archivo>.webp`.

## Qué hay aquí
- `fotos/` — una miniatura WebP por producto/presentación (máx. 160 px, calidad ~70, menos de 8 KB c/u). El nombre es el id de la presentación
  (`V-soda-coca-cola-latas-12-oz-original.webp`); la foto del producto reutiliza el archivo de su presentación principal (no se duplica).
- `fotos.json` — manifiesto `{ productos: {id: ruta}, variantes: {id: ruta}, origen: {ruta: "PDF p.N «leyenda»"} }`.
- Lo que no se pudo emparejar con confianza está en `datos/fotos_sin_emparejar.md`.

## Cómo se regeneran (los PDF no se suben al repo; comandos desde la raíz del repositorio)
```bash
pip install pymupdf pillow
python3 privado/la-popular/herramientas/extraer-fotos-pdf.py --salida /tmp/fotos-bruto  CATALOGO.pdf MENU_PLASTICOS.pdf
python3 privado/la-popular/herramientas/emparejar-fotos.py --bruto /tmp/fotos-bruto     # escribe fotos/, fotos.json y el reporte
node privado/la-popular/herramientas/generar-semilla.js                                 # mete las rutas en privado/la-popular/00-datos-semilla.js
```
Para asociar una leyenda dudosa: agregarla a `ALIAS` en `privado/la-popular/herramientas/emparejar-fotos.py` (o a `privado/la-popular/herramientas/fotos-alias.json`) y repetir.

## Qué pasa al publicar (Cloudflare Pages, ver `docs/DESPLIEGUE.md`)
- Esta carpeta **no se publica**: ningún build (`app/build.js`, `venta/build.js`, la app nativa) la lee ni la copia, y `app/herramientas/verificar-sitio-publicado.js` hace fallar el build si en lo publicado aparece cualquier ruta bajo `datos-empresas/` o con `la-popular`. Las pruebas del navegador sirven estas fotos desde aquí (`app/pruebas/semilla_la_popular.py`).
- La app publicada lleva solo la semilla neutra (`app/public/js/00-datos-semilla.js`), sin estas fotos.
- El service worker no las precarga: las guarda al vuelo, la primera vez que se piden (`fotos-referencia-v1`, cache-first), y sobreviven a las actualizaciones de la app.
- `dist/index.html` (archivo único) no lleva las fotos y se ve igual con el marcador neutro (`window.LP_SIN_FOTOS`).
- Equipos que ya tenían datos: al abrir la versión nueva, la fusión de la semilla completa la foto **solo** donde el producto/presentación no tiene foto propia
  (ni la quitó a propósito).
