"""Pasos 4 y 5 juntos en UN solo proceso de GPU (lectura de dorsales + apariencia).

Con ROCm en Windows cada proceso que uso la GPU queda retenido al terminar, asi que
conviene uno solo y largo. Se pueden pasar varios videos.

Uso: python pipeline/tracking/gpu.py NOMBRE [NOMBRE2 ...] [--cpu]
"""
import argparse, gc
from comun_tracking import salir
import dorsales, apariencia

p = argparse.ArgumentParser()
p.add_argument("nombres", nargs="+")
p.add_argument("--cpu", action="store_true")
a = p.parse_args()
for nombre in a.nombres:
    print(f"== {nombre}: dorsales", flush=True)
    dorsales.main(nombre, not a.cpu)
    gc.collect()
    print(f"== {nombre}: apariencia", flush=True)
    apariencia.main(nombre, "cpu" if a.cpu else "cuda")
    gc.collect()
salir()
