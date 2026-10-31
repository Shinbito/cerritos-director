"""Hojas de 4 vistas previas (2x2) en el orden del proyecto de Label Studio, para que Claude las revise.

Uso: python hojas.py lote_02_noche DESDE CUANTAS   -> _revision_local/hojas/<lote>_NNN.jpg
"""
import os, re, sys
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)

lote, desde, cuantas = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
carpeta = os.path.join(RAIZ, lote)
orden = []
for linea in open(os.path.join(carpeta, "revisar_primero.txt"), encoding="utf-8"):
    m = re.match(r"\s*\d+\s+(\S+\.jpg)(\s+\(revisada\))?", linea)
    if m and not m.group(2):
        orden.append(m.group(1))
orden += sorted(f for f in os.listdir(carpeta) if f.endswith(".jpg") and f not in orden)
salida = os.path.join(AQUI, "hojas")
os.makedirs(salida, exist_ok=True)
sel = orden[desde:desde + cuantas]
for k in range(0, len(sel), 4):
    hoja = np.zeros((1080, 1920, 3), np.uint8)
    for i, f in enumerate(sel[k:k + 4]):
        img = cv2.resize(cv2.imread(os.path.join(carpeta, "vistas_previas", f)), (960, 540), interpolation=cv2.INTER_AREA)
        cv2.putText(img, f"{desde + k + i}: {f[:-4]}", (10, 530), 0, 0.8, (0, 0, 0), 5)
        cv2.putText(img, f"{desde + k + i}: {f[:-4]}", (10, 530), 0, 0.8, (255, 255, 255), 2)
        hoja[540 * (i // 2):540 * (i // 2 + 1), 960 * (i % 2):960 * (i % 2 + 1)] = img
    ruta = os.path.join(salida, f"{lote}_{desde + k:03d}.jpg")
    cv2.imwrite(ruta, hoja, [cv2.IMWRITE_JPEG_QUALITY, 85])
    print(ruta)
