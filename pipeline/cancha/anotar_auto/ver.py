"""Ayuda para mirar: recorte de la imagen GRANDE con marcas en coordenadas de la imagen CHICA (960x540).

Uso: python ver.py NOMBRE CUADRO x0 y0 x1 y1 [--masc]   (x0..y1 en coordenadas chicas)
Escribe _trabajo/NOMBRE/semillas/CUADRO_ver.jpg
"""
import argparse, os
import cv2
import numpy as np

from base import leer_grande, leer_chico, carpeta_trabajo, lineas, info_trabajo

ap = argparse.ArgumentParser()
ap.add_argument("nombre")
ap.add_argument("cuadro", type=int)
ap.add_argument("caja", nargs=4, type=int)
ap.add_argument("--masc", action="store_true")
a = ap.parse_args()

img = leer_grande(a.nombre, a.cuadro)
if img is None:
    img = cv2.resize(leer_chico(a.nombre, a.cuadro), (1920, 1080), interpolation=cv2.INTER_CUBIC)
if a.masc:
    L = lineas(img, info_trabajo(a.nombre)["marcador"])
    img = (img * 0.5).astype(np.uint8)
    img[L["esq"] > 0] = (0, 255, 0)
x0, y0, x1, y1 = [2 * v for v in a.caja]
rec = img[y0:y1, x0:x1].copy()
for x in range((x0 // 20 + 1) * 20, x1, 20):  # marcas cada 10 px chicos
    largo = 16 if x % 100 == 0 else 7
    cv2.line(rec, (x - x0, 0), (x - x0, largo), (255, 255, 0), 1)
    cv2.line(rec, (x - x0, y1 - y0 - largo), (x - x0, y1 - y0), (255, 255, 0), 1)
    if x % 100 == 0:
        cv2.putText(rec, str(x // 2), (x - x0 + 2, 28), 0, 0.5, (255, 255, 0), 1)
for y in range((y0 // 20 + 1) * 20, y1, 20):
    largo = 16 if y % 100 == 0 else 7
    cv2.line(rec, (0, y - y0), (largo, y - y0), (255, 255, 0), 1)
    cv2.line(rec, (x1 - x0 - largo, y - y0), (x1 - x0, y - y0), (255, 255, 0), 1)
    if y % 100 == 0:
        cv2.putText(rec, str(y // 2), (20, y - y0 + 5), 0, 0.5, (255, 255, 0), 1)
for x in range((x0 // 100 + 1) * 100, x1, 100):
    for y in range((y0 // 100 + 1) * 100, y1, 100):
        cv2.circle(rec, (x - x0, y - y0), 2, (255, 255, 0), -1)
cv2.imwrite(os.path.join(carpeta_trabajo(a.nombre), "semillas", f"{a.cuadro:06d}_ver.jpg"), rec,
            [cv2.IMWRITE_JPEG_QUALITY, 90])
