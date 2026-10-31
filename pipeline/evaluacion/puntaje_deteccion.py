"""Puntaje del detector (etapa 1) contra las anotaciones COCO de dataset/test (u otra carpeta).

Dos formas:
  python puntaje_deteccion.py --correr                 corre el modelo (comun.cargar_modelo) sobre las imagenes
  python puntaje_deteccion.py --pred preds.json        usa predicciones ya hechas (formato resultados COCO,
                                                       category_id segun el json de anotaciones)
Opciones: --carpeta dataset/test  --umbral 0.1

Mide con pycocotools: mAP 0.5:0.95, mAP 0.5, AP por clase y recall maximo (AR@100).
Las clases se cruzan por NOMBRE (el modelo usa 0..8, el json COCO usa 1..9).
"""
import argparse, contextlib, io, json, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rutas import RAIZ
from metricas import guardar_reporte

IGNORAR = {"futbol-5x5-stats"}  # supercategoria de Roboflow, no es una clase real


def correr_modelo(coco_gt, carpeta, umbral):
    import cv2
    sys.path.insert(0, os.path.join(RAIZ, "pipeline"))
    from comun import cargar_modelo
    modelo = cargar_modelo()
    nombres = modelo.class_names
    nombres = dict(nombres) if isinstance(nombres, dict) else dict(enumerate(nombres))
    por_nombre = {c["name"]: c["id"] for c in coco_gt.loadCats(coco_gt.getCatIds()) if c["name"] not in IGNORAR}
    res = []
    for img in coco_gt.loadImgs(coco_gt.getImgIds()):
        im = cv2.imread(os.path.join(carpeta, img["file_name"]))
        det = modelo.predict(im[:, :, ::-1].copy(), threshold=umbral)
        for (x1, y1, x2, y2), c, k in zip(det.xyxy, det.confidence, det.class_id):
            n = nombres[int(k)]
            if n in por_nombre:
                res.append({"image_id": img["id"], "category_id": por_nombre[n],
                            "bbox": [float(x1), float(y1), float(x2 - x1), float(y2 - y1)], "score": float(c)})
    return res


def evaluar(coco_gt, resultados):
    from pycocotools.cocoeval import COCOeval
    if not resultados:
        return {"nota": "sin predicciones"}
    coco_dt = coco_gt.loadRes(resultados)
    cats = [c for c in coco_gt.loadCats(coco_gt.getCatIds()) if c["name"] not in IGNORAR]
    with contextlib.redirect_stdout(io.StringIO()):
        e = COCOeval(coco_gt, coco_dt, "bbox")
        e.params.catIds = [c["id"] for c in cats]
        e.evaluate(); e.accumulate(); e.summarize()
    out = {"mAP": round(float(e.stats[0]), 4), "mAP50": round(float(e.stats[1]), 4),
           "AR100": round(float(e.stats[8]), 4), "por_clase": {}}
    prec = e.eval["precision"]  # [iou, recall, clase, area, maxdet]
    for k, c in enumerate(cats):
        p = prec[:, :, k, 0, -1]
        p50 = prec[0, :, k, 0, -1]
        n = len(coco_gt.getAnnIds(catIds=[c["id"]]))
        out["por_clase"][c["name"]] = {
            "AP": round(float(p[p > -1].mean()), 4) if (p > -1).any() else None,
            "AP50": round(float(p50[p50 > -1].mean()), 4) if (p50 > -1).any() else None,
            "cajas_verdad": n}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--carpeta", default=os.path.join(RAIZ, "dataset", "test"))
    ap.add_argument("--pred", help="json de resultados COCO")
    ap.add_argument("--correr", action="store_true")
    ap.add_argument("--umbral", type=float, default=0.1)
    ap.add_argument("--nombre", default="test")
    a = ap.parse_args()
    from pycocotools.coco import COCO
    with contextlib.redirect_stdout(io.StringIO()):
        gt = COCO(os.path.join(a.carpeta, "_annotations.coco.json"))
    if a.pred:
        with open(a.pred, encoding="utf-8") as f:
            res = json.load(f)
    elif a.correr:
        res = correr_modelo(gt, a.carpeta, a.umbral)
    else:
        sys.exit("usar --correr o --pred archivo.json")
    rep = {"carpeta": a.carpeta, "imagenes": len(gt.getImgIds()), **evaluar(gt, res)}
    print(json.dumps(rep, indent=1, ensure_ascii=False))
    guardar_reporte(f"deteccion_{a.nombre}", rep)


if __name__ == "__main__":
    main()
