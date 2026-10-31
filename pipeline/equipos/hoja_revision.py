"""Hoja para medir la precision a mano: recortes AL AZAR de cada rol, numerados.

Usa revision/<nombre>/muestras.parquet + rasgos.npz (los deja roles.py). Guarda
revision/<nombre>/hoja_<rol>.jpg; se miran y se cuentan los errores a mano.

Uso:
  python pipeline/equipos/hoja_revision.py NOMBRE [--por-rol 10] [--semilla 1]
"""
import argparse, os
import cv2
import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
p = argparse.ArgumentParser()
p.add_argument("nombre")
p.add_argument("--por-rol", type=int, default=10)
p.add_argument("--semilla", type=int, default=1)
a = p.parse_args()

carpeta = os.path.join(AQUI, "revision", a.nombre)
m = pd.read_parquet(os.path.join(carpeta, "muestras.parquet"))
mini = np.load(os.path.join(carpeta, "rasgos.npz"))["mini"]
rng = np.random.RandomState(a.semilla)
for rol in sorted(m["rol"].unique()):
    idx = np.where(m["rol"].values == rol)[0]
    idx = rng.choice(idx, min(a.por_rol, len(idx)), replace=False)
    ims = []
    for k, i in enumerate(idx):
        im = cv2.resize(mini[i], (96, 192), interpolation=cv2.INTER_NEAREST)
        im = cv2.copyMakeBorder(im, 18, 2, 2, 2, cv2.BORDER_CONSTANT, value=(0, 0, 0))
        cv2.putText(im, str(k), (4, 14), 0, 0.5, (255, 255, 255), 1)
        ims.append(im)
    cv2.imwrite(os.path.join(carpeta, f"hoja_{rol}.jpg"), np.concatenate(ims, axis=1))
    print(rol, len(idx))
