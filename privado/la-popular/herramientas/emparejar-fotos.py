#!/usr/bin/env python3
"""
herramientas/emparejar-fotos.py
Paso 2 del flujo de fotos de producto. Toma lo que sacó extraer-fotos-pdf.py y:
  1. asocia cada foto a un producto/variante del catálogo de la app (app/public/js/00-datos-semilla.js),
     por coincidencia normalizada + tabla de alias explícita (ALIAS). Lo dudoso NO se asocia;
  2. recorta, reduce (máx. 160 px de lado) y guarda en WebP calidad ~70 en datos-empresas/la-popular/fotos/;
  3. escribe datos-empresas/la-popular/fotos.json (lo lee herramientas/generar-semilla.js) y
     datos/fotos_sin_emparejar.md (lo que quedó fuera y por qué).

Uso (desde la raíz del repo):
  python3 herramientas/extraer-fotos-pdf.py --salida /tmp/fotos-bruto  CAT.pdf MENU.pdf
  python3 herramientas/emparejar-fotos.py --bruto /tmp/fotos-bruto
  node herramientas/generar-semilla.js        # mete las rutas en app/public/js/00-datos-semilla.js
Requiere:  pip install pillow   (y node para leer la semilla)
Solo prueba la lógica de emparejar, sin escribir nada:  --simular
"""
import argparse, json, os, re, subprocess, sys, unicodedata

RAIZ = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
# Las fotos son DATOS de una empresa (La Popular), no de la app: viven en su propio paquete.
# Reorganization (Nov 2026): RAIZ is privado/la-popular/; the photo package lives in its datos-empresas/ folder, while the paths the
# app and the seed use stay "datos-empresas/la-popular/fotos/<file>" (RUTA_APP).
PAQUETE = "datos-empresas"
CARPETA_FOTOS = os.path.join(PAQUETE, "fotos")
MANIFIESTO = os.path.join(PAQUETE, "fotos.json")
RUTA_APP = "datos-empresas/la-popular/fotos"
MAX_LADO = 160
CALIDAD = 70
OBJETIVO_BYTES = 8 * 1024

# ---------------------------------------------------------------------------------------------
# Normalización
# ---------------------------------------------------------------------------------------------
def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[’'`´]", "", s)
    s = re.sub(r"(?<=\w)&(?=\w)", "", s)      # A&W -> aw, M&M -> mm
    s = s.replace("&", " and ")
    s = re.sub(r"[^a-z0-9.]+", " ", s)
    s = re.sub(r"(?<![0-9])\.|\.(?![0-9])", " ", s)   # puntos que no son decimales
    return re.sub(r"\s+", " ", s).strip()

def cargar_semilla():
    js = ("global.window={};eval(require('fs').readFileSync(%s,'utf8'));"
          "console.log(JSON.stringify(window.LP.semilla.productos));" % json.dumps(os.path.join(RAIZ, "00-datos-semilla.js")))
    r = subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True)
    return json.loads(r.stdout)

# ---------------------------------------------------------------------------------------------
# Tamaños: "Latas 12 oz", "Botellas 2 L", "16.9 oz", "Galón"... -> (valor, unidad, tipo)
# ---------------------------------------------------------------------------------------------
def tam_de_variante(t):
    n = norm(t)
    if "galon" in n:
        return (None, "galon", n)
    m = re.search(r"(\d+(?:\.\d+)?)\s*(oz|l|lb|ml)\b", n)
    return (float(m.group(1)), m.group(2), n) if m else (None, None, n)

def tam_de_texto(n):
    """Tamaño dentro de una leyenda normalizada -> (spec, texto sin el tamaño). spec = (valor, unidad)|('galon',)|None"""
    if re.search(r"\bgallon\b|\bgalon\b", n):
        return ("galon",), re.sub(r"\b(gallon|galon)\b", " ", n).strip()
    m = re.search(r"\b(\d+(?:\.\d+)?)\s?(oz|l|lb|ml)\b", n)
    if m:
        return (float(m.group(1)), m.group(2)), (n[:m.start()] + " " + n[m.end():]).strip()
    return None, n

def cumple_tam(v, spec, kind=None):
    val, uni, n = tam_de_variante(v["tamano"])
    if spec is None:
        return True
    if spec[0] == "galon":
        return uni == "galon"
    if val is None or uni != spec[1]:
        return False
    if abs(val - spec[0]) >= (1.0 if uni == "oz" else 0.01):     # 16 oz ~ 16.9 oz, 24 oz ~ 23.7 oz
        return False
    if kind == "latas":
        return n.startswith("lata")
    if kind == "botellas":
        return not n.startswith(("lata", "vidrio"))
    return True

# Tamaño por defecto según la sección del catálogo A4 (cuando la leyenda no trae el tamaño).
DEFECTO_PAGINA = {2: ((12.0, "oz"), "latas"), 3: ((20.0, "oz"), "botellas"), 5: ((2.0, "l"), "botellas")}

# ---------------------------------------------------------------------------------------------
# TABLA DE ALIAS: leyenda -> destino explícito. Se consulta ANTES de la coincidencia automática.
#   destino = (sufijo_de_producto, tamaño, sabor [, todas])
#     tamaño: texto de la variante ("Latas 12 oz"), lista de textos, "" = presentación sin tamaño,
#             None = lo decide el tamaño de la leyenda / la página
#     sabor:  "" = sin sabor u "Original"; None = no filtra; otro texto = ese sabor
#     todas:  True = la foto representa a TODAS las presentaciones que queden (misma pieza, otra cantidad)
#   "no: motivo" deja la foto fuera a propósito.   Un str cualquiera = reescribe la leyenda y reintenta.
# La clave puede ser "Leyenda" o (página_del_catálogo_A4, "Leyenda") si el mismo texto significa otra cosa.
# Las leyendas llevan el tamaño aparte ("Pepsi 16oz" busca la clave "Pepsi"): el tamaño sale de la leyenda.
# ---------------------------------------------------------------------------------------------
T = True
ALIAS = {
    # --- sodas: abreviaturas del catálogo ---
    "Dr. P. St/Cream": ("soda-dr-pepper", None, "Strawberries & Cream"),
    "Dr. Pepper": ("soda-dr-pepper", None, "Original"),
    "Diet Dr. Pepper": ("soda-dr-pepper", None, "Diet"),
    (2, "MM Lemonade"): ("jugo-minute-maid", "Latas 12 oz", "Lemonade"),
    (2, "MM Fruit Punch"): ("jugo-minute-maid", "Latas 12 oz", "Fruit Punch"),
    (3, "MM Lemonade"): ("jugo-minute-maid", "20 oz", "Lemonade"),
    (3, "MM Fruit Punch"): ("jugo-minute-maid", "20 oz", "Fruit Punch"),
    (5, "MM Lemonade"): "no: el catálogo de la app no tiene Minute Maid en 2 L (solo 12, 20 y 64 oz)",
    (5, "MM Fruit Punch"): "no: el catálogo de la app no tiene Minute Maid en 2 L (solo 12, 20 y 64 oz)",
    "Seagrams": ("soda-seagram-s-ginger-ale", None, None),
    "Schweppes": ("soda-schweppes-ginger-ale", None, None),
    "Mt Dew": "Mountain Dew",
    "Mug": ("soda-mug-root-beer", None, None),
    "A&W": ("soda-ayw-root-beer", None, "Original"),
    "A&W Zero": ("soda-ayw-root-beer", None, "Zero"),
    "7up": ("soda-7-up", None, "Original"),
    "Tahitian Treat": ("soda-tahitian-treat", None, None),
    "Hawaiian Punch": ("soda-hawaiian-punch", None, None),
    "Starry": ("soda-starry", None, None),
    "Brisk": ("jugo-brisk", None, "Original"),
    "Canada Dry": ("soda-canada-dry", None, "Ginger Ale"),
    "Canada Dry Zero": ("soda-canada-dry", None, "Zero"),
    "Canada Dry Blackberry": ("soda-canada-dry", None, "Blackberry"),
    "Welch's Grape": ("soda-welch-s-soda", None, "Grape"),
    "Coca-Cola": ("soda-coca-cola", None, "Original"),
    "Coke Zero": ("soda-coca-cola", None, "Zero"),
    "Diet Coke": ("soda-coca-cola", None, "Diet"),
    "Cherry Coke": ("soda-coca-cola", None, "Cherry"),
    "Coke Vanilla": ("soda-coca-cola", None, "Vanilla"),
    "Pepsi": ("soda-pepsi", None, "Original"),
    "Pepsi Cherry": ("soda-pepsi", None, "Cherry"),
    "Pepsi Zero": ("soda-pepsi", None, "Zero"),
    "Diet Pepsi": ("soda-pepsi", None, "Diet"),
    "Sprite": ("soda-sprite", None, "Original"),
    "Fanta Berry": ("soda-fanta", None, "Berry (Azul)"),
    "Mexican Coke": ("soda-coca-cola", "Vidrio 12 oz (Mexicana)", "Original"),
    "Mexican Sprite": ("soda-sprite", "Vidrio 12 oz (Mexicana)", "Original"),
    "Mexican Fanta": ("soda-fanta", "Vidrio 12 oz (Mexicana)", "Orange"),
    "Arizona Can 22oz": ("jugo-arizona", "Lata 22 oz", "Original"),
    "Arizona": ("jugo-arizona", None, "Original"),
    "Old Tyme Kiwi/Straberry": ("jugo-old-tyme", "", "Kiwi/Strawberry"),
    "Old Tyme Pina Colada": ("jugo-old-tyme", "", "Piña Colada"),
    "Gatorade": "no: la leyenda no dice el sabor (la foto es de un sabor concreto)",
    "Powerade": "no: la leyenda no dice el sabor (la foto es de un sabor concreto)",
    "Vitamin Water XXX": ("jugo-vitamin-water", None, "XXX"),
    # --- Day's / Country Club / Welch's: la leyenda no dice si es lata o botella, o la presentación no existe ---
    "Country Club Frambuesa": "no: el catálogo de la app no tiene Country Club en botella de vidrio (solo lata y 2 L)",
    "Country Club Merengue": "no: el catálogo de la app no tiene Country Club en botella de vidrio (solo lata y 2 L)",
    "Country Club Uva": "no: el catálogo de la app no tiene Country Club en botella de vidrio (solo lata y 2 L)",
    # --- Jarritos en botella de vidrio ---
    "Jarritos Fruit Punch": ("soda-jarritos", "Vidrio", "Fruit Punch"),
    "Jarritos Pineapple": ("soda-jarritos", "Vidrio", "Pineapple"),
    "Jarritos Watermelon": ("soda-jarritos", "Vidrio", "Watermelon"),
    "Jarritos Passion Fruit": ("soda-jarritos", "Vidrio", "Passion Fruit"),
    "Jarritos Strawberry": ("soda-jarritos", "Vidrio", "Strawberry"),
    "Jarritos Lime": ("soda-jarritos", "Vidrio", "Lime"),
    "Jarritos Tamarind": ("soda-jarritos", "Vidrio", "Tamarind"),
    # --- Everfresh: los sabores solo existen en 16 oz ---
    "Everfresh Peach": ("jugo-everfresh", "16 oz", "Peach"),
    "Everfresh Grape": ("jugo-everfresh", "16 oz", "Grape"),
    "Everfresh Mango": ("jugo-everfresh", "16 oz", "Mango"),
    "Everfresh Watermelon": ("jugo-everfresh", "16 oz", "Watermelon"),
    "Everfresh Island Punch": ("jugo-everfresh", "16 oz", "Island Punch"),
    # --- aguas, energéticas y tés ---
    "Poland Spring Sport": ("agua-poland-spring", "Sport 24 oz", None),
    "Fiji Sport": ("agua-fiji", "Sport 700 ml", None),
    "Red Bull": ("ener-red-bull", "8 oz", "Original"),
    "Red Bull 16oz - 20oz": ("ener-red-bull", "16 oz", "Original"),
    "Monster Energy": ("ener-monster", "16 oz", "Green"),
    "Monster Zero": ("ener-monster", "16 oz", "Zero"),
    "Monster 24oz": ("ener-monster", "24 oz", "Green"),
    "Monster Java": ("ener-monster", "16 oz", "Java"),
    "Monster Flavors": "no: la foto es de «varios sabores», no de una presentación",
    "Celsius Energy": "no: la leyenda no dice el sabor de Celsius",
    "Bang Energy": ("ener-bang", None, None),
    "Alani Energy": ("ener-alani", None, None),
    "C4 Energy": ("ener-c4", None, None),
    "Bloom Energy": ("ener-bloom-energy", None, None),
    "Ghost Energy": ("ener-ghost-energy", None, None),
    "Starbucks Energy": ("ener-starbucks-energy", None, None),
    "Pure Leaf Ice Tea": ("jugo-pure-leaf", None, None),
    "Gold Peak Ice Tea": ("jugo-gold-peak", None, None),
    "Dole Lemonade": ("jugo-dole-lemonade", None, None),
    # --- dulces ---
    "Hershey's": ("dulc-hershey-s", "", "Milk Chocolate"),
    "Hershey's Cookies n Cream": ("dulc-hershey-s", "", "Cookies n Cream"),
    "Hershey's Almond": ("dulc-hershey-s", "", "Almond"),
    "Hershey's Goodbar": ("dulc-hershey-s", "36 ct", "Mr. Goodbar"),
    "M&M's": ("dulc-mym-s", "36 ct", "Milk Chocolate"),
    "M&M Peanut": ("dulc-mym-s", "", "Peanut"),
    "M&M Caramel": ("dulc-mym-s", "24 ct", "Caramel"),
    "M&M Minis": ("dulc-mym-s", "24 ct", "Minis"),
    "Kit Kat & Classics": ("dulc-kit-kat", "", "Classic"),
    "Kit Kat White": ("dulc-kit-kat", "", "White"),
    "Reese's": ("dulc-reese-s", "36 ct", "Cups"),
    "Reese's Sticks": ("dulc-reese-s", "", "Sticks"),
    "Reese's Pieces": ("dulc-reese-s", "", "Pieces"),
    "Reese's Fast Break": ("dulc-reese-s", "18 ct", "Fast Break"),
    "Twix Caramel": ("dulc-twix", None, "Caramel", T),
    "Twix Snickerdoodlel": ("dulc-twix", None, "Snickerdoodle", T),
    "Skittles": ("dulc-skittles", None, "Original", T),
    "Orbit Gum": ("dulc-orbit", None, None),
    "Trident Original": ("dulc-trident", None, None),
    "Wrigley's": "no: Wrigley's tiene 5 sabores en el catálogo y la foto no dice cuál",
    "Mentos Mint & Fruit": "no: la foto cubre dos sabores (Mint y Fruit)",
    "Tic - Tac Mints": ("dulc-tic-tac", None, None),
    "Mamba Chews": ("dulc-mamba", None, None),
    "Airheads": "no: Airheads es Bites o Xtremes en el catálogo y la foto no dice cuál",
    "Sour Patch": ("dulc-sour-patch-kids", None, "Original"),
    "Gushers": ("dulc-fruit-gushers", None, None),
    "Swedish Fish": "no: el catálogo de la app solo tiene Swedish Fish Mini",
    # --- limpieza / desechables / grocery ---
    "Scott Tissue": ("limp-scott", None, None, T),
    "Marcal Tissue": ("limp-marcal-bath", None, None),
    "Plenty Paper Towels": ("limp-plenty", None, None),
    "Bounty Paper Towels": ("limp-bounty", None, None),
    "Red & White Paper Towels": ("limp-red-y-white-paper-towel", None, None),
    "Lunch Napkins": ("dese-servilletas-napkins", "Lunch Napkins", None),
    "Dinner Napkins": ("dese-servilletas-napkins", "Dinner Napkins", None),
    "Napkins Dispenser Size": ("dese-servilletas-napkins", "Dispenser Size", None),
    "Dispenser Size Napkins": ("dese-servilletas-napkins", "Dispenser Size", None),
    "Straws 7.75in": ("dese-pitillos-straws", "7.75 in", None),
    "Straws 10.25in": ("dese-pitillos-straws", "10.25 in", None),
    "Straws": ("dese-pitillos-straws", None, None, T),
    "Plastic Spoons": ("dese-cubiertos-plastic-utensils", "Plastic Spoons", None),
    "Plastic Forks": ("dese-cubiertos-plastic-utensils", "Plastic Forks", None),
    "Plastic Knives": ("dese-cubiertos-plastic-utensils", "Plastic Knives", None),
    "Aluminum Foil": ("dese-papel-aluminio-aluminum-foil", None, None),
    "Foam Cup 6-12oz": ("dese-foam-cups", ["10 oz", "12 oz"], None, T),
    "Foam Cups 24/32oz": ("dese-foam-cups", "24/32 oz", None),
    "Foam Cups": ("dese-foam-cups", None, None, T),
    "Cold Plastic Cups 8-12oz": ("dese-cold-plastic-cups-clear-cup", ["8 oz", "9 oz", "10 oz", "12 oz"], None, T),
    "Cold Plastic Cups 24-32oz": ("dese-cold-plastic-cups-clear-cup", ["24 oz", "32 oz"], None, T),
    "Cold Plastic Cups": ("dese-cold-plastic-cups-clear-cup", None, None, T),
    "Hot Paper Cups 8-12oz": ("dese-hot-paper-cups-coffee-cups", "8–12 oz", None),
    "Hot Paper Cups 24-32oz": ("dese-hot-paper-cups-coffee-cups", "24–32 oz", None),
    "Hot Paper Cups": ("dese-hot-paper-cups-coffee-cups", None, None, T),
    "Foam Lids 6-32oz": ("dese-foam-lids-tapas-dart", None, None),
    "Cold Plastic Lids 8-24oz": ("dese-cold-plastic-lids-tapas-clear-cup", None, None),
    "Hot Paper Lids 8-24oz": ("dese-hot-paper-lids", None, None),
    "Paper Bags 1-60Lb": ("dese-paper-bags", None, None, T),
    "Plastic Bags 1/10": ("dese-shop-bags-plastic-bags", "1/10", None),
    "Plastic Bags 1/8": ("dese-shop-bags-plastic-bags", "1/8", None),
    "Plastic Bags 1/6": ("dese-shop-bags-plastic-bags", "1/6", None),
    "Plastic Bags": ("dese-shop-bags-plastic-bags", None, None, T),
    "Reusable Bags 1/10": ("dese-reusable-bags", "1/10", None),
    "Reusable Bags 1/8": ("dese-reusable-bags", "1/8", None),
    "Reusable Bags": ("dese-reusable-bags", None, None, T),
    "Sugar 25Lb": ("groc-azucar-domino", None, None),
    "Rice 50Lb Bag": ("groc-rice-50-lb-bag", "", None),
    "Salt 50Lb Bag": ("groc-salt-50-lb-bag", "", None),
    "Deli Container 8-32oz": ("dese-deli-container", None, None, T),
    "Deli Container": ("dese-deli-container", None, None, T),
    "Salad Bowl": ("dese-salad-bowl-plastic-bowl", None, None, T),
    "Takeout Container": ("dese-takeout-container", None, None),
    "Chinese Paper Container": ("dese-chinese-paper-box", None, None, T),
    "Chinese Paper Box": ("dese-chinese-paper-box", None, None, T),
    "Black Container 1": ("dese-black-plastic-container", "1 compartimento", None),
    "Black Container 3": ("dese-black-plastic-container", "3 compartimentos", None),
    "Black Plastic Container": "no: el producto tiene versiones de 1 y 3 compartimentos y la foto no dice cuál",
    "Clear Hinged Container": "no: varios códigos de contenedor claro encajan y la leyenda no dice cuál",
    "Aluminum Round Container 7\"": ("dese-aluminum-container", "Round Container 7\"", None),
    "Aluminum Round Container 8\"": ("dese-aluminum-container", "Round Container 8\"", None),
    "Aluminum Round Container 9\"": ("dese-aluminum-container", "Round Container 9\"", None),
    "Aluminum Round Lid 7\"": ("dese-aluminum-container", "Round Lid 7\"", None),
    "Aluminum Round Lid 8\"": ("dese-aluminum-container", "Round Lid 8\"", None),
    "Aluminum Round Lid 9\"": ("dese-aluminum-container", "Round Lid 9\"", None),
    "Aluminum Pan Shallow": ("dese-aluminum-container", "Pan Shallow", None),
    "Shallow Aluminum Pan": ("dese-aluminum-container", "Pan Shallow", None),
    "Aluminum Pan 1/2 Size": ("dese-aluminum-container", "Pan 1/2 Size", None),
    "1/2 Size Aluminum Pan": ("dese-aluminum-container", "Pan 1/2 Size", None),
    "Aluminum Pan Full Size": ("dese-aluminum-container", "Pan Full Size", None),
    "Full size Aluminum Pan": ("dese-aluminum-container", "Pan Full Size", None),
    "Aluminum Pan": "no: hay tres bandejas de aluminio (1/2, completa y baja) y la leyenda no dice cuál",
    "Round Aluminum Bowl": "no: hay tres tamaños de recipiente redondo y la leyenda no dice cuál",
    "Round Aluminum Lid": "no: hay tres tamaños de tapa redonda y la leyenda no dice cuál",
}

def cargar_alias_extra():
    """Alias adicionales sin tocar el script: herramientas/fotos-alias.json {"Leyenda": [sufijo, tamaño, sabor]}."""
    p = os.path.join(RAIZ, "herramientas", "fotos-alias.json")
    if os.path.exists(p):
        with open(p, encoding="utf8") as f:
            return json.load(f)
    return {}

def alias_normalizados(extra):
    out = {}
    for fuente in (ALIAS, extra):
        for k, v in fuente.items():
            pag = None
            if isinstance(k, (tuple, list)):
                pag, k = k
            out[(pag, norm(k))] = tuple(v) if isinstance(v, list) and v and isinstance(v[0], str) and len(v) >= 3 and not isinstance(v, str) else v
    return out

# ---------------------------------------------------------------------------------------------
class Catalogo:
    def __init__(self, productos):
        self.productos = productos
        self.por_sufijo = {p["id"][2:]: p for p in productos}
        nombres = []
        for p in productos:
            base = p["nombre"]
            for n in {norm(base), norm(re.sub(r"\(.*?\)", "", base)), *[norm(m) for m in re.findall(r"\((.*?)\)", base)]}:
                if n:
                    nombres.append((n, p))
        self.nombres = sorted(nombres, key=lambda x: -len(x[0]))
        # códigos de contenedor: una "talla" que solo existe en UN producto identifica la presentación
        self.por_tamano = {}
        for p in productos:
            for v in p["variantes"]:
                self.por_tamano.setdefault(norm(v["tamano"]), []).append((p, v))

    def producto_por_prefijo(self, n):
        for nom, p in self.nombres:
            if n == nom or n.startswith(nom + " "):
                return p, n[len(nom):].strip()
        return None, n

def sabor_ok(v, objetivo):
    """objetivo normalizado ('' = sin sabor/original). Equivalencia: zero ~ zero sugar."""
    s = norm(v["sabor"])
    if objetivo == "":
        return s in ("", "original")
    return s == objetivo or (objetivo == "zero" and s == "zero sugar")

def buscar_alias(alias, pagina, n, resto):
    for pag, k in ((pagina, n), (None, n), (pagina, resto), (None, resto)):
        if (pag, k) in alias:
            return alias[(pag, k)]
    return None

def resolver(cat, caption, pagina, alias):
    """-> (variantes, producto, motivo_si_falla, todas)"""
    n = norm(caption)
    spec, resto = tam_de_texto(n)
    if spec is None and pagina in DEFECTO_PAGINA:
        spec = DEFECTO_PAGINA[pagina]
    dest = buscar_alias(alias, pagina, n, resto)
    if isinstance(dest, tuple) and (dest[1] is not None or (len(dest) > 3 and dest[3])) and n != resto and (pagina, n) not in alias and (None, n) not in alias \
            and tam_de_texto(n)[0] is not None:
        dest = None          # el alias fija un tamaño y la leyenda trae otro distinto: no aplica, se usa la coincidencia normal
    if dest is not None and re.search(r"\d\s*-\s*\d+\s*(oz|lb)", caption, re.I):
        spec = None          # leyenda con rango («8-12oz»): el alias dice a qué presentaciones corresponde
    for _ in range(3):                        # alias que reescribe la leyenda
        if isinstance(dest, str):
            if dest.startswith("no:"):
                return [], None, dest[3:].strip(), False
            resto = norm(dest); dest = buscar_alias(alias, pagina, resto, resto)
        else:
            break
    todas = False
    if dest is not None:
        suf, tam, sab = dest[0], dest[1], dest[2]
        todas = len(dest) > 3 and bool(dest[3])
        prod = cat.por_sufijo.get(suf)
        if not prod:
            return [], None, "el alias apunta a un producto que no existe: " + suf, False
        sabor = None if sab is None else norm(sab)
        cand = prod["variantes"]
        if tam is not None:
            tams = {norm(t) for t in ([tam] if isinstance(tam, str) else tam)}
            cand = [v for v in cand if norm(v["tamano"]) in tams]
            if not cand:
                return [], prod, "el producto no tiene la presentación «%s»" % tam, False
        elif spec is not None:
            cand = [v for v in cand if cumple_tam(v, *(spec if isinstance(spec[0], tuple) else (spec, None)))]
            if not cand:
                return [], prod, "el producto no tiene presentación de ese tamaño", False
        elif len({v["tamano"] for v in cand}) > 1 and not todas:
            return [], prod, "la leyenda no dice el tamaño y el producto tiene varios", False
    else:
        prod, resto_sabor = cat.producto_por_prefijo(resto)
        if not prod:
            # ¿es un código de contenedor que solo existe en un producto? (p. ej. «95HT1R»)
            hits = cat.por_tamano.get(norm(caption), [])
            if len(hits) == 1:
                prod, v = hits[0]
                return [v], prod, "", False
            return [], None, "ningún producto del catálogo coincide con la leyenda", False
        sabor = norm(resto_sabor)
        cand = prod["variantes"]
        if spec is not None:
            cand = [v for v in cand if cumple_tam(v, *(spec if isinstance(spec[0], tuple) else (spec, None)))]
            if not cand:
                return [], prod, "el producto no tiene presentación de ese tamaño", False
        elif len({v["tamano"] for v in cand}) > 1:
            return [], prod, "la leyenda no dice el tamaño y el producto tiene varios (%s)" % ", ".join(sorted(t or "(sin tamaño)" for t in {v["tamano"] for v in cand})), False
    if sabor is not None:
        cand = [v for v in cand if sabor_ok(v, sabor)]
        if not cand:
            return [], prod, "no hay una presentación con el sabor «%s»" % sabor, False
    if len({(v["tamano"], norm(v["sabor"])) for v in cand}) > 1 and not todas:
        return [], prod, "ambigua: encaja con varias presentaciones distintas", False
    return cand, prod, "", todas

def procesar_imagen(png, destino):
    from PIL import Image, ImageChops
    im = Image.open(png).convert("RGB")
    fondo = Image.new("RGB", im.size, (255, 255, 255))
    diff = ImageChops.difference(im, fondo).convert("L").point(lambda x: 255 if x > 12 else 0)
    caja = diff.getbbox()
    if not caja:
        return None, "imagen en blanco"
    m = 3
    caja = (max(0, caja[0] - m), max(0, caja[1] - m), min(im.width, caja[2] + m), min(im.height, caja[3] + m))
    im = im.crop(caja)
    esc = min(1.0, MAX_LADO / max(im.size))
    if esc < 1.0:
        im = im.resize((max(1, round(im.width * esc)), max(1, round(im.height * esc))), Image.LANCZOS)
    for q in (CALIDAD, 62, 55, 48, 40):
        im.save(destino, "WEBP", quality=q, method=6)
        if os.path.getsize(destino) <= OBJETIVO_BYTES:
            break
    return im.size, ""

def emparejar(extraidas, cat, alias):
    """-> {"ok": [(foto, producto, variantes)], "no": [(foto, producto|None, motivo)]}"""
    res = {"ok": [], "no": []}
    for x in extraidas:
        if not x["pdf"].startswith("6ed"):
            pag = 0
        else:
            pag = x["pagina"]
        vs, prod, motivo, todas = resolver(cat, x["leyenda"], pag, alias)
        if vs:
            res["ok"].append((x, prod, vs, todas))
        else:
            res["no"].append((x, prod, motivo))
    return res

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bruto", required=True)
    ap.add_argument("--simular", action="store_true")
    a = ap.parse_args()
    with open(os.path.join(a.bruto, "extraidas.json"), encoding="utf8") as f:
        extraidas = json.load(f)
    cat = Catalogo(cargar_semilla())
    alias = alias_normalizados(cargar_alias_extra())
    r = emparejar(extraidas, cat, alias)

    def area(x):
        return (x["bbox"][2] - x["bbox"][0]) * (x["bbox"][3] - x["bbox"][1])
    # Una presentación solo puede tener UNA foto. Primero las fotos específicas («Foam Cups 16oz»), después las
    # genéricas que representan a varias («Foam Cups»); a igualdad, gana la de origen más grande.
    usados, ok = {}, []
    for x, prod, vs, todas in sorted(r["ok"], key=lambda t: (t[3], -area(t[0]))):
        libres = [v for v in vs if v["id"] not in usados]
        if not libres:
            previo = usados[vs[0]["id"]]
            r["no"].append((x, prod, "duplicada: la presentación ya tiene la foto de «%s» (pág. %d, %s)" % (previo["leyenda"], previo["pagina"], previo["pdf"][:8])))
            continue
        for v in libres:
            usados[v["id"]] = x
        ok.append((x, prod, libres))
    ok.sort(key=lambda t: (t[0]["pdf"], t[0]["pagina"], t[0]["id"]))

    if a.simular:
        for x, prod, vs in ok:
            print("OK  p%d %-34s -> %s | %s" % (x["pagina"], x["leyenda"], prod["nombre"], "; ".join("%s/%s" % (v["tamano"], v["sabor"]) for v in vs)))
        for x, prod, m in r["no"]:
            print("NO  p%d %-34s : %s" % (x["pagina"], x["leyenda"], m))
        print(len(ok), "emparejadas;", len(r["no"]), "sin emparejar")
        return

    dest = os.path.join(RAIZ, CARPETA_FOTOS)
    os.makedirs(dest, exist_ok=True)
    for f in os.listdir(dest):
        if f.endswith(".webp"):
            os.remove(os.path.join(dest, f))
    mapa = {"productos": {}, "variantes": {}, "origen": {}}
    total = 0; cuenta = 0
    pesos = []
    chicas = []
    for x, prod, vs in ok:
        id0 = vs[0]["id"]
        archivo = "%s.webp" % id0
        tam, err = procesar_imagen(x["png"], os.path.join(dest, archivo))
        if err:
            r["no"].append((x, prod, err)); continue
        peso = os.path.getsize(os.path.join(dest, archivo))
        pesos.append(peso); total += peso; cuenta += 1
        if min(tam) < 28:
            chicas.append((x, tam))
        ruta = RUTA_APP + "/" + archivo
        for v in vs:
            mapa["variantes"][v["id"]] = ruta
        mapa["origen"][ruta] = "%s p.%d «%s»" % (x["pdf"], x["pagina"], x["leyenda"])
        mapa.setdefault("_orden", []).append((prod["id"], ruta, vs[0]["id"]))
    # foto del producto = la de su presentación principal: la 1.ª del catálogo (por orden de variantes) que tenga foto
    for p in cat.productos:
        for v in p["variantes"]:
            if v["id"] in mapa["variantes"]:
                mapa["productos"][p["id"]] = mapa["variantes"][v["id"]]
                break
    mapa.pop("_orden", None)
    with open(os.path.join(RAIZ, MANIFIESTO), "w", encoding="utf8") as f:
        json.dump({"productos": dict(sorted(mapa["productos"].items())), "variantes": dict(sorted(mapa["variantes"].items())),
                   "origen": dict(sorted(mapa["origen"].items()))}, f, ensure_ascii=False, indent=1)
        f.write("\n")
    escribir_reporte(r["no"], ok, pesos, chicas, cat)
    print("%d archivos en fotos/ (%.1f KB en total, máx. %.1f KB, media %.1f KB); %d productos y %d variantes con foto; %d sin emparejar" % (
        cuenta, total / 1024, max(pesos) / 1024, total / 1024 / max(1, cuenta), len(mapa["productos"]), len(mapa["variantes"]), len([t for t in r["no"] if not t[2].startswith("duplicada")])))

def escribir_reporte(no, ok, pesos, chicas, cat):
    L = ["# Fotos sin emparejar", "",
         "Generado por `herramientas/emparejar-fotos.py`. Estas fotos de los catálogos PDF **no** se usan en la app porque no se pudieron",
         "asociar con confianza a una presentación del catálogo (o porque la leyenda describe otra cosa). Para usarlas: agregar la leyenda",
         "a `ALIAS` (o a `herramientas/fotos-alias.json`) con el producto/tamaño/sabor correcto y volver a correr el script.", "",
         "Emparejadas: **%d** fotos. Sin emparejar: **%d**." % (len(ok), len(no)), ""]
    dup = [t for t in no if t[2].startswith("duplicada")]
    no = [t for t in no if not t[2].startswith("duplicada")]
    L[-2:] = ["Emparejadas: **%d** fotos. Sin emparejar: **%d**. Repetidas (otra foto ya cubre esa presentación, se usó la de mayor resolución): **%d**." % (len(ok), len(no), len(dup)), ""]
    por = {}
    for x, prod, m in no:
        por.setdefault(x["pdf"], []).append((x, prod, m))
    for pdf, items in por.items():
        L += ["## " + pdf, "", "| Pág. | Sección | Leyenda | Motivo |", "|---|---|---|---|"]
        for x, prod, m in sorted(items, key=lambda t: (t[0]["pagina"], t[0].get("num") or 0, t[0]["leyenda"])):
            L.append("| %d | %s | %s | %s |" % (x["pagina"], x["seccion"].replace("|", "/"), x["leyenda"].replace("|", "/"), m.replace("|", "/")))
        L.append("")
    if dup:
        L += ["## Repetidas entre catálogos (no son un problema)", ""]
        for x, prod, m in sorted(dup, key=lambda t: (t[0]["pdf"], t[0]["pagina"])):
            L.append("- %s p.%d «%s»: %s" % (x["pdf"][:8], x["pagina"], x["leyenda"], m))
        L.append("")
    L += ["## 09ac590f-La_Popular_1_Hoja_V.2_5.pdf (hoja de 2 páginas)", "",
          "No se extrajo nada: sus fotos son de **grupos de sabores** («Coke flavors can», «Pepsi flavors 2L»…), con la lista de sabores al lado y sin",
          "una leyenda por producto. Una foto así no corresponde a una sola presentación, y asignarla a una sería inventar la asociación.", ""]
    if chicas:
        L += ["## Fotos usadas pero de baja resolución (< 28 px de lado)", ""]
        for x, tam in chicas:
            L.append("- %s (pág. %d): %dx%d px" % (x["leyenda"], x["pagina"], tam[0], tam[1]))
        L.append("")
    with open(os.path.join(RAIZ, "datos", "fotos_sin_emparejar.md"), "w", encoding="utf8") as f:
        f.write("\n".join(L) + "\n")

if __name__ == "__main__":
    main()
