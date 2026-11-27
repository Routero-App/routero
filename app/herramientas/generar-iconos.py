"""Genera los íconos PNG de la app a partir de public/iconos/routero.svg (el logo de Routero: una "R" de piezas de rompecabezas).
Necesita rsvg-convert (paquete librsvg2-bin). Uso: python3 herramientas/generar-iconos.py

  icono-180.png   iPad / iPhone (apple-touch-icon): cuadrado completo, iOS le pone las esquinas
  icono-192.png, icono-512.png, icono-1024.png   esquinas redondeadas, fondo transparente
  icono-maskable-512.png   cuadrado completo con el dibujo dentro de la zona segura (círculo del 80 %)

Ojo: este es el ícono de la APP instalada (Routero). La marca de cada empresa (logo y colores en config.marca)
no se toca aquí."""
import os, re, subprocess, math

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "iconos")
SVG = os.path.join(RAIZ, "routero.svg")
fuente = open(SVG, encoding="utf-8").read()

def exportar(svg, lado, salida):
    ruta = salida + ".tmp.svg"
    open(ruta, "w", encoding="utf-8").write(svg)
    subprocess.check_call(["rsvg-convert", "-w", str(lado), "-h", str(lado), ruta, "-o", salida])
    os.remove(ruta)

def cuadrado(svg):
    """Mismo logo pero con el fondo a sangre (sin esquinas redondeadas)."""
    return svg.replace('rx="140"', 'rx="0"')

def maskable(svg, escala):
    """Fondo a sangre y el dibujo reducido hacia el centro (360,360): queda dentro de la zona segura."""
    svg = cuadrado(svg)
    return svg.replace('<g id="r-arte" transform="translate(-10,0)">',
                       '<g transform="translate(360 360) scale(%s) translate(-360 -360)"><g id="r-arte" transform="translate(-10,0)">' % escala
                       ).replace('<!--/ARTE-->', '</g><!--/ARTE-->')

ESCALA_MASKABLE = 0.62
exportar(cuadrado(fuente), 180, os.path.join(RAIZ, "icono-180.png"))
for lado in (192, 512, 1024):
    exportar(fuente, lado, os.path.join(RAIZ, "icono-%d.png" % lado))
exportar(maskable(fuente, ESCALA_MASKABLE), 512, os.path.join(RAIZ, "icono-maskable-512.png"))
print("Íconos listos en public/iconos/ (fuente: routero.svg)")
