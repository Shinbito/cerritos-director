"""Prueba todos los puntajes con datos sinteticos chicos donde sabemos la respuesta.

Uso: python prueba_sintetica.py   (termina con 'TODO OK' o muestra el assert que fallo)
No escribe nada en cache/ ni en verdad/.
"""
import os, sys
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from puntaje_tracking import hota, clear_idf1, resumen_sin_verdad
from puntaje_pelota import evaluar_pelota
from puntaje_roles import evaluar_roles
from puntaje_eventos import evaluar_goles, evaluar_pases, evaluar_posesion
from marcador import analizar, estable
from anotar import posesion_por_segundo


def caja(x, y):
    return [x, y, x + 40, y + 100]


def gt_tracks(n_cuadros=50, n_personas=4):
    filas = []
    for f in range(n_cuadros):
        for p in range(n_personas):
            filas.append([f, p, *caja(100 * p + f, 200)])
    return pd.DataFrame(filas, columns=["frame", "id", "x1", "y1", "x2", "y2"])


def prueba_tracking():
    gt = gt_tracks()
    # 1) tracker perfecto
    tr = gt.rename(columns={"id": "track_id"}).assign(track_id=lambda d: d.track_id + 10)
    h, c = hota(gt, tr), clear_idf1(gt, tr)
    assert h["HOTA"] > 0.99 and c["IDF1"] > 0.99 and c["IDsw"] == 0 and c["MOTA"] > 0.99, (h, c)
    # 2) la persona 0 cambia de ID a la mitad -> 1 cambio de ID, IDF1 baja, DetA sigue perfecto
    tr2 = tr.copy()
    tr2.loc[(tr2.track_id == 10) & (tr2.frame >= 25), "track_id"] = 99
    h2, c2 = hota(gt, tr2), clear_idf1(gt, tr2)
    assert c2["IDsw"] == 1, c2
    assert abs(c2["IDF1"] - (175 / 200)) < 1e-3, c2  # 25 cuadros perdidos de 200
    assert h2["DetA"] > 0.99 and h2["AssA"] < 0.95 and h2["HOTA"] < h["HOTA"], h2
    # 3) se pierde una persona entera -> recall 75%
    tr3 = tr[tr.track_id != 13]
    c3 = clear_idf1(gt, tr3)
    assert c3["FN"] == 50 and abs(c3["MOTA"] - 0.75) < 1e-6, c3
    # 4) sin verdad
    tr2["jugador_id"] = (tr2["track_id"].replace({99: 10}))
    r = resumen_sin_verdad(tr2.assign(clase="jugador_a"), 24, personas_reales=4)
    assert r["track_id"]["ids"] == 5 and r["jugador_id"]["ids"] == 4 and r["cambios_de_track_por_jugador"] == 1, r
    print("tracking OK", h2, c2)


def prueba_pelota():
    v = pd.DataFrame({"frame": [0, 1, 2, 3], "visible": [1, 1, 1, 0], "x": [100, 200, 300, None], "y": [100] * 3 + [None]})
    p = pd.DataFrame({"frame": [0, 1, 2, 3], "x": [105, 260, None, 50], "y": [100, 100, None, 50],
                      "visible": [True, True, False, True], "interpolada": [False, True, False, False]})
    r = evaluar_pelota(v, p, radio=20)
    assert r["correcta_%"] == 25.0 and abs(r["recall_visible_%"] - 33.33) < 0.01 and abs(r["precision_%"] - 33.33) < 0.01, r
    assert r["precision_interpolada_%"] == 0.0, r
    print("pelota OK", r)


def prueba_roles():
    cajas = pd.DataFrame({"frame": [0, 0, 0], "x1": [0, 100, 200], "y1": [0, 0, 0], "x2": [50, 150, 250],
                          "y2": [100, 100, 100], "rol": ["equipo2", "equipo1", "arbitro"]})
    # la verdad llama equipo1 a lo que el sistema llama equipo2 -> debe detectar el cambio
    v = pd.DataFrame({"frame": [0, 0, 0, 0], "x": [20, 120, 220, 400], "y": [50] * 4,
                      "rol": ["equipo1", "equipo2", "arbitro", "espectador"]})
    r = evaluar_roles(v, cajas)
    assert r["equipos_cambiados"] and r["exactitud"] == 0.75 and r["sin_caja_%"] == 25.0, r
    print("roles OK", r["exactitud"])


def prueba_eventos():
    goles = [{"s": 100.0, "lado": "izq"}, {"s": 500.0, "lado": "der"}, {"s": 900.0, "lado": "izq"}]
    pred = pd.DataFrame({"frame": [90 * 24, 495 * 24, 1500 * 24], "equipo": ["equipo2", "equipo1", "equipo2"]})
    r = evaluar_goles(goles, pred, 24)
    assert r["tp"] == 2 and r["equipo_correcto"] == 2 and r["mapa_equipos"] == {"equipo1": "der", "equipo2": "izq"}, r
    anot = pd.DataFrame({"t_s": [1.0, 5.0, 9.0], "tipo": ["pase"] * 3, "equipo": ["equipo1"] * 3,
                         "resultado": ["completo", "fallido", "completo"]})
    pe = pd.DataFrame({"frame": [int(1.4 * 24), int(9.2 * 24), 20 * 24], "tipo": ["pase"] * 3,
                       "equipo": ["equipo2"] * 3, "resultado": ["completo"] * 3})
    rp = evaluar_pases(anot, pe, 24)
    assert rp["tp"] == 2 and rp["equipo_correcto"] == 2 and rp["resultado_correcto"] == 2, rp
    pos_v = pd.DataFrame({"segundo": range(4), "equipo": ["equipo1", "equipo1", "equipo2", "nadie"]})
    pos_p = pd.DataFrame({"segundo": range(4), "equipo": ["B", "A", "A", "A"]})
    rs = evaluar_posesion(pos_v, pos_p)
    assert rs["segundos"] == 3 and abs(rs["acuerdo_%"] - 66.67) < 0.01, rs
    print("eventos OK")


def prueba_marcador():
    # serie con una lectura mala suelta (5-0) que no debe contar como gol
    base = [(0, 0)] * 5 + [(5, 0)] + [(0, 0)] * 3 + [(1, 0)] * 5 + [None] * 3 + [(1, 1)] * 5
    lect = []
    for i, m in enumerate(base):
        lect.append({"s": float(i), "frame": i * 24, "visible": m is not None, "izq": m[0] if m else None,
                     "der": m[1] if m else None, "conf_marcador": 0.9 if m else 0.0,
                     "periodo": 1, "reloj_s": 60 + i, "conf_reloj": 0.9})
    r = analizar(lect, ["A", "B"], 24)
    assert [(g["s"], g["equipo"]) for g in r["goles"]] == [(9.0, "A"), (17.0, "B")], r["goles"]
    assert r["marcador_final"] == [1, 1] and r["calidad"]["saltos_de_reloj"] == 0, r
    assert estable([1, 1, 2, 1, 1, 1], 3) == [None, None, None, None, None, 1]
    print("marcador OK")


def prueba_anotar():
    ev = [{"t_s": "600.2", "tipo": "posesion", "equipo": "equipo1"},
          {"t_s": "602.7", "tipo": "posesion", "equipo": "equipo2"},
          {"t_s": "603.0", "tipo": "pase", "equipo": "equipo2"}]
    p = posesion_por_segundo(ev, 600, 5)
    assert [x["equipo"] for x in p] == ["equipo1", "equipo1", "equipo1", "equipo2", "equipo2"], p
    print("anotar OK")


if __name__ == "__main__":
    prueba_tracking()
    prueba_pelota()
    prueba_roles()
    prueba_eventos()
    prueba_marcador()
    prueba_anotar()
    print("TODO OK")
