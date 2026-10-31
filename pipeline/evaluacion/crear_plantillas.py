"""Crea las plantillas de digitos para marcador.py, a partir de cuadros que revise a ojo.

Reloj: en Whisky vs Union la Villa, en el segundo 30 de video el reloj dice 1T 00:47 y corre
segundo a segundo hasta el entretiempo. Tomamos la ultima cifra del reloj desde el segundo 30
al 129 y la etiquetamos sola ((7 + k) mod 10). Se descartan las muestras que no se parecen
a las demas de su digito (puede caer justo en el cambio de segundo).

Marcador: lista ETIQUETAS (partido, segundo, goles_izq, goles_der) revisada viendo los cuadros.

Uso: python crear_plantillas.py   (escribe plantillas/*.png y plantillas/muestra.png para revisar)
"""
import os, sys
import numpy as np
import cv2

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rutas import ruta_partido
from marcador import (PLANTILLAS, RELOJ_Y, CELDA_W, CELDAS, leer_zonas, info_video,
                      caja_amarilla, digitos_marcador)

# (partido, segundo de video, goles izq, goles der) -- leidos a ojo en los cuadros
ETIQUETAS = [
    ("whisky_vs_union_la_villa", 300, 0, 0),
    ("whisky_vs_union_la_villa", 1200, 2, 2),
    ("whisky_vs_union_la_villa", 1300, 3, 2),
    ("whisky_vs_union_la_villa", 2000, 4, 3),
    ("whisky_vs_union_la_villa", 2500, 6, 4),
    ("whisky_vs_union_la_villa", 2700, 6, 5),
]
ETIQUETAS_EXTRA = [
    ("paltas_vs_pulmone", 450, 0, 1),
    ("paltas_vs_pulmone", 600, 1, 1),
    ("paltas_vs_pulmone", 750, 2, 1),
    ("paltas_vs_pulmone", 1500, 4, 3),
    ("deportivo_volachos_vs_don_hector", 750, 1, 2),
    ("deportivo_volachos_vs_don_hector", 2500, 1, 7),
    ("deportivo_volachos_vs_don_hector", 2700, 1, 8),
    ("deportivo_volachos_vs_don_hector", 2850, 2, 8),
]


def zona_en(partido, s):
    """Un cuadro suelto: OpenCV salta rapido en estos mp4 (ffmpeg -ss no)."""
    from marcador import ANCHO_ZONA, ALTO_ZONA
    c = cv2.VideoCapture(ruta_partido(partido))
    c.set(cv2.CAP_PROP_POS_FRAMES, int(round(s * c.get(cv2.CAP_PROP_FPS))))
    ok, im = c.read()
    c.release()
    if not ok:
        raise RuntimeError(f"no pude leer {partido} {s}")
    return im[:ALTO_ZONA, :ANCHO_ZONA]


def plantillas_reloj():
    ruta = ruta_partido("whisky_vs_union_la_villa")
    por_dig = {d: [] for d in range(10)}
    x = CELDAS["s2"]
    for f, z in leer_zonas(ruta, 24, inicio=30, fin=130):
        k = int(round(f / 24)) - 30
        g = cv2.cvtColor(z, cv2.COLOR_BGR2GRAY)
        por_dig[(7 + k) % 10].append(g[RELOJ_Y[0]:RELOJ_Y[1], x:x + CELDA_W].astype(np.float32))
    res = {}
    for d, ims in por_dig.items():
        med = np.median(np.stack(ims), 0)
        buenos = [i for i in ims if np.corrcoef(i.ravel(), med.ravel())[0, 1] > 0.9]
        print(f"reloj {d}: {len(buenos)}/{len(ims)} muestras buenas")
        res[d] = np.mean(np.stack(buenos), 0).astype(np.uint8)
    return res


def plantillas_marcador(etiquetas):
    por_dig = {}
    for partido, s, a, b in etiquetas:
        z = zona_en(partido, s)
        caja = caja_amarilla(z)
        if caja is None:
            print("sin caja amarilla:", partido, s)
            continue
        izq, der = digitos_marcador(cv2.cvtColor(z, cv2.COLOR_BGR2GRAY), caja)
        for recs, v in ((izq, a), (der, b)):
            ds = [int(c) for c in str(v)]
            if len(ds) != len(recs):
                print("no calza", partido, s, v, len(recs))
                continue
            for d, r in zip(ds, recs):
                por_dig.setdefault(d, []).append(r.astype(np.float32))
    return {d: np.mean(np.stack(v), 0).astype(np.uint8) for d, v in por_dig.items()}


def main():
    os.makedirs(PLANTILLAS, exist_ok=True)
    for f in os.listdir(PLANTILLAS):
        if f.endswith(".png"):
            os.remove(os.path.join(PLANTILLAS, f))
    rel = plantillas_reloj()
    mar = plantillas_marcador(ETIQUETAS + ETIQUETAS_EXTRA)
    for d, im in rel.items():
        cv2.imwrite(os.path.join(PLANTILLAS, f"reloj_{d}.png"), im)
    for d, im in mar.items():
        cv2.imwrite(os.path.join(PLANTILLAS, f"marcador_{d}.png"), im)
    # muestra para revisar a ojo (no se carga como plantilla)
    fila1 = np.hstack([cv2.resize(rel[d], (32, 54)) for d in range(10)])
    fila2 = np.hstack([cv2.resize(mar.get(d, np.zeros((50, 30), np.uint8)), (32, 54)) for d in range(10)])
    cv2.imwrite(os.path.join(PLANTILLAS, "muestra.jpg"), np.vstack([fila1, fila2]))
    print("marcador: digitos con plantilla", sorted(mar))


if __name__ == "__main__":
    main()
