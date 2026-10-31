"""Arma mosaicos de imagenes con un texto encima de cada una (para mirarlas rapido).

  python mosaico.py salida.jpg columnas ancho_celda img1 img2 ...   (o @lista.txt)
"""
import sys
import cv2
import numpy as np


def mosaico(rutas, columnas=4, ancho=480, textos=None):
    celdas = []
    for k, r in enumerate(rutas):
        im = cv2.imread(r)
        if im is None:
            im = np.zeros((270, 480, 3), np.uint8)
        alto = int(im.shape[0] * ancho / im.shape[1])
        im = cv2.resize(im, (ancho, alto), interpolation=cv2.INTER_AREA)
        t = textos[k] if textos else r.replace("\\", "/").split("/")[-1]
        cv2.putText(im, t, (5, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 3)
        cv2.putText(im, t, (5, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 1)
        celdas.append(im)
    alto = max(c.shape[0] for c in celdas)
    celdas = [cv2.copyMakeBorder(c, 0, alto - c.shape[0], 0, 0, cv2.BORDER_CONSTANT) for c in celdas]
    while len(celdas) % columnas:
        celdas.append(np.zeros_like(celdas[0]))
    filas = [np.hstack(celdas[i:i + columnas]) for i in range(0, len(celdas), columnas)]
    return np.vstack(filas)


if __name__ == "__main__":
    salida, columnas, ancho = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    rutas = sys.argv[4:]
    if len(rutas) == 1 and rutas[0].startswith("@"):
        rutas = [l.strip() for l in open(rutas[0][1:], encoding="utf-8") if l.strip()]
    cv2.imwrite(salida, mosaico(rutas, columnas, ancho), [cv2.IMWRITE_JPEG_QUALITY, 85])
