"""Paso 2b: homografia de los cuadros semilla a partir de puntos etiquetados a mano (o por Claude mirando la imagen).

semillas.json (en esta carpeta):
  {"<nombre>": [ {"cuadro": 24000, "puntos": {"17": "c3", "18": [412, 300], ...}, "nota": "..."}, ... ]}
  - la clave es el numero de punto clave (1..36, ver modelo_cancha.png)
  - el valor es un cruce candidato de `lineas.py cand` ("c3") o [u, v] en pixeles de la imagen CHICA (960x540)
  - tambien se puede dar "H": 9 numeros (mundo->imagen 1920x1080), ej. de pipeline/cancha/referencias
  - "ok": false para dejar una semilla anotada pero sin usar

Uso: python etiquetar.py NOMBRE [CUADRO ...]
Con 4+ puntos: H por minimos cuadrados -> ajuste fino ICP contra el centro de las lineas blancas.
Escribe _trabajo/NOMBRE/semillas_H.json y la vista _trabajo/NOMBRE/semillas/CUADRO_ajuste.jpg para revisarla.
"""
import argparse, os
import cv2
import numpy as np

import base
from base import (SEMILLAS, lineas, leer_chico, info_trabajo, carpeta_trabajo, leer_json, guardar_json,
                  camara, camara_de_H, camara_de_puntos, ajustar_camara, refinar, evaluar, escalar, puntos_clave, dibujar, proyectar, sano, ajuste)

MODELO_GENERAL = base.MODELO
MODELO_DER = leer_json(os.path.join(base.AQUI, "modelo_ajustado_der.json"))


def homografia_semilla(nombre, s, info, img=None, L=None):
    img = leer_chico(nombre, s["cuadro"]) if img is None else img
    L = lineas(img, info["marcador"]) if L is None else L
    W, I = [], []
    if "q" in s and not s.get("mundo") and not s.get("puntos"):  # camara (x, y, z, giro, incl, roll, foco)
        H0 = camara(s["q"], L["w"], L["h"])
    elif "H" in s:
        H0 = escalar(np.array(s["H"], float).reshape(3, 3), 0.5)
    else:
        cand = leer_json(os.path.join(carpeta_trabajo(nombre), "semillas", f"{s['cuadro']:06d}_cand.json"), {})
        for k, v in s.get("puntos", {}).items():
            uv = cand[v] if isinstance(v, str) else v
            W.append(base.KP[int(k) - 1]); I.append(uv)
        for x, y, u, v in s.get("mundo", []):  # [x_m, y_m, u, v] con u, v en pixeles 1920x1080
            W.append([x, y]); I.append([u / 2, v / 2])
        W, I = np.array(W, float), np.array(I, float)
        if len(W) < 3:  # (noche) con 3 puntos alcanza: la posicion de la camara esta acotada; se revisa a ojo
            raise ValueError(f"{nombre} {s['cuadro']}: hacen falta 3 puntos")
        H0 = None
    if H0 is not None and "q" in s:
        q = np.array(s["q"], float)
    elif H0 is not None:
        q, _ = camara_de_H(H0, L["w"], L["h"])
    else:
        # (noche) con "q" ademas de los puntos, la q sirve de partida (adivinada con probar_q.py)
        q, err_p = camara_de_puntos(W, I, L["w"], L["h"], np.array(s["q"], float) if "q" in s else None)
        H0 = camara(q, L["w"], L["h"])
        print(f"  {s['cuadro']}: camara de los puntos marcados, error {err_p * 2:.1f} px (1080p)", flush=True)
    e0 = evaluar(H0, L, info["marcador"])
    q1 = ajustar_camara(q, L, sigmas=(40, 20, 10, 5, 2.5))
    H1 = camara(q1, L["w"], L["h"])
    H2 = refinar(H1, L, tau0=6, tau1=2.0, iters=6)  # ultimo toque libre (8 parametros), solo si mejora
    e1, e2 = evaluar(H1, L, info["marcador"]), evaluar(H2, L, info["marcador"])
    if e2["cob"] > e1["cob"] + 0.02 and sano(H2, L["w"], L["h"]):
        H1, e1 = H2, e2
    H, e = (H1, e1) if e1["cob"] >= e0["cob"] else (H0, e0)
    clic = None
    if len(W):
        uv, _ = proyectar(H, W)
        clic = float(np.mean(np.linalg.norm(uv - I, axis=1)) * 2)  # en px de 1080p
    return H, e, dict(e0=e0, clic=clic, W=W, I=I)


def procesar(nombre, cuadros=None):
    info = info_trabajo(nombre)
    sem = leer_json(SEMILLAS, {}).get(nombre, [])
    ruta = os.path.join(carpeta_trabajo(nombre), "semillas_H.json")
    res = leer_json(ruta, {})
    d = os.path.join(carpeta_trabajo(nombre), "semillas")
    os.makedirs(d, exist_ok=True)
    for s in sem:
        fr = s["cuadro"]
        if cuadros and fr not in cuadros:
            continue
        if s.get("ok") is False:
            res.pop(str(fr), None)
            continue
        img = leer_chico(nombre, fr)
        L = lineas(img, info["marcador"])
        # (noche) "der": true -> semilla mirando al arco derecho: se ajusta con las medidas de ese lado
        base.usar_modelo(MODELO_DER if s.get("der") else MODELO_GENERAL)
        H, e, extra = homografia_semilla(nombre, s, info, img, L)
        kps = puntos_clave(H, L, info["marcador"])
        txt = (f"{fr} cob={e['cob']:.2f} err={e['err']:.1f}px lineas={e['lineas']}{e['dirs']} "
               f"(antes cob={extra['e0']['cob']:.2f})" + (f" clic={extra['clic']:.1f}px" if extra["clic"] else ""))
        fondo = (img * 0.6).astype(np.uint8)
        fondo[L["blanco"] > 0] = (0, 200, 0)  # lineas detectadas en verde, modelo en magenta
        vis = dibujar(fondo, H, kps, txt)
        for u, v in extra["I"]:
            cv2.drawMarker(vis, (int(u), int(v)), (0, 0, 255), cv2.MARKER_CROSS, 12, 1)
        cv2.imwrite(os.path.join(d, f"{fr:06d}_ajuste.jpg"), vis, [cv2.IMWRITE_JPEG_QUALITY, 90])
        res[str(fr)] = dict(H=escalar(H, 2.0).ravel().tolist(), cob=e["cob"], err=e["err"], lineas=e["lineas"],
                            clic=extra["clic"], sano=bool(sano(H, L["w"], L["h"])))
        print(txt, "sano" if res[str(fr)]["sano"] else "NO SANO", flush=True)
        base.usar_modelo(MODELO_GENERAL)
    guardar_json(ruta, res)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("nombre")
    ap.add_argument("cuadros", nargs="*", type=int)
    a = ap.parse_args()
    procesar(a.nombre, a.cuadros)
