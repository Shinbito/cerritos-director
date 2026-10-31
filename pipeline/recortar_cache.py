"""Arma cache/<tramo>/ a partir de un video ya detectado entero, sin volver a detectar.

Uso: python pipeline/recortar_cache.py NOMBRE_ENTERO INICIO_SEG FIN_SEG [--variante X]
  ej: python pipeline/recortar_cache.py cuervos_vs_3_leches 0 1315   -> cache/cuervos_vs_3_leches_0s-1315s/
Copia meta.json (con el nuevo rango) y recorta detecciones.parquet y roles_detecciones.parquet (si existe).
El nombre sale igual que en analizar.py (comun.nombre_corto), asi `analizar.py VIDEO --inicio --fin` sigue desde ahi.
"""
import argparse, json, os, sys
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comun import CACHE, nombre_corto

p = argparse.ArgumentParser()
p.add_argument("nombre")
p.add_argument("inicio", type=float)
p.add_argument("fin", type=float)
p.add_argument("--variante", default=None)
a = p.parse_args()
if a.variante is None and "__" in a.nombre:
    a.variante = a.nombre.split("__", 1)[1]  # cuervos__rapido -> tramo__rapido (no pisar el tramo base)
origen = os.path.join(CACHE, a.nombre)
meta = json.load(open(os.path.join(origen, "meta.json"), encoding="utf-8"))
assert meta.get("completo"), "la deteccion del video entero no esta completa"
fps = meta["fps"]
nuevo = nombre_corto(meta["video"], a.inicio, a.fin) + (f"__{a.variante}" if a.variante else "")
destino = os.path.join(CACHE, nuevo)
os.makedirs(destino, exist_ok=True)
c0, c1 = int(a.inicio * fps), min(meta["cuadro_fin"], int(a.fin * fps))
for arch in ("detecciones.parquet", "roles_detecciones.parquet"):
    ruta = os.path.join(origen, arch)
    if os.path.exists(ruta):
        d = pd.read_parquet(ruta)
        d[(d["frame"] >= c0) & (d["frame"] < c1)].to_parquet(os.path.join(destino, arch), index=False)
meta.update(nombre=nuevo, cuadro_inicio=c0, cuadro_fin=c1, cuadros_procesados=c1 - c0, recortado_de=a.nombre)
json.dump(meta, open(os.path.join(destino, "meta.json"), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
print(f"{destino}: cuadros {c0}-{c1}")
