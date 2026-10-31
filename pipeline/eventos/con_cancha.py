"""Eventos que necesitan saber donde esta la cancha: remates (y goles) y pelota afuera.

Usa cache/NOMBRE/cancha_puntos.parquet (pipeline/cancha/puntos/entrenar.py): homografia imagen -> cancha
en metros por cuadro. Sistema: x 0..28 de fondo izquierdo a fondo derecho, y 0..15 de lateral lejano a
lateral cercano (lado camara). Arcos en x=0 y x=28, centrados en y=7.5, 3 m de ancho.
"""
import os
import numpy as np
import pandas as pd

LARGO, ANCHO, ARCO = 28.0, 15.0, 3.0
CALIDAD_MIN = 0.3          # homografias peores no se usan
HUECO_MAX = 3              # si un cuadro no tiene homografia buena, se usa la de un vecino a menos de esto
VEL_REMATE = 7.0           # m/s minima de la pelota recien pateada para pensar en remate
MARGEN_ARCO = 2.5          # metros a cada lado del arco: la trayectoria tiene que apuntar ahi (remates desviados incluidos)
DIST_REMATE = 16.0         # (ya no se usa: ver AREA_M)
# Regla de la liga (la dio el usuario el 31-10-2026): el gol solo vale pateado DENTRO DEL AREA, que es la franja
# entre la linea de fondo y la linea blanca paralela que cruza todo el ancho (linea_4m del modelo, 4.04 m).
# Un pelotazo hacia el arco desde mas lejos es un pase largo o un despeje, no un remate.
AREA_M = 4.04
MARGEN_AREA = 0.8          # error de la cancha (~0.3 m) + pelota en movimiento
CONDUCCION_SEG = 1.0       # una conduccion dura al menos esto con la pelota
CONDUCCION_M = 3.0         # y la pelota avanza al menos esto (metros, en cualquier direccion)


class Cancha:
    def __init__(self, nombre, cache):
        ruta = os.path.join(cache, nombre, "cancha_suave.parquet")  # pipeline/cancha/puntos/suavizar.py
        if not os.path.exists(ruta):
            ruta = os.path.join(cache, nombre, "cancha_puntos.parquet")
        self.ok = os.path.exists(ruta)
        self.H = {}
        if not self.ok:
            return
        c = pd.read_parquet(ruta)
        c = c[(c["calidad"] >= CALIDAD_MIN) & c["h0"].notna()]
        for f, *h in c[["frame"] + [f"h{i}" for i in range(9)]].itertuples(index=False):
            self.H[int(f)] = np.array(h, float).reshape(3, 3)

    def h(self, f):
        for d in range(HUECO_MAX + 1):
            for g in (f - d, f + d):
                if g in self.H:
                    return self.H[g]
        return None

    def metros(self, f, x, y):
        H = self.h(f)
        if H is None or not np.isfinite([x, y]).all():
            return None
        q = H @ np.array([x, y, 1.0])
        return q[:2] / q[2]


def pelota_metros(cancha, pelota):
    """frame -> (x, y) en metros (solo pelota vista; en el aire la proyeccion sale mas lejos de lo real)."""
    out = {}
    for f, x, y in pelota[pelota["visible"]][["frame", "x", "y"]].itertuples(index=False):
        m = cancha.metros(int(f), x, y)
        # una pelota muy alta (sobre el horizonte) proyecta a cualquier parte: fuera de un margen amplio no sirve
        if m is not None and -5 < m[0] < LARGO + 5 and -5 < m[1] < ANCHO + 5:
            out[int(f)] = m
    return out


def lado_que_defiende(cancha, cand):
    """equipo -> 'izq'/'der': el arco que defiende, segun donde esta parado su arquero la mayor parte del tiempo."""
    arq = cand[cand["arquero"]]
    lados, seguridad = {}, {}
    for eq, g in arq.groupby("equipo"):
        xs = np.array([m[0] for f, x, y in g[["frame", "pie_x", "pie_y"]].itertuples(index=False)
                       if (m := cancha.metros(int(f), x, y)) is not None])
        if len(xs) >= 10:
            izq = float(np.mean(xs < LARGO / 2))
            lados[eq] = "izq" if izq >= 0.5 else "der"
            seguridad[eq] = abs(izq - 0.5) * len(xs)
    if len(lados) == 2 and lados["equipo1"] == lados["equipo2"]:
        # los dos arqueros no pueden defender el mismo arco: manda el mas seguro
        del lados[min(seguridad, key=seguridad.get)]
    if len(lados) == 1:  # el otro equipo defiende el otro arco
        (eq, lado), = lados.items()
        otro = "equipo2" if eq == "equipo1" else "equipo1"
        lados[otro] = "der" if lado == "izq" else "izq"
    return lados


def remate(a, b, pel_m, lados, fps):
    """El tramo a termino con un remate? Mira la pelota en el segundo despues de soltarla.
    Devuelve None o dict(arco, resultado) con resultado en gol / atajado / bloqueado / desviado."""
    ataca = {"izq": "der", "der": "izq"}.get(lados.get(a["equipo"]))
    if ataca is None:
        return None
    fin = a["fin"] + int(1.5 * fps)
    if b is not None:
        fin = min(fin, b["inicio"])
    tray = [(f, pel_m[f]) for f in range(a["fin"], fin + 1) if f in pel_m]
    if len(tray) < 3:
        return None
    (f0, p0), (f1, p1) = tray[0], tray[min(len(tray) - 1, max(2, int(0.25 * fps)))]
    if f1 <= f0:
        return None
    v = (p1 - p0) * fps / (f1 - f0)
    x_arco = LARGO if ataca == "der" else 0.0
    # Desde fuera del area el gol no vale, pero igual se patea (error, o buscando un rebote en un defensa = autogol):
    # se acepta hasta DIST_REMATE y se marca zona="fuera"; eventos.py lo toma como pase largo si lo recibe un companero.
    if np.linalg.norm(v) < VEL_REMATE or abs(x_arco - p0[0]) > DIST_REMATE \
            or np.sign(v[0]) != np.sign(x_arco - p0[0]):
        return None
    # donde cruzaria la linea de fondo si sigue derecho
    t = (x_arco - p0[0]) / v[0]
    y_cruce = p0[1] + v[1] * t
    if abs(y_cruce - ANCHO / 2) > ARCO / 2 + MARGEN_ARCO:
        return None
    # resultado: que paso despues
    cruzo = [p for _, p in tray if (p[0] - x_arco) * np.sign(x_arco - p0[0]) > 0]
    if cruzo and abs(cruzo[0][1] - ANCHO / 2) <= ARCO / 2:
        # Con el error actual de la cancha (~1 m) no basta para decir gol: queda "al_arco" y el gol se
        # confirma con el marcador (pipeline/evaluacion/marcador.py) en los partidos editados
        resultado = "al_arco"
    elif b is not None and b["equipo"] != a["equipo"] and b.get("es_arquero"):
        resultado = "atajado"
    elif b is not None and b["equipo"] != a["equipo"] and b["inicio"] - a["fin"] < 0.6 * fps:
        resultado = "bloqueado"
    else:
        resultado = "desviado"
    zona = "area" if abs(x_arco - p0[0]) <= AREA_M + MARGEN_AREA else "fuera"
    return {"arco": ataca, "resultado": resultado, "y_cruce": float(y_cruce), "zona": zona}


def conduccion(t, pel_m, lados, fps):
    """El tramo t fue una conduccion? (un jugador lleva la pelota con el pie al menos CONDUCCION_SEG
    y la pelota se mueve al menos CONDUCCION_M). Devuelve None o dict(metros, avance, x, y):
    metros = distancia de la pelota entre el inicio y el fin del tramo; avance = metros ganados hacia el arco rival
    (negativo si retrocede; None si no se sabe que arco defiende)."""
    if t["fin"] - t["inicio"] + 1 < CONDUCCION_SEG * fps or t.get("es_arquero") or t.get("n_mano", 0) > 0.3 * t["n"]:
        return None
    vistos = [f for f in range(t["inicio"], t["fin"] + 1) if f in pel_m]
    if len(vistos) < 3:
        return None
    # primeros y ultimos cuadros con pelota (mediana de 3 para no depender de un cuadro mal proyectado)
    p0 = np.median([pel_m[f] for f in vistos[:3]], axis=0)
    p1 = np.median([pel_m[f] for f in vistos[-3:]], axis=0)
    metros = float(np.hypot(*(p1 - p0)))
    if metros < CONDUCCION_M:
        return None
    ataca = {"izq": "der", "der": "izq"}.get(lados.get(t["equipo"]))
    avance = None if ataca is None else float((p1[0] - p0[0]) * (1 if ataca == "der" else -1))
    return {"metros": metros, "avance": avance, "x": float(p0[0]), "y": float(p0[1])}


def tipo_saque(cancha, t):
    """Donde se saca: 'lateral', 'corner' (o saque de arco) segun la posicion del que saca."""
    m = cancha.metros(t["inicio"], t["x_ini"], t["y_ini"])
    if m is None:
        return None
    x, y = m
    if x < 1.5 or x > LARGO - 1.5:
        return "corner_o_arco"
    if y < 1.0 or y > ANCHO - 1.0:
        return "lateral"
    return None
