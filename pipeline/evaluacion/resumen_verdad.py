"""Imprime una tabla con la verdad de goles de todos los partidos (verdad/*_goles.json).
Uso: python resumen_verdad.py
"""
import glob, json, os

AQUI = os.path.dirname(os.path.abspath(__file__))
for f in sorted(glob.glob(os.path.join(AQUI, "verdad", "*_goles.json"))):
    d = json.load(open(f, encoding="utf-8"))
    per = " ".join(f"{k}T:{v['inicio_s']:.0f}-{v['fin_s']:.0f}s" for k, v in d["periodos"].items())
    avisos = "; ".join(f"{a['nota']} ({a['s']:.0f}s)" for a in d["avisos"])
    print(f"| {d['partido']} | {d['equipos']['izq']} {d['marcador_final']} {d['equipos']['der']} "
          f"| {len(d['goles'])} | {per or '-'} | {avisos or '-'} |")
    for g in d["goles"]:
        print(f"|  | {g['s']:.0f}s {g['reloj']} {g['equipo']} -> {g['marcador']} | | | |")
