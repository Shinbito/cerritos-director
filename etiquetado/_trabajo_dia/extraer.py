"""Paso 3 (solo CPU): saca en tamano completo (1920x1080) los cuadros elegidos en seleccion.csv.

  venv/Scripts/python.exe etiquetado/_trabajo_noche/extraer.py

Escribe _trabajo_noche/cuadros/<archivo>.jpg (salta los que ya existen).
"""
import os
import cv2
import pandas as pd
from comun_noche import AQUI, carpeta_videos, leer_espaciados, info_video


def main():
    sel = pd.read_csv(os.path.join(AQUI, "seleccion.csv"))
    base = carpeta_videos()
    destino = os.path.join(AQUI, "cuadros")
    os.makedirs(destino, exist_ok=True)
    for video, g in sel.groupby("video"):
        falta = g[[not os.path.exists(os.path.join(destino, a)) for a in g.archivo]]
        if falta.empty:
            continue
        ruta = os.path.join(base, video)
        info = info_video(ruta)
        nombres = dict(zip(falta.frame.astype(int), falta.archivo))
        n = 0
        for i, im in leer_espaciados(ruta, cuadros=list(nombres), info=info):
            if im.shape[1] != 1920:
                im = cv2.resize(im, (1920, 1080))
            cv2.imwrite(os.path.join(destino, nombres[i]), im, [cv2.IMWRITE_JPEG_QUALITY, 93])
            n += 1
        print(f"{video}: {n}/{len(nombres)} cuadros", flush=True)


if __name__ == "__main__":
    main()
