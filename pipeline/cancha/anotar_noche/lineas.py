"""Paso 2a: ayudas para elegir y etiquetar cuadros semilla.

  python lineas.py hojas NOMBRE [--cada 20] [--n 16]
      Elige ~n cuadros con muchas lineas visibles (repartidos en el partido) y los pega en hojas de 4x2
      -> _trabajo/NOMBRE/hojas/hoja_XX.jpg (cada miniatura con su numero de cuadro).
  python lineas.py cand NOMBRE CUADRO [CUADRO ...]
      Detecta las rectas blancas (Hough sobre el esqueleto de la mascara de lineas) y sus cruces.
      Dibuja los cruces numerados + una grilla cada 50 px -> _trabajo/NOMBRE/semillas/CUADRO_cand.jpg
      y guarda las coordenadas en CUADRO_cand.json (en pixeles de la imagen chica 960x540).
"""
import argparse, os
import cv2
import numpy as np

from base import (lineas, leer_chico, cuadros_chicos, info_trabajo, carpeta_trabajo, guardar_json)


def rectas(L, min_largo=30):
    """Rectas blancas: segmentos de Hough sobre el esqueleto, unidos si son colineales.
    Devuelve lista de dict(p=punto, d=direccion unitaria, segs=[(a,b),...], largo)."""
    segs = cv2.HoughLinesP(L["esq"], 1, np.pi / 360, threshold=20, minLineLength=min_largo, maxLineGap=10)
    if segs is None:
        return []
    segs = sorted([s.astype(float) for s in segs.reshape(-1, 4)], key=lambda s: -np.hypot(s[2] - s[0], s[3] - s[1]))
    grupos = []
    for x1, y1, x2, y2 in segs:
        a, b = np.array([x1, y1]), np.array([x2, y2])
        d = (b - a) / np.linalg.norm(b - a)
        puesto = False
        for g in grupos:
            n = np.array([-g["d"][1], g["d"][0]])
            if abs(np.dot(d, g["d"])) > np.cos(np.radians(3)) and abs(np.dot(a - g["p"], n)) < 4 and \
                    abs(np.dot(b - g["p"], n)) < 4:
                g["segs"].append((a, b)); g["largo"] += np.linalg.norm(b - a)
                puesto = True
                break
        if not puesto:
            grupos.append(dict(p=a, d=d, segs=[(a, b)], largo=np.linalg.norm(b - a)))
    # reajustar cada recta con los extremos de sus segmentos
    for g in grupos:
        pts = np.array([p for s in g["segs"] for p in np.linspace(s[0], s[1], 10)], np.float32)
        vx, vy, x0, y0 = cv2.fitLine(pts, cv2.DIST_L2, 0, 0.01, 0.01).ravel()
        g["p"] = np.array([x0, y0]); g["d"] = np.array([vx, vy])
    return [g for g in grupos if g["largo"] >= 40]


def _dist_segs(p, g):
    return min(np.linalg.norm(p - (a + np.clip(np.dot(p - a, b - a) / max(np.dot(b - a, b - a), 1e-9), 0, 1) * (b - a)))
               for a, b in g["segs"])


def cruces(L, rs, max_hueco=25):
    """Cruces entre rectas no paralelas que de verdad se tocan (o casi: hasta max_hueco px)."""
    out = []
    for i in range(len(rs)):
        for j in range(i + 1, len(rs)):
            a, b = rs[i], rs[j]
            if abs(np.dot(a["d"], b["d"])) > np.cos(np.radians(12)):
                continue
            A = np.column_stack([a["d"], -b["d"]])
            t = np.linalg.solve(A, b["p"] - a["p"])
            p = a["p"] + t[0] * a["d"]
            if not (0 <= p[0] < L["w"] and 0 <= p[1] < L["h"]):
                continue
            if _dist_segs(p, a) > max_hueco or _dist_segs(p, b) > max_hueco:
                continue
            if any(np.linalg.norm(p - q) < 6 for q, _ in out):
                continue
            out.append((p, (i, j)))
    return out


def dibujar_cand(img, rs, cs):
    vis = img.copy()
    h, w = vis.shape[:2]
    # grilla suave: puntitos cada 100 px y marcas en los bordes cada 50 px
    for x in range(0, w, 50):
        cv2.line(vis, (x, 0), (x, 8 if x % 100 else 14), (255, 255, 0), 1)
        cv2.line(vis, (x, h - (8 if x % 100 else 14)), (x, h), (255, 255, 0), 1)
        if x % 100 == 0:
            cv2.putText(vis, str(x), (x + 2, 24), 0, 0.35, (255, 255, 0), 1)
    for y in range(0, h, 50):
        cv2.line(vis, (0, y), (8 if y % 100 else 14, y), (255, 255, 0), 1)
        cv2.line(vis, (w - (8 if y % 100 else 14), y), (w, y), (255, 255, 0), 1)
        if y % 100 == 0:
            cv2.putText(vis, str(y), (16, y + 4), 0, 0.35, (255, 255, 0), 1)
    for x in range(100, w, 100):
        for y in range(100, h, 100):
            cv2.circle(vis, (x, y), 1, (255, 255, 0), -1)
    for k, (p, _) in enumerate(cs):
        q = tuple(p.round().astype(int))
        cv2.circle(vis, q, 4, (0, 0, 255), 2)
        cv2.putText(vis, f"c{k}", (q[0] + 5, q[1] - 5), 0, 0.45, (0, 0, 0), 3)
        cv2.putText(vis, f"c{k}", (q[0] + 5, q[1] - 5), 0, 0.45, (0, 255, 255), 1)
    return vis


def hojas(nombre, cada=20, n=16):
    info = info_trabajo(nombre)
    frs = cuadros_chicos(nombre)
    paso = max(1, int(round(cada * info["fps"] / info["paso_chico"])))
    cand = []
    for fr in frs[::paso]:
        img = leer_chico(nombre, fr)
        L = lineas(img, info["marcador"])
        rs = rectas(L)
        # puntaje: largo de rectas + cruces (mas cruces = mas facil de etiquetar)
        cand.append((sum(g["largo"] for g in rs) + 150 * len(cruces(L, rs)), fr))
    cand.sort(reverse=True)
    sep = 60 * info["fps"]
    elegidos = []
    for s, fr in cand:
        if all(abs(fr - e) >= sep for e in elegidos):
            elegidos.append(fr)
        if len(elegidos) >= n:
            break
    elegidos.sort()
    d = os.path.join(carpeta_trabajo(nombre), "hojas")
    os.makedirs(d, exist_ok=True)
    for k in range(0, len(elegidos), 8):
        hoja = np.zeros((270 * 4, 480 * 2, 3), np.uint8)
        for i, fr in enumerate(elegidos[k:k + 8]):
            m = cv2.resize(leer_chico(nombre, fr), (480, 270), interpolation=cv2.INTER_AREA)
            cv2.putText(m, f"{fr} ({fr / info['fps']:.0f}s)", (8, 260), 0, 0.7, (0, 0, 0), 4)
            cv2.putText(m, f"{fr} ({fr / info['fps']:.0f}s)", (8, 260), 0, 0.7, (0, 255, 255), 2)
            hoja[270 * (i // 2):270 * (i // 2 + 1), 480 * (i % 2):480 * (i % 2 + 1)] = m
        cv2.imwrite(os.path.join(d, f"hoja_{k // 8:02d}.jpg"), hoja, [cv2.IMWRITE_JPEG_QUALITY, 85])
    print(nombre, "candidatos:", elegidos)


def candidatos(nombre, fr):
    info = info_trabajo(nombre)
    img = leer_chico(nombre, fr)
    L = lineas(img, info["marcador"])
    rs = rectas(L)
    cs = cruces(L, rs)
    d = os.path.join(carpeta_trabajo(nombre), "semillas")
    os.makedirs(d, exist_ok=True)
    cv2.imwrite(os.path.join(d, f"{fr:06d}_cand.jpg"), dibujar_cand(img, rs, cs), [cv2.IMWRITE_JPEG_QUALITY, 90])
    # misma imagen oscurecida con la mascara de lineas blancas encima (se ven mejor las lineas)
    osc = (img * 0.35).astype(np.uint8)
    osc[L["blanco"] > 0] = (255, 255, 255)
    cv2.imwrite(os.path.join(d, f"{fr:06d}_masc.jpg"), dibujar_cand(osc, rs, cs), [cv2.IMWRITE_JPEG_QUALITY, 90])
    guardar_json(os.path.join(d, f"{fr:06d}_cand.json"),
                 {f"c{k}": [round(float(p[0]), 2), round(float(p[1]), 2)] for k, (p, _) in enumerate(cs)})
    print(nombre, fr, f"{len(rs)} rectas, {len(cs)} cruces")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("accion", choices=["hojas", "cand"])
    ap.add_argument("nombre")
    ap.add_argument("cuadros", nargs="*", type=int)
    ap.add_argument("--cada", type=float, default=20)
    ap.add_argument("--n", type=int, default=16)
    a = ap.parse_args()
    if a.accion == "hojas":
        hojas(a.nombre, a.cada, a.n)
    else:
        for fr in a.cuadros:
            candidatos(a.nombre, fr)
