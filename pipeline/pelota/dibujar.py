"""Dibuja la trayectoria de la pelota para revisarla a ojo (solo CPU).

Uso:
  python pipeline/pelota/dibujar.py NOMBRE video [--desde CUADRO] [--cuadros N]
      -> pipeline/pelota/revision/NOMBRE_trayectoria.mp4 (verde = vista, naranjo = interpolada, estela)
  python pipeline/pelota/dibujar.py NOMBRE revision [--n 30] [--semilla 0]
      -> mosaicos con recortes alrededor de la pelota en cuadros al azar (para contar aciertos)
  python pipeline/pelota/dibujar.py NOMBRE secuencia --desde CUADRO --cuadros N [--paso 6]
      -> cuadros completos achicados con la pelota marcada (para ver huecos largos)
Los cuadros se leen en orden con ffmpeg (leer_cuadros de comun.py), nunca saltando con cap.set.
"""
import argparse, json, os, sys
import cv2
import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))
sys.path.insert(0, os.path.dirname(AQUI))
from comun import leer_cuadros

SALIDA = os.path.join(AQUI, "revision")
VERDE, NARANJO = (0, 220, 0), (0, 140, 255)


def leer(nombre):
    with open(os.path.join(RAIZ, "cache", nombre, "meta.json"), encoding="utf-8") as f:
        meta = json.load(f)
    tr = pd.read_parquet(os.path.join(RAIZ, "cache", nombre, "pelota.parquet")).set_index("frame")
    return meta, tr


def cuadros(meta, frames):
    """Entrega (indice, imagen) solo de los cuadros pedidos, leyendo el video en orden."""
    frames = sorted(set(int(f) for f in frames))
    if not frames:
        return
    info = (meta["fps"], meta["ancho"], meta["alto"], frames[-1] + 1)
    quiero = set(frames)
    for f, im in leer_cuadros(meta["video"], frames[0], frames[-1] + 1, info):
        if f in quiero:
            yield f, im.copy()


def mosaico(tiles, ancho_fila):
    while len(tiles) % ancho_fila:
        tiles.append(np.zeros_like(tiles[0]))
    return np.vstack([np.hstack(tiles[i:i + ancho_fila]) for i in range(0, len(tiles), ancho_fila)])


def video(nombre, desde, n, escala=0.5):
    meta, tr = leer(nombre)
    desde = int(desde if desde is not None else tr.index.min())
    hasta = min(int(tr.index.max()) + 1, desde + n)
    w, h = int(meta["ancho"] * escala), int(meta["alto"] * escala)
    os.makedirs(SALIDA, exist_ok=True)
    ruta = os.path.join(SALIDA, f"{nombre}_trayectoria.mp4")
    out = cv2.VideoWriter(ruta, cv2.VideoWriter_fourcc(*"mp4v"), meta["fps"], (w, h))
    estela = []
    for f, im in cuadros(meta, range(desde, hasta)):
        im = cv2.resize(im, (w, h))
        r = tr.loc[f] if f in tr.index else None
        hay = r is not None and (r.visible or r.interpolada)
        if hay:
            estela.append((f, int(r.x * escala), int(r.y * escala), bool(r.visible)))
        estela = [e for e in estela if f - e[0] < meta["fps"] * 0.7]
        for a, b in zip(estela, estela[1:]):
            if b[0] - a[0] <= 2:
                cv2.line(im, a[1:3], b[1:3], VERDE if b[3] else NARANJO, 2)
        if hay:
            cv2.circle(im, (int(r.x * escala), int(r.y * escala)), 14, VERDE if r.visible else NARANJO, 2)
        txt = "vista" if hay and r.visible else "interpolada" if hay else "sin pelota"
        cv2.putText(im, f"{f} {txt}", (10, 30), 0, 0.8, (255, 255, 255), 2)
        out.write(im)
    out.release()
    print("Video:", ruta)


def revision(nombre, n, semilla):
    """Mosaico de recortes centrados en la pelota estimada, en cuadros al azar (uno por tipo)."""
    meta, tr = leer(nombre)
    os.makedirs(SALIDA, exist_ok=True)
    for tipo in ["visible", "interpolada"]:
        s = tr[tr[tipo]]
        if len(s) == 0:
            continue
        s = s.sample(min(n, len(s)), random_state=semilla).sort_index()
        tiles = []
        for f, im in cuadros(meta, s.index):
            r = s.loc[f]
            R = 80
            im = cv2.copyMakeBorder(im, R, R, R, R, cv2.BORDER_CONSTANT)
            x, y = int(r.x) + R, int(r.y) + R
            t = cv2.resize(im[y - R:y + R, x - R:x + R], (200, 200))
            cv2.circle(t, (100, 100), 24, VERDE if tipo == "visible" else NARANJO, 1)
            cv2.putText(t, f"{int(f)}", (3, 15), 0, 0.5, (255, 255, 255), 1)
            tiles.append(t)
        ruta = os.path.join(SALIDA, f"{nombre}_revision_{tipo}_{semilla}.jpg")
        cv2.imwrite(ruta, mosaico(tiles, 6))
        print("Mosaico:", ruta)


def secuencia(nombre, desde, n, paso):
    meta, tr = leer(nombre)
    tiles = []
    for f, im in cuadros(meta, range(desde, desde + n, paso)):
        r = tr.loc[f] if f in tr.index else None
        if r is not None and (r.visible or r.interpolada):
            cv2.circle(im, (int(r.x), int(r.y)), 30, VERDE if r.visible else NARANJO, 5)
        im = cv2.resize(im, (480, 270))
        cv2.putText(im, str(f), (5, 20), 0, 0.7, (255, 255, 255), 2)
        tiles.append(im)
    os.makedirs(SALIDA, exist_ok=True)
    ruta = os.path.join(SALIDA, f"{nombre}_secuencia_{desde}.jpg")
    cv2.imwrite(ruta, mosaico(tiles, 3))
    print("Secuencia:", ruta)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("nombre")
    p.add_argument("modo", choices=["video", "revision", "secuencia"])
    p.add_argument("--desde", type=int, default=None)
    p.add_argument("--cuadros", type=int, default=600)
    p.add_argument("--paso", type=int, default=6)
    p.add_argument("--n", type=int, default=30)
    p.add_argument("--semilla", type=int, default=0)
    a = p.parse_args()
    if a.modo == "video":
        video(a.nombre, a.desde, a.cuadros)
    elif a.modo == "revision":
        revision(a.nombre, a.n, a.semilla)
    else:
        secuencia(a.nombre, a.desde, a.cuadros, a.paso)
