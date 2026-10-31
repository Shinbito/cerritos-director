"""Mide la union de tramos contra una verdad hecha a mano (trabajo/NOMBRE/verdad.json).

Para cada par de tramos etiquetados:
  - misma persona y mismo jugador_id        -> union correcta
  - personas distintas y mismo jugador_id   -> FUSION INCORRECTA (lo peor para estadisticas)
  - misma persona y distinto jugador_id     -> union que falto (fragmentacion)
Uso: python pipeline/tracking/evaluar.py NOMBRE
"""
import json, os, sys
from itertools import combinations
import pandas as pd
from comun_tracking import CACHE, trabajo

nombre = sys.argv[1]
verdad = json.load(open(os.path.join(trabajo(nombre), "verdad.json"), encoding="utf-8"))
persona = {t: p for p, ts in verdad.items() if not p.startswith("_") for t in ts}
tr = pd.read_parquet(os.path.join(CACHE, nombre, "tracks.parquet"))
# volver al tramo ORIGINAL del tracker (identidad.py puede cortar un tramo y darle id nuevo a una parte)
orig = pd.read_parquet(os.path.join(trabajo(nombre), "tracklets_botsort.parquet"))[["frame", "x1", "y1", "track_id"]]
tr = tr.drop(columns="track_id").merge(orig, on=["frame", "x1", "y1"], how="inner")
# jugador_id de cada tramo original (por mayoria de filas)
jug = tr[tr.track_id.isin(persona)].groupby("track_id").jugador_id.agg(lambda x: x.mode().iloc[0] if x.notna().any() else -1)
bien = mal = falta = 0
for a, b in combinations(sorted(jug.index), 2):
    misma = persona[a] == persona[b]
    junto = jug[a] == jug[b] and jug[a] != -1
    if misma and junto:
        bien += 1
    elif junto:
        mal += 1
        print(f"  fusion incorrecta: t{a} ({persona[a]}) + t{b} ({persona[b]}) -> jugador {int(jug[a])}")
    elif misma:
        falta += 1
total = bien + falta
print(f"Pares misma persona unidos: {bien}/{total} ({bien / max(1, total):.0%}) | fusiones incorrectas: {mal}")
ids = tr.jugador_id.dropna().unique()
print(f"jugador_id distintos en el video: {len(ids)} | personas etiquetadas: {len(set(persona.values()))}"
      f" | IDs usados por esas personas: {jug[jug != -1].nunique()}")
