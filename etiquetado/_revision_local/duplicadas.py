"""Cajas duplicadas (misma persona marcada dos veces): mismo tipo (persona/balon) e IoU >= 0.7.

Uso: python duplicadas.py LOTE   -> imprime {archivo: [indices a borrar]} para pegar en correcciones.json
De cada par se borra la caja mas chica (o la segunda si son iguales). Persona con persona aunque la clase
difiera (si difiere, se avisa: hay que mirar cual clase es la buena).
"""
import json, os, sys
import numpy as np

from numerar import carpeta_lote

lote = sys.argv[1]
coco = json.load(open(os.path.join(carpeta_lote(lote), "_annotations.coco.json"), encoding="utf-8"))
cats = {k["id"]: k["name"] for k in coco["categories"]}
cajas = {}
for an in coco["annotations"]:
    cajas.setdefault(an["image_id"], []).append(an)
salida, avisos = {}, []
for im in coco["images"]:
    lista = cajas.get(im["id"], [])
    borrar = set()
    for i in range(len(lista)):
        for j in range(i + 1, len(lista)):
            if i in borrar or j in borrar:
                continue
            ci, cj = cats[lista[i]["category_id"]], cats[lista[j]["category_id"]]
            if (ci == "balon") != (cj == "balon"):
                continue
            x1, y1, w1, h1 = lista[i]["bbox"]
            x2, y2, w2, h2 = lista[j]["bbox"]
            iw = max(0, min(x1 + w1, x2 + w2) - max(x1, x2))
            ih = max(0, min(y1 + h1, y2 + h2) - max(y1, y2))
            inter = iw * ih
            iou = inter / (w1 * h1 + w2 * h2 - inter + 1e-9)
            if iou >= 0.7:
                chica = j if w2 * h2 <= w1 * h1 else i
                borrar.add(chica)
                if ci != cj:
                    avisos.append(f"{im['file_name']}: cajas {i} ({ci}) y {j} ({cj}) duplicadas con distinta clase")
    if borrar:
        salida[im["file_name"]] = sorted(borrar)
print(json.dumps(salida, ensure_ascii=False))
print(f"# {sum(len(v) for v in salida.values())} duplicadas en {len(salida)} imagenes", file=sys.stderr)
for a in avisos:
    print("# " + a, file=sys.stderr)
