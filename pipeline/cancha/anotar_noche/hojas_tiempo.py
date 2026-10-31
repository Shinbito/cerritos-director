"""Ayuda para buscar cuadros semilla: hojas de miniaturas cada N segundos (sin nada encima) para ver
hacia donde mira la camara (arco izquierdo / derecho) y que tan visibles son las lineas.

Uso: python hojas_tiempo.py NOMBRE [--cada 30] [--desde 0] [--hasta 99999] [--prefijo t]
Escribe _trabajo/NOMBRE/revision/PREFIJO_XX.jpg (20 miniaturas de 384x216 por hoja, 4 x 5).
"""
import argparse, os
import cv2
import numpy as np

from base import leer_chico, cuadros_chicos, info_trabajo, carpeta_trabajo

ap = argparse.ArgumentParser()
ap.add_argument("nombre")
ap.add_argument("--cada", type=float, default=30)
ap.add_argument("--desde", type=float, default=0)
ap.add_argument("--hasta", type=float, default=1e9)
ap.add_argument("--prefijo", default="t")
a = ap.parse_args()
info = info_trabajo(a.nombre)
fps = info["fps"]
frs = cuadros_chicos(a.nombre)
elegidos, prox = [], a.desde
for fr in frs:
    s = fr / fps
    if s >= prox and s < a.hasta:
        elegidos.append(fr)
        prox = s + a.cada
d = os.path.join(carpeta_trabajo(a.nombre), "revision")
os.makedirs(d, exist_ok=True)
for k in range(0, len(elegidos), 20):
    hoja = np.zeros((216 * 5, 384 * 4, 3), np.uint8)
    for i, fr in enumerate(elegidos[k:k + 20]):
        m = cv2.resize(leer_chico(a.nombre, fr), (384, 216), interpolation=cv2.INTER_AREA)
        cv2.putText(m, f"{fr} ({fr / fps:.0f}s)", (6, 208), 0, 0.6, (0, 0, 0), 4)
        cv2.putText(m, f"{fr} ({fr / fps:.0f}s)", (6, 208), 0, 0.6, (0, 255, 255), 1)
        hoja[216 * (i // 4):216 * (i // 4 + 1), 384 * (i % 4):384 * (i % 4 + 1)] = m
    r = os.path.join(d, f"{a.prefijo}_{k // 20:02d}.jpg")
    cv2.imwrite(r, hoja, [cv2.IMWRITE_JPEG_QUALITY, 80])
    print(r)
