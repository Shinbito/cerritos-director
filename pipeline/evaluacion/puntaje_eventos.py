"""Puntaje de eventos (etapa 6): goles contra el marcador, pases/remates/posesion contra la anotacion manual.

Prediccion: cache/<video>/eventos.parquet con al menos:  frame, tipo (gol, pase, remate, ...), equipo
  (opcional: resultado completo/fallido, de, a). Si hay posesion por segundo se lee de
  cache/<video>/posesion.parquet (segundo o frame, equipo) o de filas tipo='posesion' en eventos.

Verdad:
  goles     verdad/<partido>_goles.json  (marcador.py). Si el video es un tramo (ej. ..._600s-720s)
            solo se cuentan los goles dentro del tramo.
  pases etc anotaciones/<video>_eventos.csv y _posesion.csv (anotar.py)

Los nombres de equipo de la prediccion (equipo1/equipo2) se cruzan con la verdad probando
las dos asignaciones y quedandose con la mejor.

El marcador cambia unos segundos DESPUES del gol, por eso la tolerancia de goles es
asimetrica: el gol predicho puede estar hasta --antes s antes del cambio y --despues s despues.

Uso: python puntaje_eventos.py whisky_vs_union_la_villa_600s-720s
"""
import argparse, json, os, re, sys
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rutas import VERDAD, buscar_anotacion
from metricas import emparejar, emparejar_tiempos, prf, guardar_reporte, ruta_cache


def partido_y_tramo(video, fps):
    """'whisky_vs_union_la_villa_600s-720s' -> ('whisky_vs_union_la_villa', 600, 720)."""
    m = re.match(r"(.+)_(\d+)s-(\d+|fin)s$", video)
    if not m:
        return video, None, None
    return m.group(1), float(m.group(2)), (None if m.group(3) == "fin" else float(m.group(3)))


def mapear_equipos(verdad, pred):
    """Devuelve dict pred->verdad que maximiza coincidencias (verdad y pred son listas alineadas)."""
    vs = sorted({v for v in verdad if v}); ps = sorted({p for p in pred if p})
    if not vs or not ps:
        return {}
    M = np.zeros((len(ps), len(vs)))
    for v, p in zip(verdad, pred):
        if v in vs and p in ps:
            M[ps.index(p), vs.index(v)] += 1
    return {ps[i]: vs[j] for i, j in emparejar(M + 1e-6, 0)}


def evaluar_goles(goles_verdad, ev_pred, fps, antes=40.0, despues=5.0):
    """goles_verdad: lista de dicts con s, lado. ev_pred: DataFrame con frame, equipo (solo goles)."""
    tv = np.array([g["s"] for g in goles_verdad], float)
    tp_ = (ev_pred["frame"].to_numpy(float) / fps) if len(ev_pred) else np.array([])
    # desplazamos la verdad al centro de la ventana asimetrica y usamos tolerancia simetrica
    centro = (despues - antes) / 2
    pares = emparejar_tiempos(tv + centro, tp_, (antes + despues) / 2)
    out = prf(len(pares), len(tv), len(tp_))
    if pares:
        lados = [goles_verdad[i]["lado"] for i, _ in pares]
        eqs = [ev_pred.iloc[j]["equipo"] for _, j in pares]
        mapa = mapear_equipos(lados, eqs)
        out["equipo_correcto"] = sum(1 for l, e in zip(lados, eqs) if mapa.get(e) == l)
        out["mapa_equipos"] = mapa
        out["adelanto_medio_s"] = round(float(np.mean([tv[i] - tp_[j] for i, j in pares])), 2)
    return out


def evaluar_pases(anot, ev_pred, fps, tol=1.0, tipo="pase"):
    v = anot[anot["tipo"] == tipo].reset_index(drop=True)
    p = ev_pred[ev_pred["tipo"] == tipo].reset_index(drop=True)
    pares = emparejar_tiempos(v["t_s"].astype(float), p["frame"].to_numpy(float) / fps, tol)
    out = prf(len(pares), len(v), len(p))
    if pares:
        if "equipo" in p.columns:
            mapa = mapear_equipos([v.loc[i, "equipo"] for i, _ in pares], [p.loc[j, "equipo"] for _, j in pares])
            out["equipo_correcto"] = sum(1 for i, j in pares if mapa.get(p.loc[j, "equipo"]) == v.loc[i, "equipo"])
        if "resultado" in p.columns and "resultado" in v.columns:
            out["resultado_correcto"] = sum(1 for i, j in pares if str(p.loc[j, "resultado"]) == str(v.loc[i, "resultado"]))
    return out


def evaluar_posesion(verdad_seg, pred_seg):
    """verdad_seg y pred_seg: DataFrames con segundo, equipo. % de segundos con el mismo equipo."""
    m = verdad_seg.merge(pred_seg, on="segundo", suffixes=("", "_p"))
    m = m[m["equipo"].isin(["equipo1", "equipo2"])]
    if m.empty:
        return {"nota": "sin segundos comparables"}
    mapa = mapear_equipos(list(m["equipo"]), list(m["equipo_p"]))
    ok = (m["equipo_p"].map(mapa) == m["equipo"]).sum()
    return {"segundos": int(len(m)), "acuerdo_%": round(100 * ok / len(m), 2), "mapa_equipos": mapa}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--antes", type=float, default=40.0, help="s que el gol puede ir antes del cambio de marcador")
    ap.add_argument("--despues", type=float, default=5.0)
    ap.add_argument("--tol_pase", type=float, default=1.0)
    a = ap.parse_args()
    rp = ruta_cache(a.video, "eventos.parquet")
    if not os.path.exists(rp):
        sys.exit(f"no existe {rp} (falta etapa 6)")
    ev = pd.read_parquet(rp)
    fps = 24.0
    try:
        with open(ruta_cache(a.video, "meta.json"), encoding="utf-8") as f:
            fps = json.load(f)["fps"]
    except OSError:
        pass
    if "frame" not in ev.columns and "t" in ev.columns:
        ev["frame"] = (ev["t"] * fps).round()
    rep = {"video": a.video}
    partido, ini, fin = partido_y_tramo(a.video, fps)
    rg = os.path.join(VERDAD, f"{partido}_goles.json")
    if os.path.exists(rg):
        with open(rg, encoding="utf-8") as f:
            goles = json.load(f)["goles"]
        if ini is not None:
            goles = [g for g in goles if g["s"] >= ini and (fin is None or g["s"] <= fin + a.despues)]
        rep["goles"] = evaluar_goles(goles, ev[ev["tipo"] == "gol"], fps, a.antes, a.despues)
    ra = buscar_anotacion(a.video, "eventos")
    if ra:
        anot = pd.read_csv(ra)
        rep["anotacion"] = os.path.basename(ra)
        # solo comparar dentro del tramo anotado (el cache puede cubrir mas tiempo)
        m = re.search(r"_(\d+)s-(\d+)s_eventos\.csv$", ra)
        evc = ev
        if m:
            t0, t1 = float(m.group(1)), float(m.group(2))
            evc = ev[(ev["frame"] / fps >= t0) & (ev["frame"] / fps < t1)]
        for t in ("pase", "remate"):
            rep[t] = evaluar_pases(anot, evc, fps, a.tol_pase if t == "pase" else 2.0, t)
        rps = ra.replace("_eventos.csv", "_posesion.csv")
        pos = None
        if os.path.exists(ruta_cache(a.video, "posesion.parquet")):
            pos = pd.read_parquet(ruta_cache(a.video, "posesion.parquet"))
        elif (ev["tipo"] == "posesion").any():
            pos = ev[ev["tipo"] == "posesion"]
        if pos is not None and os.path.exists(rps):
            if "segundo" not in pos.columns:
                pos = pos.assign(segundo=(pos["frame"] / fps).astype(int)).groupby("segundo")["equipo"].agg(
                    lambda x: x.mode().iloc[0]).reset_index()
            rep["posesion"] = evaluar_posesion(pd.read_csv(rps), pos[["segundo", "equipo"]])
    else:
        rep["nota"] = f"sin anotacion manual {ra}: solo goles"
    print(json.dumps(rep, indent=1, ensure_ascii=False, default=str))
    guardar_reporte(f"eventos_{a.video}", rep)


if __name__ == "__main__":
    main()
