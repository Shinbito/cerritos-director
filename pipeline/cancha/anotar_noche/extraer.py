"""Paso 1: saca cuadros de un video a disco (una sola lectura con ffmpeg, sin cargar el video en memoria).

  chico/  960x540 a ~6 cuadros por segundo (para seguir la camara con flujo optico + lineas)
  grande/ 1920x1080 a 1 cuadro por segundo (candidatos a imagen del dataset)

Uso:
  python extraer.py "edicion 9/fecha 2/Paltas vs Pulmone.mp4" --marcador
  python extraer.py "edicion 9/fecha 2/Whisky vs Unión la Villa.mp4" --marcador --excluir 560-760
  opciones: --nombre (por defecto el nombre corto del video), --inicio/--fin en segundos, --prueba (solo cuadros 1 de 4)
Escribe en etiquetado/cancha_01/_trabajo/<nombre>/ (info.json + carpetas chico/ y grande/).
"""
import argparse, os, time
import cv2

from base import (ruta_video, info_video, leer_cuadros, nombre_corto, carpeta_trabajo, guardar_json)

ap = argparse.ArgumentParser()
ap.add_argument("video")
ap.add_argument("--nombre")
ap.add_argument("--marcador", action="store_true", help="video editado con marcador arriba a la izquierda")
ap.add_argument("--excluir", action="append", default=[], help="tramo a-b en segundos que NO se guarda")
ap.add_argument("--inicio", type=float, default=0)
ap.add_argument("--fin", type=float, default=None)
ap.add_argument("--chico_fps", type=float, default=6)
ap.add_argument("--solo_grande", action="store_true", help="solo los cuadros grandes (1 por segundo), no toca info.json")
a = ap.parse_args()

ruta = ruta_video(a.video)
nombre = a.nombre or nombre_corto(ruta)
info = info_video(ruta)
fps, ancho, alto, total = info
paso_chico = max(1, int(round(fps / a.chico_fps)))
paso_grande = paso_chico * max(1, int(round(fps / paso_chico)))  # ~1 por segundo, multiplo de paso_chico
excluir = [tuple(float(x) for x in e.split("-")) for e in a.excluir]
f0 = int(round(a.inicio * fps))
f1 = int(round(a.fin * fps)) if a.fin else None

dest = carpeta_trabajo(nombre)
os.makedirs(os.path.join(dest, "chico"), exist_ok=True)
os.makedirs(os.path.join(dest, "grande"), exist_ok=True)
if not a.solo_grande:
    guardar_json(os.path.join(dest, "info.json"), dict(
        video=a.video, ruta=ruta, nombre=nombre, fps=fps, ancho=ancho, alto=alto, total=total,
        paso_chico=paso_chico, paso_grande=paso_grande, marcador=a.marcador, excluir=excluir, completo=False))
print(f"{nombre}: {fps:.2f} fps {ancho}x{alto}, {total} cuadros; chico cada {paso_chico}, grande cada {paso_grande}",
      flush=True)

t0 = time.time()
n_ch = n_gr = 0
ultimo = f0
for fr, img in leer_cuadros(ruta, f0, f1, info):
    ultimo = fr
    if fr % paso_chico:
        continue
    seg = fr / fps
    if any(x0 <= seg <= x1 for x0, x1 in excluir):
        continue
    if (ancho, alto) != (1920, 1080):
        img = cv2.resize(img, (1920, 1080), interpolation=cv2.INTER_AREA)
    if not a.solo_grande:
        chico = cv2.resize(img, (960, 540), interpolation=cv2.INTER_AREA)
        cv2.imwrite(os.path.join(dest, "chico", f"{fr:06d}.jpg"), chico, [cv2.IMWRITE_JPEG_QUALITY, 90])
    n_ch += 1
    if fr % paso_grande == 0:
        cv2.imwrite(os.path.join(dest, "grande", f"{fr:06d}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 93])
        n_gr += 1
    if n_ch % 1500 == 0:
        print(f"  {seg:.0f} s  ({time.time() - t0:.0f} s de proceso)", flush=True)

if not a.solo_grande:
    guardar_json(os.path.join(dest, "info.json"), dict(
        video=a.video, ruta=ruta, nombre=nombre, fps=fps, ancho=ancho, alto=alto, total=total,
        paso_chico=paso_chico, paso_grande=paso_grande, marcador=a.marcador, excluir=excluir, completo=True,
        ultimo_cuadro=ultimo))
print(f"listo {nombre}: {n_ch} chicos, {n_gr} grandes en {time.time() - t0:.0f} s", flush=True)
