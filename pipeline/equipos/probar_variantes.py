"""Prueba variantes de agrupacion de equipos SIN releer el video ni recalcular SigLIP.

Usa lo que roles.py dejo en pipeline/equipos/revision/<nombre>/ (muestras.parquet + rasgos.npz)
y guarda un mosaico por variante: variante_<metodo>_luz<peso>.jpg

Uso:
  python pipeline/equipos/probar_variantes.py NOMBRE [--metodo color|siglip|mixto] [--peso-luz 0.4]
"""
import argparse, os, sys
import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import roles

p = argparse.ArgumentParser()
p.add_argument("nombre")
p.add_argument("--metodo", default="mixto")
p.add_argument("--peso-luz", type=float, default=roles.PESO_LUZ)
a = p.parse_args()

carpeta = os.path.join(AQUI, "revision", a.nombre)
m = pd.read_parquet(os.path.join(carpeta, "muestras.parquet"))
r = np.load(os.path.join(carpeta, "rasgos.npz"))
roles.PESO_LUZ = a.peso_luz
salida = os.path.join(carpeta, "variante")
os.makedirs(salida, exist_ok=True)
res = roles.clasificar(m, r["colores"], r["emb"], a.metodo, salida)
nombre = f"variante_{a.metodo}_luz{a.peso_luz}.jpg"
roles.mosaico(list(r["mini"]), m, res, carpeta, por_rol=20, alto=96, archivo=nombre)
# cuanto cambia frente a la corrida guardada
print("Igual a la corrida de roles.py en", f"{(res['rol'].values == m['rol'].values).mean():.1%}", "de las muestras")
print(pd.crosstab(m["rol"], res["rol"]))
print("Mosaico:", os.path.join(carpeta, nombre))
