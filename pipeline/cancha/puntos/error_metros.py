"""Error de la cancha en METROS sobre un split anotado (lo que importa para remates, goles y pelota afuera).

Para cada imagen: homografia verdadera (de los puntos anotados) contra la del modelo; se proyecta una grilla de
puntos de la cancha que caen dentro de la imagen y se mide la distancia en metros. Corre en CPU.

Uso:
  python pipeline/cancha/puntos/error_metros.py [--pesos pipeline/cancha/puntos/pesos/mejor.pth] [--split test]
"""
import argparse, os, sys
os.environ.setdefault("HIP_VISIBLE_DEVICES", "-1")
os.environ.setdefault("CUDA_VISIBLE_DEVICES", "-1")
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import entrenar as E

p = argparse.ArgumentParser()
p.add_argument("--pesos", default=os.path.join(AQUI, "pesos", "mejor.pth"))
p.add_argument("--datos", default=os.path.join(E.RAIZ, "etiquetado", "cancha_01"))
p.add_argument("--split", default="test")
a = p.parse_args()

import torch
ck = torch.load(a.pesos, map_location="cpu", weights_only=True)
E.ANCHO, E.ALTO = ck.get("ancho", E.ANCHO), ck.get("alto", E.ALTO)
red = E.crear_red(len(ck["nombres"]), ck["backbone"], preentrenada=False)
red.load_state_dict(ck["red"])
red.eval()
nombres, xy, largo = E.puntos_modelo()
grilla = np.float32([[x, y] for x in np.arange(0, 28.01, 1.0) for y in np.arange(0, 15.01, 1.0)])

errores, pix_med, malos = [], [], 0
for ruta, k, lado in E.leer_coco(os.path.join(a.datos, a.split)):
    img = cv2.imread(ruta)
    h, w = img.shape[:2]
    vis = k[:, 2] > 0
    Hv, _ = cv2.findHomography(k[vis, :2], xy[vis])           # imagen -> cancha, verdadera
    x = E.normalizar(cv2.resize(img, (E.ANCHO, E.ALTO), interpolation=cv2.INTER_AREA))
    with torch.no_grad():
        hm = red(torch.from_numpy(x.transpose(2, 0, 1)[None]))[0].numpy()
    pk = E.picos(hm)
    Hp, cal, n, _ = E.homografia(pk, xy, w / E.ANCHO, h / E.ALTO)
    # error en pixeles de cada punto visible (mediana: no la inflan los pocos puntos lejanos mal puestos)
    d = np.hypot(pk[vis, 0] * w / E.ANCHO - k[vis, 0], pk[vis, 1] * h / E.ALTO - k[vis, 1])
    pix_med.append(np.median(d))
    if Hp is None:
        malos += 1
        continue
    # puntos de la grilla que se ven en la imagen (segun la verdad)
    img_g = cv2.perspectiveTransform(grilla[None], np.linalg.inv(Hv))[0]
    dentro = (img_g[:, 0] >= 0) & (img_g[:, 0] < w) & (img_g[:, 1] >= 0.3 * h) & (img_g[:, 1] < h)
    if dentro.sum() < 4:
        continue
    pred = cv2.perspectiveTransform(img_g[dentro][None], Hp)[0]
    e = np.hypot(*(pred - grilla[dentro]).T)
    errores.append((np.median(e), np.percentile(e, 90), lado, os.path.basename(ruta)))

e = np.array([x[0] for x in errores])
print(f"{a.split}: {len(errores)} imagenes, sin homografia {malos}")
print(f"  error mediano por punto (pixeles 1080p): {np.median(pix_med):.1f} px")
print(f"  error de la cancha en metros: mediana {np.median(e):.2f} m, promedio {e.mean():.2f} m, "
      f"peor imagen {e.max():.2f} m, imagenes con < 0.5 m: {100 * np.mean(e < 0.5):.0f}%")
for med, p90, lado, nom in sorted(errores, key=lambda r: -r[0])[:5]:
    print(f"  {nom} ({lado}): mediana {med:.2f} m, p90 {p90:.2f} m")
