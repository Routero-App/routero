#!/usr/bin/env python3
"""
pruebas/prueba_emparejar.py — lógica de emparejamiento de fotos (herramientas/emparejar-fotos.py).
No necesita PDFs ni Pillow: prueba resolver() con leyendas sueltas contra la semilla real.
Uso: python3 pruebas/prueba_emparejar.py
"""
import importlib.util, os, sys

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
spec = importlib.util.spec_from_file_location("emp", os.path.join(RAIZ, "herramientas", "emparejar-fotos.py"))
emp = importlib.util.module_from_spec(spec); spec.loader.exec_module(emp)

cat = emp.Catalogo(emp.cargar_semilla())
alias = emp.alias_normalizados({})
ok = mal = 0

def destino(leyenda, pagina=0):
    vs, prod, motivo, todas = emp.resolver(cat, leyenda, pagina, alias)
    return sorted("%s|%s|%s" % (prod["id"][2:], v["tamano"], v["sabor"]) for v in vs), motivo

def prueba(nombre, leyenda, pagina, esperado=None, motivo=None):
    global ok, mal
    d, m = destino(leyenda, pagina)
    bien = (d == esperado) if esperado is not None else (not d and (motivo is None or motivo in m))
    if bien:
        ok += 1; print("✓ " + nombre)
    else:
        mal += 1; print("✗ %s\n    → %r %r" % (nombre, d, m))

# casos difíciles con alias
prueba("Dr. P. St/Cream → Dr Pepper Strawberries & Cream (lata 12 oz, por la página)", "Dr. P. St/Cream", 2, ["soda-dr-pepper|Latas 12 oz|Strawberries & Cream"])
prueba("MM Lemonade → Minute Maid", "MM Lemonade", 2, ["jugo-minute-maid|Latas 12 oz|Lemonade"])
prueba("el mismo texto en otra sección toma otro tamaño (20 oz)", "MM Lemonade", 3, ["jugo-minute-maid|20 oz|Lemonade"])
prueba("sin presentación en el catálogo: no se inventa (MM 2 L)", "MM Lemonade", 5, motivo="no tiene Minute Maid")
prueba("Coke Zero → Coca-Cola Zero", "Coke Zero", 2, ["soda-coca-cola|Latas 12 oz|Zero"])
prueba("Mt Dew → Mountain Dew (2 L por la página)", "Mt Dew", 5, ["soda-mountain-dew|Botellas 2 L|Original"])
prueba("tamaño en la leyenda manda sobre la página (Pepsi 1L)", "Diet Pepsi 1L", 4, ["soda-pepsi|Botellas 1 L|Diet"])
prueba("16oz ~ 16.9 oz (Deer Park)", "Deer Park 16oz", 7, ["agua-deer-park|16.9 oz|"])
prueba("24oz ~ 23.7 oz (Smart Water)", "Smart Water 24oz", 7, ["agua-smart-water|23.7 oz|"])
prueba("Mexican Coke → vidrio mexicano", "Mexican Coke", 6, ["soda-coca-cola|Vidrio 12 oz (Mexicana)|Original"])
prueba("código de contenedor único (95HT1R)", "95HT1R", 10, ["dese-foam-container-ht|95HT1R|"])
prueba("producto con paréntesis en el nombre (Cold Plastic Cups 16oz)", "Cold Plastic Cups 16oz", 9, ["dese-cold-plastic-cups-clear-cup|16 oz|"])
prueba("«todas»: Twix Caramel sirve a 20 y 36 ct", "Twix Caramel", 8, ["dulc-twix|20 ct|Caramel", "dulc-twix|36 ct|Caramel"])
# lo dudoso NO se asocia
prueba("sin tamaño y con varios: no se asocia (Day's Cola, pág. 6)", "Day’s Cola", 6, motivo="no dice el tamaño")
prueba("alias «no:» deja la foto fuera (Gatorade sin sabor)", "Gatorade 20oz", 4, motivo="no dice el sabor")
prueba("Wrigley's (5 sabores, la foto no dice cuál)", "Wrigley’s", 8, motivo="5 sabores")
prueba("leyenda desconocida: no se asocia", "Producto Inventado XYZ", 8, motivo="ningún producto")
prueba("sabor que no existe: no se asocia", "Pepsi Cherry 1L", 4, motivo="sabor")

print("\n%d ✓   %d ✗" % (ok, mal))
sys.exit(1 if mal else 0)
