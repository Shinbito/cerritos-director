"""Busqueda automatica de la camara en un cuadro (sin puntos marcados).

Prueba miles de camaras (posicion al costado de la cancha, giro, inclinacion, foco) y las puntua por cuanto
calzan las lineas del modelo con las lineas blancas detectadas (vectorizado en numpy, solo CPU).
Las mejores se afinan con ajustar_camara. El resultado SIEMPRE se revisa a ojo (la cancha es casi simetrica).

Uso: python buscar.py NOMBRE CUADRO [CUADRO ...] [--cx 10 18] [--cy 16 20]
Escribe _trabajo/NOMBRE/semillas/CUADRO_busq.jpg (las 4 mejores) y busqueda.json (q de cada una).
"""
import argparse, math, os
import cv2
import numpy as np

import base
from base import (lineas, leer_chico, info_trabajo, carpeta_trabajo, camara, ajustar_camara,
                  evaluar, puntos_clave, dibujar, leer_json, guardar_json, puntaje_suave)


def H_lote(Q, w, h):
    """Homografias (B,3,3) para muchas camaras Q (B,7) de una vez (misma formula que ajuste.camara_a_H)."""
    cx, cy, cz, pan, tilt, roll, f = [Q[:, i] for i in range(7)]
    t, p, r = np.radians(pan), np.radians(tilt), np.radians(roll)
    fwd = np.stack([np.sin(t) * np.cos(p), -np.cos(t) * np.cos(p), -np.sin(p)], 1)
    der = np.stack([np.cos(t), np.sin(t), np.zeros_like(t)], 1)
    abajo = np.cross(der, fwd)
    der2 = der * np.cos(r)[:, None] + abajo * np.sin(r)[:, None]
    abajo2 = -der * np.sin(r)[:, None] + abajo * np.cos(r)[:, None]
    R = np.stack([der2, abajo2, fwd], 1)                       # B,3,3
    C = np.stack([cx, cy, cz], 1)
    tt = -np.einsum("bij,bj->bi", R, C)
    fp = f * w / 1920.0
    K = np.zeros((len(Q), 3, 3)); K[:, 0, 0] = fp; K[:, 1, 1] = fp; K[:, 0, 2] = w / 2; K[:, 1, 2] = h / 2; K[:, 2, 2] = 1
    M = np.stack([R[:, :, 0], R[:, :, 1], tt], 2)
    return K @ M


def puntaje_lote(Hs, L, sigma=8.0):
    """Puntaje de muchas H: largo de modelo sobre linea - 0.3 * largo de modelo sobre cemento sin linea (px 1080p)."""
    esc = 1920.0 / L["w"]
    P = np.column_stack([base.P_GRUESO, np.ones(len(base.P_GRUESO))])
    Q = np.einsum("bij,nj->bni", Hs, P)
    z = Q[..., 2]
    with np.errstate(divide="ignore", invalid="ignore"):
        u = Q[..., 0] / z; v = Q[..., 1] / z
    w, h = L["w"], L["h"]
    vis = (z > 1e-6) & (u >= 0) & (u < w - 1) & (v >= 0) & (v < h - 1)
    ui = np.clip(np.nan_to_num(u), 0, w - 1).astype(np.int32)
    vi = np.clip(np.nan_to_num(v), 0, h - 1).astype(np.int32)
    vis &= L["cancha"][vi, ui] > 0
    du = np.zeros_like(u); dv = np.zeros_like(v)
    du[:, :-1] = (u[:, 1:] - u[:, :-1]) * base.MISMO_GRUESO; dv[:, :-1] = (v[:, 1:] - v[:, :-1]) * base.MISMO_GRUESO
    peso = np.clip(np.nan_to_num(np.hypot(du, dv)), 0, 12) * vis * esc
    d = L["dt"][vi, ui] * esc
    a = (peso * np.exp(-0.5 * (d / sigma) ** 2)).sum(1)
    return a - 0.3 * (peso.sum(1) - a)


def calce_zona(Hs, L, paso=24, margen=0.7):
    """Que tan bien coincide la cancha proyectada (rectangulo 28x15 + margen) con la zona rosada detectada.
    Devuelve precision*recall muestreando una grilla de pixeles."""
    w, h = L["w"], L["h"]
    ys, xs = np.mgrid[paso // 2:h:paso, paso // 2:w:paso]
    pix = np.column_stack([xs.ravel(), ys.ravel(), np.ones(xs.size)])
    zona = L["cancha"][pix[:, 1].astype(int), pix[:, 0].astype(int)] > 0
    zona &= pix[:, 1] > 0.12 * h
    Hi = np.linalg.inv(Hs)
    Q = np.einsum("bij,nj->bni", Hi, pix)
    z = Q[..., 2]
    with np.errstate(divide="ignore", invalid="ignore"):
        X = Q[..., 0] / z; Y = Q[..., 1] / z
    # que el pixel venga de delante de la camara: el signo de z debe ser el del centro de la cancha
    zc = np.einsum("bij,j->bi", Hs, [14.0, 7.5, 1.0])[:, 2]
    dentro = (np.sign(z) == np.sign(zc)[:, None]) & (X > -margen) & (X < 28 + margen) & (Y > -margen) & (Y < 15 + margen)
    tp = (dentro & zona[None]).sum(1)
    prec = tp / np.maximum(dentro.sum(1), 1)
    rec = tp / max(zona.sum(), 1)
    return prec * rec


def grilla(cxs, cys, czs=(1.6, 2.4, 3.2), pans=None, tilts=None, fs=(900, 1300, 1900, 2800, 4000)):
    pans = np.arange(-85, 86, 4) if pans is None else pans
    tilts = np.arange(3, 31, 2.5) if tilts is None else tilts
    g = np.array(np.meshgrid(cxs, cys, czs, pans, tilts, [0.0], fs, indexing="ij")).reshape(7, -1).T
    return g


def buscar(L, centro=None, top=40, afinar=8, radio=None, tilts=None, xs=None):
    """Camara en `centro` (y, z fijos; x en `xs`, por defecto centro y +-7 m porque el que graba camina por el
    costado) para la grilla; giro, inclinacion, roll y foco libres."""
    from base import CAM_CENTRO
    w, h = L["w"], L["h"]
    c = CAM_CENTRO if centro is None else np.asarray(centro, float)
    if xs is None:
        xs = sorted({float(np.clip(c[0] + d, 3, 25)) for d in (-7, 0, 7)})
    G = grilla(xs, [c[1]], czs=[c[2]], pans=np.arange(-86, 87, 3), tilts=np.arange(2, 26, 1.5) if tilts is None else tilts,
               fs=np.geomspace(800, 4500, 10))
    G = np.vstack([G + np.array([0, 0, 0, 0, 0, r, 0]) for r in (-4.0, 0.0, 4.0)])
    sc = np.empty(len(G))
    for i in range(0, len(G), 2000):  # de a poco: poca RAM
        Hs = H_lote(G[i:i + 2000], w, h)
        sc[i:i + 2000] = np.maximum(puntaje_lote(Hs, L, sigma=10), 0) * calce_zona(Hs, L) ** 2
    orden = np.argsort(-sc)
    # quedarse con candidatos distintos (no 40 variantes de la misma camara)
    elegidos = []
    for j in orden:
        if all(np.abs(G[j][[0, 3, 4]] - G[k][[0, 3, 4]]).max() > 3.5 or abs(np.log(G[j][6] / G[k][6])) > 0.3
               for k in elegidos):
            elegidos.append(j)
        if len(elegidos) >= top:
            break
    res = []
    for j in elegidos[:afinar]:
        q = ajustar_camara(G[j], L, sigmas=(16, 8, 4, 2.5), maxfev=600, centro=G[j][:3],
                           radio=np.array([4.0, 2.5, 1.0]) if radio is None else radio)
        Hq = camara(q, w, h)
        s = float(max(puntaje_lote(Hq[None], L, sigma=3)[0], 0) * calce_zona(Hq[None], L)[0] ** 2)
        res.append((s, q))
    res.sort(key=lambda t: -t[0])
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("nombre")
    ap.add_argument("cuadros", nargs="+", type=int)
    ap.add_argument("--centro", nargs=3, type=float, default=None, help="posicion de la camara x y z")
    ap.add_argument("--afinar", type=int, default=8)
    ap.add_argument("--tilt", nargs=3, type=float, default=None, help="desde hasta paso")
    a = ap.parse_args()
    info = info_trabajo(a.nombre)
    d = os.path.join(carpeta_trabajo(a.nombre), "semillas")
    os.makedirs(d, exist_ok=True)
    ruta = os.path.join(carpeta_trabajo(a.nombre), "busqueda.json")
    todo = leer_json(ruta, {})
    for fr in a.cuadros:
        img = leer_chico(a.nombre, fr)
        L = lineas(img, info["marcador"])
        res = buscar(L, a.centro, afinar=a.afinar, tilts=np.arange(*a.tilt) if a.tilt else None)
        hoja = []
        for k, (s, q) in enumerate(res[:4]):
            H = camara(q, L["w"], L["h"])
            e = evaluar(H, L, info["marcador"])
            fondo = (img * 0.6).astype(np.uint8); fondo[L["blanco"] > 0] = (0, 200, 0)
            v = dibujar(fondo, H, puntos_clave(H, L, info["marcador"]),
                        f"#{k} s={s:.0f} cob={e['cob']:.2f} q={np.round(q, 1).tolist()}")
            hoja.append(cv2.resize(v, (480, 270), interpolation=cv2.INTER_AREA))
            if k == 0:
                cv2.imwrite(os.path.join(d, f"{fr:06d}_busq0.jpg"), v, [cv2.IMWRITE_JPEG_QUALITY, 88])
            print(fr, k, round(s), round(e["cob"], 3), np.round(q, 2).tolist(), flush=True)
        while len(hoja) < 4:
            hoja.append(np.zeros((270, 480, 3), np.uint8))
        cv2.imwrite(os.path.join(d, f"{fr:06d}_busq.jpg"), np.vstack([np.hstack(hoja[:2]), np.hstack(hoja[2:])]))
        todo[str(fr)] = [dict(s=s, q=q.tolist()) for s, q in res]
        guardar_json(ruta, todo)

