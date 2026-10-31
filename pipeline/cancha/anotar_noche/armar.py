"""Paso 4: de la pista (camara por cuadro) a anotaciones finales en imagenes 1920x1080.

Para los cuadros grandes (1 por segundo) con camara buena en pista.json, separados en el tiempo:
  1. afina la camara a resolucion completa (giro/inclinacion/roll/foco y luego algo de posicion)
  2. proyecta los 36 puntos y los corrige con la evidencia local (base.ajustar_puntos)
  3. acepta solo si: cobertura de lineas, error medio de lineas, cancha = zona rosada, 4+ puntos visibles,
     y error de reproyeccion de los puntos (proyectado vs cruce medido en la imagen) <= 5 px
Escribe _trabajo/NOMBRE/anotaciones.json y _trabajo/NOMBRE/previas/*.jpg (para revisar).

Uso: python armar.py NOMBRE [--sep 4] [--max 90]
"""
import argparse, os, time
import cv2
import numpy as np

import base
from base import (lineas, leer_grande, info_trabajo, carpeta_trabajo, camara, ajustar_camara, evaluar, puntos_clave,
                  ajustar_puntos, leer_json, guardar_json, dibujar, NOMBRES_KP)
import buscar

ERR_KP_MAX = 5.0
# bases de los postes: en los videos el arco NO siempre esta centrado (son arcos movibles), asi que no se marcan
POSTES = {8, 9, 24, 25}


MODELO_GENERAL = base.MODELO
MODELO_DER = leer_json(os.path.join(base.AQUI, "modelo_ajustado_der.json"))


def anotar(img, q, marcador):
    """Usa el modelo medido en vistas del arco derecho cuando la camara mira a ese arco (lo pintado no es simetrico)."""
    der = MODELO_DER is not None and lado(q) == "der"
    base.usar_modelo(MODELO_DER if der else MODELO_GENERAL)
    try:
        r = _anotar(img, q, marcador)
    finally:
        base.usar_modelo(MODELO_GENERAL)
    r["modelo"] = "der" if der else "general"
    return r


def _anotar(img, q, marcador):
    L = lineas(img, marcador)
    w, h = L["w"], L["h"]
    q = ajustar_camara(q, L, sigmas=(4, 2.5, 1.5), libres=[3, 4, 5, 6], maxfev=300)
    q = ajustar_camara(q, L, sigmas=(2.5, 1.5), maxfev=400, centro=q[:3], radio=np.array([1.5, 1.0, 0.4]))
    H = camara(q, w, h)
    e = evaluar(H, L, marcador)
    zona = float(buscar.calce_zona(H[None], L)[0])
    proy = puntos_clave(H, L, marcador)
    medidos = ajustar_puntos(H, L)
    kps, difs = [], []
    for i, ((u, v, vis), m) in enumerate(zip(proy, medidos)):
        if i + 1 in POSTES:  # los arcos son movibles: la base del poste no se puede sacar de las lineas
            kps.append([0.0, 0.0, 0, "poste_sin_marcar"])
            continue
        if vis == 0:
            kps.append([0.0, 0.0, 0, "fuera"])
            continue
        if m is not None:
            difs.append(float(np.hypot(m[0] - u, m[1] - v)))
            kps.append([float(m[0]), float(m[1]), 2 if vis == 2 else 1, "medido"])
        else:
            kps.append([u, v, vis, "proyectado"])
    err_kp = float(np.mean(difs)) if difs else None
    return dict(q=[float(x) for x in q], H=H.ravel().tolist(), cob=e["cob"], err=e["err"], lineas=e["lineas"],
                dirs=e["dirs"], zona=zona, kps=kps, err_kp=err_kp, n_medidos=len(difs),
                n_vis=sum(1 for k in kps if k[2] == 2), n_dentro=sum(1 for k in kps if k[2] > 0))


def aceptable(r):
    return (r["cob"] >= 0.40 and r["err"] <= 3.0 and r["lineas"] >= 3 and
            ("c" in r["dirs"] or set("xy") <= set(r["dirs"])) and r["zona"] >= 0.6 and r["n_vis"] >= 4 and
            r["n_medidos"] >= 2 and r["err_kp"] is not None and r["err_kp"] <= ERR_KP_MAX)


def vista_previa(img, r, texto):
    H = np.array(r["H"]).reshape(3, 3)
    vis = dibujar(img, H, None, "", grosor=2)
    f = 1.0
    for i, (u, v, vv, tipo) in enumerate(r["kps"]):
        if vv == 0:
            continue
        col = (0, 255, 0) if tipo == "medido" else ((0, 255, 255) if vv == 2 else (0, 0, 255))
        c = (int(round(u)), int(round(v)))
        cv2.circle(vis, c, 7, (0, 0, 0), -1); cv2.circle(vis, c, 5, col, -1)
        cv2.putText(vis, str(i + 1), (c[0] + 8, c[1] - 8), 0, 0.9, (0, 0, 0), 4, cv2.LINE_AA)
        cv2.putText(vis, str(i + 1), (c[0] + 8, c[1] - 8), 0, 0.9, col, 2, cv2.LINE_AA)
    cv2.putText(vis, texto, (12, 1066), 0, 0.9, (0, 0, 0), 5, cv2.LINE_AA)
    cv2.putText(vis, texto, (12, 1066), 0, 0.9, (255, 255, 255), 2, cv2.LINE_AA)
    return cv2.resize(vis, (1280, 720), interpolation=cv2.INTER_AREA)


def lado(q):
    """'der' si la camara mira al arco derecho (el centro de la imagen cae en x > 17 m), 'izq' si x < 11, si no 'centro'."""
    H = camara(q, 960, 540)
    p = np.linalg.inv(H) @ np.array([480.0, 300.0, 1.0])
    if p[2] == 0:
        return "centro"
    x = p[0] / p[2]
    return "der" if x > 17 else "izq" if x < 11 else "centro"


def main(nombre, sep=4.0, maximo=90, cob_min=0.35, sep_der=None):
    """sep: segundos minimos entre imagenes; sep_der: idem para vistas del arco derecho (faltan en el dataset)."""
    sep_der = sep if sep_der is None else sep_der
    previas_ok = leer_json(os.path.join(carpeta_trabajo(nombre), "anotaciones.json"), {})
    info = info_trabajo(nombre)
    fps = info["fps"]
    pista = leer_json(os.path.join(carpeta_trabajo(nombre), "pista.json"), {})
    # cuadro grande (1 por segundo) -> cuadro seguido mas cercano (a lo mas 1 cuadro chico de distancia;
    # despues de un tramo excluido los seguidos quedan corridos y no caen justo en los grandes)
    pg, pc = info["paso_grande"], info["paso_chico"]
    mapa = {}
    for k, v in pista.items():
        f = int(k)
        g = int(round(f / pg)) * pg
        if abs(f - g) <= pc and v["ok"] and v["cob"] >= cob_min:
            if g not in mapa or abs(f - g) < abs(int(mapa[g]) - g):
                mapa[g] = k
    cands = sorted(mapa)
    pista = {str(g): pista[k] for g, k in mapa.items()}
    ruta = os.path.join(carpeta_trabajo(nombre), "anotaciones.json")
    previas = os.path.join(carpeta_trabajo(nombre), "previas")
    os.makedirs(previas, exist_ok=True)
    res = {}
    ultimo = None
    t0 = time.time()
    rechazos = {}
    for fr in cands:
        if len(res) >= maximo:
            break
        q = np.array(pista[str(fr)]["q"])
        if ultimo is not None:
            dt = (fr - ultimo[0]) / fps
            dpan = abs(q[3] - ultimo[1][3])
            s = sep_der if lado(q) == "der" else sep
            if dt < s and not (dt >= min(1.5, s) and dpan > 15):
                continue
        if str(fr) in previas_ok and os.path.exists(os.path.join(previas, f"{nombre}_{fr:06d}.jpg")):
            res[str(fr)] = previas_ok[str(fr)]  # ya aceptada en una corrida anterior (sus cuadros temporales se borraron)
            ultimo = (fr, np.array(res[str(fr)]["q"]))
            continue
        img = leer_grande(nombre, fr)
        if img is None:
            continue
        r = anotar(img, q, info["marcador"])
        if not aceptable(r):
            motivo = ("cob" if r["cob"] < 0.40 else "err_lin" if r["err"] > 3 else "zona" if r["zona"] < 0.6 else
                      "pocos_puntos" if r["n_vis"] < 4 or r["n_medidos"] < 2 else "err_kp")
            rechazos[motivo] = rechazos.get(motivo, 0) + 1
            continue
        r["cuadro"] = fr
        r["seg"] = round(fr / fps, 2)
        r["lado"] = lado(np.array(r["q"]) * [1, 1, 1, 1, 1, 1, 1])
        res[str(fr)] = r
        ultimo = (fr, np.array(r["q"]))
        txt = (f"{nombre} {fr} ({fr / fps:.0f}s) cob={r['cob']:.2f} err_lin={r['err']:.1f}px "
               f"err_pts={r['err_kp']:.1f}px ({r['n_medidos']} medidos)")
        cv2.imwrite(os.path.join(previas, f"{nombre}_{fr:06d}.jpg"), vista_previa(img, r, txt),
                    [cv2.IMWRITE_JPEG_QUALITY, 85])
        if len(res) % 10 == 0:
            guardar_json(ruta, res)
            print(f"  {len(res)} aceptadas ({time.time() - t0:.0f} s)", flush=True)
    guardar_json(ruta, res)
    errs = [r["err_kp"] for r in res.values()]
    print(f"listo {nombre}: {len(res)} aceptadas de {len(cands)} candidatas; rechazos {rechazos}; "
          f"err_pts medio {np.mean(errs) if errs else float('nan'):.2f} px", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("nombre")
    ap.add_argument("--sep", type=float, default=4)
    ap.add_argument("--max", type=int, default=90)
    ap.add_argument("--sep_der", type=float, default=None)
    ap.add_argument("--err_max", type=float, default=ERR_KP_MAX, help="error de reproyeccion maximo (px)")
    a = ap.parse_args()
    ERR_KP_MAX = a.err_max
    main(a.nombre, a.sep, a.max, sep_der=a.sep_der)
