"""Mide remates con datos ya analizados, sin video ni GPU.

Uso: python pipeline/evaluacion/calibrar_remates.py [--preparar] [--guardar-base]
Los datos auxiliares y la medicion inicial se guardan en cache/calibracion_remates/.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import pickle
import sys

import pandas as pd

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "pipeline"))
sys.path.insert(0, str(RAIZ / "pipeline" / "eventos"))
import con_cancha as CC
import eventos as E
from comun import CACHE, leer_meta

NOMBRES = ("whisky_vs_union_la_villa_400s-890s", "cuervos_vs_3_leches_0s-1315s")
AUX = RAIZ / "cache" / "calibracion_remates"


def entrada(nombre, preparar=False):
    ruta = AUX / (nombre + ".pkl")
    if preparar or not ruta.exists():
        tr, ro, pelota, _, en = E.cargar(nombre)
        cc = CC.Cancha(nombre, CACHE)
        cand = E.candidatos(E.preparar_jugadores(tr, ro, en), ro, en)
        geo = {"pel_m": CC.pelota_metros(cc, pelota), "lados": CC.lado_que_defiende(cc, cand)}
        cand = E.arqueros_por_arco(cand, cc, geo["lados"])
        fps = leer_meta(nombre)["fps"]
        tramos = E.posesiones(E.dueno_por_cuadro(cand, pelota), pelota, fps)
        datos = dict(tramos=tramos, pelota=pelota, fps=fps, geo=geo)
        AUX.mkdir(parents=True, exist_ok=True)
        ruta.write_bytes(pickle.dumps(datos))
    return pickle.loads(ruta.read_bytes())


def comparar(bot, fps, tolerancia=3.0, exigir_equipo=False):
    """Empareja cada tiro una sola vez; maximiza aciertos, luego minimiza desfase."""
    verdad = json.loads((RAIZ / "anotaciones/whisky_remates_1T_07-15.json").read_text(encoding="utf-8"))
    verdad = [v for v in verdad if v["tipo"] in ("remate", "gol")]
    tiros = bot[bot.tipo == "remate"].sort_values("frame").to_dict("records")
    # Programacion dinamica: se respeta el orden de las jugadas, sin reutilizarlas.
    memo = {}

    def resolver(i, j):
        if i == len(verdad) or j == len(tiros):
            return (0, 0.0, [])
        if (i, j) in memo:
            return memo[i, j]
        opciones = [resolver(i + 1, j), resolver(i, j + 1)]
        dt = tiros[j]["frame"] / fps - verdad[i]["video_s"]
        equipo = "equipo1" if verdad[i]["equipo"].lower() == "whisky" else "equipo2"
        if abs(dt) <= tolerancia and (not exigir_equipo or tiros[j]["equipo"] == equipo):
            n, error, pares = resolver(i + 1, j + 1)
            opciones.append((n + 1, error + abs(dt), [(i, j, round(dt, 3))] + pares))
        memo[i, j] = max(opciones, key=lambda x: (x[0], -x[1]))
        return memo[i, j]

    n, _, pares = resolver(0, 0)
    usados = {j for _, j, _ in pares}
    return dict(encontrados=n, falsos=len(tiros) - n, total=len(tiros),
                aciertos=[dict(reloj=verdad[i]["reloj"], video_s=tiros[j]["frame"] / fps,
                               equipo=tiros[j]["equipo"], desfase=dt) for i, j, dt in pares],
                faltan=[v["reloj"] for i, v in enumerate(verdad) if i not in {p[0] for p in pares}],
                sobran=[dict(video_s=t["frame"] / fps, equipo=t["equipo"], zona=t.get("zona"))
                        for j, t in enumerate(tiros) if j not in usados])


def medir(nombre, datos):
    ev = E.detectar_eventos(**datos)
    tiros = ev[ev.tipo == "remate"]
    salida = dict(total=len(tiros), por_equipo=dict(Counter(tiros.equipo)))
    if nombre == NOMBRES[0]:
        salida.update(temporal=comparar(ev, datos["fps"]),
                      equipo_correcto=comparar(ev, datos["fps"], exigir_equipo=True))
    return salida


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--preparar", action="store_true")
    p.add_argument("--guardar-base", action="store_true")
    a = p.parse_args()
    resultado = {n: medir(n, entrada(n, a.preparar)) for n in NOMBRES}
    if a.guardar_base:
        ruta = AUX / "antes.json"
        if ruta.exists():
            raise SystemExit("Ya existe la medicion inicial; no se sobrescribe.")
        ruta.write_text(json.dumps(resultado, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(resultado, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
