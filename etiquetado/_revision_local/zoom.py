"""Recorte de una imagen del lote a resolucion completa, con las cajas numeradas (como numerar.py).

Uso: python zoom.py lote_02_noche ARCHIVO.jpg x0 y0 x1 y1   (pixeles de la imagen 1920x1080)
     -> _revision_local/hojas_num/zoom.jpg (agrandado a 1280 de ancho)
"""
import json, os, sys
import cv2

from numerar import AQUI, RAIZ, COLOR, CORTO

lote, f = sys.argv[1], sys.argv[2]
x0, y0, x1, y1 = (int(v) for v in sys.argv[3:7])
carpeta = os.path.join(RAIZ, lote)
coco = json.load(open(os.path.join(carpeta, "_annotations.coco.json"), encoding="utf-8"))
cats = {k["id"]: k["name"] for k in coco["categories"]}
im = next(i for i in coco["images"] if i["file_name"] == f)
img = cv2.imread(os.path.join(carpeta, f))
for j, an in enumerate(a for a in coco["annotations"] if a["image_id"] == im["id"]):
    cl = cats[an["category_id"]]
    x, y, w, h = an["bbox"]
    c = COLOR.get(cl, (255, 0, 255))
    cv2.rectangle(img, (int(x), int(y)), (int(x + w), int(y + h)), c, 1)
    cv2.putText(img, f"{j}{CORTO.get(cl, cl)}", (int(x) + 2, int(y) + 14), 0, 0.5, c, 1, cv2.LINE_AA)
rec = img[y0:y1, x0:x1]
esc = 1280 / rec.shape[1]
rec = cv2.resize(rec, (1280, int(rec.shape[0] * esc)), interpolation=cv2.INTER_CUBIC)
cv2.imwrite(os.path.join(AQUI, "hojas_num", "zoom.jpg"), rec, [cv2.IMWRITE_JPEG_QUALITY, 90])
print("zoom.jpg", rec.shape)
