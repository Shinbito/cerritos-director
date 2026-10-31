"""Mide uno o varios pesos del detector en el mismo split (mAP COCO), en UN solo proceso de GPU.

Uso: python pipeline/evaluacion/medir_detector.py --datos dataset_v2 --split test resultados/checkpoint_best_total.pth resultados_v2/checkpoint_best_total.pth
Escribe evaluacion/detector_<split>.json con las metricas de cada uno.
"""
import argparse, json, os, sys, time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import RAIZ, salir

p = argparse.ArgumentParser()
p.add_argument("pesos", nargs="+")
p.add_argument("--datos", default=os.path.join(RAIZ, "dataset_v2"))
p.add_argument("--split", default="test")
a = p.parse_args()

from rfdetr import RFDETRMedium

res = {}
for ruta in a.pesos:
    t0 = time.time()
    m = RFDETRMedium(pretrain_weights=ruta, num_classes=9)
    met = m.evaluate(split=a.split, dataset_dir=a.datos, batch_size=4, num_workers=0,
                     output_dir=os.path.join(RAIZ, "evaluacion", "tmp_eval"))
    res[ruta] = {k: (float(v) if hasattr(v, "__float__") else v) for k, v in dict(met).items()} if met else {}
    print(f"{ruta}: {json.dumps(res[ruta])[:400]} ({time.time() - t0:.0f} s)", flush=True)
os.makedirs(os.path.join(RAIZ, "evaluacion"), exist_ok=True)
json.dump(res, open(os.path.join(RAIZ, "evaluacion", f"detector_{a.split}.json"), "w"), indent=1)
salir()
