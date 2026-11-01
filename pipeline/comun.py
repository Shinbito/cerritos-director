"""Utilidades compartidas por todas las etapas del pipeline.

Cada video procesado tiene su carpeta en cache/<nombre>/ con:
  meta.json            fps, ancho, alto, cuadros, ruta del video, nombres de clases
  detecciones.parquet  una fila por deteccion (salida de detectar.py)
Las demas etapas escriben sus propios archivos en esa misma carpeta (ver CONTRATO.md).
"""
import json, os, re, unicodedata
import pandas as pd

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(RAIZ, "cache")
# Pesos del detector; DETECTOR_PESOS permite probar otro modelo (ej. uno reentrenado) sin tocar este archivo
PESOS = os.environ.get("DETECTOR_PESOS") or os.path.join(RAIZ, "resultados", "checkpoint_best_total.pth")


def nombre_corto(ruta_video, inicio=0, fin=None):
    base = os.path.splitext(os.path.basename(ruta_video))[0]
    base = unicodedata.normalize("NFKD", base).encode("ascii", "ignore").decode()
    base = re.sub(r"[^A-Za-z0-9]+", "_", base).strip("_").lower()
    if inicio or fin:
        base += f"_{int(inicio)}s-{int(fin) if fin else 'fin'}s"
    return base


def carpeta(nombre):
    ruta = os.path.join(CACHE, nombre)
    os.makedirs(ruta, exist_ok=True)
    return ruta


def leer_meta(nombre):
    with open(os.path.join(CACHE, nombre, "meta.json"), encoding="utf-8") as f:
        return json.load(f)


def leer_detecciones(nombre):
    return pd.read_parquet(os.path.join(CACHE, nombre, "detecciones.parquet"))


FFMPEG_WINGET = os.path.expandvars(
    r"%LOCALAPPDATA%\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe"
    r"\ffmpeg-8.1.1-full_build\bin\ffmpeg.exe")


def info_video(ruta):
    """fps, ancho, alto y cantidad de cuadros (solo lee los datos del archivo)."""
    import cv2
    cap = cv2.VideoCapture(ruta)
    info = (cap.get(cv2.CAP_PROP_FPS), int(cap.get(3)), int(cap.get(4)), int(cap.get(cv2.CAP_PROP_FRAME_COUNT)))
    cap.release()
    return info


def leer_cuadros(ruta, inicio=0, fin=None, info=None):
    """Entrega (indice, cuadro BGR) desde el cuadro `inicio` hasta `fin` (sin incluir).

    Decodifica con ffmpeg en un proceso aparte. Si OpenCV abre un video DESPUES de
    cargar el modelo en la GPU (ROCm), las predicciones siguientes se cuelgan al rato
    (ej. Whisky vs Union la Villa). Por eso: llamar info_video() ANTES de cargar_modelo()
    y pasar su resultado en `info`. No saltar con cap.set: el indice de los mp4
    editados esta danado.
    """
    import shutil, subprocess
    import numpy as np
    exe = shutil.which("ffmpeg") or FFMPEG_WINGET
    fps, ancho, alto, _ = info or info_video(ruta)
    cmd = [exe, "-hide_banner", "-loglevel", "error", "-i", ruta]
    if inicio:
        cmd += ["-ss", f"{inicio / fps:.6f}"]  # despues de -i: exacto aunque el indice este danado
    if fin is not None:
        cmd += ["-frames:v", str(fin - inicio)]
    cmd += ["-an", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=ancho * alto * 3 * 4)
    tam = ancho * alto * 3
    i = inicio
    try:
        while fin is None or i < fin:
            datos = proc.stdout.read(tam)
            if len(datos) < tam:
                break
            yield i, np.frombuffer(datos, np.uint8).reshape(alto, ancho, 3)
            i += 1
    finally:
        proc.kill()


def salir(codigo=0):
    """Termina el proceso de inmediato. Con ROCm en Windows, sys.exit y os._exit
    se quedan pegados al descargar las librerias de la GPU y el proceso queda zombi
    ocupando memoria. Llamar al final de todo script que use la GPU."""
    import sys
    sys.stdout.flush()
    sys.stderr.flush()
    if os.name == "nt":
        import ctypes
        k32 = ctypes.windll.kernel32
        k32.TerminateProcess(k32.GetCurrentProcess(), codigo)
    os._exit(codigo)


def _error_y_salir(tipo, valor, tb):
    # Un error no atrapado deja el proceso zombi con ROCm (no se cierra nunca y parece
    # "colgado"). Se muestra el error y se cierra el proceso de verdad.
    import sys, traceback
    traceback.print_exception(tipo, valor, tb)
    salir(1)


import sys as _sys
_sys.excepthook = _error_y_salir


def clases_pesos(ruta):
    """num_classes guardado en unos pesos de RF-DETR (9 en v2/v3 con jugador_a/b; menos desde v4, que junta los
    equipos en 'jugador' y 'arquero'). Si no se puede leer, 9."""
    try:
        import torch
        ck = torch.load(ruta, map_location="cpu", weights_only=False)
        return int((ck.get("model_config") or {}).get("num_classes") or (ck.get("args") or {}).get("num_classes") or 9)
    except Exception:
        return 9


# Clases de PERSONA que devuelve el detector: con equipo (v2/v3) o juntas (v4+). El equipo lo decide roles.py por color.
PERSONAS_DET = ["jugador", "arquero", "jugador_a", "jugador_b", "arquero_a", "arquero_b", "arbitro", "banca", "espectador"]


def cargar_modelo():
    from rfdetr import RFDETRMedium
    return RFDETRMedium(pretrain_weights=PESOS, num_classes=clases_pesos(PESOS))
