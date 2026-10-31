"""Utilidades para las otras etapas: pasar de pixeles a metros de cancha y preguntar cosas de la cancha.

Uso tipico:
    from cancha.util import Cancha
    c = Cancha("img_1679")                 # lee cache/img_1679/cancha.parquet
    H = c.H(frame)                         # 3x3 imagen->cancha o None si ese cuadro no tiene calibracion
    xy = c.a_cancha(frame, [[u, v], ...])  # metros (NaN si no hay H)
    c.dentro(xy)                           # True/False por punto (dentro de las lineas)
Para una persona usar el punto de los pies: ((x1+x2)/2, y2) de su caja.
La pelota solo se puede llevar a metros cuando va por el piso (si va en el aire la proyeccion miente).
"""
import os, sys
import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
from modelo import cargar as cargar_modelo  # noqa: E402

_M = cargar_modelo()
LARGO = _M["params"]["largo"]
ANCHO = _M["params"]["ancho"]
ARCO = _M["params"]["arco_ancho"]


def imagen_a_cancha(H, pts):
    """H imagen->cancha (3x3). pts (N,2) pixeles -> (N,2) metros."""
    pts = np.asarray(pts, float).reshape(-1, 2)
    Q = np.column_stack([pts, np.ones(len(pts))]) @ np.asarray(H, float).T
    with np.errstate(divide="ignore", invalid="ignore"):
        xy = Q[:, :2] / Q[:, 2:3]
    xy[Q[:, 2] <= 0] = np.nan  # punto sobre el horizonte: no esta en el piso
    return xy


def cancha_a_imagen(H, xy):
    """Inversa: metros -> pixeles."""
    return imagen_a_cancha(np.linalg.inv(H), xy)


def dentro_cancha(xy, margen=0.0):
    """True si el punto esta dentro de las lineas (margen>0 agranda la cancha, ej. 0.5 m de tolerancia)."""
    xy = np.asarray(xy, float).reshape(-1, 2)
    x, y = xy[:, 0], xy[:, 1]
    return (x >= -margen) & (x <= LARGO + margen) & (y >= -margen) & (y <= ANCHO + margen)


def lado_banca(xy, margen=0.5):
    """Para personas fuera de la cancha: 'cercano' (lado camara), 'lejano', 'fondo_izq', 'fondo_der' o '' si esta dentro."""
    xy = np.asarray(xy, float).reshape(-1, 2)
    out = np.full(len(xy), "", dtype=object)
    fuera = ~dentro_cancha(xy, margen)
    x, y = xy[:, 0], xy[:, 1]
    out[fuera & (y > ANCHO)] = "cercano"
    out[fuera & (y < 0)] = "lejano"
    out[fuera & (x < 0) & (y >= 0) & (y <= ANCHO)] = "fondo_izq"
    out[fuera & (x > LARGO) & (y >= 0) & (y <= ANCHO)] = "fondo_der"
    return out


def en_area(xy, tipo="triple"):
    """Devuelve 'izq', 'der' o '' por punto.
    tipo='triple': dentro del arco de triple (lo mas parecido a un 'area' de baby futbol en esta cancha).
    tipo='llave': dentro del rectangulo gris. tipo='linea4': entre el fondo y la linea de 4 m.
    OJO: falta confirmar con la liga cual linea usan como area (ver NOTAS.md)."""
    p = _M["params"]
    xy = np.asarray(xy, float).reshape(-1, 2)
    out = np.full(len(xy), "", dtype=object)
    x, y = xy[:, 0], xy[:, 1]
    cy = ANCHO / 2
    for lado, xx in (("izq", x), ("der", LARGO - x)):  # xx = distancia al fondo de ese lado
        if tipo == "llave":
            m = (xx >= 0) & (xx <= p["llave_largo"]) & (np.abs(y - cy) <= p["llave_ancho"] / 2)
        elif tipo == "linea4":
            m = (xx >= 0) & (xx <= p["linea_4m"]) & (y >= 0) & (y <= ANCHO)
        else:
            r = np.hypot(xx - p["triple_centro"], y - cy)
            m = (xx >= 0) & (y >= p["triple_lateral"]) & (y <= ANCHO - p["triple_lateral"]) & \
                ((r <= p["triple_radio"]) | (xx <= p["triple_centro"]))
        out[m & dentro_cancha(xy)] = lado
    return out


def cruzo_linea_de_gol(xy_antes, xy_despues, tolerancia=0.3):
    """Si la pelota (en el piso) paso de dentro a fuera por la linea de fondo ENTRE los postes.
    Devuelve 'izq', 'der' o None. tolerancia en metros (error de la homografia ~0.3-1 m, ver NOTAS)."""
    a = np.asarray(xy_antes, float).reshape(2); b = np.asarray(xy_despues, float).reshape(2)
    if np.isnan(a).any() or np.isnan(b).any():
        return None
    for lado, x0 in (("izq", 0.0), ("der", LARGO)):
        da, db = a[0] - x0, b[0] - x0
        if lado == "der":
            da, db = -da, -db
        if da >= 0 > db and da != db:  # cruza el fondo hacia afuera
            t = da / (da - db)
            y = a[1] + t * (b[1] - a[1])
            if abs(y - ANCHO / 2) <= ARCO / 2 + tolerancia:
                return lado
    return None


class Cancha:
    """Lee cache/<nombre>/cancha.parquet y responde por cuadro."""

    def __init__(self, nombre, cache=None, calidad_min=0.2, max_dist_ref_s=4.0):
        """max_dist_ref_s: solo usar cuadros a menos de esos segundos de una referencia manual (con el prototipo
        clasico el error crece con el tiempo, ver NOTAS). None = sin limite (para cuando exista el modelo entrenado)."""
        if cache is None:
            cache = os.path.join(os.path.dirname(os.path.dirname(AQUI)), "cache")
        df = pd.read_parquet(os.path.join(cache, nombre, "cancha.parquet"))
        self.df = df.set_index("frame").sort_index()
        self.calidad_min = calidad_min
        self.max_dist = max_dist_ref_s
        self._Hs = self.df[[f"h{i}" for i in range(9)]].to_numpy().reshape(-1, 3, 3)
        self._frames = self.df.index.to_numpy()

    def H(self, frame):
        """Homografia imagen->cancha del cuadro (o del cuadro calculado mas cercano). None si no hay."""
        i = np.searchsorted(self._frames, frame)
        cand = [j for j in (i - 1, i) if 0 <= j < len(self._frames)]
        if not cand:
            return None
        j = min(cand, key=lambda j: abs(self._frames[j] - frame))
        if abs(self._frames[j] - frame) > 5 or self.df["calidad"].iloc[j] < self.calidad_min:
            return None
        if self.max_dist is not None and "dist_ref_s" in self.df and self.df["dist_ref_s"].iloc[j] > self.max_dist:
            return None
        H = self._Hs[j]
        return None if np.isnan(H).any() else H

    def a_cancha(self, frame, pts):
        H = self.H(frame)
        if H is None:
            return np.full((len(np.asarray(pts).reshape(-1, 2)), 2), np.nan)
        return imagen_a_cancha(H, pts)

    def dentro(self, xy, margen=0.0):
        return dentro_cancha(xy, margen)
