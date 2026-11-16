"""Genera los íconos PNG de la app: fondo azul marino #12263F con "LP" en naranja #F0761E, sin franja.
Uso: python3 herramientas/generar-iconos.py"""
import os
from PIL import Image, ImageDraw, ImageFont

RAIZ = os.path.join(os.path.dirname(__file__), "..", "iconos")
os.makedirs(RAIZ, exist_ok=True)

def fuente(tam):
    for f in ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"]:
        if os.path.exists(f):
            return ImageFont.truetype(f, tam)
    return ImageFont.load_default()

for lado in (180, 192, 512):
    g = lado * 4                                   # se dibuja a 4x y se reduce (bordes suaves)
    im = Image.new("RGB", (g, g), "#12263F")
    d = ImageDraw.Draw(im)
    f = fuente(int(g * 0.40))                      # la letra queda dentro del 80 % central (ícono "maskable")
    caja = d.textbbox((0, 0), "LP", font=f)
    w, h = caja[2] - caja[0], caja[3] - caja[1]
    d.text(((g - w) / 2 - caja[0], (g - h) / 2 - caja[1]), "LP", font=f, fill="#F0761E")
    im.resize((lado, lado), Image.LANCZOS).save(os.path.join(RAIZ, "icono-%d.png" % lado), optimize=True)
print("Íconos listos en iconos/")
