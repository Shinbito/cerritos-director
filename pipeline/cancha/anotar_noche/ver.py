"""Ayuda para mirar y etiquetar semillas: recorte de la imagen GRANDE (1920x1080) con una grilla en coordenadas
de la imagen GRANDE (marcas cada 10 px, numeros cada 50 px), ampliado `--zoom` veces.

Uso: python ver.py NOMBRE CUADRO x0 y0 x1 y1 [--zoom 2] [--masc]   (x0..y1 en pixeles de la imagen grande)
Escribe _trabajo/NOMBRE/semillas/CUADRO_ver.jpg
(La version de C2 usaba coordenadas de la imagen chica; aca todo va en 1920x1080, como "mundo" en semillas.json.)
"""
import argparse, os
import cv2
import numpy as np

from base import leer_grande, leer_chico, carpeta_trabajo, lineas, info_trabajo

ap = argparse.ArgumentParser()
ap.add_argument("nombre")
ap.add_argument("cuadro", type=int)
ap.add_argument("caja", nargs=4, type=int)
ap.add_argument("--zoom", type=float, default=2.0)
ap.add_argument("--masc", action="store_true")
a = ap.parse_args()

img = leer_grande(a.nombre, a.cuadro)
if img is None:
    img = cv2.resize(leer_chico(a.nombre, a.cuadro), (1920, 1080), interpolation=cv2.INTER_CUBIC)
if a.masc:
    L = lineas(img, info_trabajo(a.nombre)["marcador"])
    img = (img * 0.6).astype(np.uint8)
    img[L["esq"] > 0] = (0, 255, 0)
x0, y0, x1, y1 = a.caja
z = a.zoom
rec = cv2.resize(img[y0:y1, x0:x1], None, fx=z, fy=z, interpolation=cv2.INTER_CUBIC)
H, W = rec.shape[:2]
for x in range((x0 // 10 + 1) * 10, x1, 10):
    X = int((x - x0) * z)
    largo = 18 if x % 50 == 0 else 7
    cv2.line(rec, (X, 0), (X, largo), (255, 255, 0), 1)
    cv2.line(rec, (X, H - largo), (X, H), (255, 255, 0), 1)
    if x % 50 == 0:
        cv2.putText(rec, str(x), (X + 2, 30), 0, 0.5, (255, 255, 0), 1)
for y in range((y0 // 10 + 1) * 10, y1, 10):
    Y = int((y - y0) * z)
    largo = 18 if y % 50 == 0 else 7
    cv2.line(rec, (0, Y), (largo, Y), (255, 255, 0), 1)
    cv2.line(rec, (W - largo, Y), (W, Y), (255, 255, 0), 1)
    if y % 50 == 0:
        cv2.putText(rec, str(y), (20, Y + 5), 0, 0.5, (255, 255, 0), 1)
for x in range((x0 // 50 + 1) * 50, x1, 50):
    for y in range((y0 // 50 + 1) * 50, y1, 50):
        cv2.circle(rec, (int((x - x0) * z), int((y - y0) * z)), 2, (255, 255, 0), -1)
os.makedirs(os.path.join(carpeta_trabajo(a.nombre), "semillas"), exist_ok=True)
cv2.imwrite(os.path.join(carpeta_trabajo(a.nombre), "semillas", f"{a.cuadro:06d}_ver.jpg"), rec,
            [cv2.IMWRITE_JPEG_QUALITY, 92])
