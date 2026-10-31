"""Etapa 1: corre el detector UNA vez sobre el video y guarda todo en cache/<nombre>/.

Uso:
  python pipeline/detectar.py VIDEO [--inicio SEG] [--fin SEG] [--umbral 0.1] [--nombre NOMBRE]
                                    [--fp16] [--lote N] [--compilar]
  --fp16: modelo en media precision (mas rapido); --lote N: N cuadros juntos por pasada de GPU;
  --compilar: compila el modelo (torchscript). Sin estas opciones se comporta como siempre.

Guarda detecciones con confianza baja (0.1 por defecto) para que las etapas
siguientes decidan que usar. Va guardando cada 300 cuadros, asi se puede
trabajar con un archivo parcial mientras termina.
"""
import argparse, json, os, sys, time
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comun import cargar_modelo, carpeta, info_video, leer_cuadros, nombre_corto, salir

p = argparse.ArgumentParser()
p.add_argument("video")
p.add_argument("--inicio", type=float, default=0)
p.add_argument("--fin", type=float, default=None)
p.add_argument("--umbral", type=float, default=0.1)
p.add_argument("--nombre", default=None, help="nombre de la carpeta en cache/ (por defecto sale del video)")
p.add_argument("--fp16", action="store_true", help="media precision")
p.add_argument("--lote", type=int, default=1, help="cuadros por pasada de GPU")
p.add_argument("--compilar", action="store_true", help="compilar el modelo (torchscript)")
a = p.parse_args()

info = info_video(a.video)
fps, ancho, alto, total = info
c_ini = int(a.inicio * fps)
c_fin = min(total, int(a.fin * fps)) if a.fin else total
nombre = a.nombre or nombre_corto(a.video, a.inicio, a.fin)
destino = carpeta(nombre)

modelo = cargar_modelo()
nombres = modelo.class_names
nombres = dict(nombres) if isinstance(nombres, dict) else dict(enumerate(nombres))
if a.fp16 or a.compilar or a.lote > 1:
    import torch
    modelo.inference(compile=a.compilar, batch_size=a.lote, dtype=torch.float16 if a.fp16 else torch.float32)

meta = {
    "video": os.path.abspath(a.video), "nombre": nombre, "fps": fps,
    "ancho": ancho, "alto": alto,
    "cuadro_inicio": c_ini, "cuadro_fin": c_fin, "umbral": a.umbral,
    "clases": {int(k): v for k, v in nombres.items()}, "completo": False,
    "modo": {"fp16": a.fp16, "lote": a.lote, "compilar": a.compilar},
}

def guardar(filas, completo):
    df = pd.DataFrame(filas, columns=["frame", "x1", "y1", "x2", "y2", "conf", "class_id", "clase"])
    tmp = os.path.join(destino, "detecciones.parquet.tmp")
    df.to_parquet(tmp, index=False)
    os.replace(tmp, os.path.join(destino, "detecciones.parquet"))
    meta["completo"] = completo
    meta["cuadros_procesados"] = int(df["frame"].max() - c_ini + 1) if len(df) else 0
    with open(os.path.join(destino, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)

print(f"{nombre}: cuadros {c_ini}-{c_fin} de {total} ({fps:.0f} fps) -> {destino}", flush=True)
filas, sin_clase, t0 = [], 0, time.time()
espera = []  # (indice, cuadro RGB) juntados para pasarlos de a --lote


def procesar(espera):
    global sin_clase
    imgs = [f for _, f in espera]
    dets = modelo.predict(imgs if len(imgs) > 1 else imgs[0], threshold=a.umbral, include_source_image=False)
    dets = dets if isinstance(dets, list) else [dets]
    for (i, _), det in zip(espera, dets):
        for (x1, y1, x2, y2), conf, cid in zip(det.xyxy, det.confidence, det.class_id):
            if int(cid) not in nombres:
                # El modelo a veces entrega class_id 9, que no es ninguna clase: se descarta
                sin_clase += 1
                continue
            filas.append((i, float(x1), float(y1), float(x2), float(y2), float(conf), int(cid), nombres[int(cid)]))


for i, frame in leer_cuadros(a.video, c_ini, c_fin, info):
    espera.append((i, frame[:, :, ::-1].copy()))
    if len(espera) == a.lote:
        procesar(espera)
        espera = []
    if (i - c_ini) % 300 == 299:
        guardar(filas, False)
        hechos = i - c_ini + 1
        resta = (time.time() - t0) / hechos * (c_fin - i)
        print(f"  {hechos}/{c_fin - c_ini} cuadros, faltan ~{resta / 60:.0f} min", flush=True)
if espera:
    procesar(espera)
guardar(filas, True)
print(f"Tiempo: {(time.time() - t0) / 60:.1f} min ({(c_fin - c_ini) / (time.time() - t0):.1f} cuadros/s)", flush=True)
print(f"Listo: {destino} ({sin_clase} detecciones sin clase descartadas)", flush=True)
salir()
