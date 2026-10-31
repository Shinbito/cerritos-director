"""Hojas de revision: miniaturas con el modelo dibujado encima, para mirar rapido muchos cuadros.

Uso:
  python revisar.py pista NOMBRE [--cada 8] [--desde F] [--hasta F] [--solo_ok]
      -> _trabajo/NOMBRE/revision/pista_XX.jpg (12 miniaturas por hoja, 3x4)
"""
import argparse, os
import cv2
import numpy as np

from base import (leer_chico, info_trabajo, carpeta_trabajo, camara, dibujar, leer_json, lineas)


def hojas(nombre, items, prefijo, ancho=480):
    """items: lista de (cuadro, H chica o None, texto)."""
    d = os.path.join(carpeta_trabajo(nombre), "revision")
    os.makedirs(d, exist_ok=True)
    info = info_trabajo(nombre)
    alto = ancho * 9 // 16
    rutas = []
    for k in range(0, len(items), 12):
        hoja = np.zeros((alto * 4, ancho * 3, 3), np.uint8)
        for i, (fr, H, txt) in enumerate(items[k:k + 12]):
            img = leer_chico(nombre, fr)
            L = lineas(img, info["marcador"])
            fondo = (img * 0.6).astype(np.uint8); fondo[L["blanco"] > 0] = (0, 200, 0)
            v = dibujar(fondo, H, None, f"{fr} {txt}", grosor=2) if H is not None else fondo
            m = cv2.resize(v, (ancho, alto), interpolation=cv2.INTER_AREA)
            hoja[alto * (i // 3):alto * (i // 3 + 1), ancho * (i % 3):ancho * (i % 3 + 1)] = m
        r = os.path.join(d, f"{prefijo}_{k // 12:02d}.jpg")
        cv2.imwrite(r, hoja, [cv2.IMWRITE_JPEG_QUALITY, 85])
        rutas.append(r)
    return rutas


def hojas_previas(nombre, por_hoja=6):
    """Junta las vistas previas de armar.py (1280x720) de a 6 por hoja (2x3, 640x360 cada una)."""
    d = os.path.join(carpeta_trabajo(nombre), "revision")
    os.makedirs(d, exist_ok=True)
    an = leer_json(os.path.join(carpeta_trabajo(nombre), "anotaciones.json"), {})
    arch = [os.path.join(carpeta_trabajo(nombre), "previas", f"{nombre}_{int(k):06d}.jpg")
            for k in sorted(an, key=int)]
    rutas = []
    for k in range(0, len(arch), por_hoja):
        hoja = np.zeros((360 * 3, 640 * 2, 3), np.uint8)
        for i, a in enumerate(arch[k:k + por_hoja]):
            m = cv2.resize(cv2.imread(a), (640, 360), interpolation=cv2.INTER_AREA)
            cv2.putText(m, os.path.basename(a)[-10:-4], (500, 30), 0, 0.8, (0, 0, 0), 4)
            cv2.putText(m, os.path.basename(a)[-10:-4], (500, 30), 0, 0.8, (0, 255, 255), 2)
            hoja[360 * (i // 2):360 * (i // 2 + 1), 640 * (i % 2):640 * (i % 2 + 1)] = m
        r = os.path.join(d, f"previas_{k // por_hoja:02d}.jpg")
        cv2.imwrite(r, hoja, [cv2.IMWRITE_JPEG_QUALITY, 82])
        rutas.append(r)
    return rutas


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("accion", choices=["pista", "previas"])
    ap.add_argument("nombre")
    ap.add_argument("--cada", type=int, default=8)
    ap.add_argument("--desde", type=int, default=0)
    ap.add_argument("--hasta", type=int, default=10 ** 9)
    ap.add_argument("--solo_ok", action="store_true")
    ap.add_argument("--max", type=int, default=48)
    a = ap.parse_args()
    if a.accion == "previas":
        for r in hojas_previas(a.nombre):
            print(r)
        raise SystemExit
    p = leer_json(os.path.join(carpeta_trabajo(a.nombre), "pista.json"), {})
    ks = [k for k in sorted(p, key=int) if a.desde <= int(k) < a.hasta and (p[k]["ok"] or not a.solo_ok)]
    ks = ks[::a.cada][:a.max]
    items = [(int(k), camara(p[k]["q"], 960, 540), f"{p[k]['estado']} cob={p[k]['cob']:.2f}") for k in ks]
    for r in hojas(a.nombre, items, "pista"):
        print(r)
