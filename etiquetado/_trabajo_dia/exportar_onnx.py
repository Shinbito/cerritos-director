"""Exporta el detector actual a ONNX para correrlo rapido en CPU (una sola vez).

  venv/Scripts/python.exe etiquetado/_trabajo_noche/exportar_onnx.py

Por que: el torch del venv es la version ROCm y en CPU no tiene MKL (una multiplicacion de matrices
va a ~10 GFLOPS): el modelo tardaba 35-55 s por imagen. Con onnxruntime en CPU es mucho mas rapido.
onnx y onnxruntime se instalaron SOLO en etiquetado/_trabajo_noche/paquetes (pip --target --no-deps),
sin tocar el venv compartido. Escribe _trabajo_noche/modelo/*.onnx. NO usa la GPU.
"""
import os
os.environ["CUDA_VISIBLE_DEVICES"] = "-1"
os.environ["HIP_VISIBLE_DEVICES"] = "-1"
import sys
AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.join(AQUI, "paquetes"))  # al final: numpy/protobuf siguen siendo los del venv
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(AQUI)), "pipeline"))


def main():
    import torch
    assert not torch.cuda.is_available(), "la GPU quedo visible: no seguir"
    from comun import cargar_modelo, salir
    modelo = cargar_modelo()
    print("modelo cargado, exportando...", flush=True)
    ruta = modelo.export(output_dir=os.path.join(AQUI, "modelo"), format="onnx", verbose=False)
    print("listo:", ruta, flush=True)
    salir(0)


if __name__ == "__main__":
    main()
