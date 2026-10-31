"""Detecciones de PRUEBA para el frente de equipos (no reemplaza a pipeline/detectar.py).

Corre el detector cada PASO cuadros en un tramo corto de un video y guarda el
resultado con el mismo formato que detectar.py, pero dentro de
pipeline/equipos/pruebas/<nombre>/ (asi no pisamos el cache de la etapa 1).

Uso:
  python pipeline/equipos/detectar_muestra.py VIDEO --inicio SEG --fin SEG [--paso 3]
"""
import argparse, json, os, sys, time
import cv2
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))
from comun import cargar_modelo, nombre_corto, salir

p = argparse.ArgumentParser()
p.add_argument("video")
p.add_argument("--inicio", type=float, default=0)
p.add_argument("--fin", type=float, default=None)
p.add_argument("--paso", type=int, default=3)
p.add_argument("--umbral", type=float, default=0.1)
a = p.parse_args()

cap = cv2.VideoCapture(a.video)
fps = cap.get(cv2.CAP_PROP_FPS)
total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
c_ini = int(a.inicio * fps)
c_fin = min(total, int(a.fin * fps)) if a.fin else total
nombre = nombre_corto(a.video, a.inicio, a.fin)
destino = os.path.join(AQUI, "pruebas", nombre)
os.makedirs(destino, exist_ok=True)

modelo = cargar_modelo()
nombres = modelo.class_names
nombres = dict(nombres) if isinstance(nombres, dict) else dict(enumerate(nombres))

print(f"{nombre}: cuadros {c_ini}-{c_fin}, paso {a.paso} -> {destino}", flush=True)
for _ in range(c_ini):  # sin cap.set: indice danado en los mp4 editados
    cap.grab()
filas, t0 = [], time.time()
for i in range(c_ini, c_fin):
    if (i - c_ini) % a.paso:
        cap.grab()  # saltar sin decodificar
        continue
    ok, frame = cap.read()
    if not ok:
        break
    det = modelo.predict(frame[:, :, ::-1].copy(), threshold=a.umbral)
    for (x1, y1, x2, y2), conf, cid in zip(det.xyxy, det.confidence, det.class_id):
        filas.append((i, float(x1), float(y1), float(x2), float(y2), float(conf), int(cid), nombres[int(cid)]))
    if (i - c_ini) % (a.paso * 100) == 0:
        print(f"  cuadro {i - c_ini}/{c_fin - c_ini} ({time.time() - t0:.0f} s)", flush=True)

pd.DataFrame(filas, columns=["frame", "x1", "y1", "x2", "y2", "conf", "class_id", "clase"]).to_parquet(
    os.path.join(destino, "detecciones.parquet"), index=False)
meta = {"video": os.path.abspath(a.video), "nombre": nombre, "fps": fps,
        "ancho": int(cap.get(3)), "alto": int(cap.get(4)), "cuadro_inicio": c_ini, "cuadro_fin": c_fin,
        "umbral": a.umbral, "paso": a.paso, "clases": {int(k): v for k, v in nombres.items()}, "completo": True}
with open(os.path.join(destino, "meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2, ensure_ascii=False)
print("Listo:", destino, flush=True)
salir()
