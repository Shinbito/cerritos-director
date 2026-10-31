"""Etapa 3 completa: tracking + identidad de jugadores -> cache/NOMBRE/tracks.parquet

Corre los pasos en orden, cada uno en su propio proceso:
  1 movimiento.py  movimiento de camara (paneos) y cortes de escena
  2 tracklets.py   tramos cortos con BoT-SORT + compensacion de camara
  3 recortes.py    recortes de cada tramo
  4 gpu.py         lectura de dorsales (EasyOCR) + apariencia (SigLIP, DINOv2), UN solo proceso de GPU
  5 identidad.py   union de tramos -> jugador_id

Uso: python pipeline/tracking/tracking.py NOMBRE [--desde N] [--cpu]
  --desde 5 rehace solo la union (rapido, para probar ajustes)
"""
import argparse, os, subprocess, sys, time

AQUI = os.path.dirname(os.path.abspath(__file__))
PASOS = ["movimiento.py", "tracklets.py", "recortes.py", "gpu.py", "identidad.py"]

p = argparse.ArgumentParser()
p.add_argument("nombre")
p.add_argument("--desde", type=int, default=1)
p.add_argument("--cpu", action="store_true")
a = p.parse_args()

entorno = dict(os.environ)
entorno.setdefault("HF_HOME", os.path.join(os.path.dirname(os.path.dirname(AQUI)), "cache", "huggingface"))
entorno.setdefault("OPENBLAS_NUM_THREADS", "4")
for k, paso in enumerate(PASOS, 1):
    if k < a.desde:
        continue
    cmd = [sys.executable, os.path.join(AQUI, paso), a.nombre]
    if a.cpu and paso == "gpu.py":
        cmd.append("--cpu")
    print(f"== Paso {k}: {paso}", flush=True)
    t0 = time.time()
    r = subprocess.run(cmd, cwd=AQUI, env=entorno)
    if r.returncode != 0:
        sys.exit(f"Fallo el paso {paso}")
    print(f"   ({time.time() - t0:.0f}s)", flush=True)
