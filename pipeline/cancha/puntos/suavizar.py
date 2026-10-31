"""Suaviza en el tiempo la homografia de cancha_puntos.parquet (solo CPU).

La camara se mueve de forma continua: la cancha de un cuadro se parece a la de sus vecinos. Cada homografia
se resume en donde caen (en metros) 4 puntos fijos de la imagen; esos 8 numeros se filtran con una mediana
movil, se descartan los cuadros que saltan lejos de sus vecinos (por ejemplo, cuando el modelo confunde el
arco izquierdo con el derecho) y se rellenan interpolando. Los cortes de camara (salto que se mantiene)
pasan, porque la mediana se adapta en pocos cuadros.

Uso:
  python pipeline/cancha/puntos/suavizar.py NOMBRE [--ventana 9] [--salto 1.5]
Escribe cache/NOMBRE/cancha_suave.parquet (mismas columnas que cancha_puntos.parquet).
"""
import argparse, os, sys
import cv2
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
from comun import CACHE, leer_meta

p = argparse.ArgumentParser()
p.add_argument("nombre")
p.add_argument("--ventana", type=int, default=9, help="cuadros de la mediana movil")
p.add_argument("--salto", type=float, default=1.5, help="metros: mas lejos de la mediana = cuadro malo")
p.add_argument("--calidad", type=float, default=0.3)
a = p.parse_args()

meta = leer_meta(a.nombre)
W, H = meta["ancho"], meta["alto"]
c = pd.read_parquet(os.path.join(CACHE, a.nombre, "cancha_puntos.parquet")).sort_values("frame").reset_index(drop=True)
# 4 puntos fijos de la imagen, en la parte baja (donde casi siempre hay cancha)
img4 = np.float32([[0.25 * W, 0.55 * H], [0.75 * W, 0.55 * H], [0.75 * W, 0.9 * H], [0.25 * W, 0.9 * H]])

xy = np.full((len(c), 8), np.nan)
for i, r in c.iterrows():
    h = r[[f"h{k}" for k in range(9)]].to_numpy(float)
    if r["calidad"] >= a.calidad and np.isfinite(h).all():
        q = cv2.perspectiveTransform(img4[None], h.reshape(3, 3))[0]
        if np.isfinite(q).all() and np.abs(q).max() < 200:
            xy[i] = q.ravel()
df = pd.DataFrame(xy)
med = df.rolling(a.ventana, center=True, min_periods=3).median()
# distancia (en metros) de cada punto a la mediana de sus vecinos: el peor de los 4 puntos
dist = np.sqrt((df - med).values.reshape(-1, 4, 2).__pow__(2).sum(2)).max(1)
malo = ~(dist <= a.salto)
limpio = df.mask(malo[:, None].repeat(8, 1))
# rellenar huecos cortos (hasta 1 s) y suavizar un poco
limpio = limpio.interpolate(limit=int(meta["fps"]), limit_area="inside")
suave = limpio.rolling(5, center=True, min_periods=1).mean()

filas = []
for i, f in enumerate(c["frame"]):
    v = suave.iloc[i].to_numpy()
    if np.isfinite(v).all():
        Hs = cv2.getPerspectiveTransform(img4, np.float32(v.reshape(4, 2)))
        filas.append([f, *Hs.ravel(), 0.8 if not malo[i] else 0.5])
    else:
        filas.append([f, *[np.nan] * 9, 0.0])
out = pd.DataFrame(filas, columns=["frame"] + [f"h{k}" for k in range(9)] + ["calidad"])
destino = os.path.join(CACHE, a.nombre, "cancha_suave.parquet")
out.to_parquet(destino, index=False)
print(f"{a.nombre}: {len(out)} cuadros; descartados por saltar {100 * malo.mean():.0f}%, "
      f"con homografia {100 * out['h0'].notna().mean():.0f}% -> {destino}")
