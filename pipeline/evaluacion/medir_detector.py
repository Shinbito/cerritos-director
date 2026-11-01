"""Mide uno o varios pesos del detector en el mismo split (mAP COCO), en UN solo proceso de GPU.

Uso: python pipeline/evaluacion/medir_detector.py --datos dataset_v2 --split test resultados/checkpoint_best_total.pth resultados_v2/checkpoint_best_total.pth
Escribe evaluacion/detector_<split>.json con las metricas de cada uno.
--datos acepta varias carpetas separadas por coma (ej. dataset_eval/dia,dataset_eval/noche): se miden todas en el mismo proceso
y el json queda {carpeta: {pesos: metricas}} (evaluacion/detector_<split>_grupos.json).
"""
import argparse, json, os, sys, time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import RAIZ, clases_pesos, salir

p = argparse.ArgumentParser()
p.add_argument("pesos", nargs="+")
p.add_argument("--datos", default=os.path.join(RAIZ, "dataset_v2"))
p.add_argument("--split", default="test")
a = p.parse_args()

from rfdetr import RFDETRMedium

carpetas = a.datos.split(",")
res = {}
for ruta in a.pesos:
    m = RFDETRMedium(pretrain_weights=ruta, num_classes=clases_pesos(ruta))
    for datos in carpetas:
        t0 = time.time()
        met = m.evaluate(split=a.split, dataset_dir=datos, batch_size=4, num_workers=0,
                         output_dir=os.path.join(RAIZ, "evaluacion", "tmp_eval"))
        r = {k: (float(v) if hasattr(v, "__float__") else v) for k, v in dict(met).items()} if met else {}
        res.setdefault(datos, {})[ruta] = r
        print(f"{datos} | {ruta}: {json.dumps(r)[:400]} ({time.time() - t0:.0f} s)", flush=True)
os.makedirs(os.path.join(RAIZ, "evaluacion"), exist_ok=True)
nombre = f"detector_{a.split}.json" if len(carpetas) == 1 else f"detector_{a.split}_grupos.json"
json.dump(res if len(carpetas) > 1 else res[carpetas[0]], open(os.path.join(RAIZ, "evaluacion", nombre), "w"), indent=1)
salir()
