"""Estandarizacion de TODO el dataset con etiquetado/REGLAS.md (segunda pasada sobre los lotes ya revisados).

Trabaja sobre etiquetado/<lote>_revisado/ (las imagenes no estan copiadas ahi: file_name apunta a la original).
Uso: python estandar.py hojas  LOTE              -> _estandar/hojas/<LOTE>_NNN.jpg (4 imagenes por hoja, todas)
     python estandar.py listar LOTE N            -> coordenadas de las cajas de la imagen #N
     python estandar.py aplicar LOTE             -> etiquetado/<LOTE>_estandar/ (COCO) con _estandar/correcciones_<LOTE>.json
LOTE: lote_01, lote_02_noche, lote_03_dia, dataset_train, dataset_valid, dataset_test (sin "_revisado").
correcciones_<LOTE>.json: {"#N": {"clase": {"3": "banca"}, "borrar": [5], "agregar": [[x, y, w, h, "balon"]]}, "#M": {"ok": true}}
(x, y, w, h en pixeles de una imagen 1920x1080; se escalan al tamano real). Mismo formato que correcciones.json.
"""
import json, os, sys

import cv2
import numpy as np

from numerar import AQUI, RAIZ, COLOR, CORTO

TRABAJO = os.path.join(AQUI, "_estandar")


def cargar(lote):
    d = os.path.join(RAIZ, f"{lote}_revisado")
    coco = json.load(open(os.path.join(d, "_annotations.coco.json"), encoding="utf-8"))
    cats = {k["id"]: k["name"] for k in coco["categories"]}
    cajas = {}
    for an in coco["annotations"]:
        cajas.setdefault(an["image_id"], []).append(an)
    return d, coco, cats, cajas


def hojas(lote, por_hoja=4):
    d, coco, cats, cajas = cargar(lote)
    salida = os.path.join(TRABAJO, "hojas")
    os.makedirs(salida, exist_ok=True)
    cols, w, h = 2, 960, 540
    filas = (por_hoja + cols - 1) // cols
    ims = coco["images"]
    for k in range(0, len(ims), por_hoja):
        hoja = np.zeros((h * filas, w * cols, 3), np.uint8)
        for i, im in enumerate(ims[k:k + por_hoja]):
            img = cv2.imread(os.path.normpath(os.path.join(d, im["file_name"])))
            ex, ey = w / img.shape[1], h / img.shape[0]  # las de Roboflow son 512x512: se estiran a 16:9
            img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)
            for j, an in enumerate(cajas.get(im["id"], [])):
                cl = cats[an["category_id"]]
                x, y, bw, bh = (v * e for v, e in zip(an["bbox"], (ex, ey, ex, ey)))
                c = COLOR.get(cl, (255, 0, 255))
                cv2.rectangle(img, (int(x), int(y)), (int(x + bw), int(y + bh)), c, 2)
                txt = f"{j}{CORTO.get(cl, cl)}"
                (tw, th), _ = cv2.getTextSize(txt, 0, 0.5, 1)
                ty = int(y) - 2 if y > th + 4 else int(y + th + 2)
                cv2.rectangle(img, (int(x), ty - th - 2), (int(x) + tw + 2, ty + 2), (0, 0, 0), -1)
                cv2.putText(img, txt, (int(x) + 1, ty), 0, 0.5, c, 1, cv2.LINE_AA)
            nombre = os.path.basename(im["file_name"])[:-4]
            nombre = nombre if len(nombre) < 60 else nombre[:40] + "..."
            for grosor, color in ((4, (0, 0, 0)), (2, (255, 255, 255))):
                cv2.putText(img, f"{k + i}: {nombre}", (8, h - 10), 0, 0.7, color, grosor)
            hoja[h * (i // cols):h * (i // cols + 1), w * (i % cols):w * (i % cols + 1)] = img
        cv2.imwrite(os.path.join(salida, f"{lote}_{k:03d}.jpg"), hoja, [cv2.IMWRITE_JPEG_QUALITY, 88])
    print(f"{lote}: {len(ims)} imagenes, {(len(ims) + por_hoja - 1) // por_hoja} hojas en {salida}")


def listar(lote, n):
    d, coco, cats, cajas = cargar(lote)
    im = coco["images"][int(str(n).lstrip("#"))]
    ex, ey = 1920 / im["width"], 1080 / im["height"]
    print(os.path.basename(im["file_name"]), "(coordenadas en 1920x1080)")
    for j, an in enumerate(cajas.get(im["id"], [])):
        x, y, w, h = an["bbox"]
        print(f"  {j:2d} {cats[an['category_id']]:<11} x={x * ex:5.0f} y={y * ey:5.0f} w={w * ex:4.0f} h={h * ey:4.0f}")


def aplicar(lote):
    d, coco, cats, cajas = cargar(lote)
    corr = json.load(open(os.path.join(TRABAJO, f"correcciones_{lote}.json"), encoding="utf-8"))
    cid = {v: k for k, v in cats.items()}
    destino = os.path.join(RAIZ, f"{lote}_estandar")
    os.makedirs(destino, exist_ok=True)
    imgs, anns, cambios, faltan = [], [], {"clase": 0, "borrar": 0, "agregar": 0}, 0
    for n, im in enumerate(coco["images"]):
        c = corr.get(f"#{n}")
        faltan += c is None
        c = c or {}
        nuevo = dict(im, id=len(imgs), file_name=os.path.relpath(os.path.normpath(os.path.join(d, im["file_name"])),
                                                                   destino).replace("\\", "/"))
        imgs.append(nuevo)
        borrar = set(c.get("borrar", []))
        for j, an in enumerate(cajas.get(im["id"], [])):
            if j in borrar:
                cambios["borrar"] += 1
                continue
            cl = c.get("clase", {}).get(str(j), cats[an["category_id"]])
            cambios["clase"] += cl != cats[an["category_id"]]
            anns.append(dict(an, id=len(anns), image_id=nuevo["id"], category_id=cid[cl]))
        ex, ey = im["width"] / 1920, im["height"] / 1080
        for x, y, w, h, cl in c.get("agregar", []):
            bb = [round(x * ex, 1), round(y * ey, 1), round(w * ex, 1), round(h * ey, 1)]
            anns.append({"id": len(anns), "image_id": nuevo["id"], "category_id": cid[cl], "bbox": bb,
                         "area": round(bb[2] * bb[3], 1), "iscrowd": 0, "segmentation": []})
            cambios["agregar"] += 1
    json.dump(dict(coco, images=imgs, annotations=anns), open(os.path.join(destino, "_annotations.coco.json"), "w",
                                                              encoding="utf-8"), ensure_ascii=False)
    print(f"{lote}_estandar: {len(imgs)} imagenes, {len(anns)} cajas; cambios {cambios}; sin revisar {faltan}")


if __name__ == "__main__":
    orden, lote = sys.argv[1], sys.argv[2]
    {"hojas": lambda: hojas(lote), "listar": lambda: listar(lote, sys.argv[3]), "aplicar": lambda: aplicar(lote)}[orden]()
