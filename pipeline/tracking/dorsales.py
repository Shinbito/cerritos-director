"""Paso 4 del tracking: leer dorsales (y nombres) en la espalda con EasyOCR.

Lee la zona del torso de cada recorte (sin tapar, con tamano suficiente) y guarda
cada lectura. La votacion por tramo se hace en identidad.py.

Uso: python pipeline/tracking/dorsales.py NOMBRE [--cpu]
Escribe trabajo/NOMBRE/lecturas.parquet (track_id, frame, texto, conf, tipo numero/nombre)
"""
import argparse, os, re, time
import cv2
import numpy as np
import pandas as pd
from comun_tracking import trabajo, salir

ALTO_MIN = 110      # personas mas chicas: el dorsal no se alcanza a leer
TAPADO_MAX = 0.35   # si otra persona tapa mas que esto, el numero puede ser de la otra
CONF_MIN = 0.3      # lecturas mas dudosas se descartan


def torso(rec):
    """Zona de la espalda/pecho: del hombro a la cintura, sin los bordes de la caja."""
    h, w = rec.shape[:2]
    t = rec[int(h * 0.12):int(h * 0.62), int(w * 0.08):int(w * 0.92)]
    # agrandar para que el numero quede de ~60+ pixeles
    escala = max(1.0, 200 / max(1, t.shape[0]))
    return cv2.resize(t, None, fx=escala, fy=escala, interpolation=cv2.INTER_CUBIC)


def main(nombre, gpu):
    import easyocr
    tr = trabajo(nombre)
    r = pd.read_parquet(os.path.join(tr, "recortes.parquet"))
    r = r[((r.y2 - r.y1) >= ALTO_MIN) & (r.tapado <= TAPADO_MAX)]
    lector = easyocr.Reader(["en"], gpu=gpu, verbose=False)
    filas, t0 = [], time.time()
    for k, x in enumerate(r.itertuples()):
        rec = cv2.imread(os.path.join(tr, "recortes", x.archivo))
        if rec is None:
            continue
        img = torso(rec)
        res = lector.readtext(img, allowlist="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ", detail=1,
                              text_threshold=0.5, low_text=0.3, mag_ratio=1.0)
        for caja, texto, conf in res:
            texto = texto.strip().upper()
            if conf < CONF_MIN or not texto:
                continue
            alto_txt = float(np.ptp(np.array(caja)[:, 1])) / img.shape[0]
            if re.fullmatch(r"\d{1,2}", texto):
                tipo = "numero"
            elif re.fullmatch(r"[A-Z]{3,}", texto):
                tipo = "nombre"
            else:
                continue
            filas.append((x.track_id, x.frame, texto, float(conf), tipo, alto_txt))
        if k % 200 == 0:
            print(f"  {k}/{len(r)} recortes ({time.time() - t0:.0f}s), {len(filas)} lecturas", flush=True)
    df = pd.DataFrame(filas, columns=["track_id", "frame", "texto", "conf", "tipo", "alto_txt"])
    df.to_parquet(os.path.join(tr, "lecturas.parquet"), index=False)
    print(f"Listo: {len(df)} lecturas en {df.track_id.nunique()} tramos")
    print(df[df.tipo == "numero"].groupby("texto").conf.agg(["count", "mean"]).sort_values("count", ascending=False).head(25))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("nombre")
    p.add_argument("--cpu", action="store_true")
    a = p.parse_args()
    main(a.nombre, not a.cpu)
    salir()
