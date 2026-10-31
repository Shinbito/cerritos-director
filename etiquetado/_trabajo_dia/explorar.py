"""Paso 1 (solo CPU): recorre los videos y guarda un cuadro chico (960x540) cada 2 s con medidas
de luz, para decidir que tramos son de noche.

  venv/Scripts/python.exe etiquetado/_trabajo_noche/explorar.py

Escribe _trabajo_noche/explorar/<video>.csv y _trabajo_noche/mini/<video>/<cuadro>.jpg.
Se puede cortar y retomar (salta los videos ya hechos).
"""
import os, sys, time
import cv2
import numpy as np
import pandas as pd
from comun_noche import AQUI, carpeta_videos, leer_espaciados, info_video, nombre_corto

# Videos a explorar (relativos a cerritosleague). Fuera: IMG_1679 (evaluacion), Prueba/Timeline
# (pruebas de edicion, Prueba2 es el mismo Pulpos vs Cuervos) y los clips rojo vs franjas
# IMG_1689..1698 (pueden ser el mismo partido Whisky vs Union la Villa que se usa para evaluar).
VIDEOS = [
    "edicion 8/final/Primitos vs Pulpos.mp4",
    "edicion 8/final/Pulmone vs 3Leches.mp4",
    "edicion 8/final/Don Hector Vs Paltas.mp4",
    "edicion 8/final/IMG_1650.MOV",
    "edicion 8/final/IMG_1651.MOV",
    "edicion 8/final/VID_20260712_183614.mp4",
    "edicion 8/final/VID_20260712_184633.mp4",
    "edicion 8/final/VID_20260712_185956.mp4",
    "edicion 8/final/VID_20260712_190805.mp4",
    "edicion 8/final/VID_20260712_191524.mp4",
    "edicion 8/final/VID_20260712_192051.mp4",
    "edicion 8/final/VID_20260712_201148.mp4",
    "edicion 8/final/VID_20260712_201700.mp4",
    "edicion 8/final/VID_20260712_202336.mp4",
    "edicion 8/final/VID_20260712_203101.mp4",
    "edicion 9/fecha 2/Pulpos vs Cuervos.mp4",
    "edicion 9/fecha 2/Paltas vs Pulmone.mp4",
    "edicion 9/fecha 2/Deportivo Volachos vs Don Héctor.mp4",
    "edicion 9/fecha 2/IMG_1699.MOV",
    "edicion 9/fecha 2/IMG_1702.MOV",
    "edicion 9/fecha 2/IMG_1706.MOV",
    "edicion 9/fecha 2/IMG_1707.MOV",
    "edicion 9/fecha 2/IMG_1708.MOV",
    "edicion 9/fecha 2/IMG_1709.MOV",
    "edicion 9/fecha 2/IMG_1710.MOV",
    "edicion 9/fecha 2/IMG_1711.MOV",
    "edicion 9/fecha 2/IMG_1712.MOV",
    "edicion 9/fecha 2/IMG_1713.MOV",
    "edicion 9/fecha 2/IMG_1714.MOV",
    "edicion 9/fecha 2/IMG_1715.MOV",
    "edicion 9/Beibilactivos vs Unión la Villa.mp4",
    "edicion 9/Cuervos vs 3 Leches.mp4",
    "edicion 9/Don Héctor vs Pulpos.mp4",
    "edicion 9/Paltas vs Whisky.mp4",
    "edicion 9/Pulmone Sucio vs Deportivo Volachos.mp4",
    "edicion 9/fecha 1/Img 1671.mp4",
    "edicion 9/fecha 1/Img 1672.mp4",
    "edicion 9/fecha 1/Img 1674.mp4",
    "edicion 9/fecha 1/Img 1675.mp4",
]
# LOTE DE DIA: los de arriba ya estan explorados (se copiaron de _trabajo_noche); solo falta este
VIDEOS = ["edicion 9/fecha 2/TresLeches vs Beibilacticos.mp4"]
CADA_SEG = 2.0


def medidas(im):
    """Medidas de luz de un cuadro chico (960x540)."""
    lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB)
    L = lab[..., 0].astype(np.float32)
    arriba = lab[: int(0.30 * lab.shape[0])]
    La = arriba[..., 0].astype(np.float32)
    # cielo de dia o atardecer: claro (y casi siempre azulado o blanco)
    cielo = (La > 150) & (np.abs(arriba[..., 1].astype(int) - 128) < 15)
    # el marcador de los partidos editados (arriba a la izquierda, cuadro amarillo con el resultado)
    marc = cv2.cvtColor(im[10:55, 120:200], cv2.COLOR_BGR2HSV)
    amarillo = ((marc[..., 0] > 15) & (marc[..., 0] < 35) & (marc[..., 1] > 120) & (marc[..., 2] > 150)).mean()
    return dict(L_arriba=float(La.mean()), oscuro_arriba=float((La < 45).mean()), cielo=float(cielo.mean()),
                L_total=float(L.mean()), marcador=float(amarillo))


def main():
    base = carpeta_videos()
    os.makedirs(os.path.join(AQUI, "explorar"), exist_ok=True)
    for rel in sys.argv[1:] or VIDEOS:  # (se pueden pasar videos sueltos como argumentos)
        ruta = os.path.join(base, rel)
        nombre = nombre_corto(ruta)
        salida = os.path.join(AQUI, "explorar", nombre + ".csv")
        if os.path.exists(salida):
            print("ya hecho:", nombre)
            continue
        info = info_video(ruta)
        fps = info[0]
        cada = int(round(fps * CADA_SEG))
        carpeta = os.path.join(AQUI, "mini", nombre)
        os.makedirs(carpeta, exist_ok=True)
        filas, t = [], time.time()
        for i, im in leer_espaciados(ruta, cada=cada, ancho=960, info=info):
            if im.shape[0] > im.shape[1]:
                continue
            m = medidas(im)
            m.update(frame=i, seg=i / fps)
            filas.append(m)
            cv2.imwrite(os.path.join(carpeta, f"{i:07d}.jpg"), im, [cv2.IMWRITE_JPEG_QUALITY, 85])
        df = pd.DataFrame(filas)
        df["video"] = rel
        df["fps"] = fps
        df.to_csv(salida + ".tmp", index=False)
        os.replace(salida + ".tmp", salida)
        print(f"{nombre}: {len(df)} cuadros en {time.time() - t:.0f} s", flush=True)


if __name__ == "__main__":
    main()
