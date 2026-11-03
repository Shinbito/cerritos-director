"""Movimiento de camara del camarografo humano, cuadro a cuadro (solo CPU).

Para cada par de cuadros consecutivos estima el movimiento GLOBAL de la imagen (flujo optico Lucas-Kanade sobre puntos
del fondo, sin jugadores/pelota: se enmascaran las cajas de detecciones.parquet) y ajusta una similitud con RANSAC
(traslacion + escala + giro). Con un campo de vision horizontal supuesto (--fov, grados, al zoom inicial) lo convierte
en velocidad angular de pan/tilt (grados/s) y ritmo de zoom (factor por segundo).

Convenciones (las mismas del seguidor del gimbal): pan > 0 = la camara gira a la DERECHA (la escena se corre a la
izquierda), tilt > 0 = gira hacia ABAJO (la escena sube). Zoom > 1 = acerca.

Salida: <salida>/movimiento_humano.parquet con una fila por cuadro del cache:
 frame, t (s desde cuadro_inicio), dpan, dtilt (rad que giro la camara desde el cuadro anterior; la similitud se
 ajusta en coordenadas ANGULARES de los rayos, asi un pan puro no aparenta zoom en los bordes), escala, giro (rad),
 puntos, inliers, valido, pan_dps, tilt_dps, zoom_rate (log2 por s), y la pose
 acumulada: pan_rad, tilt_rad (hacia donde mira la camara, en un mundo estabilizado; deriva lenta sin importancia),
 f_px (distancia focal en px de 1920 de ancho; cambia con el zoom).

Uso: python movimiento_camara.py --cache D:/futbol-bot/cache/<partido> --salida <carpeta> [--video ruta] [--fov 65]
"""
import argparse
import json
import math
import os
import subprocess
import sys
import time

import cv2
import numpy as np
import pandas as pd

ESC = 3  # se analiza a 1/3 de resolucion (640x360 para 1080p)


def focal_px(ancho, fov_grados):
    return (ancho / 2) / math.tan(math.radians(fov_grados) / 2)


def a_angulos(p, f, cx, cy):
    """pixeles (N,2) -> angulos (N,2) en rad del rayo: (pan, tilt) esfericos. Un giro puro de la camara es (casi) una
    traslacion en estas coordenadas, sin la falsa 'escala' que da la perspectiva en los bordes de un gran angular."""
    u = p[:, 0] - cx
    v = p[:, 1] - cy
    return np.stack([np.arctan2(u, f), np.arctan2(v, np.hypot(u, f))], 1)


def similitud_a_movimiento(M):
    """M: similitud 2x3 en angulos, a' = M a. Devuelve (dpan, dtilt, escala, giro) de la CAMARA: la escena se corre
    -dpan cuando la camara gira +dpan."""
    a, b = M[0, 0], M[1, 0]
    return -M[0, 2], -M[1, 2], math.hypot(a, b), math.atan2(b, a)


def siguiente_f(f, escala, f0, lam):
    """Zoom acumulado con fuga hacia f0 (lam = 1: sin fuga)."""
    lf0 = math.log(f0)
    return math.exp(lf0 + (math.log(f) + math.log(escala) - lf0) * lam)


def cajas_por_cuadro(det, margen=0.15, conf=0.15):
    d = det[det.conf >= conf]
    w = (d.x2 - d.x1) * margen
    h = (d.y2 - d.y1) * margen
    arr = np.stack([d.frame.values, (d.x1 - w).values, (d.y1 - h).values, (d.x2 + w).values, (d.y2 + h).values], 1)
    out = {}
    orden = np.argsort(arr[:, 0], kind="stable")
    arr = arr[orden]
    frames = arr[:, 0].astype(np.int64)
    cortes = np.flatnonzero(np.diff(frames)) + 1
    for bloque in np.split(arr, cortes):
        if len(bloque):
            out[int(bloque[0, 0])] = bloque[:, 1:]
    return out


def leer_cuadros(video, inicio, n, fps, w, h):
    """Cuadros en gris a w x h desde el cuadro 'inicio' (ffmpeg decodifica y escala con varios hilos)."""
    cmd = ["ffmpeg", "-v", "error", "-ss", f"{inicio / fps:.6f}", "-i", video, "-frames:v", str(n),
           "-vf", f"scale={w}:{h}:flags=area,format=gray", "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=w * h * 8)
    try:
        for _ in range(n):
            buf = p.stdout.read(w * h)
            if len(buf) < w * h:
                return
            yield np.frombuffer(buf, np.uint8).reshape(h, w)
    finally:
        p.stdout.close()
        p.kill()


def estimar(video, meta, det, f0, fuga_zoom_s=30.0, n_max=None, log=print, mascaras=()):
    W, H, fps = meta["ancho"], meta["alto"], meta["fps"]
    ini, fin = meta["cuadro_inicio"], meta["cuadro_fin"]
    n = fin - ini if n_max is None else min(fin - ini, n_max)
    w, h = W // ESC, H // ESC
    cajas = cajas_por_cuadro(det)
    filas = []
    prev = None
    lk = dict(winSize=(21, 21), maxLevel=3, criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 20, 0.03))
    t0 = time.time()
    k = -1
    f = float(f0)
    lam = math.exp(-1.0 / (fuga_zoom_s * fps)) if fuga_zoom_s > 0 else 1.0
    for k, g in enumerate(leer_cuadros(video, ini, n, fps, w, h)):
        frame = ini + k
        fila = dict(frame=frame, dpan=0.0, dtilt=0.0, escala=1.0, giro=0.0, puntos=0, inliers=0, valido=False, f_px=f)
        if prev is not None:
            mascara = np.full((h, w), 255, np.uint8)
            for x1, y1, x2, y2 in mascaras:  # graficos fijos (marcador quemado, logos): fracciones del cuadro
                mascara[int(y1 * h):int(y2 * h), int(x1 * w):int(x2 * w)] = 0
            for c in (cajas.get(frame - 1), cajas.get(frame)):
                if c is None:
                    continue
                for x1, y1, x2, y2 in (c / ESC).astype(int):
                    mascara[max(0, y1):max(0, y2), max(0, x1):max(0, x2)] = 0
            p0 = cv2.goodFeaturesToTrack(prev, maxCorners=400, qualityLevel=0.01, minDistance=10, mask=mascara,
                                         blockSize=7)
            if p0 is not None and len(p0) >= 12:
                p1, st, _ = cv2.calcOpticalFlowPyrLK(prev, g, p0, None, **lk)
                pb, st2, _ = cv2.calcOpticalFlowPyrLK(g, prev, p1, None, **lk)
                ok = (st[:, 0] == 1) & (st2[:, 0] == 1) & (np.linalg.norm((pb - p0).reshape(-1, 2), axis=1) < 0.7)
                a, b = p0.reshape(-1, 2)[ok], p1.reshape(-1, 2)[ok]
                fila["puntos"] = int(ok.sum())
                if len(a) >= 12:
                    fe = f / ESC  # focal a la resolucion de analisis
                    # angulos x focal: mismo orden de magnitud que pixeles (RANSAC con umbral de ~1 px)
                    aa, ab = a_angulos(a, fe, w / 2, h / 2) * fe, a_angulos(b, fe, w / 2, h / 2) * fe
                    M, inl = cv2.estimateAffinePartial2D(aa.astype(np.float32), ab.astype(np.float32), method=cv2.RANSAC,
                                                         ransacReprojThreshold=1.0, maxIters=2000, confidence=0.995)
                    if M is not None:
                        ni = int(inl.sum())
                        M = M.copy()
                        M[:, 2] /= fe
                        dp, dt, sc, r = similitud_a_movimiento(M)
                        fila.update(dpan=dp, dtilt=dt, escala=sc, giro=r, inliers=ni,
                                    valido=bool(ni >= 12 and ni >= 0.3 * len(a) and 0.9 < sc < 1.1))
                        if fila["valido"]:
                            f = siguiente_f(f, sc, f0, lam)
                        fila["f_px"] = f
        filas.append(fila)
        prev = g
        if k % 2400 == 0:
            log(json.dumps({"cuadro": frame, "de": fin, "s": round(time.time() - t0, 1)}))
    if k + 1 < n:
        log(f"aviso: el video entrego {k + 1} de {n} cuadros")
    return pd.DataFrame(filas)


def completar(df, meta):
    """Agrega t, velocidades (grados/s, zoom en log2/s) y pose acumulada (pan_rad, tilt_rad)."""
    fps = meta["fps"]
    df = df.copy()
    df["t"] = (df.frame - meta["cuadro_inicio"]) / fps
    v = df.valido.values.astype(bool)
    dp = np.where(v, df.dpan.values, 0.0)
    dt = np.where(v, df.dtilt.values, 0.0)
    df["pan_rad"] = np.cumsum(dp)
    df["tilt_rad"] = np.cumsum(dt)
    # velocidad por cuadro (sin suavizar; gimbal_en_video.mjs aplica el mismo suavizado a ambas senales)
    df["pan_dps"] = np.degrees(dp) * fps
    df["tilt_dps"] = np.degrees(dt) * fps
    df["zoom_rate"] = np.log2(np.where(v, df.escala.values, 1.0)) * fps
    return df


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", required=True)
    ap.add_argument("--salida", required=True)
    ap.add_argument("--video")
    ap.add_argument("--fov", type=float, default=65.0, help="campo de vision horizontal del video, grados")
    ap.add_argument("--fuga-zoom", type=float, default=30.0,
                    help="s: constante con que la escala acumulada vuelve al zoom inicial (0 = sin fuga)")
    ap.add_argument("--max-cuadros", type=int)
    ap.add_argument("--mascara", action="append", default=[],
                    help="x1,y1,x2,y2 en fraccion del cuadro a ignorar (marcador quemado); se puede repetir")
    a = ap.parse_args()
    meta = json.load(open(os.path.join(a.cache, "meta.json"), encoding="utf8"))
    video = a.video or meta["video"]
    if not os.path.exists(video):
        sys.exit("No encuentro el video: " + repr(video) + " (usar --video)")
    det = pd.read_parquet(os.path.join(a.cache, "detecciones.parquet"), columns=["frame", "x1", "y1", "x2", "y2", "conf"])
    os.makedirs(a.salida, exist_ok=True)
    df = estimar(video, meta, det, focal_px(meta["ancho"], a.fov), a.fuga_zoom, a.max_cuadros,
                 mascaras=[tuple(map(float, m.split(","))) for m in a.mascara])
    df = completar(df, meta)
    df.attrs = {}
    df.to_parquet(os.path.join(a.salida, "movimiento_humano.parquet"), index=False)
    v = df.valido.mean()
    info = {"cuadros": len(df), "validos": round(float(v), 4), "fov": a.fov, "fuga_zoom_s": a.fuga_zoom,
            "pan_dps_p95": round(float(np.percentile(np.abs(df.pan_dps), 95)), 2),
            "tilt_dps_p95": round(float(np.percentile(np.abs(df.tilt_dps), 95)), 2),
            "f_px_min": round(float(df.f_px.min()), 1), "f_px_max": round(float(df.f_px.max()), 1)}
    json.dump(info, open(os.path.join(a.salida, "movimiento_humano.json"), "w"), indent=1)
    print(json.dumps(info))


if __name__ == "__main__":
    main()
