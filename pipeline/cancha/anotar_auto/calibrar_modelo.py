"""Corrige las MEDIDAS del modelo de cancha con varios cuadros ya ubicados (semillas buenas).

Las lineas reales no calzan exacto con el modelo FIBA (ej. el arco de triple se ve mas grande): con medidas
mal puestas ninguna camara calza con todas las lineas a la vez y los puntos quedan corridos.
Se alterna: (1) ajustar la camara de cada cuadro con el modelo fijo, (2) ajustar las medidas con las camaras fijas
(maximizando el calce suave con las lineas de todos los cuadros). Los 36 puntos clave son los mismos
(mismo nombre y orden); solo cambian sus coordenadas en metros.

Uso: python calibrar_modelo.py NOMBRE:CUADRO [NOMBRE:CUADRO ...]
     (los cuadros deben tener semilla en _trabajo/NOMBRE/semillas_H.json)
Escribe pipeline/cancha/anotar_auto/modelo_ajustado.json (lo usan solos los demas scripts).
"""
import argparse, json, os
import cv2
import numpy as np

import base
from base import (lineas, leer_chico, leer_grande, info_trabajo, carpeta_trabajo, camara, camara_de_H, ajustar_camara,
                  puntaje_suave, escalar, evaluar, leer_json, guardar_json)
from modelo import construir, PARAMS

LIBRES = ["ancho", "llave_ancho", "llave_largo", "radio_tiro_libre", "triple_radio", "triple_centro",
          "triple_lateral", "linea_4m", "radio_circulo_central"]
PASO = np.array([0.15, 0.1, 0.1, 0.08, 0.15, 0.1, 0.08, 0.1, 0.08])


def modelo_de(x):
    p = dict(PARAMS)
    p.update({k: float(v) for k, v in zip(LIBRES, x)})
    return construir(p)


def total(cuadros, qs, sigma):
    return sum(puntaje_suave(camara(q, L["w"], L["h"]), L, sigma) for (_, L), q in zip(cuadros, qs)) / len(qs)


def main(lista, salida=None):
    from scipy.optimize import minimize
    cuadros, qs = [], []
    for item in lista:
        nombre, fr = item.split(":")
        info = info_trabajo(nombre)
        img = leer_chico(nombre, int(fr))
        if img is None:  # los chicos se borran al final: usar el grande achicado
            img = cv2.resize(leer_grande(nombre, int(fr)), (960, 540), interpolation=cv2.INTER_AREA)
        L = lineas(img, info["marcador"])
        an = leer_json(os.path.join(carpeta_trabajo(nombre), "anotaciones.json"), {})
        if fr in an:  # camara ya ajustada por armar.py
            q = np.array(an[fr]["q"])
        else:
            H = escalar(np.array(leer_json(os.path.join(carpeta_trabajo(nombre), "semillas_H.json"))[fr]["H"]).reshape(3, 3), 0.5)
            q, _ = camara_de_H(H, L["w"], L["h"])
        cuadros.append((item, L)); qs.append(q)
    x = np.array([PARAMS[k] for k in LIBRES], float)
    base.usar_modelo(modelo_de(x))
    print("inicio:", round(total(cuadros, qs, 3), 4), flush=True)
    for vuelta, sigma in enumerate((10, 6, 4, 3, 3)):
        qs = [ajustar_camara(q, L, sigmas=(sigma, sigma * 0.6), maxfev=500) for (_, L), q in zip(cuadros, qs)]

        def f(xx):
            if np.any(xx <= 0.2):
                return 1.0
            base.usar_modelo(modelo_de(xx))
            return -total(cuadros, qs, sigma)
        r = minimize(f, x, method="Powell", options=dict(maxfev=400, xtol=0.01, ftol=1e-5, direc=np.diag(PASO)))
        if r.fun < f(x):
            x = r.x
        base.usar_modelo(modelo_de(x))
        print(f"vuelta {vuelta} sigma {sigma}: puntaje {total(cuadros, qs, 3):.4f}",
              {k: round(float(v), 3) for k, v in zip(LIBRES, x)}, flush=True)
    m = modelo_de(x)
    m["nota"] = ("Medidas corregidas por calibrar_modelo.py con los cuadros " + ", ".join(lista) +
                 ". Mismos 36 puntos clave (orden de modelo_cancha.json); solo cambian las coordenadas en metros.")
    guardar_json(salida or base.MODELO_AJUSTADO, m)
    for (item, L), q in zip(cuadros, qs):
        e = evaluar(camara(q, L["w"], L["h"]), L)
        print(item, "cob", round(e["cob"], 3), "err", round(e["err"], 2))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cuadros", nargs="+")
    ap.add_argument("--der", action="store_true",
                    help="cuadros mirando al arco derecho -> modelo_ajustado_der.json (lo pintado no es simetrico)")
    a = ap.parse_args()
    if a.der:
        main(a.cuadros, os.path.join(base.AQUI, "modelo_ajustado_der.json"))
    else:
        if os.path.exists(base.MODELO_AJUSTADO):
            os.remove(base.MODELO_AJUSTADO)  # partir siempre de las medidas FIBA
        main(a.cuadros)
