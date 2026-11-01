"""Quien esta parado SOBRE la cancha, usando el color de la superficie (solo CPU, sin homografia).

Uso:
  python pipeline/cancha/superficie.py NOMBRE [--muestra]
Escribe cache/NOMBRE/en_cancha.parquet: una fila por deteccion de persona (conf >= 0.3) con
frame, x1, y1, x2, y2, clase, en_cancha (bool), frac (fraccion de cancha bajo los pies).
--muestra guarda imagenes de verificacion en pipeline/cancha/revision_superficie/.

Idea: la cancha tiene un color parejo (rosado/rojizo). Se aprende ese color, se arma una mascara
por cuadro, se cierran los huecos (lineas blancas y jugadores encima) y se mira la franja justo
debajo de los pies de cada persona. Suplentes, delegados y publico estan en pasto/vereda: quedan fuera.
"""
import argparse, os, sys
import cv2
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import CACHE, leer_cuadros, leer_detecciones, leer_meta

PERSONAS = ["jugador", "arquero", "jugador_a", "jugador_b", "arquero_a", "arquero_b", "arbitro", "banca", "espectador"]
ANCHO_MASCARA = 480   # la mascara se calcula achicada, basta para esto
DIST_COLOR = 22       # distancia Lab (con L a 1/3 de peso) para ser "color cancha"
MIN_FRAC = 0.35       # fraccion minima de cancha bajo los pies

p = argparse.ArgumentParser()
p.add_argument("nombre")
p.add_argument("--muestra", action="store_true")
a = p.parse_args()

meta = leer_meta(a.nombre)
info = (meta["fps"], meta["ancho"], meta["alto"], meta["cuadro_fin"])
det = leer_detecciones(a.nombre)
det = det[det["clase"].isin(PERSONAS) & (det["conf"] >= 0.3)].reset_index(drop=True)
escala = ANCHO_MASCARA / meta["ancho"]
alto_m = int(meta["alto"] * escala)
PESO = np.array([1 / 3, 1, 1])


def lab_chico(cuadro):
    return cv2.cvtColor(cv2.resize(cuadro, (ANCHO_MASCARA, alto_m), interpolation=cv2.INTER_AREA),
                        cv2.COLOR_BGR2LAB).astype(np.float32)


# 1) Color de la cancha: mediana de la franja central de abajo en ~40 cuadros repartidos
paso = max(1, (meta["cuadro_fin"] - meta["cuadro_inicio"]) // 40)
franjas = []
for f, cuadro in leer_cuadros(meta["video"], meta["cuadro_inicio"], meta["cuadro_fin"], info):
    if (f - meta["cuadro_inicio"]) % paso:
        continue
    lab = lab_chico(cuadro)
    franjas.append(np.median(lab[int(alto_m * 0.7):int(alto_m * 0.9), ANCHO_MASCARA // 4:3 * ANCHO_MASCARA // 4].reshape(-1, 3), axis=0))
color = np.median(franjas, axis=0)
print("Color de la cancha (Lab):", np.round(color).tolist(), flush=True)

# 2) Mascara por cuadro y fraccion de cancha bajo los pies de cada persona
nucleo = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
por_cuadro = dict(tuple(det.groupby("frame")))
frac = np.zeros(len(det))
muestras = set(np.linspace(meta["cuadro_inicio"], meta["cuadro_fin"] - 1, 8).astype(int)) if a.muestra else set()
carpeta_rev = os.path.join(os.path.dirname(os.path.abspath(__file__)), "revision_superficie")
for f, cuadro in leer_cuadros(meta["video"], meta["cuadro_inicio"], meta["cuadro_fin"], info):
    if f not in por_cuadro:
        continue
    lab = lab_chico(cuadro)
    mascara = (np.linalg.norm((lab - color) * PESO, axis=2) < DIST_COLOR).astype(np.uint8)
    # Cerrar huecos: lineas blancas, sombras chicas y los propios jugadores sobre la cancha
    mascara = cv2.morphologyEx(mascara, cv2.MORPH_CLOSE, nucleo)
    g = por_cuadro[f]
    for i, r in zip(g.index, g.itertuples()):
        w, h = r.x2 - r.x1, r.y2 - r.y1
        xa, xb = int((r.x1 + 0.2 * w) * escala), int((r.x2 - 0.2 * w) * escala) + 1
        ya, yb = int((r.y2 - 0.02 * h) * escala), int((r.y2 + 0.08 * h) * escala) + 1
        rec = mascara[max(0, ya):min(alto_m, yb), max(0, xa):min(ANCHO_MASCARA, xb)]
        # Pies cortados por el borde de abajo: casi siempre es alguien cerca de la camara, en la cancha
        frac[i] = rec.mean() if rec.size else (1.0 if r.y2 >= meta["alto"] - 5 else 0.0)
    if f in muestras:
        os.makedirs(carpeta_rev, exist_ok=True)
        img = cuadro.copy()
        verde = cv2.resize(mascara, (meta["ancho"], meta["alto"]), interpolation=cv2.INTER_NEAREST).astype(bool)
        img[verde] = (0.6 * img[verde] + 0.4 * np.array([0, 255, 0])).astype(np.uint8)
        for i, r in zip(g.index, g.itertuples()):
            col = (0, 255, 0) if frac[i] >= MIN_FRAC else (0, 0, 255)
            cv2.rectangle(img, (int(r.x1), int(r.y1)), (int(r.x2), int(r.y2)), col, 3)
            cv2.putText(img, f"{frac[i]:.2f}", (int(r.x1), int(r.y1) - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.9, col, 2)
        cv2.imwrite(os.path.join(carpeta_rev, f"{a.nombre}_{f}.jpg"), cv2.resize(img, (960, 540)))

det["frac"] = frac
det["en_cancha"] = frac >= MIN_FRAC
destino = os.path.join(CACHE, a.nombre, "en_cancha.parquet")
det[["frame", "x1", "y1", "x2", "y2", "clase", "en_cancha", "frac"]].to_parquet(destino, index=False)
print(det.groupby("clase")["en_cancha"].mean().round(2).to_string())
print(f"Listo: {destino}")
