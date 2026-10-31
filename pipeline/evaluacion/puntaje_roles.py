"""Puntaje de equipos y roles (etapa 4).

Verdad: anotaciones/<video>_roles.csv (anotar.py --modo roles): frame, x, y (clic sobre la persona), rol.
Prediccion: cache/<video>/roles.parquet
  - si tiene track_id: se cruzan con cache/<video>/tracks.parquet para tener la caja en cada cuadro
  - si no: debe traer frame, x1, y1, x2, y2, rol

Para cada clic se busca la caja predicha de ese cuadro que contiene el punto (la mas chica si hay varias).
"equipo1/equipo2" de la verdad no tiene por que coincidir con el de la prediccion: se prueba
tambien con los equipos cambiados y se queda con lo mejor (lo dice en el reporte).

Mide: exactitud total, precision y recall por rol, matriz de confusion, % de clics sin caja.
Uso: python puntaje_roles.py whisky_vs_union_la_villa_600s-720s
"""
import argparse, json, os, sys
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rutas import buscar_anotacion
from metricas import guardar_reporte, ruta_cache

CAMBIO = {"equipo1": "equipo2", "equipo2": "equipo1", "arquero1": "arquero2", "arquero2": "arquero1"}


def cajas_con_rol(video):
    roles = pd.read_parquet(ruta_cache(video, "roles.parquet"))
    if {"x1", "y1", "x2", "y2", "frame"} <= set(roles.columns):
        return roles[["frame", "x1", "y1", "x2", "y2", "rol"]]
    tr = pd.read_parquet(ruta_cache(video, "tracks.parquet"))
    clave = "track_id" if "track_id" in roles.columns else "jugador_id"
    return tr.merge(roles[[clave, "rol"]].drop_duplicates(clave), on=clave)[["frame", "x1", "y1", "x2", "y2", "rol"]]


def asignar(verdad, cajas):
    """Para cada punto de verdad devuelve el rol de la caja que lo contiene (o None)."""
    por_cuadro = {f: g for f, g in cajas.groupby("frame")}
    pred = []
    for _, r in verdad.iterrows():
        g = por_cuadro.get(int(r["frame"]))
        if g is None:
            pred.append(None)
            continue
        dentro = g[(g.x1 <= r.x) & (g.x2 >= r.x) & (g.y1 <= r.y) & (g.y2 >= r.y)]
        if dentro.empty:
            pred.append(None)
            continue
        area = (dentro.x2 - dentro.x1) * (dentro.y2 - dentro.y1)
        pred.append(dentro.loc[area.idxmin(), "rol"])
    return pred


def evaluar_roles(verdad, cajas):
    pred = asignar(verdad, cajas)
    reales = list(verdad["rol"])
    mejor = None
    for cambiado in (False, True):
        p = [CAMBIO.get(x, x) if (cambiado and x) else x for x in pred]
        ok = sum(1 for a, b in zip(reales, p) if a == b)
        if mejor is None or ok > mejor[0]:
            mejor = (ok, cambiado, p)
    ok, cambiado, p = mejor
    roles = sorted(set(reales) | {x for x in p if x})
    por_rol = {}
    for r in roles:
        tp = sum(1 for a, b in zip(reales, p) if a == r and b == r)
        nv = sum(1 for a in reales if a == r)
        npred = sum(1 for b in p if b == r)
        por_rol[r] = {"precision": round(tp / npred, 3) if npred else None,
                      "recall": round(tp / nv, 3) if nv else None, "verdad": nv, "pred": npred}
    conf = pd.crosstab(pd.Series(reales, name="verdad"), pd.Series([x or "sin_caja" for x in p], name="pred"))
    return {"puntos": len(reales), "exactitud": round(ok / max(len(reales), 1), 4),
            "sin_caja_%": round(100 * sum(1 for x in p if x is None) / max(len(p), 1), 2),
            "equipos_cambiados": cambiado, "por_rol": por_rol,
            "confusion": conf.to_dict(orient="index")}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    a = ap.parse_args()
    rv = buscar_anotacion(a.video, "roles")
    if not rv:
        sys.exit(f"falta verdad de roles para {a.video} (anotar.py --modo roles)")
    if not os.path.exists(ruta_cache(a.video, "roles.parquet")):
        sys.exit("falta cache/<video>/roles.parquet (etapa 4)")
    rep = {"video": a.video, **evaluar_roles(pd.read_csv(rv), cajas_con_rol(a.video))}
    print(json.dumps(rep, indent=1, ensure_ascii=False))
    guardar_reporte(f"roles_{a.video}", rep)


if __name__ == "__main__":
    main()
