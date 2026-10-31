"""Refinamiento con GPU: vuelve a correr el detector en recortes, solo donde falta la pelota.

El detector trabaja a 576 px: en un cuadro de 1920 la pelota (~30 px) queda en ~9 px y se pierde.
Si se recorta una zona de TAM_RECORTE px alrededor de donde deberia estar, la pelota queda
mas grande para el modelo (estilo SAHI, pero solo donde hace falta).
  - cuadros interpolados: recorte centrado en la posicion interpolada
  - cuadros cerca del inicio/fin de una cadena (hasta EXTRAP_S): recorte en la ultima posicion conocida
  - cuadros perdidos (lejos de toda cadena): mosaico de recortes sobre todo el cuadro, cada PASO_MOSAICO s
"""
import os, sys
import cv2
import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))
from comun import leer_cuadros
from rasgos import rasgos_caja
from seguimiento import a_imagen

TAM_RECORTE = 640     # lado del recorte alrededor de la posicion esperada (px del video)
TAM_MOSAICO = 720     # lado de cada recorte del mosaico para cuadros perdidos
EXTRAP_S = 1.0        # cuanto antes/despues de una cadena se busca alrededor de la ultima posicion
PASO_MOSAICO_S = 0.1  # en zonas perdidas, revisar un cuadro cada este tiempo
UMBRAL = 0.1
LOTE = 8

_modelo = None


def modelo():
    global _modelo
    if _modelo is None:
        from comun import cargar_modelo
        _modelo = cargar_modelo()
        nombres = _modelo.class_names
        nombres = dict(nombres) if isinstance(nombres, dict) else dict(enumerate(nombres))
        _modelo.id_balon = [k for k, v in nombres.items() if v == "balon"][0]
    return _modelo


def recorte_en(x, y, lado, W, H):
    x0 = int(np.clip(x - lado / 2, 0, max(0, W - lado)))
    y0 = int(np.clip(y - lado / 2, 0, max(0, H - lado)))
    return x0, y0, min(lado, W), min(lado, H)


def mosaico(W, H, lado):
    """Recortes que cubren todo el cuadro con algo de traslape."""
    xs = np.linspace(0, max(0, W - lado), max(1, int(np.ceil(W / (lado * 0.85))))).astype(int)
    ys = np.linspace(0, max(0, H - lado), max(1, int(np.ceil(H / (lado * 0.85))))).astype(int)
    return [(x, y, min(lado, W), min(lado, H)) for y in ys for x in xs]


def planificar(meta, tr, sel, mats, escena, ya):
    """Diccionario cuadro -> lista de recortes (x0, y0, w, h) a revisar."""
    W, H, fps = meta["ancho"], meta["alto"], meta["fps"]
    plan = {}
    t = tr.set_index("frame")
    for f, r in t.iterrows():
        if f in ya or r.visible:
            continue
        if r.interpolada:
            plan[f] = [recorte_en(r.x, r.y, TAM_RECORTE, W, H)]
    # extremos de cada cadena: buscar alrededor de la ultima/primera posicion conocida
    E = int(round(EXTRAP_S * fps))
    for _, g in sel.groupby("cadena"):
        g = g.sort_values("frame")
        for borde, paso in [(g.iloc[0], -1), (g.iloc[-1], 1)]:
            for k in range(1, E + 1):
                f = int(borde.frame) + paso * k
                if f not in t.index or f in ya or t.loc[f].visible or t.loc[f].interpolada:
                    break
                if escena.get(f) != escena.get(int(borde.frame)):
                    break
                x, y = a_imagen(mats, f, borde.X, borde.Y)
                lado = TAM_RECORTE + int(k / E * 320)  # mas incertidumbre mientras mas lejos
                plan.setdefault(f, []).append(recorte_en(x, y, lado, W, H))
    # cuadros perdidos: mosaico completo, uno cada PASO_MOSAICO_S
    paso = max(1, int(round(PASO_MOSAICO_S * fps)))
    perdidos = [f for f, r in t.iterrows() if not r.visible and not r.interpolada and f not in plan and f not in ya]
    for f in perdidos:
        if f % paso == 0:
            plan[f] = mosaico(W, H, TAM_MOSAICO)
    return plan


def detectar_recortes(meta, plan):
    """Corre el detector en los recortes planificados. Devuelve candidatos en coordenadas del video."""
    if not plan:
        return pd.DataFrame(columns=["frame", "x1", "y1", "x2", "y2", "conf", "amarillo", "anillo", "fuente"])
    m = modelo()
    W, H = meta["ancho"], meta["alto"]
    frames = sorted(plan)
    filas, lote = [], []  # lote: (frame, x0, y0, recorte, hsv)

    def vaciar():
        if not lote:
            return
        imgs = [np.ascontiguousarray(c[3][:, :, ::-1]) for c in lote]
        dets = m.predict(imgs, threshold=UMBRAL)
        if not isinstance(dets, list):
            dets = [dets]
        for (f, x0, y0, rec, hsv), d in zip(lote, dets):
            hh, ww = rec.shape[:2]
            for (a, b, c, e), cf, cid in zip(d.xyxy, d.confidence, d.class_id):
                if cid != m.id_balon:  # incluye el class_id 9 que a veces entrega el modelo
                    continue
                # caja cortada por el borde del recorte (y no del video): pelota a medias o basura, se descarta
                if (a < 2 and x0 > 0) or (b < 2 and y0 > 0) or \
                        (c > ww - 2 and x0 + ww < W) or (e > hh - 2 and y0 + hh < H):
                    continue
                x1, y1, x2, y2 = a + x0, b + y0, c + x0, e + y0
                centro, anillo = rasgos_caja(hsv, x1, y1, x2, y2)
                filas.append((f, float(x1), float(y1), float(x2), float(y2), float(cf), centro, anillo, "recorte"))
        lote.clear()

    info = (meta["fps"], W, H, frames[-1] + 1)
    for f, im in leer_cuadros(meta["video"], frames[0], frames[-1] + 1, info):
        if f not in plan:
            continue
        hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV)
        for x0, y0, w, h in plan[f]:
            lote.append((f, x0, y0, im[y0:y0 + h, x0:x0 + w], hsv))
            if len(lote) >= LOTE:
                vaciar()
    vaciar()
    return pd.DataFrame(filas, columns=["frame", "x1", "y1", "x2", "y2", "conf", "amarillo", "anillo", "fuente"])


def refinar_huecos(meta, tr, sel, mats, escena, ya):
    plan = planificar(meta, tr, sel, mats, escena, ya)
    n_rec = sum(len(v) for v in plan.values())
    print(f"  refinar: {len(plan)} cuadros, {n_rec} recortes", flush=True)
    if not plan:
        return None
    nuevos = detectar_recortes(meta, plan)
    # marcar cuadros ya revisados aunque no salga nada (fila vacia con conf 0 no sirve: se guarda aparte)
    revisados = pd.DataFrame({"frame": sorted(plan)})
    nuevos = pd.concat([nuevos, revisados.assign(x1=np.nan, y1=np.nan, x2=np.nan, y2=np.nan, conf=0.0,
                                                  amarillo=0.0, anillo=0.0, fuente="revisado")])
    return nuevos
