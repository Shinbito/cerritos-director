"""Funciones de medicion compartidas por los scripts puntaje_*.py (sin paquetes extra: numpy + scipy)."""
import json, os
import numpy as np
from scipy.optimize import linear_sum_assignment

from rutas import CACHE, REPORTES


def iou_matriz(a, b):
    """IoU entre cajas a (N,4) y b (M,4) en formato x1,y1,x2,y2."""
    a = np.asarray(a, float).reshape(-1, 4)
    b = np.asarray(b, float).reshape(-1, 4)
    if len(a) == 0 or len(b) == 0:
        return np.zeros((len(a), len(b)))
    x1 = np.maximum(a[:, None, 0], b[None, :, 0])
    y1 = np.maximum(a[:, None, 1], b[None, :, 1])
    x2 = np.minimum(a[:, None, 2], b[None, :, 2])
    y2 = np.minimum(a[:, None, 3], b[None, :, 3])
    inter = np.clip(x2 - x1, 0, None) * np.clip(y2 - y1, 0, None)
    area_a = (a[:, 2] - a[:, 0]) * (a[:, 3] - a[:, 1])
    area_b = (b[:, 2] - b[:, 0]) * (b[:, 3] - b[:, 1])
    return inter / np.maximum(area_a[:, None] + area_b[None, :] - inter, 1e-9)


def emparejar(sim, umbral):
    """Emparejamiento hungaro maximizando similitud; devuelve pares (i, j) con sim >= umbral."""
    if sim.size == 0:
        return []
    f, c = linear_sum_assignment(-sim)
    return [(i, j) for i, j in zip(f, c) if sim[i, j] >= umbral]


def emparejar_tiempos(t_verdad, t_pred, tolerancia):
    """Empareja eventos por tiempo (cada uno a lo sumo una vez) dentro de +-tolerancia."""
    t_verdad, t_pred = np.asarray(t_verdad, float), np.asarray(t_pred, float)
    if len(t_verdad) == 0 or len(t_pred) == 0:
        return []
    d = np.abs(t_verdad[:, None] - t_pred[None, :])
    sim = np.where(d <= tolerancia, tolerancia + 1 - d, 0.0)
    return [(i, j) for i, j in emparejar(sim, 1e-9)]


def prf(tp, n_verdad, n_pred):
    p = tp / n_pred if n_pred else 0.0
    r = tp / n_verdad if n_verdad else 0.0
    f = 2 * p * r / (p + r) if p + r else 0.0
    return {"precision": round(p, 4), "recall": round(r, 4), "f1": round(f, 4),
            "tp": int(tp), "verdad": int(n_verdad), "pred": int(n_pred)}


def guardar_reporte(nombre, datos):
    os.makedirs(REPORTES, exist_ok=True)
    ruta = os.path.join(REPORTES, nombre + ".json")
    with open(ruta, "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, indent=1, default=_json)
    print("reporte:", ruta)
    return ruta


def _json(o):
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, np.ndarray):
        return o.tolist()
    return str(o)


def ruta_cache(video, archivo):
    return os.path.join(CACHE, video, archivo)
