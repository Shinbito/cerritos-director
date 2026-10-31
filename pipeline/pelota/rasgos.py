"""Pasada por el video (solo CPU): movimiento de camara y rasgos de color de cada candidato a pelota.

Para cada cuadro calcula la transformacion afin (cuadro anterior -> cuadro actual)
con puntos del fondo (flujo optico), asi el tracker puede compensar los paneos.
Para cada deteccion "balon" (conf >= 0.1) mide cuanto amarillo tiene adentro.
"""
import os, sys
import cv2
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import leer_cuadros  # ffmpeg: exacto aunque el indice del mp4 este danado

CORTE_HIST = 0.35  # distancia de histogramas entre cuadros seguidos sobre la que se considera corte de camara

# Amarillo de la pelota en HSV de OpenCV (H 0-180). Medido en pelotas con conf > 0.85: H 20-35, S~110, V~195 (cancha roja H<10, pasto H>40)
H_MIN, H_MAX, S_MIN, V_MIN = 19, 37, 70, 110
ESCALA_FLUJO = 480  # ancho al que se achica el cuadro para estimar el movimiento de camara


def mascara_amarilla(hsv):
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    return (h >= H_MIN) & (h <= H_MAX) & (s >= S_MIN) & (v >= V_MIN)


def rasgos_caja(hsv, x1, y1, x2, y2):
    """Fraccion amarilla en el centro de la caja y en un anillo alrededor (para ver si es una mancha aislada)."""
    alto, ancho = hsv.shape[:2]
    w, h = x2 - x1, y2 - y1
    # centro de la caja (la pelota es redonda, las esquinas son fondo)
    cx1, cy1 = int(max(0, x1 + 0.2 * w)), int(max(0, y1 + 0.2 * h))
    cx2, cy2 = int(min(ancho, x2 - 0.2 * w)), int(min(alto, y2 - 0.2 * h))
    if cx2 <= cx1 or cy2 <= cy1:
        return 0.0, 0.0
    centro = mascara_amarilla(hsv[cy1:cy2, cx1:cx2]).mean()
    # anillo: caja agrandada al doble menos la caja
    ax1, ay1 = int(max(0, x1 - 0.5 * w)), int(max(0, y1 - 0.5 * h))
    ax2, ay2 = int(min(ancho, x2 + 0.5 * w)), int(min(alto, y2 + 0.5 * h))
    m = mascara_amarilla(hsv[ay1:ay2, ax1:ax2])
    total = m.sum()
    dentro = mascara_amarilla(hsv[int(max(0, y1)):int(min(alto, y2)), int(max(0, x1)):int(min(ancho, x2))]).sum()
    area_anillo = max(1, m.size - (min(alto, y2) - max(0, y1)) * (min(ancho, x2) - max(0, x1)))
    anillo = max(0, total - dentro) / area_anillo
    return float(centro), float(anillo)


class Movimiento:
    """Estima la afin entre cuadros consecutivos con puntos del fondo (no personas)."""

    def __init__(self, ancho, alto):
        self.f = ESCALA_FLUJO / ancho
        self.tam = (ESCALA_FLUJO, int(round(alto * self.f)))
        self.prev = None

    def paso(self, frame, cajas_personas):
        g = cv2.cvtColor(cv2.resize(frame, self.tam, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        A = np.array([[1, 0, 0], [0, 1, 0]], np.float64)
        ok = False
        if self.prev is not None:
            mask = np.full(g.shape, 255, np.uint8)
            for x1, y1, x2, y2 in cajas_personas:  # sacar personas, se mueven solas
                cv2.rectangle(mask, (int(x1 * self.f), int(y1 * self.f)), (int(x2 * self.f), int(y2 * self.f)), 0, -1)
            p0 = cv2.goodFeaturesToTrack(self.prev, 400, 0.01, 8, mask=mask)
            if p0 is not None and len(p0) >= 12:
                p1, st, _ = cv2.calcOpticalFlowPyrLK(self.prev, g, p0, None, winSize=(21, 21), maxLevel=3)
                st = st.ravel() == 1
                if st.sum() >= 12:
                    M, inl = cv2.estimateAffinePartial2D(p0[st], p1[st], method=cv2.RANSAC, ransacReprojThreshold=1.5)
                    if M is not None and inl is not None and inl.sum() >= 10:
                        A = M.copy()
                        A[:, 2] /= self.f  # traslacion a pixeles del video original
                        ok = True
        self.prev = g
        return A, ok


def pasada(meta, det, ruta_video=None):
    """Recorre el video una vez. Devuelve (movimiento por cuadro, candidatos con rasgos)."""
    ruta_video = ruta_video or meta["video"]
    c_ini = int(meta["cuadro_inicio"])
    c_fin = int(det["frame"].max()) + 1
    personas = det[(det["clase"] != "balon") & (det["clase"] != "futbol-5x5-stats") & (det["conf"] >= 0.4)]
    pers_por_cuadro = {f: g[["x1", "y1", "x2", "y2"]].to_numpy() for f, g in personas.groupby("frame")}
    bal = det[(det["clase"] == "balon")].copy()
    bal_por_cuadro = {f: g for f, g in bal.groupby("frame")}
    # graficas fijas en pantalla (marcador, logo): no sirven para medir el paneo
    graf = det[(det["clase"] == "futbol-5x5-stats") & (det["conf"] >= 0.3)]
    fijas = {f: list(g[["x1", "y1", "x2", "y2"]].to_numpy()) for f, g in graf.groupby("frame")}

    info = (meta["fps"], meta["ancho"], meta["alto"], c_fin)
    mov = Movimiento(meta["ancho"], meta["alto"])
    filas_mov, filas_cand = [], []
    hist_prev = None
    for f, frame in leer_cuadros(ruta_video, c_ini, c_fin, info):
        A, bueno = mov.paso(frame, pers_por_cuadro.get(f, []) if f not in fijas else
                            list(pers_por_cuadro.get(f, [])) + fijas[f])
        # corte de camara (videos editados): el histograma de color cambia de golpe
        hist = cv2.calcHist([cv2.resize(frame, (160, 90))], [0, 1, 2], None, [8, 8, 8], [0, 256] * 3)
        cv2.normalize(hist, hist)
        if hist_prev is not None and cv2.compareHist(hist_prev, hist, cv2.HISTCMP_BHATTACHARYYA) > CORTE_HIST:
            bueno = False
        hist_prev = hist
        filas_mov.append((f, *A.ravel(), bueno))
        g = bal_por_cuadro.get(f)
        if g is not None:
            hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
            for r in g.itertuples():
                centro, anillo = rasgos_caja(hsv, r.x1, r.y1, r.x2, r.y2)
                filas_cand.append((f, r.x1, r.y1, r.x2, r.y2, r.conf, centro, anillo, "detector"))
    mov = pd.DataFrame(filas_mov, columns=["frame", "a0", "a1", "a2", "a3", "a4", "a5", "ok"])
    cand = pd.DataFrame(filas_cand, columns=["frame", "x1", "y1", "x2", "y2", "conf", "amarillo", "anillo", "fuente"])
    return mov, cand
