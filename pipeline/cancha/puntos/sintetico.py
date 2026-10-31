"""Canchas sinteticas: dibuja las lineas de modelo_cancha.json vistas desde camaras al azar (como las de la liga:
desde el costado, a media altura, con paneo) y guarda COCO keypoints con los 36 puntos ya marcados.
Sirve para probar entrenar.py sin datos reales y como preentrenamiento.

Uso:
  python pipeline/cancha/puntos/sintetico.py [--n 400] [--salida pipeline/cancha/puntos/sintetico]
"""
import argparse, json, os, random
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
RUTA_MODELO = os.path.join(os.path.dirname(AQUI), "modelo_cancha.json")
_AJUSTADO = os.path.join(os.path.dirname(AQUI), "anotar_auto", "modelo_ajustado.json")  # medidas corregidas (C2)
if os.path.exists(_AJUSTADO):
    RUTA_MODELO = _AJUSTADO
W, H = 1920, 1080


def camara_al_azar(largo, ancho):
    """Homografia cancha (metros) -> imagen: lateral lejano arriba, cercano abajo (a veces fuera de cuadro)."""
    y_lejos = random.uniform(250, 480)
    y_cerca = random.uniform(1050, 1700)
    x0 = random.uniform(-900, 300)
    largo_lejos = random.uniform(1700, 2800)
    abre = random.uniform(500, 1600)
    esq = np.float32([[x0, y_lejos], [x0 + largo_lejos, y_lejos],
                      [x0 + largo_lejos + abre, y_cerca], [x0 - abre, y_cerca]])
    esq[:, 0] += random.uniform(-1300, 1300)          # paneo
    esq[:, 1] += np.float32([random.uniform(-40, 40) for _ in range(4)])  # inclinacion
    cancha = np.float32([[0, 0], [largo, 0], [largo, ancho], [0, ancho]])
    return cv2.getPerspectiveTransform(cancha, esq)


def dibujar(m, Hc):
    p = m["params"]
    # fondo: pasto y reja arriba, cancha rosada con ruido
    img = np.zeros((H, W, 3), np.uint8)
    img[:] = (random.randint(40, 90), random.randint(100, 150), random.randint(50, 90))
    borde = np.float32([[-2, -2], [p["largo"] + 2, -2], [p["largo"] + 2, p["ancho"] + 2], [-2, p["ancho"] + 2]])
    poli = cv2.perspectiveTransform(borde[None], Hc)[0].astype(np.int32)
    rosa = (random.randint(110, 150), random.randint(110, 150), random.randint(170, 220))
    cv2.fillPoly(img, [poli], rosa)
    ruido = np.random.normal(0, random.uniform(3, 10), img.shape).astype(np.int16)
    img = np.clip(img.astype(np.int16) + ruido, 0, 255).astype(np.uint8)
    for nombre, l in m["lineas"].items():
        pts = cv2.perspectiveTransform(np.float32(l["pts"])[None], Hc)[0]
        if not np.isfinite(pts).all():
            continue
        color = (240, 240, 240) if l.get("color", "blanco") == "blanco" else (40, 160, 230)
        grosor = max(2, int(random.uniform(3, 7)))
        cv2.polylines(img, [pts.astype(np.int32)], False, color, grosor, cv2.LINE_AA)
    # algunos "jugadores" (rectangulos) que tapan lineas
    for _ in range(random.randint(0, 10)):
        x, y = random.randint(0, W), random.randint(300, H)
        h = int(60 + (y - 300) * 0.4)
        cv2.rectangle(img, (x, y - h), (x + h // 3, y), [random.randint(0, 255) for _ in range(3)], -1)
    return cv2.GaussianBlur(img, (0, 0), random.uniform(0.5, 1.5))


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--n", type=int, default=400)
    a.add_argument("--salida", default=os.path.join(AQUI, "sintetico"))
    a = a.parse_args()
    with open(RUTA_MODELO, encoding="utf-8") as f:
        m = json.load(f)
    pk = m["puntos_clave"]
    xy = np.float32([[p["x"], p["y"]] for p in pk])
    for split, n in (("train", int(a.n * 0.85)), ("valid", a.n - int(a.n * 0.85))):
        carpeta = os.path.join(a.salida, split)
        os.makedirs(carpeta, exist_ok=True)
        imagenes, anot = [], []
        for i in range(n):
            Hc = camara_al_azar(m["params"]["largo"], m["params"]["ancho"])
            img = dibujar(m, Hc)
            q = cv2.perspectiveTransform(xy[None], Hc)[0]
            dentro = (q[:, 0] >= 0) & (q[:, 0] < W) & (q[:, 1] >= 0) & (q[:, 1] < H)
            k = np.concatenate([q, np.where(dentro, 2, 0)[:, None]], 1)
            k[~dentro, :2] = 0
            nombre = f"sint_{i:05d}.jpg"
            cv2.imwrite(os.path.join(carpeta, nombre), img, [cv2.IMWRITE_JPEG_QUALITY, 85])
            imagenes.append({"id": i, "file_name": nombre, "width": W, "height": H})
            anot.append({"id": i, "image_id": i, "category_id": 1, "num_keypoints": int(dentro.sum()),
                         "keypoints": [round(float(v), 1) for v in k.ravel()]})
        coco = {"images": imagenes, "annotations": anot,
                "categories": [{"id": 1, "name": "cancha", "keypoints": [p["nombre"] for p in pk], "skeleton": []}]}
        with open(os.path.join(carpeta, "_annotations.coco.json"), "w", encoding="utf-8") as f:
            json.dump(coco, f)
        print(f"{split}: {n} imagenes -> {carpeta}")


if __name__ == "__main__":
    main()
