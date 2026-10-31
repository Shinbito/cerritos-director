"""Compara trackers sin datos etiquetados (indicadores aproximados).

- saltos: veces que un tramo "salta" mas de media altura de persona en un cuadro
  (con la camara compensada). Casi siempre es un cambio de ID (el tramo se paso a otra persona).
- cobertura: fraccion de detecciones de persona >= 0.3 (tras NMS) que quedaron en algun tramo.

Uso: python pipeline/tracking/comparar.py NOMBRE   (despues de tracklets.py --metodo todos)
"""
import os, sys
import numpy as np
import pandas as pd
from comun_tracking import trabajo, leer_meta, leer_movimiento, acumulado, a_mundo, personas, nms

nombre = sys.argv[1]
meta = leer_meta(nombre)
fps, c0 = meta["fps"], meta["cuadro_inicio"]
M = acumulado(leer_movimiento(nombre))
det = personas(nombre, 0.3)
n_det = 0
for f, g in det.groupby("frame"):
    n_det += len(nms(g[["x1", "y1", "x2", "y2"]].values, g.conf.values))
for metodo in ["bytetrack", "ocsort", "botsort"]:
    ruta = os.path.join(trabajo(nombre), f"tracklets_{metodo}.parquet")
    if not os.path.exists(ruta):
        continue
    t = pd.read_parquet(ruta).sort_values(["track_id", "frame"])
    pie = np.array([a_mundo(M[f - c0], np.array([[(x1 + x2) / 2, y2]]))[0]
                    for f, x1, y2, x2 in zip(t.frame, t.x1, t.y2, t.x2)])
    h = (t.y2 - t.y1).values
    mismo = (t.track_id.values[1:] == t.track_id.values[:-1])
    paso = (t.frame.values[1:] - t.frame.values[:-1])
    d = np.linalg.norm(pie[1:] - pie[:-1], axis=1) / np.maximum(h[1:], 1)
    saltos = int((mismo & (paso == 1) & (d > 0.5)).sum())
    largos = t.groupby("track_id").size()
    cob = (t.conf >= 0.3).sum() / n_det
    print(f"{metodo:10s} IDs {len(largos):4d} (>=1s {int((largos >= fps).sum()):3d}) | saltos {saltos:3d} | "
          f"cobertura {cob:.2f} | filas {len(t)}")
