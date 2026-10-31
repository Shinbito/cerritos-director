"""Hojas con las cajas NUMERADAS (indice dentro de la imagen), para que Claude anote correcciones.

Uso: python numerar.py LOTE DESDE CUANTAS [--por_hoja 4]  -> _revision_local/hojas_num/<lote>_NNN.jpg
LOTE: carpeta de etiquetado/ (lote_01, lote_02_noche) o dataset_train / dataset_valid / dataset_test (D:/futbol-bot/dataset/).
Mismo orden que el proyecto de Label Studio (sin las '(revisada)' ni las descartadas).
Cada caja: color de su clase y etiqueta "N clase" (N = indice para correcciones.json).
"""
import argparse, json, os, re
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)  # etiquetado/
PROYECTO = os.path.dirname(RAIZ)  # D:/futbol-bot


def carpeta_lote(lote):
    """dataset_train -> D:/futbol-bot/dataset/train; si no, etiquetado/<lote>."""
    if lote.startswith("dataset_"):
        return os.path.join(PROYECTO, "dataset", lote[len("dataset_"):])
    return os.path.join(RAIZ, lote)
COLOR = {"jugador_a": (32, 32, 224), "jugador_b": (32, 192, 32), "arbitro": (224, 192, 32), "arquero_a": (32, 144, 255),
         "arquero_b": (224, 64, 144), "balon": (0, 224, 255), "banca": (144, 144, 144), "espectador": (255, 255, 255)}
CORTO = {"jugador_a": "a", "jugador_b": "b", "arbitro": "ARB", "arquero_a": "Pa", "arquero_b": "Pb", "balon": "o",
         "banca": "bn", "espectador": "es"}


def orden_lote(lote):
    carpeta = carpeta_lote(lote)
    claude = json.load(open(os.path.join(AQUI, "notas_claude.json"), encoding="utf-8")).get(lote, {})
    fuera = set(claude.get("_descartar", []))
    orden, revisadas = [], set()
    lista = os.path.join(carpeta, "revisar_primero.txt")
    for linea in (open(lista, encoding="utf-8") if os.path.exists(lista) else []):
        m = re.match(r"\s*\d+\s+(\S+\.jpg)(\s+\(revisada\))?", linea)
        if m:
            orden.append(m.group(1))
            if m.group(2):
                revisadas.add(m.group(1))
    orden += sorted(f for f in os.listdir(carpeta) if f.endswith(".jpg") and f not in orden)
    return [f for f in orden if f not in revisadas and f not in fuera]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("lote")
    p.add_argument("desde", type=int)
    p.add_argument("cuantas", type=int)
    p.add_argument("--por_hoja", type=int, default=4)
    a = p.parse_args()
    carpeta = carpeta_lote(a.lote)
    coco = json.load(open(os.path.join(carpeta, "_annotations.coco.json"), encoding="utf-8"))
    cats = {k["id"]: k["name"] for k in coco["categories"]}
    imgs = {im["file_name"]: im for im in coco["images"]}
    cajas = {}
    for an in coco["annotations"]:
        cajas.setdefault(an["image_id"], []).append(an)
    sel = orden_lote(a.lote)[a.desde:a.desde + a.cuantas]
    salida = os.path.join(AQUI, "hojas_num")
    os.makedirs(salida, exist_ok=True)
    n = a.por_hoja
    cols = 2 if n > 1 else 1
    filas = (n + cols - 1) // cols
    w, h = 1920 // cols, 1080 // cols
    for k in range(0, len(sel), n):
        hoja = np.zeros((h * filas, w * cols, 3), np.uint8)
        for i, f in enumerate(sel[k:k + n]):
            img = cv2.imread(os.path.join(carpeta, f))
            # las de dataset/ son 512x512 (Roboflow las aplasto): se estiran de vuelta a 16:9
            ex, ey = w / img.shape[1], h / img.shape[0]
            img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)
            for j, an in enumerate(cajas.get(imgs[f]["id"], [])):
                cl = cats[an["category_id"]]
                x, y, bw, bh = an["bbox"]
                x, y, bw, bh = x * ex, y * ey, bw * ex, bh * ey
                c = COLOR.get(cl, (255, 0, 255))
                cv2.rectangle(img, (int(x), int(y)), (int(x + bw), int(y + bh)), c, 2)
                txt = f"{j}{CORTO.get(cl, cl)}"
                (tw, th), _ = cv2.getTextSize(txt, 0, 0.5, 1)
                ty = int(y) - 2 if y > th + 4 else int(y + th + 2)
                cv2.rectangle(img, (int(x), ty - th - 2), (int(x) + tw + 2, ty + 2), (0, 0, 0), -1)
                cv2.putText(img, txt, (int(x) + 1, ty), 0, 0.5, c, 1, cv2.LINE_AA)
            nombre = f[:-4] if len(f) < 60 else f[:40] + "..."  # los de Roboflow son larguisimos
            cv2.putText(img, f"{a.desde + k + i}: {nombre}", (8, h - 10), 0, 0.7, (0, 0, 0), 4)
            cv2.putText(img, f"{a.desde + k + i}: {nombre}", (8, h - 10), 0, 0.7, (255, 255, 255), 2)
            hoja[h * (i // cols):h * (i // cols + 1), w * (i % cols):w * (i % cols + 1)] = img
        ruta = os.path.join(salida, f"{a.lote}_{a.desde + k:03d}.jpg")
        cv2.imwrite(ruta, hoja, [cv2.IMWRITE_JPEG_QUALITY, 88])
        print(ruta)


if __name__ == "__main__":
    main()
