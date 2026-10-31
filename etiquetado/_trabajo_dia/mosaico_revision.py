"""Mosaicos para revisar a mano las vistas de revision/ (cajas con su numero fijo).

  python mosaico_revision.py salida_prefijo img1.jpg img2.jpg ...

Recorta cada imagen a la franja donde hay cajas (de lado a lado) y apila varias hasta ~1500 px de alto.
Escribe salida_prefijo_00.jpg, _01.jpg, ...
"""
import json, os, sys
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))


def franja(ar):
    coco = json.load(open(os.path.join(AQUI, "..", "lote_02_noche", "_annotations.coco.json"), encoding="utf-8"))
    return coco


def main():
    prefijo, archivos = sys.argv[1], sys.argv[2:]
    coco = json.load(open(os.path.join(AQUI, "..", "lote_02_noche", "_annotations.coco.json"), encoding="utf-8"))
    id_de = {im["file_name"]: im["id"] for im in coco["images"]}
    cajas = {}
    for a in coco["annotations"]:
        cajas.setdefault(a["image_id"], []).append(a["bbox"])
    trozos, alto, k = [], 0, 0
    def guardar():
        nonlocal trozos, alto, k
        if trozos:
            cv2.imwrite(f"{prefijo}_{k:02d}.jpg", np.vstack(trozos), [cv2.IMWRITE_JPEG_QUALITY, 82])
            k += 1
        trozos, alto = [], 0
    for ar in archivos:
        im = cv2.imread(os.path.join(AQUI, "revision", ar))
        bb = cajas.get(id_de.get(ar), [])
        y1 = max(0, int(min([b[1] for b in bb], default=0)) - 40)
        y2 = min(im.shape[0], int(max([b[1] + b[3] for b in bb], default=1080)) + 10)
        if y2 - y1 < 300:
            y2 = min(im.shape[0], y1 + 300)
        t = im[y1:y2].copy()
        cv2.putText(t, f"{ar}  (y {y1}-{y2})", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 0, 0), 5)
        cv2.putText(t, f"{ar}  (y {y1}-{y2})", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 255), 2)
        t = cv2.copyMakeBorder(t, 0, 6, 0, 0, cv2.BORDER_CONSTANT, value=(255, 255, 255))
        if alto + t.shape[0] > 1700:
            guardar()
        trozos.append(t)
        alto += t.shape[0]
    guardar()


if __name__ == "__main__":
    main()
