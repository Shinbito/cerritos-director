"""Paso 4 (CPU, NO usa la GPU ni torch): corre el detector actual sobre los cuadros elegidos.

  venv/Scripts/python.exe etiquetado/_trabajo_noche/predecir.py [--hilos 6]

Usa el modelo exportado a ONNX (exportar_onnx.py, mismos pesos resultados/checkpoint_best_total.pth)
con onnxruntime en CPU. El preproceso y el decodificado copian a rfdetr (export/_runtime):
redimensionar bilineal sin antialias a 576x576, normalizar ImageNet, sigmoide por clase, quitar el
ultimo casillero (fondo), top-300 pares consulta/clase y umbral.

Por cada cuadro corre el modelo 3 veces: la imagen entera y dos mitades (izquierda y derecha, de
1080x1080 con traslape) que el modelo ve agrandadas. Las mitades sirven para encontrar la gente chica
del fondo, que de noche el modelo no ve en la imagen entera. Guarda todo con umbral 0.1 (se filtra
despues) en _trabajo_noche/detecciones/<archivo>.csv. Se puede cortar y retomar.
"""
import argparse, glob, os, sys, time
import cv2
import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.join(AQUI, "paquetes"))  # onnxruntime instalado solo aqui
from comun_noche import NOMBRES_MODELO  # noqa: E402

UMBRAL = 0.1
MITADES = [(0, 1080), (840, 1920)]  # ventanas x1-x2 de las mitades (traslape de 240 px al centro)
MEDIA = np.array([0.485, 0.456, 0.406], np.float32)
DESV = np.array([0.229, 0.224, 0.225], np.float32)


class Detector:
    def __init__(self, hilos=6):
        import onnxruntime as ort
        op = ort.SessionOptions()
        op.intra_op_num_threads = hilos
        op.add_session_config_entry("session.intra_op.allow_spinning", "0")
        ruta = os.path.join(AQUI, "modelo", "rfdetr-medium.onnx")
        self.s = ort.InferenceSession(ruta, sess_options=op, providers=["CPUExecutionProvider"])
        ent = self.s.get_inputs()[0]
        self.nombre_ent = ent.name
        _, _, self.alto, self.ancho = ent.shape
        self.salidas = [o.name for o in self.s.get_outputs()]

    def __call__(self, rgb, umbral=UMBRAL):
        """rgb: imagen RGB uint8 (H, W, 3). Devuelve lista (x1, y1, x2, y2, conf, clase_modelo)."""
        h, w = rgb.shape[:2]
        x = cv2.resize(rgb, (self.ancho, self.alto), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255
        x = ((x - MEDIA) / DESV).transpose(2, 0, 1)[None].copy()
        sal = dict(zip(self.salidas, self.s.run(None, {self.nombre_ent: x})))
        cajas = sal[next(n for n in sal if "dets" in n)][0]
        logits = sal[next(n for n in sal if "labels" in n)][0]
        prob = 1 / (1 + np.exp(-np.clip(logits, -88, 88)))
        prob = prob[:, :-1]  # el ultimo casillero es "fondo" (el que a veces salia como class_id 9)
        n_cl = prob.shape[1]
        plano = prob.reshape(-1)
        top = np.argsort(-plano)[:prob.shape[0]]
        top = top[plano[top] > umbral]
        q, cl = top // n_cl, top % n_cl
        cx, cy, bw, bh = cajas[q].T
        xyxy = np.stack([cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2], 1) * [w, h, w, h]
        xyxy = np.clip(xyxy, 0, [w, h, w, h])
        return [(*b, float(c), int(k)) for b, c, k in zip(xyxy.tolist(), plano[top], cl)]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--hilos", type=int, default=6)
    a = p.parse_args()
    det = Detector(a.hilos)
    destino = os.path.join(AQUI, "detecciones")
    os.makedirs(destino, exist_ok=True)
    archivos = sorted(glob.glob(os.path.join(AQUI, "cuadros", "*.jpg")))
    t0, hechos = time.time(), 0
    for ruta in archivos:
        nombre = os.path.basename(ruta)
        salida = os.path.join(destino, nombre[:-4] + ".csv")
        if os.path.exists(salida):
            continue
        rgb = cv2.imread(ruta)[:, :, ::-1]
        filas = []
        partes = [("entera", rgb, 0)] + [(f"mitad{k}", rgb[:, x1:x2], x1) for k, (x1, x2) in enumerate(MITADES)]
        for fuente, parte, dx in partes:
            for x1, y1, x2, y2, conf, cid in det(np.ascontiguousarray(parte)):
                if cid >= len(NOMBRES_MODELO):
                    continue  # (por si acaso: class_id 9 no existe)
                filas.append((fuente, x1 + dx, y1, x2 + dx, y2, conf, cid, NOMBRES_MODELO[cid]))
        df = pd.DataFrame(filas, columns=["fuente", "x1", "y1", "x2", "y2", "conf", "class_id", "clase"])
        df.round(2).to_csv(salida + ".tmp", index=False)
        os.replace(salida + ".tmp", salida)
        hechos += 1
        if hechos % 10 == 0:
            print(f"{hechos} imagenes, {(time.time() - t0) / hechos:.1f} s por imagen", flush=True)
    print(f"listo ({hechos} imagenes nuevas)", flush=True)


if __name__ == "__main__":
    main()
