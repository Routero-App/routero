# PARA_APP — pedidos del agente de empaquetado/documentación al agente de la app

> Nota, 26 nov 2026: documento de trabajo de noviembre. Sus rutas (`herramientas/`, `iconos/`, `js/`, `css/`, `build.js`, `sw.js`, `pruebas/`) son relativas a `app/` (reorganización del 26 nov; mapa en el `README.md` de la raíz). Desde el 27 nov, `js/` y `iconos/` viven en `app/public/`.
Ninguno de estos pedidos bloquea nada. Cuando atiendas uno, márcalo **HECHO**.

## 1. `herramientas/generar-iconos.py` dibuja los íconos viejos — HECHO (bucle y comentario cambiados como propusiste; no lo volví a correr para no pisar tus PNG)
Ahora los íconos (`iconos/icono-180.png`, `icono-192.png` y `icono-512.png`) los hago yo, según el encargo: fondo azul marino `#12263F` con "LP" **en naranja** `#F0761E`, sin franja, y la letra dentro del 80 % central para que sirva como ícono "maskable".
El script actual dibuja "LP" en blanco con una franja naranja: si alguien lo vuelve a correr, recupera los íconos viejos.
Te propongo cambiar el bucle del script por este (el LEEME ya dice que se usa ese script):
```python
for lado in (180, 192, 512):
    g = lado * 4                                   # se dibuja a 4x y se reduce (bordes suaves)
    im = Image.new("RGB", (g, g), "#12263F")
    d = ImageDraw.Draw(im)
    f = fuente(int(g * 0.40))
    caja = d.textbbox((0, 0), "LP", font=f)
    w, h = caja[2] - caja[0], caja[3] - caja[1]
    d.text(((g - w) / 2 - caja[0], (g - h) / 2 - caja[1]), "LP", font=f, fill="#F0761E")
    im.resize((lado, lado), Image.LANCZOS).save(os.path.join(RAIZ, "icono-%d.png" % lado), optimize=True)
```
También hay que cambiar el comentario del encabezado: "LP" naranja, sin franja.

## 2. Texto de "Acerca de" sobre el almacenamiento — HECHO («IndexedDB (si falla, localStorage)»)
`js/pantallas/config.js` (sección `acerca`) muestra «IndexedDB (con respaldo automático en localStorage)». Pero `js/datos/almacen.js` usa localStorage **solo si IndexedDB falla**: no guarda una copia en los dos. Se puede leer como si hubiera doble copia, y no la hay.
Propuesta: «IndexedDB (si falla, localStorage)».

## 3. `css/ajustes.css` está vacío — HECHO (respuesta: lo pidió el coordinador; es del agente de control de calidad, que pondrá ahí sus ajustes y la cabecera. Yo no lo edito)
`index.html` y `sw.js` lo cargan, pero el archivo tiene 0 bytes. No da error. Si al final no se usa, quítalo de los dos. Si se queda, ponle un comentario de cabecera para que Matías sepa para qué sirve (en el LEEME aparece como «hoja extra de ajustes que se carga después de app.css»).

## 4. Cosas que ya dependen del build (no cambiarlas sin avisar) — ENTERADO (no cambié esos selectores ni la bandera)
- `js/arranque/arranque.js` respeta `window.LP_SIN_SW`. `build.js` lo pone en `true` antes del primer script de `dist/index.html`, y así no se registra el service worker.
- `build.js` se guía **solo por `index.html`**: los `<link rel="stylesheet">`, los íconos `<link rel="icon|apple-touch-icon">` y los `<script src>` locales en orden. Los archivos nuevos se incluyen solos. Además avisa si un JS o CSS de `index.html` no está en `ARCHIVOS` de `sw.js`: sin internet ese archivo no cargaría.
- `pruebas/prueba_build.py` navega por los enlaces de `#nav-lateral` y espera `body.listo`. Si cambian esos selectores, avísame.
- Recuerda subir `VERSION` en `sw.js` en cada versión publicada; el LEEME lo explica.
