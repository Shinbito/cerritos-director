"""Paso 1 del tracking: movimiento de la camara cuadro a cuadro y cortes de escena.

La camara es en mano y hace paneos rapidos: si no se compensa, el filtro de Kalman
predice al jugador donde estaba en pantalla y el seguimiento se corta.
Calcula una afin 2x3 (cuadro anterior -> cuadro actual) con flujo optico sobre el fondo
(las personas detectadas se tapan para que no "arrastren" la estimacion).

En los partidos editados hay cambios de plano (repeticiones, otra camara): se detectan
comparando el histograma de color de cuadros seguidos. En un corte la afin es la identidad
y el tracking empieza de nuevo (ver tracklets.py).

Uso: python pipeline/tracking/movimiento.py NOMBRE   (NOMBRE = carpeta en cache/)
Escribe pipeline/tracking/trabajo/NOMBRE/movimiento.npy y cortes.npy
"""
import os, sys, time
import cv2
import numpy as np
from comun_tracking import trabajo, leer_meta, personas, leer_cuadros

ESCALA = 2         # se trabaja a media resolucion
CORTE_HIST = 0.6   # correlacion de histogramas bajo esto = cambio de plano


def histograma(im):
    hsv = cv2.cvtColor(cv2.resize(im, (320, 180)), cv2.COLOR_BGR2HSV)
    h = cv2.calcHist([hsv], [0, 1], None, [24, 16], [0, 180, 0, 256])
    return cv2.normalize(h, h).flatten()


def main(nombre):
    meta = leer_meta(nombre)
    det = personas(nombre, 0.2)
    por_cuadro = {f: g[["x1", "y1", "x2", "y2"]].values for f, g in det.groupby("frame")}
    c0, c1 = meta["cuadro_inicio"], meta["cuadro_fin"]
    A = np.zeros((c1 - c0, 2, 3), dtype=np.float32)
    A[:, 0, 0] = A[:, 1, 1] = 1
    cortes = np.zeros(c1 - c0, bool)
    previo, pts_prev, h_prev, t0 = None, None, None, time.time()
    leidos = 0
    for i, im in leer_cuadros(meta["video"], c0, c1):
        leidos += 1
        h = histograma(im)
        if h_prev is not None and cv2.compareHist(h_prev, h, cv2.HISTCMP_CORREL) < CORTE_HIST:
            cortes[i - c0] = True
            pts_prev = None  # no comparar con el plano anterior
        h_prev = h
        g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
        g = cv2.resize(g, (g.shape[1] // ESCALA, g.shape[0] // ESCALA))
        mascara = np.full(g.shape, 255, np.uint8)
        for x1, y1, x2, y2 in por_cuadro.get(i, []):
            mascara[int(y1 / ESCALA):int(y2 / ESCALA) + 1, int(x1 / ESCALA):int(x2 / ESCALA) + 1] = 0
        if previo is not None and pts_prev is not None and len(pts_prev) > 10:
            sig, st, _ = cv2.calcOpticalFlowPyrLK(previo, g, pts_prev, None, winSize=(21, 21), maxLevel=4)
            bien = st.reshape(-1) == 1
            if bien.sum() > 10:
                m, _ = cv2.estimateAffinePartial2D(pts_prev[bien], sig[bien], method=cv2.RANSAC,
                                                   ransacReprojThreshold=2.0)
                if m is not None:
                    m[:, 2] *= ESCALA
                    A[i - c0] = m
        pts_prev = cv2.goodFeaturesToTrack(g, maxCorners=1000, qualityLevel=0.01, minDistance=8,
                                           blockSize=3, mask=mascara)
        previo = g
        if (i - c0) % 300 == 0:
            print(f"  cuadro {i - c0}/{c1 - c0} ({time.time() - t0:.0f}s)", flush=True)
    if leidos < c1 - c0:
        raise SystemExit(f"Solo se leyeron {leidos} de {c1 - c0} cuadros. Volver a correr.")
    np.save(os.path.join(trabajo(nombre), "movimiento.npy"), A)
    np.save(os.path.join(trabajo(nombre), "cortes.npy"), cortes)
    dx = np.abs(A[:, 0, 2])
    print(f"Listo. Desplazamiento horizontal por cuadro: mediana {np.median(dx):.1f}px, max {dx.max():.0f}px."
          f" Cortes de escena: {cortes.sum()}")


if __name__ == "__main__":
    main(sys.argv[1])
