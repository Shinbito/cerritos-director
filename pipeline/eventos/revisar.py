"""Mosaicos para revisar a mano los eventos: por cada evento, el cuadro con la pelota y el jugador marcados.

Uso:
  python pipeline/eventos/revisar.py NOMBRE [--max 24]
Escribe pipeline/eventos/revision/NOMBRE_XX.jpg (6 eventos por imagen).
"""
import argparse, os, sys
import cv2
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import CACHE, leer_cuadros, leer_meta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from eventos import preparar_jugadores

p = argparse.ArgumentParser()
p.add_argument("nombre")
p.add_argument("--max", type=int, default=24)
a = p.parse_args()

meta = leer_meta(a.nombre)
d = os.path.join(CACHE, a.nombre)
ev = pd.read_parquet(os.path.join(d, "eventos.parquet"))
ev = ev[ev["tipo"] != "posesion_inicio"].head(a.max).reset_index(drop=True)
jug = preparar_jugadores(pd.read_parquet(os.path.join(d, "tracks.parquet")), pd.read_parquet(os.path.join(d, "roles.parquet")))
pel = pd.read_parquet(os.path.join(d, "pelota.parquet")).set_index("frame")
info = (meta["fps"], meta["ancho"], meta["alto"], meta["cuadro_fin"])
COLOR = {"equipo1": (0, 0, 255), "equipo2": (255, 0, 0)}

pedidos = {int(f): i for i, f in enumerate(ev["frame"])}
vistas = {}
for f, cuadro in leer_cuadros(meta["video"], meta["cuadro_inicio"], int(ev["frame"].max()) + 1, info):
    if f not in pedidos:
        continue
    e = ev.iloc[pedidos[f]]
    img = cuadro.copy()
    for r in jug[jug["frame"] == f].itertuples():
        grueso = 6 if r.quien in (e["de"], e["a"]) else 2
        cv2.rectangle(img, (int(r.x1), int(r.y1)), (int(r.x2), int(r.y2)), COLOR[r.equipo], grueso)
        cv2.putText(img, r.quien, (int(r.x1), int(r.y1) - 8), cv2.FONT_HERSHEY_SIMPLEX, 1.2, COLOR[r.equipo], 3)
    if f in pel.index and pd.notna(pel.at[f, "x"]):
        cv2.circle(img, (int(pel.at[f, "x"]), int(pel.at[f, "y"])), 25, (0, 255, 255), 4)
    texto = f"f{f} {e['tipo']} {e['resultado'] if pd.notna(e['resultado']) else ''} {e['de']}->{e['a'] if pd.notna(e['a']) else ''}"
    cv2.rectangle(img, (0, 0), (img.shape[1], 70), (0, 0, 0), -1)
    cv2.putText(img, texto, (15, 52), cv2.FONT_HERSHEY_SIMPLEX, 1.7, (255, 255, 255), 3)
    vistas[pedidos[f]] = cv2.resize(img, (640, int(640 * img.shape[0] / img.shape[1])))

carpeta = os.path.join(os.path.dirname(os.path.abspath(__file__)), "revision")
os.makedirs(carpeta, exist_ok=True)
orden = [vistas[i] for i in sorted(vistas)]
for k in range(0, len(orden), 6):
    grupo = orden[k:k + 6]
    while len(grupo) < 6:
        grupo.append(np.zeros_like(orden[0]))
    mosaico = np.vstack([np.hstack(grupo[0:2]), np.hstack(grupo[2:4]), np.hstack(grupo[4:6])])
    ruta = os.path.join(carpeta, f"{a.nombre}_{k // 6:02d}.jpg")
    cv2.imwrite(ruta, mosaico)
    print(ruta)
