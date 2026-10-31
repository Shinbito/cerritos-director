"""Compara los eventos del bot con la anotacion del usuario (pipeline/evaluacion/anotaciones/NOMBRE_eventos.csv).

Uso:
  python pipeline/eventos/comparar.py NOMBRE [--tol 2.5]
Empareja por equipo y tiempo (la anotacion sale del reloj del marcador: +-2 s) y cuenta aciertos de pases
(y si el resultado completo/fallido coincide) y de cambios de posesion (recuperaciones).
"""
import argparse, os, sys
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import CACHE, RAIZ, leer_meta

p = argparse.ArgumentParser()
p.add_argument("nombre")
p.add_argument("--tol", type=float, default=2.5)
a = p.parse_args()
fps = leer_meta(a.nombre)["fps"]
verdad = pd.read_csv(os.path.join(RAIZ, "pipeline", "evaluacion", "anotaciones", f"{a.nombre}_eventos.csv"))
bot = pd.read_parquet(os.path.join(CACHE, a.nombre, "eventos.parquet"))
bot["t_s"] = bot["frame"] / fps
# Solo se compara el rango anotado
ini, fin = verdad["t_s"].min() - a.tol, verdad["t_s"].max() + a.tol
bot = bot[bot["t_s"].between(ini, fin)]


def emparejar(v, b):
    """Emparejamiento codicioso por tiempo dentro del mismo equipo."""
    usados, pares = set(), []
    for i, fv in v.iterrows():
        cand = b[(b["equipo"] == fv["equipo"]) & ((b["t_s"] - fv["t_s"]).abs() <= a.tol) & ~b.index.isin(usados)]
        if len(cand):
            j = (cand["t_s"] - fv["t_s"]).abs().idxmin()
            usados.add(j)
            pares.append((i, j))
    return pares


for tipo in ("pase", "recuperacion", "remate"):
    v = verdad[verdad["tipo"] == tipo]
    b = bot[bot["tipo"] == tipo]
    pares = emparejar(v, b)
    mismo = sum(str(verdad.at[i, "resultado"]).startswith(str(bot.at[j, "resultado"])[:5]) for i, j in pares)
    print(f"{tipo}: verdad {len(v)}, bot {len(b)}, encontrados {len(pares)} ({100 * len(pares) / max(1, len(v)):.0f}%), "
          f"inventados {len(b) - len(pares)}, mismo resultado {mismo}/{len(pares)}")
    if tipo == "pase":
        faltan = v.drop(index=[i for i, _ in pares])
        sobran = b.drop(index=[j for _, j in pares])
        print("  faltan:", ", ".join(f"{r.reloj} {r.equipo} {r.resultado}" for r in faltan.itertuples()))
        reloj = lambda f: f"{int((f - 14403) / fps + 617) // 60}:{int((f - 14403) / fps + 617) % 60:02d}"
        print("  sobran:", ", ".join(f"{reloj(r.frame)} {r.equipo} {r.resultado}" for r in sobran.itertuples()))
