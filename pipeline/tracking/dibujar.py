"""Dibuja cuadros de muestra con los IDs, para revisar a ojo.

Uso: python pipeline/tracking/dibujar.py NOMBRE ARCHIVO.parquet COLUMNA_ID SALIDA_DIR cuadro1 cuadro2 ...
  ej: dibujar.py img_1679 cache/img_1679/tracks.parquet jugador_id revisar 100 500 900
  Si en vez de cuadros se pone "video", escribe SALIDA_DIR/revision.mp4 con todo el video (a 1/2 resolucion).
Las detecciones de personas sin ID se dibujan en gris fino.
"""
import os, sys
import cv2
import numpy as np
import pandas as pd
from comun_tracking import leer_meta, personas, leer_cuadros


def color(i):
    rng = np.random.default_rng(int(i) * 7919 + 13)
    return tuple(int(c) for c in rng.integers(60, 255, 3))


def pintar(im, f, t, col, todas):
    for r in todas.get(f, pd.DataFrame()).itertuples():
        cv2.rectangle(im, (int(r.x1), int(r.y1)), (int(r.x2), int(r.y2)), (150, 150, 150), 1)
    g = t.get(f)
    if g is None:
        return im
    for r in g.itertuples():
        v = getattr(r, col)
        if pd.isna(v):
            c, txt = (255, 255, 255), f"? t{r.track_id}"
        else:
            c, txt = color(v), f"{int(v)}"
            if col != "track_id":
                txt += f" t{r.track_id}"
        if "numero" in g.columns and not pd.isna(r.numero):
            txt += f" #{int(r.numero)}"
        cv2.rectangle(im, (int(r.x1), int(r.y1)), (int(r.x2), int(r.y2)), c, 3)
        (w, h), _ = cv2.getTextSize(txt, 0, 0.9, 2)
        cv2.rectangle(im, (int(r.x1), int(r.y1) - h - 8), (int(r.x1) + w + 4, int(r.y1)), c, -1)
        cv2.putText(im, txt, (int(r.x1) + 2, int(r.y1) - 5), 0, 0.9, (0, 0, 0), 2)
    cv2.putText(im, f"cuadro {f}", (20, 50), 0, 1.5, (0, 0, 255), 3)
    return im


def main(nombre, archivo, col, salida, cuadros):
    meta = leer_meta(nombre)
    os.makedirs(salida, exist_ok=True)
    t = pd.read_parquet(archivo)
    t = {f: g for f, g in t.groupby("frame")}
    todas = {f: g for f, g in personas(nombre, 0.1).groupby("frame")}
    # se lee con ffmpeg en orden (nada de cap.set: los mp4 editados tienen el indice danado)
    if cuadros == ["video"]:
        c0, c1 = meta["cuadro_inicio"], meta["cuadro_fin"]
        W, H = meta["ancho"] // 2, meta["alto"] // 2
        vw = cv2.VideoWriter(os.path.join(salida, "revision.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), meta["fps"], (W, H))
        for f, im in leer_cuadros(meta["video"], c0, c1):
            vw.write(cv2.resize(pintar(im.copy(), f, t, col, todas), (W, H)))
        vw.release()
        return
    pedidos = sorted(map(int, cuadros))
    for f, im in leer_cuadros(meta["video"], pedidos[0], pedidos[-1] + 1):
        if f not in pedidos:
            continue
        im = pintar(im.copy(), f, t, col, todas)
        cv2.imwrite(os.path.join(salida, f"c{f}.jpg"), cv2.resize(im, (1280, 720)), [cv2.IMWRITE_JPEG_QUALITY, 85])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5:])
