"""Paso 3 del tracking: recortes de cada tramo para apariencia y lectura de dorsal.

Lee el video una sola vez y guarda ~10 recortes por segundo de cada tramo
(en jpg, en trabajo/NOMBRE/recortes/). Marca si la persona esta tapada por otra
o cortada por el borde, para no usar esos recortes en la apariencia.

Uso: python pipeline/tracking/recortes.py NOMBRE [--metodo botsort]
Escribe trabajo/NOMBRE/recortes.parquet (una fila por recorte)
"""
import argparse, os, time
import cv2
import numpy as np
import pandas as pd
from comun_tracking import trabajo, leer_meta, personas, leer_cuadros

POR_SEGUNDO = 10   # recortes por segundo de cada tramo
ALTO_MIN = 60      # personas mas chicas (en pixeles) no sirven ni para dorsal ni apariencia


def iou_max(caja, otras):
    if len(otras) == 0:
        return 0.0
    xx1 = np.maximum(caja[0], otras[:, 0]); yy1 = np.maximum(caja[1], otras[:, 1])
    xx2 = np.minimum(caja[2], otras[:, 2]); yy2 = np.minimum(caja[3], otras[:, 3])
    inter = np.clip(xx2 - xx1, 0, None) * np.clip(yy2 - yy1, 0, None)
    a = (caja[2] - caja[0]) * (caja[3] - caja[1])
    return float((inter / a).max())  # fraccion de MI caja tapada por otra


def main(nombre, metodo):
    meta = leer_meta(nombre)
    tr = trabajo(nombre)
    carpeta = os.path.join(tr, "recortes")
    os.makedirs(carpeta, exist_ok=True)
    t = pd.read_parquet(os.path.join(tr, f"tracklets_{metodo}.parquet"))
    paso = max(1, int(round(meta["fps"] / POR_SEGUNDO)))
    t["k"] = t.groupby("track_id").cumcount()
    elegidos = t[(t.k % paso == 0) & ((t.y2 - t.y1) >= ALTO_MIN)]
    # Otras personas del cuadro (para saber si alguien tapa al jugador)
    otras = personas(nombre, 0.2)
    otras_f = {f: g[["x1", "y1", "x2", "y2"]].values for f, g in otras.groupby("frame")}
    por_cuadro = {f: g for f, g in elegidos.groupby("frame")}
    c0, c1 = meta["cuadro_inicio"], meta["cuadro_fin"]
    W, H = meta["ancho"], meta["alto"]
    filas, t0 = [], time.time()
    # ffmpeg lee en orden y exacto (los mp4 editados tienen el indice danado: nada de cap.set)
    for f, im in leer_cuadros(meta["video"], c0, c1):
        if f not in por_cuadro:
            continue
        for r in por_cuadro[f].itertuples():
            caja = np.array([r.x1, r.y1, r.x2, r.y2])
            o = otras_f.get(f, np.zeros((0, 4)))
            # no compararse con uno mismo
            o = o[np.abs(o - caja).sum(axis=1) > 2] if len(o) else o
            tapado = iou_max(caja, o)
            borde = r.x1 < 3 or r.y1 < 3 or r.x2 > W - 3 or r.y2 > H - 3
            x1, y1, x2, y2 = [int(v) for v in (max(0, r.x1), max(0, r.y1), min(W, r.x2), min(H, r.y2))]
            rec = im[y1:y2, x1:x2]
            if rec.size == 0:
                continue
            ruta = os.path.join(carpeta, f"{r.track_id}_{f}.jpg")
            cv2.imwrite(ruta, rec, [cv2.IMWRITE_JPEG_QUALITY, 92])
            filas.append((r.track_id, f, r.x1, r.y1, r.x2, r.y2, r.conf, r.clase, tapado, borde, os.path.basename(ruta)))
        if (f - c0) % 300 == 0:
            print(f"  cuadro {f - c0}/{c1 - c0} ({time.time() - t0:.0f}s)", flush=True)
    df = pd.DataFrame(filas, columns=["track_id", "frame", "x1", "y1", "x2", "y2", "conf", "clase", "tapado", "borde", "archivo"])
    df.to_parquet(os.path.join(tr, "recortes.parquet"), index=False)
    print(f"Listo: {len(df)} recortes de {df.track_id.nunique()} tramos")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("nombre")
    p.add_argument("--metodo", default="botsort")
    a = p.parse_args()
    main(a.nombre, a.metodo)
