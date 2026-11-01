"""Cosas compartidas por los scripts del frente de tracking (etapa 3)."""
import os, sys
import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))
from comun import CACHE, leer_meta, leer_detecciones, leer_cuadros, salir  # noqa: E402,F401

# Clases que son personas (la banca se incluye: el rol lo decide la etapa 4)
PERSONAS = ["jugador", "arquero", "jugador_a", "jugador_b", "arbitro", "arquero_a", "arquero_b", "banca"]  # v4 junta los equipos


def trabajo(nombre):
    """Carpeta para archivos intermedios (movimiento de camara, recortes, embeddings)."""
    ruta = os.path.join(AQUI, "trabajo", nombre)
    os.makedirs(ruta, exist_ok=True)
    return ruta


def personas(nombre, umbral=0.1):
    d = leer_detecciones(nombre)
    # ids sin nombre (el modelo a veces entrega uno de mas, ej. 9 en v3) quedan con clase vacia: isin los saca
    d = d[d.clase.isin(PERSONAS) & (d.conf >= umbral)].reset_index(drop=True)
    return d


def leer_cortes(nombre, n):
    """Cuadros donde cambia el plano (partidos editados). Si no se calculo, ninguno."""
    ruta = os.path.join(trabajo(nombre), "cortes.npy")
    return np.load(ruta) if os.path.exists(ruta) else np.zeros(n, bool)


def nms(cajas, confs, umbral=0.6):
    """NMS sin importar la clase: devuelve indices que se quedan."""
    orden = np.argsort(-confs)
    quedan = []
    while len(orden):
        i = orden[0]
        quedan.append(i)
        if len(orden) == 1:
            break
        r = orden[1:]
        xx1 = np.maximum(cajas[i, 0], cajas[r, 0]); yy1 = np.maximum(cajas[i, 1], cajas[r, 1])
        xx2 = np.minimum(cajas[i, 2], cajas[r, 2]); yy2 = np.minimum(cajas[i, 3], cajas[r, 3])
        inter = np.clip(xx2 - xx1, 0, None) * np.clip(yy2 - yy1, 0, None)
        a = (cajas[:, 2] - cajas[:, 0]) * (cajas[:, 3] - cajas[:, 1])
        iou = inter / (a[i] + a[r] - inter + 1e-9)
        # tambien se elimina una caja casi contenida en otra (doble deteccion de la misma persona)
        cont = inter / (np.minimum(a[i], a[r]) + 1e-9)
        orden = r[(iou < umbral) & (cont < 0.85)]
    return np.array(quedan, dtype=int)


def leer_movimiento(nombre):
    """Afines 2x3 por cuadro: A[i] lleva coordenadas del cuadro i-1 al cuadro i."""
    return np.load(os.path.join(trabajo(nombre), "movimiento.npy"))


def acumulado(A):
    """Matrices 3x3 que llevan cada cuadro a coordenadas del primer cuadro ("mundo" estabilizado).
    Se acumula error con el tiempo, solo sirve para comparar cuadros cercanos (pocos segundos)."""
    n = len(A)
    M = np.zeros((n, 3, 3))
    T = np.eye(3)  # cuadro 0 -> cuadro i
    for i in range(n):
        if i > 0:
            Ai = np.vstack([A[i], [0, 0, 1]])
            T = Ai @ T
        M[i] = np.linalg.inv(T)  # cuadro i -> cuadro 0
    return M


def a_mundo(M, puntos):
    """puntos (k,2) en el cuadro con matriz M (3x3) -> coordenadas estabilizadas."""
    p = np.hstack([puntos, np.ones((len(puntos), 1))]) @ M.T
    return p[:, :2] / p[:, 2:3]
