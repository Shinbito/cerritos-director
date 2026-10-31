import glob, json
import supervision as sv
from PIL import Image
from rfdetr import RFDETRMedium

modelo = RFDETRMedium(pretrain_weights="resultados/checkpoint_best_total.pth")

try:
    nombres = modelo.class_names
except AttributeError:
    d = json.load(open("dataset/train/_annotations.coco.json"))
    nombres = {c["id"]: c["name"] for c in d["categories"]}

imagen_ruta = glob.glob("dataset/test/*.jpg")[0]
imagen = Image.open(imagen_ruta)
det = modelo.predict(imagen, threshold=0.5)
det = det[det.class_id < len(nombres)]  # a veces sale class_id 9, que no es ninguna clase

etiquetas = [f"{nombres[c]} {p:.2f}" for c, p in zip(det.class_id, det.confidence)]
img = sv.BoxAnnotator().annotate(imagen.copy(), det)
img = sv.LabelAnnotator().annotate(img, det, etiquetas)
img.save("prueba.jpg")
print("Detectados:", etiquetas)
import os
os._exit(0)