"""Entrena (afina) el detector RF-DETR en este PC con un dataset COCO estilo Roboflow.

Uso: python pipeline/entrenar_detector.py [--datos dataset_v2] [--salida resultados_v2] [--epocas 30] [--desde PESOS]
Parte de los pesos actuales (resultados/checkpoint_best_total.pth) salvo --desde. Mismos ajustes que el
entrenamiento del 28-10 (lr 1e-4, lote 4 x 4 acumulados). Un solo proceso de GPU, termina con salir().
Pesos nuevos: <salida>/checkpoint_best_total.pth (usar con analizar.py --detector).
"""
import argparse, os, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comun import PESOS, RAIZ, salir

p = argparse.ArgumentParser()
p.add_argument("--datos", default=os.path.join(RAIZ, "dataset_v2"))
p.add_argument("--salida", default=os.path.join(RAIZ, "resultados_v2"))
p.add_argument("--epocas", type=int, default=30)
p.add_argument("--desde", default=PESOS)
a = p.parse_args()

from rfdetr import RFDETRMedium

t0 = time.time()
import json
cats = json.load(open(os.path.join(a.datos, "train", "_annotations.coco.json"), encoding="utf-8"))["categories"]
n_clases = max(k["id"] for k in cats)  # como Roboflow: la categoria 0 es la supercategoria (v3: 9; v4 juntas: 6)
modelo = RFDETRMedium(pretrain_weights=a.desde, num_classes=n_clases)
modelo.train(dataset_dir=a.datos, output_dir=a.salida, epochs=a.epocas, batch_size=4, grad_accum_steps=4,
             lr=1e-4, num_workers=0, checkpoint_interval=10, tensorboard=False, run_test=True)
print(f"Listo en {(time.time() - t0) / 60:.0f} min -> {a.salida}", flush=True)
salir()
