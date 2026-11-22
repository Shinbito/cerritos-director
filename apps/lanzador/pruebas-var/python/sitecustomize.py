"""Gancho de PRUEBA (solo con CERRITOS_PRUEBA_IPHONES en el entorno): deja correr el Director y el receptor reales
contra iPhones falsos, sin tocar su codigo. Lo carga Python solo, porque probar-var.mjs pone esta carpeta en PYTHONPATH.

CERRITOS_PRUEBA_IPHONES = {"<udid>": "127.0.0.1:<puerto>", ...}
  recibir_iphone.py --listar            -> imprime esos UDID (en vez de preguntar a usbmux)
  recibir_iphone.py --udid X --puerto N -> le agrega --directo <host:puerto> (modo de iPhone simulado del receptor)
  gimbal_ble.py                         -> no hace nada (la prueba nunca toca el Bluetooth ni el gimbal)
Sin esa variable no hace nada.
"""
import json
import os
import sys
import time

_mapa = os.environ.get("CERRITOS_PRUEBA_IPHONES")
if _mapa and sys.argv and sys.argv[0]:
    _base = os.path.basename(sys.argv[0]).lower()
    _mapa = json.loads(_mapa)
    if _base == "recibir_iphone.py":
        if "--listar" in sys.argv:
            print("\n".join(f"{u}  (DeviceID {i + 1})" for i, u in enumerate(_mapa)), flush=True)
            os._exit(0)
        if "--udid" in sys.argv:
            _u = sys.argv[sys.argv.index("--udid") + 1]
            if _u in _mapa:
                sys.argv += ["--directo", _mapa[_u], "--codec", "mjpeg"]
    elif _base == "gimbal_ble.py":
        while True:
            time.sleep(3600)
