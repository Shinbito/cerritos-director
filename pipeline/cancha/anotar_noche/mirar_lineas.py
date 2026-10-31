"""Ayuda: muestra lo que detecta la mascara de lineas en unos cuadros (zona de cancha en azul, lineas en verde).
Al lado, la mascara de C2 (anotar_auto) para comparar.

Uso: python mirar_lineas.py NOMBRE CUADRO [CUADRO ...] [--grande]
Escribe _trabajo/NOMBRE/revision/lineas_CUADRO.jpg (arriba la imagen; abajo C2 | noche).
"""
import argparse, os, time
import cv2
import numpy as np

import base
from base import leer_chico, leer_grande, carpeta_trabajo


def pintar(img, blanco, cancha):
    osc = (img * 0.45).astype(np.uint8)
    osc[(cancha > 0)] = (osc[(cancha > 0)] * 0.6 + np.array([90, 40, 0]) * 0.4).astype(np.uint8)
    osc[blanco > 0] = (0, 255, 0)
    return osc


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("nombre")
    ap.add_argument("cuadros", nargs="+", type=int)
    ap.add_argument("--grande", action="store_true")
    a = ap.parse_args()
    d = os.path.join(carpeta_trabajo(a.nombre), "revision")
    os.makedirs(d, exist_ok=True)
    for fr in a.cuadros:
        img = leer_grande(a.nombre, fr) if a.grande else leer_chico(a.nombre, fr)
        if img is None:
            img = cv2.resize(leer_grande(a.nombre, fr), (960, 540), interpolation=cv2.INTER_AREA)
        t0 = time.time()
        b1, c1 = base.mascara_blanca_c2(img)
        t1 = time.time()
        b2, c2 = base.mascara_blanca(img)
        t2 = time.time()
        print(fr, f"C2 {int((b1 > 0).sum())} px ({t1 - t0:.2f} s) | noche {int((b2 > 0).sum())} px ({t2 - t1:.2f} s), "
              f"cancha {np.mean(c2 > 0):.2f}", flush=True)
        abajo = np.hstack([pintar(img, b1, c1), pintar(img, b2, c2)])
        arriba = np.hstack([img, np.zeros_like(img)])
        v = np.vstack([arriba, abajo])
        v = cv2.resize(v, (1600, 900), interpolation=cv2.INTER_AREA)
        cv2.imwrite(os.path.join(d, f"lineas_{fr:06d}.jpg"), v, [cv2.IMWRITE_JPEG_QUALITY, 88])
