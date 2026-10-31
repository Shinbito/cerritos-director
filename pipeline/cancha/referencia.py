"""Herramienta para marcar a mano un cuadro de referencia (4 o mas puntos de la cancha).

Uso:
  python pipeline/cancha/referencia.py VIDEO SEGUNDO [--inicio s --fin s]
    (--inicio/--fin igual que en calibrar.py, solo para que el nombre del cache coincida)

Se abre el cuadro. Haz click en un punto de la cancha y escribe en la consola su numero (ver modelo_cancha.png).
Teclas en la ventana: z = deshacer el ultimo, q = terminar y guardar, ESC = salir sin guardar.
Al guardar se agrega a pipeline/cancha/referencias/<nombre>.json y se muestra como calzan las lineas.
"""
import argparse, json, os, sys
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI); sys.path.insert(0, os.path.dirname(AQUI))
from comun import nombre_corto  # noqa: E402
from modelo import cargar  # noqa: E402
import ajuste  # noqa: E402
from calibrar import dibujar  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("video"); ap.add_argument("segundo", type=float)
ap.add_argument("--inicio", type=float, default=0); ap.add_argument("--fin", type=float, default=None)
a = ap.parse_args()
nombre = nombre_corto(a.video, a.inicio, a.fin)
modelo = cargar()
pk = {p["id"]: p for p in modelo["puntos_clave"]}
cap = cv2.VideoCapture(a.video)
fps = cap.get(cv2.CAP_PROP_FPS)
frame = int(round(a.segundo * fps))
for _ in range(frame):  # sin cap.set: avanzar con grab (indice danado en los mp4 editados)
    cap.grab()
ok, img = cap.read()
if not ok:
    sys.exit("no pude leer ese cuadro")
esc = 0.6  # la ventana se muestra mas chica
puntos = []  # [id, u, v]


def pintar():
    vis = cv2.resize(img, None, fx=esc, fy=esc)
    for i, u, v in puntos:
        cv2.circle(vis, (int(u * esc), int(v * esc)), 5, (0, 255, 255), -1)
        cv2.putText(vis, str(i), (int(u * esc) + 6, int(v * esc) - 6), 0, 0.6, (0, 255, 255), 2)
    cv2.imshow("referencia", vis)


def click(ev, x, y, *_):
    if ev == cv2.EVENT_LBUTTONDOWN:
        u, v = x / esc, y / esc
        txt = input(f"punto en ({u:.0f},{v:.0f}) -> numero de punto clave (Enter = cancelar): ").strip()
        if txt.isdigit() and int(txt) in pk:
            puntos.append([int(txt), round(u, 1), round(v, 1)])
            print("  ", pk[int(txt)]["nombre"])
        pintar()


cv2.namedWindow("referencia"); cv2.setMouseCallback("referencia", click); pintar()
while True:
    k = cv2.waitKey(50) & 0xFF
    if k == ord("z") and puntos:
        puntos.pop(); pintar()
    elif k == 27:
        sys.exit("salir sin guardar")
    elif k == ord("q"):
        break
if len(puntos) < 4:
    sys.exit("hacen falta al menos 4 puntos")
W = np.float32([[pk[i]["x"], pk[i]["y"]] for i, _, _ in puntos]); I = np.float32([[u, v] for _, u, v in puntos])
H, _ = cv2.findHomography(W, I)
H = ajuste.orientar(H, W)
b, am, _ = ajuste.mascaras(img)
Hr, info = ajuste.refinar(H, b, modelo, amarillo=am)
print("ajuste a las lineas:", info)
ruta = os.path.join(AQUI, "referencias", f"{nombre}.json")
os.makedirs(os.path.dirname(ruta), exist_ok=True)
data = json.load(open(ruta, encoding="utf-8-sig")) if os.path.exists(ruta) else {"referencias": []}
data["referencias"] = [r for r in data["referencias"] if r["frame"] != frame]
data["referencias"].append({"frame": frame, "puntos": puntos})
json.dump(data, open(ruta, "w", encoding="utf-8"), indent=1)
print("guardado en", ruta)
cv2.imshow("referencia", cv2.resize(dibujar(img, Hr if info["ok"] else H, modelo, "lineas del modelo"), None, fx=esc, fy=esc))
cv2.waitKey(0)
