"""Lista las cajas de una imagen (indice, clase, x, y, ancho, alto en pixeles 1920x1080).

Uso: python listar.py LOTE ARCHIVO_o_#N
"""
import json, os, sys

from numerar import carpeta_lote, orden_lote

lote, f = sys.argv[1], sys.argv[2]
if f.startswith("#"):
    f = orden_lote(lote)[int(f[1:])]
coco = json.load(open(os.path.join(carpeta_lote(lote), "_annotations.coco.json"), encoding="utf-8"))
cats = {k["id"]: k["name"] for k in coco["categories"]}
im = next(i for i in coco["images"] if i["file_name"] == f)
ex, ey = 1920 / im["width"], 1080 / im["height"]
print(f)
for j, an in enumerate(a for a in coco["annotations"] if a["image_id"] == im["id"]):
    x, y, w, h = an["bbox"]
    print(f"{j:3d} {cats[an['category_id']]:11s} x={x * ex:5.0f} y={y * ey:5.0f} w={w * ex:4.0f} h={h * ey:4.0f} pie={(y + h) * ey:5.0f}")
