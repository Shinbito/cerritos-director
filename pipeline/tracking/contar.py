"""Cuenta jugador_id por rol (usa roles.parquet de la etapa 4, una fila por deteccion).

Sirve para comparar con las personas reales en cancha (10 jugadores + 2 arqueros + arbitro):
los IDs de banca/espectadores no cuentan.
Uso: python pipeline/tracking/contar.py NOMBRE
"""
import json, os, sys
import pandas as pd
from comun_tracking import CACHE, trabajo, leer_meta

nombre = sys.argv[1]
fps = leer_meta(nombre)["fps"]
t = pd.read_parquet(os.path.join(CACHE, nombre, "tracks.parquet"))
ro = pd.read_parquet(os.path.join(CACHE, nombre, "roles.parquet"))
for c in ("x1", "y1"):
    t[c + "r"] = t[c].round(1)
    ro[c + "r"] = ro[c].round(1)
m = t.merge(ro[["frame", "x1r", "y1r", "rol"]].drop_duplicates(["frame", "x1r", "y1r"]), on=["frame", "x1r", "y1r"], how="left")
m["rol"] = m.rol.fillna("sin_rol")
filas = []
for j, g in m[m.jugador_id.notna()].groupby("jugador_id"):
    v = g.rol.value_counts()
    filas.append(dict(jugador_id=int(j), rol=v.index[0], frac=round(v.iloc[0] / len(g), 2), seg=round(len(g) / fps, 1),
                      numero=g.numero.dropna().iloc[0] if g.numero.notna().any() else None,
                      nombre=g.nombre_camiseta.dropna().iloc[0] if g.nombre_camiseta.notna().any() else None,
                      tramos=g.track_id.nunique()))
r = pd.DataFrame(filas).sort_values(["rol", "seg"], ascending=[True, False])
pd.set_option("display.width", 200)
print(r.to_string(index=False))
en_cancha = r[r.rol.isin(["equipo1", "equipo2", "arquero1", "arquero2", "arbitro"])]
print(f"\njugador_id: {len(r)} en total | en cancha (equipo/arquero/arbitro): {len(en_cancha)}")
print(en_cancha.rol.value_counts().to_string())
print(f"en cancha con >= 5 s: {(en_cancha.seg >= 5).sum()} | con dorsal: {en_cancha.numero.notna().sum()}")
