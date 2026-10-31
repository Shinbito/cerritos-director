"""Prueba de velocidad: tres formas de preparar los cuadros para el detector (mismos cuadros, mismo modelo).

  A  como detectar.py: cuadro 1920x1080 en numpy -> rf-detr lo convierte en CPU y lo achica en GPU
  B  ffmpeg entrega el cuadro ya achicado a 576x576 (lo que usa el modelo); las cajas se reescalan a 1920x1080
  C  cuadro 1920x1080 en uint8 se manda a la GPU y ahi se convierte a decimales

Uso: python pipeline/evaluacion/prueba_preparar.py VIDEO [--inicio 600] [--cuadros 240]
Imprime cuadros/s de cada forma y cuanto se parecen las detecciones de B y C a las de A.
"""
import argparse, os, subprocess, shutil, sys, time
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import FFMPEG_WINGET, cargar_modelo, info_video, leer_cuadros, salir

p = argparse.ArgumentParser()
p.add_argument("video")
p.add_argument("--inicio", type=float, default=600)
p.add_argument("--cuadros", type=int, default=240)
a = p.parse_args()

info = info_video(a.video)
fps, W, H, _ = info
c0 = int(a.inicio * fps)
c1 = c0 + a.cuadros
modelo = cargar_modelo()
import torch
R = modelo.model.resolution
print(f"Resolucion del modelo: {R}x{R}; video {W}x{H}", flush=True)


def chicos():
    """Cuadros achicados por ffmpeg a RxR (mismo -ss despues de -i que leer_cuadros)."""
    exe = shutil.which("ffmpeg") or FFMPEG_WINGET
    cmd = [exe, "-hide_banner", "-loglevel", "error", "-i", a.video, "-ss", f"{c0 / fps:.6f}",
           "-frames:v", str(a.cuadros), "-vf", f"scale={R}:{R}:flags=bilinear", "-an", "-f", "rawvideo",
           "-pix_fmt", "rgb24", "-"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    tam = R * R * 3
    i = c0
    while True:
        d = proc.stdout.read(tam)
        if len(d) < tam:
            break
        yield i, np.frombuffer(d, np.uint8).reshape(R, R, 3)
        i += 1
    proc.kill()


def cajas(det, ex=1.0, ey=1.0):
    m = det.confidence >= 0.5
    b = det.xyxy[m].copy()
    b[:, [0, 2]] *= ex
    b[:, [1, 3]] *= ey
    return b, det.class_id[m]


def correr(nombre, cuadros, preparar, ex=1.0, ey=1.0):
    # el video se lee entero a memoria antes (para medir solo preparar + detectar)
    lista = list(cuadros)
    for _, f in lista[:5]:  # calentar
        modelo.predict(preparar(f), threshold=0.1, include_source_image=False)
    torch.cuda.synchronize()
    t0 = time.time()
    salida = []
    for _, f in lista:
        salida.append(cajas(modelo.predict(preparar(f), threshold=0.1, include_source_image=False), ex, ey))
    torch.cuda.synchronize()
    v = len(lista) / (time.time() - t0)
    print(f"{nombre}: {v:5.1f} cuadros/s", flush=True)
    return salida, v


def parecido(ref, otro):
    """% de cajas (conf>=0.5) de ref con una caja de la misma clase en otro con IoU >= 0.7."""
    ok = tot = 0
    for (ba, ca), (bb, cb) in zip(ref, otro):
        for box, c in zip(ba, ca):
            tot += 1
            sel = bb[cb == c]
            if len(sel):
                x1 = np.maximum(box[0], sel[:, 0]); y1 = np.maximum(box[1], sel[:, 1])
                x2 = np.minimum(box[2], sel[:, 2]); y2 = np.minimum(box[3], sel[:, 3])
                inter = np.clip(x2 - x1, 0, None) * np.clip(y2 - y1, 0, None)
                area = lambda q: (q[..., 2] - q[..., 0]) * (q[..., 3] - q[..., 1])
                ok += (inter / (area(box) + area(sel) - inter) >= 0.7).any()
    return 100 * ok / max(1, tot), tot


dev = modelo.model.device
A, va = correr("A (como hoy, 1920x1080 en CPU)", leer_cuadros(a.video, c0, c1, info), lambda f: f[:, :, ::-1].copy())
B, vb = correr(f"B (ffmpeg achica a {R}x{R})", chicos(), lambda f: f.copy(), W / R, H / R)
C, vc = correr("C (1920x1080 a GPU y conversion en GPU)", leer_cuadros(a.video, c0, c1, info),
               lambda f: torch.from_numpy(f[:, :, ::-1].copy()).to(dev).permute(2, 0, 1).float().div_(255))
for n, o, v in (("B", B, vb), ("C", C, vc)):
    pct, tot = parecido(A, o)
    print(f"{n}: {v / va:.2f}x la velocidad de A; {pct:.1f}% de las {tot} cajas de A (conf>=0.5) tambien aparecen", flush=True)
salir()
