"""Separa imagenes que ningun detector uso para entrenar en grupos por tipo, para medir dia y noche por separado.

Uso: python pipeline/evaluacion/subconjuntos_eval.py [--datos dataset_v3] [--salida dataset_eval]
  dia      = dataset_v3/valid con prefijo lote_03_dia__ (v2 nunca vio dia; v3 no entreno con ellas, solo valido)
  noche    = dataset_v3/test con prefijo lote_02_noche__ (partido de noche reservado)
  roboflow = dataset_v3/test con prefijo dataset_test__
Cada grupo queda en <salida>/<grupo>/{train,valid,test}/ (los tres iguales, hardlinks: RF-DETR exige que exista train/
para reconocer el formato), listo para medir_detector.py --split test.
"""
import argparse, json, os

from comun import RAIZ

p = argparse.ArgumentParser()
p.add_argument("--datos", default=os.path.join(RAIZ, "dataset_v3"))
p.add_argument("--salida", default=os.path.join(RAIZ, "dataset_eval"))
a = p.parse_args()

GRUPOS = {"dia": ("valid", "lote_03_dia__"), "noche": ("test", "lote_02_noche__"), "roboflow": ("test", "dataset_test__")}
for grupo, (split, prefijo) in GRUPOS.items():
    c = json.load(open(os.path.join(a.datos, split, "_annotations.coco.json"), encoding="utf-8"))
    ims = [im for im in c["images"] if im["file_name"].startswith(prefijo)]
    ids = {im["id"] for im in ims}
    anns = [an for an in c["annotations"] if an["image_id"] in ids]
    for parte in ("train", "valid", "test"):
        dest = os.path.join(a.salida, grupo, parte)
        os.makedirs(dest, exist_ok=True)
        for im in ims:
            d = os.path.join(dest, im["file_name"])
            if not os.path.exists(d):
                os.link(os.path.join(a.datos, split, im["file_name"]), d)
        json.dump(dict(info=c.get("info", {}), categories=c["categories"], images=ims, annotations=anns),
                  open(os.path.join(dest, "_annotations.coco.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(f"{grupo}: {len(ims)} imagenes, {len(anns)} cajas")
