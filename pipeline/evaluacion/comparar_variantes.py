"""Compara varios analisis del MISMO partido (variantes de analizar.py) en una tabla.

Uso:
  python pipeline/evaluacion/comparar_variantes.py cuervos_vs_3_leches cuervos_vs_3_leches__rapido ...
Escribe cache/comparacion_<primero>.txt con: tiempo de cada etapa, detecciones por cuadro, pelota vista,
cuadros con dueno, posesion, pases y remates.
"""
import json, os, re, sys
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import CACHE


def tiempos(nombre):
    """tiempos.json de analizar.py; si no esta (corridas viejas), se sacan del log."""
    ruta = os.path.join(CACHE, nombre, "tiempos.json")
    if os.path.exists(ruta):
        return json.load(open(ruta, encoding="utf-8"))
    t = {}
    log = os.path.join(CACHE, f"analizar_{nombre}.log")
    if os.path.exists(log):
        for linea in open(log, encoding="utf-8", errors="replace"):
            m = re.match(r"=== (.+): listo en ([\d.]+) min", linea.strip())
            if m:
                t[m.group(1)] = float(m.group(2))
    return t


def resumen(nombre):
    d = os.path.join(CACHE, nombre)
    r = {}
    t = tiempos(nombre)
    for k, v in t.items():
        r[f"min {k}"] = v
    r["min TOTAL"] = round(sum(t.values()), 1)
    meta = json.load(open(os.path.join(d, "meta.json"), encoding="utf-8"))
    n = meta["cuadro_fin"] - meta["cuadro_inicio"]
    det = pd.read_parquet(os.path.join(d, "detecciones.parquet"))
    for umbral in (0.3, 0.5):
        x = det[det["conf"] >= umbral]
        r[f"detecciones/cuadro (conf>={umbral})"] = round(len(x) / n, 2)
    x = det[det["conf"] >= 0.5]
    for cl, k in x["clase"].value_counts().items():
        r[f"  {cl}/cuadro"] = round(k / n, 2)
    ruta = os.path.join(d, "pelota.parquet")
    if os.path.exists(ruta):
        p = pd.read_parquet(ruta)
        r["% cuadros con pelota vista"] = round(100 * p["visible"].mean(), 1)
    ruta = os.path.join(d, "estadisticas.json")
    if os.path.exists(ruta):
        e = json.load(open(ruta, encoding="utf-8"))
        r["% cuadros con dueno"] = round(100 * e.get("cuadros_con_dueno", 0), 1)
        for eq in ("equipo1", "equipo2"):
            r[f"posesion {eq}"] = e["posesion"][eq]
            r[f"pases ok {eq}"] = e["pases"][eq]["completos"]
            r[f"pases errados {eq}"] = e["pases"][eq]["fallidos"]
            r[f"remates {eq}"] = sum(e.get("remates", {}).get(eq, {}).values())
    return r


def main():
    nombres = sys.argv[1:]
    tabla = pd.DataFrame({(n.split("__")[-1] if "__" in n else "base") if len({m.split("__")[0] for m in nombres}) == 1
                          else n: resumen(n) for n in nombres})
    texto = f"Comparacion de {nombres[0].split('__')[0]}\n\n" + tabla.fillna("-").to_string()
    destino = os.path.join(CACHE, f"comparacion_{nombres[0].split('__')[0]}.txt")
    open(destino, "w", encoding="utf-8").write(texto + "\n")
    print(texto)
    print(f"\n-> {destino}")


if __name__ == "__main__":
    main()
