"""Seguimiento de la pelota: elige UNA trayectoria entre todos los candidatos.

Idea (fuera de linea, ve todo el video de una vez):
  1. Cada candidato tiene un puntaje (confianza del detector + color amarillo + tamano).
  2. Las posiciones se pasan a coordenadas "estabilizadas" (se descuenta el paneo de la camara).
  3. Programacion dinamica: busca la cadena de candidatos con mayor puntaje total, castigando
     saltos rapidos (fisicamente imposibles = prohibidos), huecos y cortes de trayectoria.
  4. Huecos cortos dentro de una cadena se interpolan; los largos quedan sin pelota.
"""
import numpy as np
import pandas as pd

# --- parametros (en segundos o en "diametros de pelota", asi sirven para 24 y 60 fps) ---
HUECO_MAX_S = 1.0        # hueco maximo que se puede unir/interpolar dentro de una cadena
DESCUENTO = 1.0          # se resta a cada puntaje: candidatos dudosos (e < 1) no sirven de "puente"
VEL_MAX = 180.0          # velocidad maxima en diametros de pelota por segundo (~40 m/s)
COSTO_HUECO_S = 1.5      # castigo por segundo sin ver la pelota dentro de una cadena
COSTO_VEL = 1.5          # castigo por (velocidad / VEL_MAX)^2
COSTO_CORTE = 4.0        # castigo por empezar una cadena nueva
TAM_MAX = 0.045          # ancho maximo de la pelota como fraccion del ancho del video
TAM_MIN_PX = 6
CONF_CADENA = 0.3        # una cadena necesita al menos un candidato con esta confianza
AISLADO_S = 0.2          # candidato flojo (conf < 0.3) sin otro elegido a menos de esto = dudoso, se saca
INTERP_S = 0.5           # huecos hasta esto se interpolan siempre; hasta HUECO_MAX_S solo si la pelota
INTERP_DIAM = 4.0        # se movio menos de INTERP_DIAM diametros (tapada por piernas, casi quieta)
FIJO_S = 2.0            # detecciones flojas en el mismo lugar por mas de esto = objeto del fondo


def puntaje(c, ancho_video):
    """Log-odds aproximado de que el candidato sea la pelota. > 0 = mas probable que si."""
    w = (c["x2"] - c["x1"]).to_numpy()
    h = (c["y2"] - c["y1"]).to_numpy()
    conf = np.minimum(c["conf"].to_numpy(), 0.9)
    am = c["amarillo"].to_numpy()
    anillo = c["anillo"].to_numpy()
    e = -1.5 + 4.0 * conf + 4.0 * np.clip((am - 0.2) / 0.5, 0, 1)
    e -= np.where(am < 0.05, 4.0, 0.0)          # nada de amarillo: casi seguro auto, foco, etc.
    e -= 6.0 * np.clip(anillo - 0.1, 0, None)   # alrededor tambien amarillo: follaje, letreros
    aspecto = np.maximum(w / np.maximum(h, 1), h / np.maximum(w, 1))
    e -= np.where(aspecto > 2.2, 4.0, np.where(aspecto > 1.6, 1.0, 0.0))
    malo_tam = (w > TAM_MAX * ancho_video) | (h > TAM_MAX * ancho_video) | (w < TAM_MIN_PX) | (h < TAM_MIN_PX)
    e[malo_tam] = -10.0
    return e


def acumular(mov):
    """Matriz 3x3 por cuadro que lleva coordenadas del cuadro t a un sistema fijo (el primer cuadro).
    Tambien devuelve el numero de 'escena' (cambia cuando falla el movimiento = corte de camara)."""
    C = np.eye(3)
    mats, escena, k = {}, {}, 0
    for r in mov.itertuples():
        A = np.array([[r.a0, r.a1, r.a2], [r.a3, r.a4, r.a5], [0, 0, 1]])
        if not r.ok:
            k += 1  # sin movimiento confiable: tratamos como corte
            C = np.eye(3)
        else:
            C = C @ np.linalg.inv(A)
        mats[r.frame] = C.copy()
        escena[r.frame] = k
    return mats, escena


def a_fijo(mats, f, x, y):
    C = mats[f]
    return C[0, 0] * x + C[0, 1] * y + C[0, 2], C[1, 0] * x + C[1, 1] * y + C[1, 2]


def a_imagen(mats, f, X, Y):
    Ci = np.linalg.inv(mats[f])
    return Ci[0, 0] * X + Ci[0, 1] * Y + Ci[0, 2], Ci[1, 0] * X + Ci[1, 1] * Y + Ci[1, 2]


def puntos_fijos(X, Y, fr, esc, conf, fps, celda=20.0):
    """Marca candidatos que caen en un 'punto caliente' quieto (en coordenadas estabilizadas):
    5+ detecciones flojas (mediana < 0.3 y menos del 5% >= 0.45) en el mismo lugar (+-30 px) repartidas en mas de FIJO_S segundos.
    La pelota real quieta casi siempre tiene alguna deteccion con confianza alta, asi que no cae aqui."""
    from collections import defaultdict
    celdas = defaultdict(list)
    cx = np.round(X / celda).astype(int); cy = np.round(Y / celda).astype(int)
    for i in range(len(X)):
        celdas[(esc[i], cx[i], cy[i])].append(i)
    fijo = np.zeros(len(X), bool)
    visto = {}
    for i in range(len(X)):
        clave = (esc[i], cx[i], cy[i])
        if clave not in visto:
            idx = [k for dx in (-1, 0, 1) for dy in (-1, 0, 1) for k in celdas.get((esc[i], cx[i] + dx, cy[i] + dy), [])]
            f = fr[idx]
            visto[clave] = len(idx) >= 5 and (f.max() - f.min()) > FIJO_S * fps and np.quantile(conf[idx], 0.95) < 0.45 and np.median(conf[idx]) < 0.3
        fijo[i] = visto[clave]
    return fijo


def elegir_cadena(cand, mov, fps, ancho_video):
    """Devuelve el subconjunto de candidatos elegidos (uno por cuadro como maximo) con columna 'cadena'."""
    c = cand.copy()
    c["e"] = puntaje(c, ancho_video)
    c = c[c["e"] > -1.0].sort_values("frame").reset_index(drop=True)
    mats, escena = acumular(mov)
    c = c[c["frame"].isin(mats)].reset_index(drop=True)
    cx = ((c.x1 + c.x2) / 2).to_numpy()
    cy = ((c.y1 + c.y2) / 2).to_numpy()
    X = np.empty(len(c)); Y = np.empty(len(c))
    for i, (f, x, y) in enumerate(zip(c.frame, cx, cy)):
        X[i], Y[i] = a_fijo(mats, f, x, y)
    diam = np.sqrt((c.x2 - c.x1).to_numpy() * (c.y2 - c.y1).to_numpy())
    fr = c["frame"].to_numpy()
    esc = np.array([escena[f] for f in fr])
    debil = c["conf"].to_numpy() < 0.5
    fijo = puntos_fijos(X, Y, fr, esc, c["conf"].to_numpy(), fps)
    c["fijo"] = fijo
    c.loc[fijo & debil, "e"] -= 4.0          # objeto amarillo quieto del fondo (juego de plaza, letrero)
    e = c["e"].to_numpy() - DESCUENTO
    G = max(1, int(round(HUECO_MAX_S * fps)))
    vmax = VEL_MAX / fps  # diametros por cuadro

    n = len(c)
    mejor = np.full(n, -np.inf)
    previo = np.full(n, -1)
    # M[f] = mejor puntaje de cualquier cadena que termina en un cuadro <= f (o 0)
    mejor_hasta = 0.0
    idx_mejor_hasta = -1
    inicio = 0  # puntero para actualizar mejor_hasta en orden de cuadro
    for j in range(n):
        while inicio < j and fr[inicio] < fr[j]:
            if mejor[inicio] > mejor_hasta:
                mejor_hasta, idx_mejor_hasta = mejor[inicio], inicio
            inicio += 1
        # empezar cadena nueva despues de la mejor cadena terminada antes
        mejor[j] = e[j] + mejor_hasta - COSTO_CORTE
        previo[j] = -2 - idx_mejor_hasta if idx_mejor_hasta >= 0 else -1  # <= -2: salto de cadena
        # continuar una cadena: candidatos en los G cuadros anteriores, misma escena
        k = j - 1
        while k >= 0 and fr[j] - fr[k] <= G:
            g = fr[j] - fr[k]
            if g >= 1 and esc[k] == esc[j]:
                d = np.hypot(X[j] - X[k], Y[j] - Y[k]) / max(4.0, 0.5 * (diam[j] + diam[k]))
                v = d / g
                if v <= vmax:
                    s = mejor[k] + e[j] - COSTO_HUECO_S * (g - 1) / fps - COSTO_VEL * (v / vmax) ** 2
                    if s > mejor[j]:
                        mejor[j], previo[j] = s, k
            k -= 1
    # reconstruir desde el mejor final
    elegidos, cadena = [], []
    j = int(np.argmax(mejor)) if n else -1
    id_cad = 0
    while j >= 0:
        elegidos.append(j); cadena.append(id_cad)
        p = previo[j]
        if p <= -2:
            j = -2 - p; id_cad += 1
        elif p == -1:
            j = -1
        else:
            j = p
    sel = c.iloc[elegidos[::-1]].copy()
    sel["cadena"] = (max(cadena) - np.array(cadena[::-1])) if cadena else []
    sel["X"], sel["Y"] = X[elegidos[::-1]], Y[elegidos[::-1]]
    # candidatos flojos y aislados (ningun otro elegido a menos de AISLADO_S) solo sirven de "puente": fuera
    if len(sel):
        f = sel["frame"].to_numpy()
        antes = np.r_[np.inf, np.diff(f)]
        despues = np.r_[np.diff(f), np.inf]
        aislado = (np.minimum(antes, despues) > AISLADO_S * fps) & (sel["conf"].to_numpy() < 0.3)
        sel = sel[~aislado]
    # cadenas quietas y flojas (no se mueven mas de 1 diametro en > 1.5 s, mediana conf < 0.4): objeto del fondo
    if len(sel):
        quieta = []
        for k, g in sel.groupby("cadena"):
            d = np.sqrt(((g.x2 - g.x1) * (g.y2 - g.y1)).median())
            if (g.frame.max() - g.frame.min()) > 1.5 * fps and g.conf.median() < 0.4 and \
                    max(g.X.quantile(0.9) - g.X.quantile(0.1), g.Y.quantile(0.9) - g.Y.quantile(0.1)) < d:
                quieta.append(k)
        sel = sel[~sel["cadena"].isin(quieta)]
    # cadenas sin ningun candidato seguro (conf >= CONF_CADENA) son casi siempre follaje o letreros: fuera
    if len(sel):
        buena = sel.groupby("cadena")["conf"].transform("max") >= CONF_CADENA
        sel = sel[buena]
    return sel, mats, escena


def armar_trayectoria(sel, mats, escena, frames, fps):
    """Una fila por cuadro: visible si hay candidato elegido, interpolada si esta en un hueco corto de la cadena."""
    G = max(1, int(round(HUECO_MAX_S * fps)))
    filas = {f: (np.nan, np.nan, False, False, 0.0) for f in frames}
    s = sel.sort_values("frame")
    for r in s.itertuples():
        filas[r.frame] = ((r.x1 + r.x2) / 2, (r.y1 + r.y2) / 2, True, False, float(r.conf))
    pares = list(zip(s.itertuples(), list(s.itertuples())[1:]))
    for a, b in pares:
        g = b.frame - a.frame
        if g <= 1 or g > G or a.cadena != b.cadena or escena[a.frame] != escena[b.frame]:
            continue
        diam = max(4.0, 0.5 * ((a.x2 - a.x1) + (b.x2 - b.x1)))
        if g > INTERP_S * fps and np.hypot(b.X - a.X, b.Y - a.Y) > INTERP_DIAM * diam:
            continue
        for f in range(a.frame + 1, b.frame):
            t = (f - a.frame) / g
            X = a.X + t * (b.X - a.X); Y = a.Y + t * (b.Y - a.Y)
            x, y = a_imagen(mats, f, X, Y)
            filas[f] = (x, y, False, True, 0.0)
    df = pd.DataFrame([(f, *v) for f, v in sorted(filas.items())],
                      columns=["frame", "x", "y", "visible", "interpolada", "conf"])
    return df

