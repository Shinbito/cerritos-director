"""Por que el bot no marco un remate anotado: mira la pelota (vista, en metros, velocidad) y las posesiones
alrededor de cada remate de la anotacion. Uso:
  venv/Scripts/python.exe pipeline/evaluacion/diagnostico_remates.py anotaciones/whisky_remates_1T_07-15.json whisky_vs_union_la_villa_400s-890s
"""
import json, os, sys
import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))
sys.path.insert(0, os.path.join(os.path.dirname(AQUI), "eventos"))
from comun import CACHE, leer_meta
import con_cancha as CC
import eventos as E

verdad = json.load(open(sys.argv[1], encoding="utf-8"))
nombre = sys.argv[2]
meta = leer_meta(nombre)
fps = meta["fps"]
tr, ro, pelota, cancha, en = E.cargar(nombre)
cc = CC.Cancha(nombre, CACHE)
pel_m = CC.pelota_metros(cc, pelota)
ev = pd.read_parquet(os.path.join(CACHE, nombre, "eventos.parquet"))
jug = E.preparar_jugadores(tr, ro, en)
cand = E.candidatos(jug, ro, en)
lados = CC.lado_que_defiende(cc, cand)
print("arco que defiende cada equipo:", lados)
for v in verdad:
    if v["tipo"] not in ("remate", "gol"):
        continue
    f0 = int(v["video_s"] * fps)
    rango = range(f0 - 2 * int(fps), f0 + 3 * int(fps))
    vis = pelota[pelota.frame.isin(rango)]
    n_vis = int(vis["visible"].sum())
    mets = [(f, pel_m[f]) for f in rango if f in pel_m]
    vmax = 0.0
    for (fa, pa), (fb, pb) in zip(mets, mets[1:]):
        if 0 < fb - fa <= 3:
            vmax = max(vmax, float(np.hypot(*(pb - pa)) * fps / (fb - fa)))
    xs = [round(float(p[0]), 1) for _, p in mets[:: max(1, len(mets) // 6)]]
    cerca = ev[(ev.frame >= f0 - 3 * fps) & (ev.frame <= f0 + 3 * fps)]
    print(f"\n{v['reloj']} {v['tipo']:6s} {v['equipo']:15s} pelota vista {n_vis}/{len(rango)} cuadros, en metros {len(mets)}, "
          f"vel max {vmax:.0f} m/s, x de la pelota {xs}")
    for e in cerca.itertuples():
        print(f"     {(e.frame - f0) / fps:+5.1f}s {e.tipo:16s} {e.equipo} {e.resultado if isinstance(e.resultado, str) else ''}")
