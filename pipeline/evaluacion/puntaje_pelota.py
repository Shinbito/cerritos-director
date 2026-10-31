"""Puntaje de la pelota (etapa 5).

Verdad: anotaciones/<video>_pelota.csv (hecha con anotar.py --modo pelota) o verdad/<video>_pelota.csv
  columnas frame, visible (1/0), x, y
Prediccion: cache/<video>/pelota.parquet  (frame, x, y, visible, interpolada, conf)

Mide, sobre los cuadros anotados:
  correcta_%        cuadros donde acierta: si hay pelota, la ve a <= radio px; si no hay, dice no visible
  recall_visible_%  de los cuadros con pelota, en cuantos la encuentra cerca
  precision_%       de los cuadros donde dice "visible", en cuantos esta cerca de la real
  error_px          mediana de la distancia cuando ambos la ven
Separado para cuadros detectados e interpolados.

Uso: python puntaje_pelota.py whisky_vs_union_la_villa_600s-720s [--radio 20]
"""
import argparse, json, os, sys
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rutas import buscar_anotacion
from metricas import guardar_reporte, ruta_cache


def buscar_verdad(video):
    return buscar_anotacion(video, "pelota")


def evaluar_pelota(verdad, pred, radio=20.0):
    v = verdad.copy()
    v["visible"] = v["visible"].astype(int).astype(bool)
    p = pred.copy()
    p["visible"] = p["visible"].astype(bool)
    if "interpolada" not in p.columns:
        p["interpolada"] = False
    m = v.merge(p[["frame", "x", "y", "visible", "interpolada"]], on="frame", how="left", suffixes=("", "_p"))
    m["visible_p"] = m["visible_p"].fillna(False).astype(bool)
    m["interpolada"] = m["interpolada"].fillna(False).astype(bool)
    d = np.hypot(m["x"].astype(float) - m["x_p"].astype(float), m["y"].astype(float) - m["y_p"].astype(float))
    m["dist"] = d
    cerca = m["visible"] & m["visible_p"] & (m["dist"] <= radio)
    bien = cerca | (~m["visible"] & ~m["visible_p"])

    def pct(a, b):
        return round(100.0 * a / b, 2) if b else None

    out = {
        "cuadros_anotados": int(len(m)),
        "con_pelota": int(m["visible"].sum()),
        "correcta_%": pct(bien.sum(), len(m)),
        "recall_visible_%": pct(cerca.sum(), m["visible"].sum()),
        "precision_%": pct((cerca).sum(), m["visible_p"].sum()),
        "error_px_mediana": round(float(m.loc[m["visible"] & m["visible_p"], "dist"].median()), 1)
        if (m["visible"] & m["visible_p"]).any() else None,
        "radio_px": radio,
    }
    for nombre, sel in (("detectada", ~m["interpolada"]), ("interpolada", m["interpolada"])):
        s = sel & m["visible_p"]
        out[f"precision_{nombre}_%"] = pct((cerca & s).sum(), s.sum())
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--radio", type=float, default=20.0, help="px de tolerancia (1080p)")
    a = ap.parse_args()
    rv = buscar_verdad(a.video)
    rp = ruta_cache(a.video, "pelota.parquet")
    if not rv:
        sys.exit(f"falta verdad de pelota para {a.video} (anotar.py --modo pelota)")
    if not os.path.exists(rp):
        sys.exit(f"no existe {rp} (falta correr la etapa de pelota)")
    rep = {"video": a.video, **evaluar_pelota(pd.read_csv(rv), pd.read_parquet(rp), a.radio)}
    print(json.dumps(rep, indent=1, ensure_ascii=False))
    guardar_reporte(f"pelota_{a.video}", rep)


if __name__ == "__main__":
    main()
