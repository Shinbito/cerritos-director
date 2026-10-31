"""Que equipo es el local (el de la IZQUIERDA del marcador) en los partidos editados.

Idea: el marcador (arriba a la izquierda) tiene el escudo de cada equipo a cada lado del
recuadro amarillo del resultado. Se toma el color mas saturado de cada escudo y se compara
con el color de camiseta de equipo1/equipo2. Se elige la asignacion (directa o cruzada) mas
barata, y SOLO si gana con margen claro; si no, no se decide (NaN).

Ojo: el escudo no siempre tiene el color de la camiseta. Por eso el margen y el aviso.
"""
import os, sys
import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import leer_cuadros

MARGEN = 25  # la asignacion elegida debe costar al menos esto menos (en croma a,b) que la otra


def colores_escudos(frame):
    """(croma escudo izq, croma escudo der) o None si no se ve el marcador."""
    zona = frame[25:110, 0:1000]
    lab = cv2.cvtColor(zona, cv2.COLOR_BGR2LAB).astype(int)
    # recuadro amarillo del resultado: columnas con mucho amarillo (a ~ 135-150, b > 175)
    amarillo = (lab[:, :, 2] > 170) & (lab[:, :, 0] > 150)
    cols = np.where(amarillo.mean(axis=0) > 0.6)[0]
    if len(cols) < 40:
        return None
    x_ini, x_fin = cols.min(), cols.max()
    # barra oscura del marcador: hasta donde siguen los pixeles oscuros a la derecha
    oscuro = (lab[:, :, 0] < 60).mean(axis=0) > 0.3
    fin_barra = x_fin
    while fin_barra + 1 < len(oscuro) and (oscuro[fin_barra + 1:fin_barra + 40].mean() > 0.5):
        fin_barra += 1
    croma = np.hypot(lab[:, :, 1] - 128, lab[:, :, 2] - 128)
    saturado = croma > 25
    # escudo izquierdo: a la izquierda de la barra (primeros ~130 px); derecho: los ultimos ~130 px de la barra
    izq = saturado.copy(); izq[:, 130:] = False
    der = saturado.copy(); der[:, :max(x_fin + 1, fin_barra - 130)] = False; der[:, fin_barra + 1:] = False
    if izq.sum() < 50 or der.sum() < 50:
        return None
    def color_vivo(mask):
        # mediana del 30% mas saturado (el color principal del escudo, sin bordes ni sombras)
        ab, cr = lab[mask][:, 1:3], croma[mask]
        return np.median(ab[cr >= np.percentile(cr, 70)], axis=0)
    return color_vivo(izq), color_vivo(der)


def decidir(meta, cam_eq, n_cuadros=8):
    """Devuelve (local, info): local = 1 o 2 (que equipoN es el local) o None si no se puede."""
    ini, fin = meta["cuadro_inicio"], meta["cuadro_fin"]
    info_v = (meta["fps"], meta["ancho"], meta["alto"], None)
    esc = []
    for f in np.linspace(ini, fin - 1, n_cuadros).astype(int):
        for _, cuadro in leer_cuadros(meta["video"], int(f), int(f) + 1, info=info_v):
            c = colores_escudos(cuadro)
            if c is not None:
                esc.append(np.concatenate(c))
    if len(esc) < 3:
        return None, {"local": "sin marcador visible"}
    esc = np.median(esc, axis=0)
    izq, der = esc[:2], esc[2:]
    eq = np.asarray(cam_eq, dtype=float)[:, 1:3]
    d = lambda x, y: float(np.hypot(*(x - y)))
    directo = d(izq, eq[0]) + d(der, eq[1])   # local = equipo1
    cruzado = d(izq, eq[1]) + d(der, eq[0])   # local = equipo2
    info = {"escudo_izq_ab": np.round(izq).tolist(), "escudo_der_ab": np.round(der).tolist(),
            "costo_local_equipo1": round(directo, 1), "costo_local_equipo2": round(cruzado, 1)}
    if abs(directo - cruzado) < MARGEN:
        info["local"] = "no se decide (escudos no se parecen claro a las camisetas)"
        return None, info
    local = 1 if directo < cruzado else 2
    info["local"] = f"equipo{local} (por color de escudo, margen {abs(directo - cruzado):.0f})"
    return local, info
