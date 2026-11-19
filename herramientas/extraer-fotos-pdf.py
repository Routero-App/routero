#!/usr/bin/env python3
"""
herramientas/extraer-fotos-pdf.py
Paso 1 del flujo de fotos de producto: lee los catálogos PDF, saca cada imagen con su posición,
la empareja con su leyenda y con el título de sección, y escribe un JSON intermedio + los recortes
en bruto (PNG) en una carpeta temporal. NO toca el repositorio; el paso 2 (emparejar-fotos.py)
decide a qué producto va cada foto.

Uso:
  python3 herramientas/extraer-fotos-pdf.py --salida /tmp/fotos-bruto  PDF1 PDF2 PDF3 ...
Requiere:  pip install pymupdf pillow
"""
import argparse, json, os, re, sys, warnings
warnings.filterwarnings("ignore")
import fitz  # PyMuPDF

DPI = 300          # los recortes se renderizan a buena resolución; el paso 2 los reduce

def lineas(pagina):
    """Líneas de texto con bbox y tamaño de letra (las leyendas vienen varias por bloque)."""
    out = []
    for b in pagina.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            t = "".join(s["text"] for s in l["spans"]).strip()
            if not t:
                continue
            tam = max(s["size"] for s in l["spans"])
            out.append({"t": t, "bbox": list(l["bbox"]), "tam": round(tam, 1)})
    return out

def imagenes(pagina):
    """Imágenes visibles (no el logo ni fondos): bbox en puntos de la página."""
    W, H = pagina.rect.width, pagina.rect.height
    vistos, res = set(), []
    for info in pagina.get_image_info(xrefs=True):
        x0, y0, x1, y1 = info["bbox"]
        w, h = x1 - x0, y1 - y0
        if w < 18 or h < 18:                       # puntos decorativos
            continue
        if w > W * 0.8 and h > H * 0.8:            # fondo de página
            continue
        clave = (info["xref"], round(x0), round(y0))
        if clave in vistos:
            continue
        vistos.add(clave)
        res.append({"xref": info["xref"], "bbox": [x0, y0, x1, y1]})
    return res

def renderizar(pagina, bbox, ruta):
    clip = fitz.Rect(*bbox)
    pix = pagina.get_pixmap(clip=clip, dpi=DPI, alpha=False)   # fondo blanco si la imagen era transparente
    pix.save(ruta)

NUM = re.compile(r"^\s*(\d+)\s*[·.\-]\s*(.*)$")

def leyendas_debajo(lns, imgs, pagina):
    """Catálogo A4: foto con la leyenda centrada debajo ('12 · Fanta Pineapple').
    Una leyenda larga puede partirse en dos líneas (la 2.ª sin número, pegada a la 1.ª)."""
    anclas = [l for l in lns if NUM.match(l["t"]) and l["bbox"][1] > 90]
    res = {}
    for i, im in enumerate(imgs):
        x0, y0, x1, y1 = im["bbox"]; cx = (x0 + x1) / 2
        mejor = None
        for a in anclas:
            ax = (a["bbox"][0] + a["bbox"][2]) / 2
            dy = a["bbox"][1] - y1
            if dy <= 40 and a["bbox"][1] > (y0 + y1) / 2 and abs(ax - cx) <= 45:
                if mejor is None or dy < mejor[0]:
                    mejor = (dy, a)
        if not mejor:
            continue
        a = mejor[1]; txt = a["t"]
        grupo = a["t"]
        # continuación: línea sin número justo debajo, centrada con la misma imagen
        for l in lns:
            if NUM.match(l["t"]) or l is a:
                continue
            lx = (l["bbox"][0] + l["bbox"][2]) / 2
            if 0 < l["bbox"][1] - a["bbox"][3] < 6 and abs(lx - cx) <= 45 and l["bbox"][1] > 90:
                txt += " " + l["t"]
        m = NUM.match(txt)
        res[i] = {"num": int(m.group(1)), "leyenda": re.sub(r"\s+", " ", m.group(2)).strip(), "ancla": grupo, "corte_y": a["bbox"][1]}
    return res

def leyendas_derecha(lns, imgs, pagina):
    """Menú de plásticos (diapositivas): foto a la izquierda y, a su derecha, el nombre en la
    línea de letra más grande de la tarjeta; debajo, 'Price: ___' y tallas."""
    res = {}
    for i, im in enumerate(imgs):
        x0, y0, x1, y1 = im["bbox"]
        cand = [l for l in lns
                if l["bbox"][0] >= (x0 + x1) / 2 and l["bbox"][0] <= x1 + 400
                and y0 - 40 <= (l["bbox"][1] + l["bbox"][3]) / 2 <= y1 + 40
                and not l["t"].lower().startswith("price") and l["tam"] >= 10]
        if not cand:
            continue
        mx = max(c["tam"] for c in cand)
        nombre = [c for c in cand if abs(c["tam"] - mx) < 0.6]
        nombre.sort(key=lambda c: c["bbox"][1])
        todos = [l for l in lns if l["bbox"][0] >= (x0 + x1) / 2 and l["bbox"][0] <= x1 + 400 and y0 - 40 <= (l["bbox"][1] + l["bbox"][3]) / 2 <= y1 + 40]
        res[i] = {"num": None, "leyenda": " ".join(c["t"] for c in nombre), "corte_x": min(l["bbox"][0] for l in todos)}
    return res

def procesar(pdf, salida):
    doc = fitz.open(pdf)
    base = os.path.basename(pdf)
    plasticos = doc[0].rect.width > 1000
    out = []
    for n, pag in enumerate(doc):
        lns = lineas(pag)
        imgs = imagenes(pag)
        if plasticos:
            tam_max = max([l["tam"] for l in lns if l["bbox"][1] < 200] or [0])
            titulo = " ".join(l["t"] for l in lns if l["tam"] >= tam_max - 0.5 and l["bbox"][1] < 200)
            ley = leyendas_derecha(lns, imgs, pag)
        else:
            tit = [l for l in lns if 60 < l["bbox"][1] < 100 and l["tam"] >= 11]
            titulo = " / ".join(l["t"] for l in sorted(tit, key=lambda l: l["bbox"][0]))
            ley = leyendas_debajo(lns, imgs, pag)
        # varias imágenes bajo la misma leyenda (p. ej. dos bolsas) se unen en UNA foto
        grupos = {}
        for i in sorted(ley):
            clave = ley[i].get("ancla") or ("i%d" % i)
            grupos.setdefault(clave, []).append(i)
        for clave, idx in grupos.items():
            if len(idx) > 1:
                bs = [imgs[j]["bbox"] for j in idx]
                imgs[idx[0]]["bbox"] = [min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs)]
                for j in idx[1:]:
                    del ley[j]
        for i, im in enumerate(imgs):
            if i not in ley:
                continue            # sin leyenda (logo, adornos): no es una foto de producto
            if ley[i].get("corte_y"):            # el cuadro de la imagen puede pisar la leyenda: se recorta justo encima del texto
                im["bbox"][3] = min(im["bbox"][3], ley[i]["corte_y"] - 0.5)
            if ley[i].get("corte_x"):            # menú de plásticos: el cuadro de la foto puede pisar el texto de su derecha
                im["bbox"][2] = min(im["bbox"][2], ley[i]["corte_x"] - 0.5)
            id_ = "%s-p%02d-%02d" % (re.sub(r"[^A-Za-z0-9]+", "", base)[:12], n + 1, i)
            ruta = os.path.join(salida, id_ + ".png")
            renderizar(pag, im["bbox"], ruta)
            out.append({"id": id_, "pdf": base, "pagina": n + 1, "seccion": titulo, "leyenda": ley[i]["leyenda"],
                        "num": ley[i]["num"], "bbox": [round(v, 1) for v in im["bbox"]], "png": ruta})
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--salida", required=True)
    ap.add_argument("pdfs", nargs="+")
    a = ap.parse_args()
    os.makedirs(a.salida, exist_ok=True)
    todo = []
    for p in a.pdfs:
        r = procesar(p, a.salida)
        print("%s: %d fotos con leyenda" % (os.path.basename(p), len(r)), file=sys.stderr)
        todo += r
    with open(os.path.join(a.salida, "extraidas.json"), "w", encoding="utf8") as f:
        json.dump(todo, f, ensure_ascii=False, indent=1)

if __name__ == "__main__":
    main()
