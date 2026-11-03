"""Valida los 12 ONNX en CPU y guarda trazabilidad (no carga torch ni usa GPU).

  D:/futbol-bot/venv/Scripts/python.exe Scripts/validar_livianos.py
"""
import hashlib
import json
import os
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
BOT = Path(os.environ.get("CERRITOS_BOT", "D:/futbol-bot"))
sys.path.append(str(BOT / "etiquetado/_trabajo_dia/paquetes"))
import numpy as np
import onnx
import onnxruntime as ort


def sha256(ruta):
    with ruta.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def main():
    modelos = Path(os.environ.get("CERRITOS_MODELOS", RAIZ / "models"))
    filas = []
    for variante in ("nano", "small"):
        version = "v4_" + variante
        pesos = BOT / f"resultados_{version}/checkpoint_best_total.pth"
        origen = {"checkpoint": str(pesos), "sha256_checkpoint": sha256(pesos)}
        carpeta = modelos / version
        clases = json.loads((carpeta / "clases.json").read_text(encoding="utf-8"))
        assert clases == ["arbitro", "arquero", "balon", "banca", "espectador", "jugador"]
        for lado in (384, 448, 512):
            entrada = np.random.default_rng(42).normal(0, 1, (1, 3, lado, lado)).astype(np.float32)
            for fp16 in (False, True):
                ruta = carpeta / f"rfdetr-{variante}-{lado}{'-fp16' if fp16 else ''}.onnx"
                onnx.checker.check_model(str(ruta))
                so = ort.SessionOptions()
                so.intra_op_num_threads = 2
                so.log_severity_level = 3
                sesion = ort.InferenceSession(str(ruta), so, providers=["CPUExecutionProvider"])
                datos = sesion.get_inputs()[0]
                assert datos.shape == [1, 3, lado, lado] and datos.type == "tensor(float)"
                salidas = sesion.run(None, {datos.name: entrada})
                assert len(salidas) == 2 and all(np.isfinite(s).all() for s in salidas)
                cajas, logits = salidas
                assert cajas.shape == (1, 300, 4) and logits.shape[:2] == (1, 300)
                assert logits.shape[-1] >= len(clases)
                assert all(s.dtype == np.float32 for s in salidas)
                fila = {"archivo": os.path.relpath(ruta, RAIZ), "bytes": ruta.stat().st_size,
                        "sha256": sha256(ruta), "entrada": datos.shape, "salidas": [list(s.shape) for s in salidas],
                        "proveedor": sesion.get_providers(), "clases": clases, **origen, "correcto": True}
                filas.append(fila)
                print(f"OK {version} {lado} {'fp16' if fp16 else 'fp32'}", flush=True)
                del sesion
    destino = RAIZ / "live/bench-resultados/exportaciones-livianos.json"
    destino.write_text(json.dumps(filas, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
