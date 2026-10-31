"""Puntaje de tracking e identidad (etapa 3).

Lee cache/<video>/tracks.parquet. Mide dos cosas:

1) Sin verdad (siempre): cuantos IDs distintos hay vs personas reales, largo de los tracks,
   cuantos track_id caen en cada jugador_id (fragmentacion) y cuantas veces un jugador cambia de track.
   Si existe verdad/<video>_personas.json ({"personas_reales": 14}) se compara con eso.

2) Con verdad tipo MOT (verdad/<video>_mot.csv con columnas frame,id,x1,y1,x2,y2):
   HOTA (DetA, AssA), IDF1, MOTA y cambios de ID (IDsw). Se calcula para track_id y para jugador_id.
   HOTA implementado igual que TrackEval (promedio en umbrales de IoU 0.05..0.95).

Uso: python puntaje_tracking.py whisky_vs_union_la_villa_600s-720s
"""
import argparse, json, os, sys
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rutas import VERDAD
from metricas import iou_matriz, emparejar, guardar_reporte, ruta_cache, linear_sum_assignment

PERSONAS = {"arbitro", "arquero_a", "arquero_b", "banca", "espectador", "jugador_a", "jugador_b", "persona"}


def _por_cuadro(df, col):
    out = {}
    for f, g in df.groupby("frame"):
        out[int(f)] = (g[col].to_numpy(), g[["x1", "y1", "x2", "y2"]].to_numpy(float))
    return out


def hota(gt, tr, col_tr="track_id"):
    """gt: DataFrame frame,id,x1..y2. tr: DataFrame frame,<col_tr>,x1..y2. Devuelve HOTA, DetA, AssA."""
    tr = tr.dropna(subset=[col_tr])
    gt_ids = {v: i for i, v in enumerate(sorted(gt["id"].unique()))}
    tr_ids = {v: i for i, v in enumerate(sorted(tr[col_tr].unique()))}
    G, T = _por_cuadro(gt, "id"), _por_cuadro(tr, col_tr)
    cuadros = sorted(set(G) | set(T))
    ng, nt = len(gt_ids), len(tr_ids)
    alfas = np.arange(0.05, 0.99, 0.05)
    potencial = np.zeros((ng, nt))
    cuenta_g, cuenta_t = np.zeros(ng), np.zeros(nt)
    sims = {}
    for f in cuadros:
        gi, gb = G.get(f, (np.array([]), np.zeros((0, 4))))
        ti, tb = T.get(f, (np.array([]), np.zeros((0, 4))))
        gi = np.array([gt_ids[v] for v in gi], int)
        ti = np.array([tr_ids[v] for v in ti], int)
        s = iou_matriz(gb, tb)
        sims[f] = (gi, ti, s)
        cuenta_g[gi] += 1
        cuenta_t[ti] += 1
        if s.size:
            den = s.sum(0)[None, :] + s.sum(1)[:, None] - s
            potencial[np.ix_(gi, ti)] += np.where(den > 0, s / np.maximum(den, 1e-9), 0)
    alineacion = potencial / np.maximum(cuenta_g[:, None] + cuenta_t[None, :] - potencial, 1e-9)
    tp = np.zeros(len(alfas))
    coinc = np.zeros((len(alfas), ng, nt))
    for f in cuadros:
        gi, ti, s = sims[f]
        if s.size == 0:
            continue
        puntaje = alineacion[np.ix_(gi, ti)] * s
        fi, ci = linear_sum_assignment(-puntaje)
        for a, al in enumerate(alfas):
            ok = s[fi, ci] >= al - 1e-9
            tp[a] += ok.sum()
            coinc[a, gi[fi[ok]], ti[ci[ok]]] += 1
    n_gt, n_tr = cuenta_g.sum(), cuenta_t.sum()
    fn, fp = n_gt - tp, n_tr - tp
    deta = tp / np.maximum(tp + fn + fp, 1)
    assa = np.zeros(len(alfas))
    for a in range(len(alfas)):
        m = coinc[a]
        ass = m / np.maximum(cuenta_g[:, None] + cuenta_t[None, :] - m, 1)
        assa[a] = (m * ass).sum() / max(tp[a], 1)
    h = np.sqrt(deta * assa)
    return {"HOTA": round(float(h.mean()), 4), "DetA": round(float(deta.mean()), 4),
            "AssA": round(float(assa.mean()), 4), "HOTA_50": round(float(h[9]), 4)}


def clear_idf1(gt, tr, col_tr="track_id", umbral=0.5):
    """MOTA, IDsw (CLEAR MOT) e IDF1 con IoU >= umbral."""
    tr = tr.dropna(subset=[col_tr])
    G, T = _por_cuadro(gt, "id"), _por_cuadro(tr, col_tr)
    cuadros = sorted(set(G) | set(T))
    ultimo = {}  # gt id -> ultimo tr id emparejado
    tp = fp = fn = idsw = 0
    solape = {}  # (g, t) -> cuadros con IoU >= umbral (para IDF1)
    for f in cuadros:
        gi, gb = G.get(f, (np.array([]), np.zeros((0, 4))))
        ti, tb = T.get(f, (np.array([]), np.zeros((0, 4))))
        s = iou_matriz(gb, tb)
        for a, b in zip(*np.where(s >= umbral)):
            k = (gi[a], ti[b])
            solape[k] = solape.get(k, 0) + 1
        # se prefiere mantener el emparejamiento anterior (como CLEAR MOT)
        bono = np.zeros_like(s)
        for a in range(len(gi)):
            for b in range(len(ti)):
                if ultimo.get(gi[a]) == ti[b] and s[a, b] >= umbral:
                    bono[a, b] = 10
        pares = emparejar(s + bono, umbral)
        pares = [(a, b) for a, b in pares if s[a, b] >= umbral]
        tp += len(pares)
        fn += len(gi) - len(pares)
        fp += len(ti) - len(pares)
        for a, b in pares:
            g, t = gi[a], ti[b]
            if g in ultimo and ultimo[g] != t:
                idsw += 1
            ultimo[g] = t
    n_gt = sum(len(v[0]) for v in G.values())
    n_tr = sum(len(v[0]) for v in T.values())
    # IDF1: emparejamiento global de identidades
    gl = sorted({k[0] for k in solape}); tl = sorted({k[1] for k in solape})
    idtp = 0
    if gl:
        M = np.zeros((len(gl), len(tl)))
        for (g, t), c in solape.items():
            M[gl.index(g), tl.index(t)] = c
        f, c = linear_sum_assignment(-M)
        idtp = M[f, c].sum()
    return {"MOTA": round(1 - (fn + fp + idsw) / max(n_gt, 1), 4), "IDsw": int(idsw),
            "IDF1": round(2 * idtp / max(n_gt + n_tr, 1), 4),
            "TP": int(tp), "FP": int(fp), "FN": int(fn), "dets_verdad": int(n_gt), "dets_tracker": int(n_tr)}


def resumen_sin_verdad(tr, fps, personas_reales=None):
    """Numeros que se pueden mirar siempre, aunque no haya verdad."""
    out = {}
    for col in ("track_id", "jugador_id"):
        if col not in tr.columns:
            continue
        t = tr.dropna(subset=[col])
        if t.empty:
            out[col] = {"ids": 0}
            continue
        largo = t.groupby(col)["frame"].agg(lambda x: x.max() - x.min() + 1)
        d = {"ids": int(t[col].nunique()),
             "largo_medio_s": round(float(largo.mean() / fps), 2),
             "largo_mediano_s": round(float(largo.median() / fps), 2),
             "ids_menos_de_1s": int((largo < fps).sum()),
             "cobertura_filas": round(len(t) / len(tr), 4)}
        if personas_reales:
            d["ids_por_persona_real"] = round(d["ids"] / personas_reales, 2)
        out[col] = d
    if "jugador_id" in tr.columns and "track_id" in tr.columns:
        t = tr.dropna(subset=["jugador_id"]).sort_values("frame")
        frag = t.groupby("jugador_id")["track_id"].nunique()
        cambios = 0
        for _, g in t.groupby("jugador_id"):
            cambios += int((g["track_id"].to_numpy()[1:] != g["track_id"].to_numpy()[:-1]).sum())
        out["tracks_por_jugador_medio"] = round(float(frag.mean()), 2)
        out["cambios_de_track_por_jugador"] = cambios
    if personas_reales:
        out["personas_reales"] = personas_reales
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video", help="nombre de la carpeta en cache/")
    ap.add_argument("--clases", default="personas", help="'personas' o lista separada por comas")
    a = ap.parse_args()
    ruta = ruta_cache(a.video, "tracks.parquet")
    if not os.path.exists(ruta):
        sys.exit(f"no existe {ruta} (falta correr la etapa de tracking)")
    tr = pd.read_parquet(ruta)
    clases = PERSONAS if a.clases == "personas" else set(a.clases.split(","))
    if "clase" in tr.columns:
        tr = tr[tr["clase"].isin(clases)]
    fps = 24.0
    try:
        with open(ruta_cache(a.video, "meta.json"), encoding="utf-8") as f:
            fps = json.load(f)["fps"]
    except OSError:
        pass
    pr = None
    rp = os.path.join(VERDAD, f"{a.video}_personas.json")
    if os.path.exists(rp):
        with open(rp, encoding="utf-8") as f:
            pr = json.load(f).get("personas_reales")
    rep = {"video": a.video, "sin_verdad": resumen_sin_verdad(tr, fps, pr)}
    rm = os.path.join(VERDAD, f"{a.video}_mot.csv")
    if os.path.exists(rm):
        gt = pd.read_csv(rm)
        f0, f1 = gt["frame"].min(), gt["frame"].max()
        trf = tr[(tr["frame"] >= f0) & (tr["frame"] <= f1)]
        for col in ("track_id", "jugador_id"):
            if col in trf.columns:
                rep[col] = {**hota(gt, trf, col), **clear_idf1(gt, trf, col)}
    else:
        rep["nota"] = f"sin {rm}: solo numeros sin verdad"
    print(json.dumps(rep, indent=1, ensure_ascii=False))
    guardar_reporte(f"tracking_{a.video}", rep)


if __name__ == "__main__":
    main()
