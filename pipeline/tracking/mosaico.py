"""Hojas de revision para mirar a ojo quien es quien.

Uso: python pipeline/tracking/mosaico.py NOMBRE SALIDA_DIR [filas_por_hoja] [--grupos]
  sin --grupos: una fila por tramo (ordenados por inicio) -> mosaico_1.jpg, ...
  con --grupos: una fila por jugador_id con recortes de TODOS sus tramos (el numero chico
                sobre cada recorte es el tramo). Sirve para ver fusiones incorrectas -> grupos_1.jpg, ...
"""
import json, os, sys
import cv2
import numpy as np
import pandas as pd
from comun_tracking import trabajo, leer_meta

args = [a for a in sys.argv[1:] if not a.startswith("--")]
por_grupo = "--grupos" in sys.argv
nombre, salida = args[0], args[1]
por_hoja = int(args[2]) if len(args) > 2 else 15
os.makedirs(salida, exist_ok=True)
tr = trabajo(nombre)
fps = leer_meta(nombre)["fps"]
final = os.path.join(tr, "recortes_final.parquet")  # ids despues de cortar tramos mezclados
r = pd.read_parquet(final if os.path.exists(final) else os.path.join(tr, "recortes.parquet"))
ident = json.load(open(os.path.join(tr, "identidad.json"), encoding="utf-8"))
jug = {m: g["jugador_id"] for g in ident["grupos"] for m in g["miembros"]}
ALTO, ANCHO = 150, 1500


def recorte(x, etiqueta=None):
    im = cv2.imread(os.path.join(tr, "recortes", x.archivo))
    im = cv2.resize(im, (max(20, int(im.shape[1] * ALTO / im.shape[0])), ALTO))
    if etiqueta:
        cv2.putText(im, etiqueta, (2, 16), 0, 0.5, (0, 255, 255), 2)
    return im


def fila(texto, ims):
    f = np.full((ALTO, ANCHO, 3), 255, np.uint8)
    cv2.putText(f, texto, (5, 30), 0, 0.6, (0, 0, 255), 2)
    x0 = 200
    for im in ims:
        w = min(im.shape[1], ANCHO - x0)
        if w <= 0:
            break
        f[:, x0:x0 + w] = im[:, :w]
        x0 += w + 4
    return f


filas = []
if por_grupo:
    for g in ident["grupos"]:
        if g["jugador_id"] is None:
            continue
        sel = r[r.track_id.isin(g["miembros"]) & (r.tapado < 0.3)]
        if len(sel) == 0:
            sel = r[r.track_id.isin(g["miembros"])]
        # repartir recortes entre los tramos del grupo (al menos uno de cada uno)
        partes = []
        for m in g["miembros"]:
            s = sel[sel.track_id == m]
            if len(s):
                k = max(1, int(round(14 * len(s) / len(sel))))
                partes.append(s.iloc[np.linspace(0, len(s) - 1, min(k, len(s))).astype(int)])
        sel = pd.concat(partes).sort_values("frame") if partes else sel
        txt = f"J{g['jugador_id']} {g['dur']:.0f}s #{g['numero'] or '-'}"
        filas.append(fila(txt, [recorte(x, str(x.track_id)) for x in sel.itertuples()]))
    pref = "grupos"
else:
    tramos = sorted(jug, key=lambda k: r[r.track_id == k].frame.min())
    for k in tramos:
        g = r[r.track_id == k]
        g = g[g.tapado < 0.3] if (g.tapado < 0.3).sum() >= 3 else g
        idx = np.linspace(0, len(g) - 1, min(8, len(g))).astype(int)
        txt = f"t{k} J{jug[k]} {g.frame.min() / fps:.1f}-{g.frame.max() / fps:.1f}s"
        filas.append(fila(txt, [recorte(x) for x in g.iloc[idx].itertuples()]))
    pref = "mosaico"
for h in range(0, len(filas), por_hoja):
    cv2.imwrite(os.path.join(salida, f"{pref}_{h // por_hoja + 1}.jpg"), np.vstack(filas[h:h + por_hoja]),
                [cv2.IMWRITE_JPEG_QUALITY, 80])
print(len(filas), "filas")
