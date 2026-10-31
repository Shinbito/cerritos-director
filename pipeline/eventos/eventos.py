"""Etapa 6: posesion, pases y recuperaciones a partir de tracks + roles + pelota (solo CPU).

Uso:
  python pipeline/eventos/eventos.py NOMBRE

Lee cache/NOMBRE/{meta.json, tracks.parquet, roles.parquet, pelota.parquet} y, si existe, cancha.parquet.
Escribe cache/NOMBRE/eventos.parquet, estadisticas.json y mapas de calor (calor_equipo1.png, calor_equipo2.png).
"""
import argparse, json, os, sys
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import CACHE, leer_meta

# --- Ajustes ---
DIST_PIE = 0.45        # pelota "en los pies": distancia al pie menor a esta fraccion del alto del jugador
SEG_CONFIRMAR = 0.2    # segundos seguidos cerca de la pelota para darle la posesion a alguien
SEG_PERDIDA = 2.0      # si nadie la tiene por mas de esto, la jugada se corta (salida, pelota perdida)
VIAJE_PASE = 1.0       # la pelota viajo mas que esto (en altos de jugador) => fue un pase y no un robo
SEG_DUELO = 0.75
SEG_TAPADO = 1.75     # si la pelota vuelve al mismo jugador en menos de esto, el "rival" solo lo tapaba (lo pidio el usuario)
REGLA_PELOTA_MUERTA = os.environ.get("SIN_PELOTA_MUERTA") is None  # para comparar con y sin la regla
SEG_PELOTA_MUERTA = 15 # entre dos tramos "en las manos" seguidos (pelota afuera) puede pasar hasta esto
MAX_MOV_MANO = 0.05   # variacion maxima (en altos de jugador) de la altura de la pelota respecto de quien la sostiene
MIN_CUADROS_MANO = 8# cuadros con la pelota a la altura del pecho/cabeza para decir "pase con la mano"
SEG_PASE_LARGO = 4.0# un pase largo puede tardar hasta esto en llegar (pelota en el aire, poco visible)     # para recuperar la pelota hay que tenerla al menos esto (si no, es un toque en un duelo)
UMBRAL_CAND = 0.3     # confianza minima de una deteccion para poder ser dueno de la pelota
MAX_POR_EQUIPO = 5    # futbol 5: 4 jugadores + arquero por equipo en cancha
CALIDAD_CANCHA = 0.4 # homografias peores no se usan para el mapa de calor
BLOQUE_MIN = 5        # minutos de cada bloque en la posesion por tiempo del reporte
CONDUCCION_AVANCE = 3.0  # metros hacia el arco rival para que una conduccion cuente como progresiva

ROL_EQUIPO = {"equipo1": "equipo1", "arquero1": "equipo1", "equipo2": "equipo2", "arquero2": "equipo2"}


def cargar(nombre):
    d = os.path.join(CACHE, nombre)
    tracks = pd.read_parquet(os.path.join(d, "tracks.parquet"))
    # roles por deteccion (roles.py corrido sin tracks) si existen: cubren tambien a los que el tracker pierde
    ruta_det = os.path.join(d, "roles_detecciones.parquet")
    roles = pd.read_parquet(ruta_det if os.path.exists(ruta_det) else os.path.join(d, "roles.parquet"))
    pelota = pd.read_parquet(os.path.join(d, "pelota.parquet"))
    # la cancha del modelo de puntos (suavizada) si esta; si no, la de calibracion vieja (cancha.parquet)
    cancha = None
    for arch in ("cancha_suave.parquet", "cancha_puntos.parquet", "cancha.parquet"):
        if os.path.exists(os.path.join(d, arch)):
            cancha = pd.read_parquet(os.path.join(d, arch))
            break
    ruta_sup = os.path.join(d, "en_cancha.parquet")  # pipeline/cancha/superficie.py
    en_cancha = pd.read_parquet(ruta_sup) if os.path.exists(ruta_sup) else None
    return tracks, roles, pelota, cancha, en_cancha


FUERA_TRACK = 0.5     # un track esta "fuera de la cancha" si menos de esta fraccion de sus cajas pisa la cancha


def cruzar_por_caja(tracks, otro, columna):
    """Cruza cada caja de tracks con la caja de `otro` (mismo cuadro) que mas se le superpone (IoU > 0.5)."""
    m = tracks.reset_index().merge(otro[["frame", "x1", "y1", "x2", "y2", columna]], on="frame", suffixes=("", "_r"))
    ix = (np.minimum(m["x2"], m["x2_r"]) - np.maximum(m["x1"], m["x1_r"])).clip(lower=0)
    iy = (np.minimum(m["y2"], m["y2_r"]) - np.maximum(m["y1"], m["y1_r"])).clip(lower=0)
    inter = ix * iy
    union = (m["x2"] - m["x1"]) * (m["y2"] - m["y1"]) + (m["x2_r"] - m["x1_r"]) * (m["y2_r"] - m["y1_r"]) - inter
    m["iou"] = inter / union
    return m[m["iou"] > 0.5].sort_values("iou").drop_duplicates("index", keep="last")


def roles_por_track(tracks, roles):
    """roles.parquet puede venir por deteccion (con frame y caja, sin tracks): cada track se queda con el rol mas votado."""
    m = cruzar_por_caja(tracks, roles, "rol")
    votos = m.groupby(["track_id", "rol"]).size().reset_index(name="n")
    return votos.sort_values("n").drop_duplicates("track_id", keep="last")[["track_id", "rol"]]


def tracks_fuera(tracks, en_cancha):
    """track_id de la gente que casi nunca pisa la cancha (suplentes, delegados, publico)."""
    m = cruzar_por_caja(tracks, en_cancha, "en_cancha")
    frac = m.groupby("track_id")["en_cancha"].mean()
    return set(frac[frac < FUERA_TRACK].index)


def preparar_jugadores(tracks, roles, en_cancha=None):
    if "frame" in roles.columns:
        roles = roles_por_track(tracks, roles)
    if en_cancha is not None:
        tracks = tracks[~tracks["track_id"].isin(tracks_fuera(tracks, en_cancha))]
    t = tracks.merge(roles[["track_id", "rol"]], on="track_id", how="left")
    t["equipo"] = t["rol"].map(ROL_EQUIPO)
    t = t[t["equipo"].notna()].copy()
    # Identidad: jugador_id global si existe, si no el track local
    t["quien"] = np.where(t["jugador_id"].notna(), "j" + t["jugador_id"].fillna(-1).astype(int).astype(str),
                          "t" + t["track_id"].astype(str))
    t["alto"] = t["y2"] - t["y1"]
    t["pie_x"] = (t["x1"] + t["x2"]) / 2
    t["pie_y"] = t["y2"]
    return t


def candidatos(jug, roles, en_cancha):
    """Personas que pueden tener la pelota en cada cuadro.

    El tracker pierde a veces justo al jugador que conduce (movimiento rapido, cuerpos encimados) aunque
    el detector lo vea con confianza alta. Si roles.parquet viene por deteccion, se usan TODAS esas cajas
    (con su equipo) y la identidad se toma del track que coincida, si hay. Ademas, en cancha hay como
    maximo 5 por equipo (4 + arquero): si sobran, quedan los que mas pisan la cancha y con mas confianza.
    """
    if "frame" not in roles.columns:
        c = jug.copy()
        c["conf"] = c["conf"] if "conf" in c.columns else 1.0
    else:
        c = roles[roles["rol"].map(ROL_EQUIPO).notna() & (roles["conf"] >= UMBRAL_CAND)].copy()
        c["equipo"] = c["rol"].map(ROL_EQUIPO)
        m = cruzar_por_caja(c, jug, "quien")
        # Solo cajas casi identicas: con dos jugadores encimados (ej. un corner) la caja de uno calza a medias con la del otro
        m = m[m["iou"] > 0.7]
        c["quien"] = None
        c.loc[m["index"].values, "quien"] = m["quien"].values
        # Con identidad, manda el equipo de TODO su recorrido (el color de un cuadro suelto se equivoca a veces)
        equipo_de = jug.groupby("quien")["equipo"].agg(lambda s: s.value_counts().index[0])
        con_id = c["quien"].notna()
        c.loc[con_id, "equipo"] = c.loc[con_id, "quien"].map(equipo_de).fillna(c.loc[con_id, "equipo"])
        c["alto"] = c["y2"] - c["y1"]
        c["pie_x"] = (c["x1"] + c["x2"]) / 2
        c["pie_y"] = c["y2"]
    c["arquero"] = c["rol"].astype(str).str.startswith("arquero")
    c["frac"] = 1.0
    if en_cancha is not None:
        m = cruzar_por_caja(c, en_cancha, "frac")
        c.loc[m["index"].values, "frac"] = m["frac"].values
        c = c[c["frac"] >= 0.2]
    # Maximo 5 por equipo por cuadro
    c["prioridad"] = c["frac"].clip(upper=0.6) + c["conf"]
    c = c.sort_values("prioridad", ascending=False)
    c = c[c.groupby(["frame", "equipo"]).cumcount() < MAX_POR_EQUIPO]
    return c.sort_values("frame").reset_index(drop=True)


def dueno_por_cuadro(cand, pelota):
    """Para cada cuadro con pelota, la persona que la tiene en los pies (si alguien la tiene)."""
    # Solo pelota vista: la interpolada suele estar tapada por un jugador y acierta ~50-70%
    pel = pelota[pelota["x"].notna() & pelota["visible"]].set_index("frame")
    filas = []
    for f, g in cand[cand["frame"].isin(pel.index)].groupby("frame"):
        bx, by = pel.at[f, "x"], pel.at[f, "y"]
        w = g["x2"] - g["x1"]
        # La pelota tiene que estar a la altura de los pies (no "delante" en la imagen de alguien del fondo)
        # y dentro del ancho de la persona, con un poco de margen
        # La pelota esta en el suelo: su altura en la imagen tiene que calzar con la de los pies.
        # Asi, si dos jugadores se tapan, gana el que tiene los pies a la altura de la pelota (no el de adelante).
        # Pelota mas abajo que los pies = mas cerca de la camara que el jugador: castigo triple
        dy = np.where(by > g["y2"], 3 * (by - g["y2"]), np.maximum(0, (g["y2"] - 0.12 * g["alto"]) - by))
        d = np.hypot(np.maximum(0, np.abs(bx - g["pie_x"]) - 0.3 * w), dy) / g["alto"]
        k, mano = int(np.argmin(d.values)), False
        if d.values[k] >= DIST_PIE:
            # En las manos (saque de banda, arquero): pelota dentro del ancho y a la altura del pecho o la cabeza.
            # Por perspectiva tambien calza una pelota que pasa por detras: posesiones() exige que dure
            en_mano = ((bx > g["x1"] - 0.1 * w) & (bx < g["x2"] + 0.1 * w) &
                       (by > g["y1"] - 0.3 * g["alto"]) & (by < g["y1"] + 0.5 * g["alto"])).values
            if not en_mano.any():
                continue
            k = int(np.argmax(np.where(en_mano, g["alto"].values, -1)))  # el mas cercano a la camara
            mano = True
        fila = g.iloc[k]
        # Sin identidad: se usa la posicion para distinguir personas (sirve para contar pases)
        quien = fila["quien"] if isinstance(fila["quien"], str) else None
        filas.append((f, quien, fila["equipo"], d.values[k], fila["pie_x"], fila["pie_y"], fila["alto"], mano,
                      bool(fila["arquero"]), (bx - fila["pie_x"]) / fila["alto"], (by - fila["pie_y"]) / fila["alto"]))
    df = pd.DataFrame(filas, columns=["frame", "quien", "equipo", "dist", "pie_x", "pie_y", "alto", "mano", "arquero",
                                      "rel_x", "rel_y"])
    df["quien"] = df["quien"].astype(object).where(df["quien"].notna(), None)  # NaN -> None (sin identidad)
    return df


def misma_persona(t, quien, equipo, x, y, f):
    """El dueno del cuadro f es el mismo del tramo t? Por identidad si ambos la tienen, si no por posicion."""
    if equipo != t["equipo"]:
        return False
    if quien is not None and t["quien"] is not None:
        return quien == t["quien"]
    hueco = f - t["fin"]
    return np.hypot(x - t["x_fin"], y - t["y_fin"]) < (0.5 + 0.05 * hueco) * t["alto"]


def posesiones(duenos, pelota, fps):
    """Agrupa los cuadros en tramos de posesion de una persona (minimo SEG_CONFIRMAR seguidos)."""
    min_cuadros = max(2, int(SEG_CONFIRMAR * fps))

    def vale(t):
        # Con los pies basta SEG_CONFIRMAR; con las manos hay que sostenerla mas, y QUIETA respecto del jugador:
        # una pelota por el aire que pasa a la altura del pecho de alguien (perspectiva) se mueve
        if t is None:
            return False
        if t["n_mano"] and np.std(t["rel"]) > MAX_MOV_MANO:
            t["n"] -= t["n_mano"]
            t["n_mano"] = 0
        return t["n"] - t["n_mano"] >= min_cuadros or t["n_mano"] >= MIN_CUADROS_MANO

    tramos, actual = [], None
    cols = ["frame", "quien", "equipo", "pie_x", "pie_y", "alto", "mano", "arquero", "rel_x", "rel_y"]
    for f, quien, equipo, x, y, alto, mano, arquero, rx, ry in duenos[cols].itertuples(index=False):
        # Mismo dueno: se sigue el tramo (se aceptan huecos cortos y hasta SEG_PERDIDA si es el mismo jugador
        # identificado: la pelota se le separo un momento del pie)
        if actual and f - actual["fin"] <= SEG_PERDIDA * fps and misma_persona(actual, quien, equipo, x, y, f) \
                and (f - actual["fin"] <= 3 or quien is not None):
            actual.update(fin=f, x_fin=x, y_fin=y, alto=alto)
            actual["n"] += 1
            actual["n_mano"] += bool(mano)
            actual["n_arq"] += bool(arquero)
            if mano:
                actual["rel"].append(ry)
            actual["quien"] = actual["quien"] or quien
            continue
        if vale(actual):
            tramos.append(actual)
        actual = {"quien": quien, "equipo": equipo, "inicio": f, "fin": f, "n": 1, "n_mano": int(bool(mano)),
                  "n_arq": int(bool(arquero)), "rel": [ry] if mano else [],
                  "x_ini": x, "y_ini": y, "x_fin": x, "y_fin": y, "alto": alto}
    if vale(actual):
        tramos.append(actual)
    return filtrar_duelos(pelota_muerta(tramos, fps) if REGLA_PELOTA_MUERTA else tramos, pelota, fps)


def pelota_muerta(tramos, fps):
    """En juego solo el arquero usa las manos. Un jugador de campo con la pelota en las manos = pelota fuera de
    juego: la estan devolviendo o van a sacar (lateral, corner). De una seguidilla de esos tramos solo vale el
    ultimo (el que saca): queda marcado como `reanudacion`. Los anteriores (alcanzar la pelota, incluso a un
    rival) se descartan: no son pases ni perdidas."""
    for t in tramos:
        t["muerta"] = t["n_mano"] >= 0.5 * t["n"] and t["n_arq"] < 0.5 * t["n"]
        t["reanudacion"] = False
    limpios = []
    for i, t in enumerate(tramos):
        sig = tramos[i + 1] if i + 1 < len(tramos) else None
        if t["muerta"] and sig is not None and sig["muerta"] and sig["inicio"] - t["fin"] <= SEG_PELOTA_MUERTA * fps:
            continue
        t["reanudacion"] = t["muerta"]
        limpios.append(t)
    # Si el que tenia la pelota en las manos se la pasa a un RIVAL, se la estaba alcanzando para que saque
    # (corner, lateral): el que saca es el rival, aunque lo haga con el pie
    final = []
    for i, t in enumerate(limpios):
        sig = limpios[i + 1] if i + 1 < len(limpios) else None
        # (el rival la recibe con las manos, o tarda en sacar; si la juega al tiro con el pie, fue un saque
        # normal que le llego al rival)
        if t["reanudacion"] and sig is not None and sig["equipo"] != t["equipo"] \
                and sig["inicio"] - t["fin"] <= SEG_PELOTA_MUERTA * fps \
                and (sig["muerta"] or sig["inicio"] - t["fin"] > SEG_PERDIDA * fps):
            sig["reanudacion"] = True
            continue
        final.append(t)
    return final


def viaje(a, b, pelota_xy):
    """Cuanto se movio la pelota (en altos de jugador) entre el fin del tramo a y el inicio del b."""
    pa, pb = pelota_xy.get(a["fin"]), pelota_xy.get(b["inicio"])
    if pa is None or pb is None:
        return 0.0
    return float(np.hypot(pb[0] - pa[0], pb[1] - pa[1]) / a["alto"])


def xy_pelota(pelota):
    p = pelota[pelota["x"].notna()]
    return {int(f): (x, y) for f, x, y in p[["frame", "x", "y"]].itertuples(index=False)}


def filtrar_duelos(tramos, pelota, fps):
    """Duelo: la pelota esta entre dos rivales pegados y el dueno alterna cada pocos cuadros.
    Un tramo corto del otro equipo al que la pelota llego SIN viajar (contacto), y despues del cual la
    pelota vuelve al primer equipo, es un toque en disputa: no cambia la posesion. Una intercepcion
    (la pelota viajo) cuenta aunque sea corta."""
    pelota_xy = xy_pelota(pelota)
    limpios = []
    for i, t in enumerate(tramos):
        sig = tramos[i + 1] if i + 1 < len(tramos) else None
        if limpios and sig is not None and not t.get("reanudacion"):
            a = limpios[-1]
            corto = t["fin"] - t["inicio"] + 1 < SEG_DUELO * fps
            # Tambien cubre un pase que pasa rozando a un rival (la pelota sigue a un companero)
            # (si la pelota se va de la camara y vuelve al mismo equipo, tambien: SEG_PASE_LARGO)
            if (corto and t["equipo"] != a["equipo"] and sig["equipo"] == a["equipo"]
                    and sig["inicio"] - t["fin"] <= SEG_PASE_LARGO * fps):
                continue
            # Un rival pasa POR DELANTE del que tiene la pelota y lo tapa entero: el detector solo ve al rival.
            # Si la pelota vuelve al MISMO jugador al rato, nunca la perdio
            if (t["equipo"] != a["equipo"] and a["quien"] is not None and sig["quien"] == a["quien"]
                    and sig["inicio"] - a["fin"] < SEG_TAPADO * fps):
                continue
        limpios.append(t)
    # Despues de sacar duelos, unir tramos seguidos de la misma persona
    unidos = []
    for t in limpios:
        u = unidos[-1] if unidos else None
        if t.get("reanudacion"):
            # Un saque nunca se pega al tramo anterior: entre medio la pelota salio
            unidos.append(t)
            continue
        # El tracker a veces parte a un jugador en dos identidades: si el "nuevo" dueno aparece justo donde
        # estaba el anterior y la pelota no viajo, es la misma persona (no un pase)
        pegado = (u is not None and u["equipo"] == t["equipo"] and t["inicio"] - u["fin"] <= 0.5 * fps
                  and np.hypot(t["x_ini"] - u["x_fin"], t["y_ini"] - u["y_fin"]) < 0.5 * u["alto"]
                  and viaje(u, t, pelota_xy) < 0.5)
        if u is not None and (pegado or (t["inicio"] - u["fin"] <= SEG_PERDIDA * fps and
                                         misma_persona(u, t["quien"], t["equipo"], t["x_ini"], t["y_ini"], t["inicio"]))):
            unidos[-1].update(fin=t["fin"], x_fin=t["x_fin"], y_fin=t["y_fin"])
            unidos[-1]["n"] += t["n"]
            unidos[-1]["n_mano"] += t["n_mano"]
            unidos[-1]["quien"] = unidos[-1]["quien"] or t["quien"]
        else:
            unidos.append(t)
    return unidos


def posicion(pelota, f):
    fila = pelota[pelota["frame"] == f]
    return (float(fila["x"].iloc[0]), float(fila["y"].iloc[0])) if len(fila) else (np.nan, np.nan)


def pateo(a, pelota_xy, fps):
    """Despues del tramo a, la pelota se alejo rapido de donde estaba (la patearon) en el segundo siguiente?"""
    p0 = pelota_xy.get(a["fin"])
    if p0 is None:
        return False
    lejos = [np.hypot(p[0] - p0[0], p[1] - p0[1]) for f in range(a["fin"] + 1, a["fin"] + int(fps) + 1)
             if (p := pelota_xy.get(f)) is not None]
    return bool(lejos) and max(lejos) / a["alto"] >= 2.0


def con_la_mano(cand, pelota_xy, equipo, f_fin, fps):
    """Pase con la mano (saque de banda o del arquero): justo antes de soltarla, la pelota estuvo a la altura
    del pecho o sobre la cabeza de alguien de ese equipo, varios cuadros seguidos."""
    n = 0
    for f in range(f_fin - int(1.5 * fps), f_fin + int(0.5 * fps)):
        p = pelota_xy.get(f)
        g = cand.get(f)
        if p is None or g is None:
            continue
        g = g[g["equipo"] == equipo]
        w, h = g["x2"] - g["x1"], g["y2"] - g["y1"]
        dentro_x = (p[0] > g["x1"] - 0.1 * w) & (p[0] < g["x2"] + 0.1 * w)
        arriba = (p[1] > g["y1"] - 0.3 * h) & (p[1] < g["y1"] + 0.5 * h)
        n += bool((dentro_x & arriba).any())
    # Sostenerla con las manos dura; una pelota que pasa por detras de alguien (perspectiva) cruza rapido
    return n >= MIN_CUADROS_MANO


def detectar_eventos(tramos, pelota, fps, cand=None, geo=None):
    """Eventos entre posesiones seguidas:
    - mismo equipo, otra persona          -> pase completo
    - otro equipo y la pelota viajo        -> pase fallido + recuperacion (intercepcion)
    - otro equipo sin viaje (contacto)     -> recuperacion (robo)
    - mas de SEG_PERDIDA sin dueno         -> salida; si despues la tiene el otro equipo, recuperacion (pelota suelta/afuera)
    Con la cancha (geo = pelota en metros + arco que defiende cada equipo): si la pelota sale disparada hacia el
    arco rival es un remate (gol / atajado / bloqueado / desviado), no un pase.
    """
    import con_cancha as CC
    for t in tramos:
        t["es_arquero"] = t.get("n_arq", 0) >= 0.5 * t["n"]
    pelota_xy = xy_pelota(pelota)
    por_cuadro = dict(tuple(cand.groupby("frame"))) if cand is not None else {}
    ev = []

    def agregar(frame, tipo, equipo, resultado=None, de=None, a=None):
        e = {"frame": frame, "tipo": tipo, "equipo": equipo, "resultado": resultado, "de": de, "a": a}
        if tipo == "pase":
            e["parte"] = "mano" if con_la_mano(por_cuadro, pelota_xy, equipo, frame, fps) else "pie"
        ev.append(e)

    for a, b in zip([None] + tramos[:-1], tramos):
        if a is None:
            agregar(b["inicio"], "posesion_inicio", b["equipo"], de=b["quien"])
            continue
        r = CC.remate(a, b, geo["pel_m"], geo["lados"], fps) if geo else None
        if r and r["zona"] == "fuera" and b["equipo"] == a["equipo"] and not b.get("reanudacion"):
            r = None  # pelotazo desde fuera del area que recibe un companero: pase largo, no remate
        if r:
            agregar(a["fin"], "remate", a["equipo"], r["resultado"], a["quien"])
            ev[-1]["zona"] = r["zona"]
            if not b.get("reanudacion"):
                if b["equipo"] != a["equipo"]:
                    como = {"atajado": "atajada", "bloqueado": "bloqueo"}.get(r["resultado"], "rebote")
                    agregar(b["inicio"], "recuperacion", b["equipo"], como, a["quien"], b["quien"])
                    agregar(b["inicio"], "posesion_inicio", b["equipo"], de=b["quien"])
                continue  # rebote para el mismo equipo: sigue su posesion, sin pase
            # si despues hubo saque (corner, saque de arco), lo maneja el bloque de abajo
        if b.get("reanudacion"):
            # La pelota salio y la saca b (lateral, corner): no hay pase ni robo. Si saca el otro equipo,
            # el que la tenia la perdio por pelota afuera
            agregar(a["fin"], "salida", a["equipo"], "afuera", de=a["quien"])
            if b["equipo"] != a["equipo"]:
                agregar(b["inicio"], "recuperacion", b["equipo"], "pelota_fuera", a["quien"], b["quien"])
            agregar(b["inicio"], "posesion_inicio", b["equipo"], de=b["quien"])
            continue
        if b["inicio"] - a["fin"] > SEG_PERDIDA * fps:
            if b["equipo"] == a["equipo"] and b["inicio"] - a["fin"] <= SEG_PASE_LARGO * fps:
                # La pelota se fue de la camara (o en el aire) y vuelve al mismo equipo: pase bueno (criterio del usuario)
                agregar(a["fin"], "pase", a["equipo"], "completo", a["quien"], b["quien"])
                continue
            if b["equipo"] != a["equipo"] and b["inicio"] - a["fin"] <= SEG_PASE_LARGO * fps and pateo(a, pelota_xy, fps):
                # Pase largo (pelota en el aire, poco visible) que termina en el rival: pase errado
                agregar(a["fin"], "pase", a["equipo"], "fallido", a["quien"], b["quien"])
                agregar(b["inicio"], "recuperacion", b["equipo"], "intercepcion", a["quien"], b["quien"])
                agregar(b["inicio"], "posesion_inicio", b["equipo"], de=b["quien"])
                continue
            agregar(a["fin"], "salida", a["equipo"], de=a["quien"])
            if b["equipo"] != a["equipo"]:
                agregar(b["inicio"], "recuperacion", b["equipo"], "pelota_suelta", a["quien"], b["quien"])
            agregar(b["inicio"], "posesion_inicio", b["equipo"], de=b["quien"])
            continue
        v = viaje(a, b, pelota_xy)
        if a["equipo"] == b["equipo"]:
            agregar(a["fin"], "pase", a["equipo"], "completo", a["quien"], b["quien"])
        else:
            if v >= VIAJE_PASE:
                agregar(a["fin"], "pase", a["equipo"], "fallido", a["quien"], b["quien"])
                agregar(b["inicio"], "recuperacion", b["equipo"], "intercepcion", a["quien"], b["quien"])
            else:
                agregar(b["inicio"], "recuperacion", b["equipo"], "robo", a["quien"], b["quien"])
            agregar(b["inicio"], "posesion_inicio", b["equipo"], de=b["quien"])
    if tramos:
        r = CC.remate(tramos[-1], None, geo["pel_m"], geo["lados"], fps) if geo else None
        if r:
            agregar(tramos[-1]["fin"], "remate", tramos[-1]["equipo"], r["resultado"], tramos[-1]["quien"])
            ev[-1]["zona"] = r["zona"]
        agregar(tramos[-1]["fin"], "salida", tramos[-1]["equipo"], de=tramos[-1]["quien"])
    # Remates vistos solo por la trayectoria de la pelota (el bot suele perder al que patea): se agregan si no hay
    # ya un remate a menos de 2 s; el que remato = ultimo de ese equipo que tuvo la pelota (hasta 4 s antes)
    if geo:
        ya = [e["frame"] for e in ev if e["tipo"] == "remate"]
        for r in CC.remates_trayectoria(geo["pel_m"], geo["lados"], fps):
            if any(abs(r["frame"] - f) < 2 * fps for f in ya):
                continue
            # Un defensor que ya controla la pelota no esta rematando contra su propio arco.
            # Un arquero que acaba de recibirla puede estar atajando el tiro y no se descarta por eso.
            defensores = [t for t in tramos if t["equipo"] != r["ataca"]
                          and t["inicio"] <= r["frame"] <= t["fin"]
                          and t.get("n_mano", 0) < 0.3 * t["n"]]
            if any(not t["es_arquero"] or r["frame"] - t["inicio"] >= 0.5 * fps for t in defensores):
                continue
            previos = [t for t in tramos if t["equipo"] == r["ataca"] and r["frame"] - 4 * fps <= t["fin"] <= r["frame"] + fps]
            quien = previos[-1]["quien"] if previos else None
            if r["zona"] == "fuera":
                sig = [t for t in tramos if t["inicio"] > r["frame"]]
                if sig and sig[0]["equipo"] == r["ataca"] and sig[0]["inicio"] - r["frame"] < 3 * fps:
                    continue  # desde fuera del area y lo recibe un companero: pase largo
            agregar(r["frame"], "remate", r["ataca"], r["resultado"], quien)
            ev[-1]["zona"] = r["zona"]
            ya.append(r["frame"])
    # Conducciones (necesitan la cancha para medir metros): progresiva = gana CONDUCCION_AVANCE hacia el arco rival
    for t in tramos if geo else []:
        c = CC.conduccion(t, geo["pel_m"], geo["lados"], fps)
        if c:
            agregar(t["inicio"], "conduccion", t["equipo"],
                    "progresiva" if c["avance"] is not None and c["avance"] >= CONDUCCION_AVANCE else "otra", t["quien"])
            ev[-1].update(metros=round(c["metros"], 1), avance=None if c["avance"] is None else round(c["avance"], 1))
    cols = ["frame", "tipo", "equipo", "resultado", "de", "a", "x", "y", "parte", "metros", "avance", "zona"]
    return pd.DataFrame(ev).reindex(columns=cols).sort_values("frame", kind="stable").reset_index(drop=True)


def arqueros_por_arco(cand, cc, lados, largo=28.0):
    """El equipo de un arquero sale del ARCO donde esta (mitad de la cancha), no del color de su polera:
    los dos arqueros pueden vestir parecido (Cuervos vs 3 Leches: los dos de rosado)."""
    equipo_lado = {v: k for k, v in lados.items()}
    if len(equipo_lado) != 2 or not cand["arquero"].any():
        return cand
    cand = cand.copy()
    idx = cand.index[cand["arquero"]]
    xs = [cc.metros(int(f), x, y) for f, x, y in cand.loc[idx, ["frame", "pie_x", "pie_y"]].itertuples(index=False)]
    nuevos = [equipo_lado["izq" if m[0] < largo / 2 else "der"] if m is not None else e
              for m, e in zip(xs, cand.loc[idx, "equipo"])]
    cambios = int((cand.loc[idx, "equipo"].to_numpy() != np.array(nuevos)).sum())
    cand.loc[idx, "equipo"] = nuevos
    print(f"Arqueros: {cambios} de {len(idx)} detecciones cambiadas de equipo segun el arco donde estan")
    return cand


def a_metros(cancha, jug):
    """Pies de los jugadores en metros de la cancha (solo cuadros con homografia buena)."""
    if cancha is None:
        return None
    c = cancha[cancha["calidad"] >= CALIDAD_CANCHA].set_index("frame")
    j = jug[jug["frame"].isin(c.index)]
    if not len(j):
        return None
    H = c.loc[j["frame"], [f"h{i}" for i in range(9)]].to_numpy().reshape(-1, 3, 3)
    p = np.stack([j["pie_x"], j["pie_y"], np.ones(len(j))], axis=1)[:, :, None]
    q = (H @ p)[:, :, 0]
    out = j[["frame", "quien", "equipo"]].copy()
    out["arquero"] = j["rol"].astype(str).str.startswith("arquero").to_numpy() if "rol" in j else False
    out["mx"], out["my"] = q[:, 0] / q[:, 2], q[:, 1] / q[:, 2]
    return out


def dibujar_cancha(img, esc, largo=28.0, ancho=15.0, margen=0):
    """Lineas de la cancha encima del mapa: borde, mitad, circulo central, arcos y la linea curva del area
    (en esta multicancha se usa la del triple de basquetbol, ~6.6 m). esc = pixeles por metro."""
    import cv2
    b = (255, 255, 255)
    p = lambda x, y: (int(round(margen + x * esc)), int(round(margen + y * esc)))
    cv2.rectangle(img, p(0, 0), p(largo, ancho), b, 2)
    cv2.line(img, p(largo / 2, 0), p(largo / 2, ancho), b, 1)
    cv2.circle(img, p(largo / 2, ancho / 2), int(1.8 * esc), b, 1)
    for x0, sentido in ((0, 1), (largo, -1)):
        cv2.line(img, p(x0, ancho / 2 - 1.5), p(x0, ancho / 2 + 1.5), (0, 0, 0), 5)  # arco (3 m)
        ang = (-90, 90) if sentido == 1 else (90, 270)
        cv2.ellipse(img, p(x0, ancho / 2), (int(6.6 * esc), int(6.6 * esc)), 0, ang[0], ang[1], b, 1)


def mapas_calor(pos, destino, largo=28.0, ancho=15.0, nombres=None):
    """Un mapa por equipo con los jugadores de campo (sin arqueros: casi no se mueven y tapan todo lo demas).
    calor_<equipo>.png. Ojo: solo cuenta lo que la camara ve; las zonas filmadas mas tiempo salen mas calientes."""
    import cv2
    if pos is None:
        return []
    pos = pos[pos["mx"].between(-1, largo + 1) & pos["my"].between(-1, ancho + 1)]
    if "arquero" in pos.columns:
        pos = pos[~pos["arquero"]]
    esc, m = 20, 20  # pixeles por metro, margen
    hechos = []
    for eq, g in pos.groupby("equipo"):
        # zonas de ~2 m (14 x 8), como el reporte interactivo: con medio metro salia pixelado y disperso
        h, _, _ = np.histogram2d(g["my"], g["mx"], bins=[8, 14], range=[[0, ancho], [0, largo]])
        h = cv2.GaussianBlur(h.astype(np.float32), (0, 0), 0.6)
        h = (255 * h / max(np.percentile(h, 99.5), 1e-6)).clip(0, 255).astype(np.uint8)
        mapa = cv2.applyColorMap(cv2.resize(h, (int(largo * esc), int(ancho * esc)), interpolation=cv2.INTER_NEAREST),
                                 cv2.COLORMAP_JET)
        img = np.full((int(ancho * esc) + 2 * m + 30, int(largo * esc) + 2 * m, 3), 40, np.uint8)
        img[m:m + mapa.shape[0], m:m + mapa.shape[1]] = mapa
        dibujar_cancha(img, esc, largo, ancho, m)
        titulo = f"{(nombres or {}).get(eq, eq)} - jugadores de campo (sin arquero)"
        cv2.putText(img, titulo, (m, img.shape[0] - 10), 0, 0.6, (255, 255, 255), 1, cv2.LINE_AA)
        ruta = os.path.join(destino, f"calor_{eq}.png")
        cv2.imwrite(ruta, img)
        hechos.append(ruta)
    return hechos


def posesion_por_bloque(intervalos, fps, inicio, fin):
    """Posesion de cada equipo en bloques de BLOQUE_MIN minutos (desde el inicio del video analizado)."""
    largo = int(BLOQUE_MIN * 60 * fps)
    bloques = []
    for b0 in range(inicio, fin, largo):
        b1 = min(fin, b0 + largo)
        c = {"equipo1": 0, "equipo2": 0}
        for eq, i0, i1 in intervalos:
            c[eq] += max(0, min(i1, b1) - max(i0, b0))
        total = sum(c.values())
        bloques.append({"desde_min": round((b0 - inicio) / fps / 60, 1), "hasta_min": round((b1 - inicio) / fps / 60, 1),
                        **{k: (round(100 * v / total, 1) if total else None) for k, v in c.items()},
                        "segundos_con_dueno": round(total / fps)})
    return bloques


def estadisticas(tramos, ev, fps, inicio=None, fin=None):
    cuadros = {"equipo1": 0, "equipo2": 0}
    intervalos = []  # (equipo, cuadro_inicio, cuadro_fin) de cada posesion, para la posesion por bloques
    por_jugador = {}
    for i, t in enumerate(tramos):
        # La posesion del equipo dura hasta que otro toma la pelota (incluye pases en el aire),
        # salvo que la jugada se corte (salida)
        sig = tramos[i + 1] if i + 1 < len(tramos) else None
        if sig is not None and sig["inicio"] - t["fin"] <= SEG_PERDIDA * fps:
            cuadros[t["equipo"]] += sig["inicio"] - t["inicio"]
            intervalos.append((t["equipo"], t["inicio"], sig["inicio"]))
        else:
            cuadros[t["equipo"]] += t["fin"] - t["inicio"] + 1
            intervalos.append((t["equipo"], t["inicio"], t["fin"] + 1))
        j = por_jugador.setdefault(t["quien"], {"equipo": t["equipo"], "segundos_con_pelota": 0.0,
                                                 "pases_completos": 0, "pases_fallidos": 0,
                                                 "recuperaciones": 0, "perdidas": 0})
        j["segundos_con_pelota"] += (t["fin"] - t["inicio"] + 1) / fps
    for e in ev.itertuples():
        if e.tipo == "pase" and e.de in por_jugador:
            por_jugador[e.de]["pases_completos" if e.resultado == "completo" else "pases_fallidos"] += 1
        if e.tipo == "recuperacion":
            if e.a in por_jugador:
                por_jugador[e.a]["recuperaciones"] += 1
            if e.de in por_jugador:
                # perdidas = toda vez que el rival se quedo con la pelota despues de el; robos = solo cuando se
                # la quitaron (contacto). Las intercepciones ya cuentan como pase errado.
                j = por_jugador[e.de]
                j["perdidas"] += 1
                j["robos_sufridos"] = j.get("robos_sufridos", 0) + (e.resultado == "robo")
                j["pelotas_afuera"] = j.get("pelotas_afuera", 0) + (e.resultado == "pelota_fuera")
    total = max(1, sum(cuadros.values()))
    for j in por_jugador.values():
        j["segundos_con_pelota"] = round(j["segundos_con_pelota"], 1)
    return {
        "posesion": {k: round(100 * v / total, 1) for k, v in cuadros.items()},
        "pases": {eq: {"completos": int(((ev.tipo == "pase") & (ev.equipo == eq) & (ev.resultado == "completo")).sum()),
                       "fallidos": int(((ev.tipo == "pase") & (ev.equipo == eq) & (ev.resultado == "fallido")).sum())}
                  for eq in ("equipo1", "equipo2")},
        "recuperaciones": {eq: ev[(ev.tipo == "recuperacion") & (ev.equipo == eq)]["resultado"].value_counts().to_dict()
                           for eq in ("equipo1", "equipo2")},
        # Perdidas de un equipo = recuperaciones del otro
        "perdidas": {eq: int(((ev.tipo == "recuperacion") & (ev.equipo != eq)).sum()) for eq in ("equipo1", "equipo2")},
        # Remates por resultado (al_arco / atajado / bloqueado / desviado); "al arco" = al_arco + atajado
        "remates": {eq: ev[(ev.tipo == "remate") & (ev.equipo == eq)]["resultado"].value_counts().to_dict()
                    for eq in ("equipo1", "equipo2")},
        "remates_fuera_area": {eq: int(((ev.tipo == "remate") & (ev.equipo == eq) & (ev.get("zona") == "fuera")).sum())
                               for eq in ("equipo1", "equipo2")},
        "conducciones": {eq: {"total": int(((ev.tipo == "conduccion") & (ev.equipo == eq)).sum()),
                              "progresivas": int(((ev.tipo == "conduccion") & (ev.equipo == eq)
                                                  & (ev.resultado == "progresiva")).sum()),
                              "metros": round(float(ev.loc[(ev.tipo == "conduccion") & (ev.equipo == eq), "metros"]
                                                    .fillna(0).sum()), 1)}
                         for eq in ("equipo1", "equipo2")},
        "posesion_por_bloque": posesion_por_bloque(intervalos, fps, inicio, fin) if inicio is not None else [],
        # Jugadores sin identidad (el tracker no los siguio en ese momento) quedan juntos en "sin_id"
        "jugadores": {str(k) if k is not None else "sin_id": v for k, v in
                      sorted(por_jugador.items(), key=lambda kv: (kv[1]["equipo"], -kv[1]["segundos_con_pelota"]))},
    }


def main():
    p = argparse.ArgumentParser()
    p.add_argument("nombre")
    a = p.parse_args()
    meta = leer_meta(a.nombre)
    fps = meta["fps"]
    destino = os.path.join(CACHE, a.nombre)

    tracks, roles, pelota, cancha, en_cancha = cargar(a.nombre)
    jug = preparar_jugadores(tracks, roles, en_cancha)
    cand = candidatos(jug, roles, en_cancha)
    import con_cancha as CC
    geo = None
    cc = CC.Cancha(a.nombre, CACHE)
    if cc.ok and len(cc.H):
        geo = {"pel_m": CC.pelota_metros(cc, pelota), "lados": CC.lado_que_defiende(cc, cand)}
        print(f"Cancha: {len(cc.H)} cuadros con homografia buena; arco que defiende cada equipo: {geo['lados']}")
        cand = arqueros_por_arco(cand, cc, geo["lados"])
    duenos = dueno_por_cuadro(cand, pelota)
    tramos = posesiones(duenos, pelota, fps)
    ev = detectar_eventos(tramos, pelota, fps, cand, geo)

    # Posicion en metros de cada evento, si la homografia de ese cuadro es buena
    if cancha is not None:
        c = cancha[cancha["calidad"] >= CALIDAD_CANCHA].set_index("frame")
        for i, f in enumerate(ev["frame"]):
            if f in c.index:
                x, y = posicion(pelota, f)
                q = c.loc[f, [f"h{k}" for k in range(9)]].to_numpy(float).reshape(3, 3) @ np.array([x, y, 1.0])
                ev.loc[i, ["x", "y"]] = q[0] / q[2], q[1] / q[2]

    ev.to_parquet(os.path.join(destino, "eventos.parquet"), index=False)
    est = estadisticas(tramos, ev, fps, meta["cuadro_inicio"], meta["cuadro_fin"])
    import reporte as R
    est["mapas_calor"] = mapas_calor(a_metros(cancha, jug), destino, nombres=R.nombres_equipos(a.nombre))
    est["cuadros_con_dueno"] = round(len(duenos) / max(1, pelota["x"].notna().sum()), 3)
    with open(os.path.join(destino, "estadisticas.json"), "w", encoding="utf-8") as f:
        json.dump(est, f, indent=2, ensure_ascii=False)

    print(f"{len(tramos)} posesiones, {len(ev)} eventos")
    print(ev["tipo"].value_counts().to_string())
    print(json.dumps({k: est[k] for k in ("posesion", "pases", "recuperaciones", "perdidas", "cuadros_con_dueno")}, ensure_ascii=False))
    import reporte
    print()
    print(reporte.reporte(a.nombre))


if __name__ == "__main__":
    main()


