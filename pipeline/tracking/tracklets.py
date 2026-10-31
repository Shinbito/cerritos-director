"""Paso 2 del tracking: tramos cortos ("tracklets") con un tracker por cuadro.

Se prefiere que cada tramo sea de UNA sola persona aunque sea corto: los tramos
de la misma persona se unen despues (identidad.py) con apariencia y dorsal.

Uso: python pipeline/tracking/tracklets.py NOMBRE [--metodo botsort|bytetrack|ocsort]
Escribe pipeline/tracking/trabajo/NOMBRE/tracklets_<metodo>.parquet
"""
import argparse, os, warnings
import numpy as np
import pandas as pd
import supervision as sv
from trackers import BoTSORTTracker, ByteTrackTracker, OCSORTTracker
from comun_tracking import trabajo, leer_meta, personas, nms, leer_movimiento, leer_cortes

warnings.filterwarnings("ignore")

# --- Ajustes ---
UMBRAL_MIN = 0.1      # detecciones mas debiles no se usan
UMBRAL_ALTO = 0.3     # detecciones que pueden crear tramos nuevos (las de abajo solo continuan)
SEGUNDOS_ESPERA = 1.0 # tramo perdido: cuanto se espera antes de cerrarlo (corto = tramos mas puros)


class MovimientoFijo:
    """Reemplaza el CMC interno de BoT-SORT por el movimiento ya calculado en movimiento.py."""
    def __init__(self, A):
        self.A, self.i = A, 0

    def estimate(self, frame, cajas=None):
        m = self.A[self.i] if self.i < len(self.A) else np.eye(2, 3, dtype=np.float32)
        self.i += 1
        return m

    def reset(self):
        self.i = 0


def crear_tracker(metodo, fps, A):
    espera = int(30 * SEGUNDOS_ESPERA)  # la libreria cuenta la espera en cuadros a 30 fps
    if metodo == "bytetrack":
        return ByteTrackTracker(frame_rate=fps, lost_track_buffer=espera, track_activation_threshold=UMBRAL_ALTO,
                                high_conf_det_threshold=UMBRAL_ALTO, minimum_consecutive_frames=3)
    if metodo == "ocsort":
        return OCSORTTracker(frame_rate=fps, lost_track_buffer=espera, high_conf_det_threshold=UMBRAL_ALTO,
                             minimum_consecutive_frames=3)
    t = BoTSORTTracker(frame_rate=fps, lost_track_buffer=espera, track_activation_threshold=UMBRAL_ALTO,
                       high_conf_det_threshold=UMBRAL_ALTO, minimum_consecutive_frames=3,
                       minimum_iou_threshold_first_assoc=0.2, minimum_iou_threshold_second_assoc=0.4,
                       enable_cmc=True)
    t.cmc = MovimientoFijo(A)
    return t


def correr(nombre, metodo):
    meta = leer_meta(nombre)
    fps = meta["fps"]
    det = personas(nombre, UMBRAL_MIN)
    c0, c1 = meta["cuadro_inicio"], meta["cuadro_fin"]
    A = leer_movimiento(nombre) if metodo == "botsort" else None
    tracker = crear_tracker(metodo, fps, A)
    grupos = {f: g for f, g in det.groupby("frame")}
    falso = np.zeros((2, 2, 3), np.uint8)  # BoT-SORT pide un cuadro, pero el movimiento ya esta calculado
    filas = []
    cortes = leer_cortes(nombre, c1 - c0)
    base = 0  # al cambiar de plano se empieza un tracker nuevo; sus IDs se corren para no repetir
    for f in range(c0, c1):
        if cortes[f - c0]:
            base = max([x[-1] for x in filas], default=-1) + 1
            tracker = crear_tracker(metodo, fps, A)
            if metodo == "botsort":
                tracker.cmc.i = f - c0
        g = grupos.get(f)
        if g is None or len(g) == 0:
            d = sv.Detections.empty()
            d.confidence = np.zeros(0)
        else:
            cajas = g[["x1", "y1", "x2", "y2"]].values.astype(float)
            confs = g.conf.values.astype(float)
            q = nms(cajas, confs)
            g = g.iloc[q]
            d = sv.Detections(xyxy=cajas[q], confidence=confs[q], class_id=np.arange(len(q)))
        r = tracker.update(d, frame=falso) if metodo == "botsort" else tracker.update(d)
        if len(r) and r.tracker_id is not None:
            for k, tid in zip(r.class_id, r.tracker_id):
                if tid < 0:
                    continue
                fila = g.iloc[int(k)]
                filas.append((f, fila.x1, fila.y1, fila.x2, fila.y2, fila.conf, fila.clase, base + int(tid)))
    t = pd.DataFrame(filas, columns=["frame", "x1", "y1", "x2", "y2", "conf", "clase", "track_id"])
    t.to_parquet(os.path.join(trabajo(nombre), f"tracklets_{metodo}.parquet"), index=False)
    return t, det


def resumen(t, det, fps, metodo):
    largos = t.groupby("track_id").size()
    fuertes = det[det.conf >= 0.3]
    cubiertas = len(t[t.conf >= 0.3]) / max(1, len(fuertes))
    print(f"{metodo:10s} IDs: {len(largos):4d} | >=1s: {(largos >= fps).sum():3d} | >=5s: {(largos >= 5 * fps).sum():3d}"
          f" | largo mediano {largos.median() / fps:.1f}s | filas {len(t)} | cobertura conf>=0.3 ~{cubiertas:.2f}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("nombre")
    p.add_argument("--metodo", default="botsort")
    a = p.parse_args()
    metodos = ["bytetrack", "ocsort", "botsort"] if a.metodo == "todos" else [a.metodo]
    fps = leer_meta(a.nombre)["fps"]
    for m in metodos:
        t, det = correr(a.nombre, m)
        resumen(t, det, fps, m)
