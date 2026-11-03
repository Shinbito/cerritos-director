"""Mide USB real o /estado del receptor. No confunde procesado/ACK con latencia optica."""
import argparse
import json
import socket
import threading
import time
import urllib.request
from pathlib import Path
from recibir_iphone import Ultimo, listar, conectar, recibir_cuadros
from ccam_video import codecs_disponibles


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--segundos", type=float, default=60)
    p.add_argument("--salida", type=Path, required=True)
    p.add_argument("--url", help="ej. http://127.0.0.1:8090; sin URL conecta por USB")
    p.add_argument("--udid")
    p.add_argument("--codec", choices=("mjpeg", "h264", "hevc"), default="mjpeg")
    p.add_argument("--calidad", type=int, choices=range(85, 93))
    p.add_argument("--fps", type=int, choices=(30, 60))
    p.add_argument("--latencia-optica-ms", type=float, help="valor medido filmando reloj y OBS juntos")
    a = p.parse_args()
    if a.segundos <= 0 or (a.latencia_optica_ms is not None and a.latencia_optica_ms < 0):
        p.error("duracion positiva y latencia no negativa")
    if a.url and (a.calidad or a.fps or a.codec != "mjpeg"):
        p.error("con --url se mide la configuracion actual; cambiala con POST /calidad, /fps o /video")
    if a.codec != "mjpeg" and a.codec not in codecs_disponibles():
        p.error("faltan av/Pillow o el decodificador solicitado")
    samples, errors, s, thread = [], [], None, None
    u = Ultimo()
    u.preferido = a.codec
    if not a.url:
        devices = [(d, udid) for d, udid in listar() if not a.udid or udid == a.udid]
        if len(devices) != 1:
            p.error("se requiere un iPhone USB; usa --udid si hay varios")
        try:
            s = conectar(devices[0][0])
        except (OSError, ConnectionError) as e:
            a.salida.parent.mkdir(parents=True, exist_ok=True)
            a.salida.write_text(json.dumps(dict(medicion_realizada=False, errores=[str(e)],
                muestras=[], latencia_optica_ms=None), indent=2, ensure_ascii=False), encoding="utf-8")
            p.exit(1, f"No se pudo medir: {e}\n")
        def run():
            try:
                recibir_cuadros(s, u)
            except (ValueError, OSError, ConnectionError) as e:
                errors.append(str(e))
        thread = threading.Thread(target=run, daemon=True)
        thread.start()
    start = time.monotonic()
    configured = False
    try:
        while time.monotonic() - start < a.segundos:
            if a.url:
                with urllib.request.urlopen(a.url.rstrip('/') + '/estado', timeout=2) as response:
                    state = json.load(response)
            else:
                state = u.resumen()
                if state["conectado"] and not configured:
                    if a.fps: u.fps_orden = a.fps
                    if a.calidad and u.capacidades: u.calidad_orden = a.calidad
                    configured = True
            state["segundo"] = round(time.monotonic() - start, 3)
            samples.append(state)
            print(json.dumps(state, ensure_ascii=True), flush=True)
            time.sleep(min(1, max(0, a.segundos - (time.monotonic() - start))))
    finally:
        end = time.monotonic()
        if s:
            try: s.shutdown(socket.SHUT_RDWR)
            except OSError: pass
            thread.join(6)
            s.close()
        a.salida.parent.mkdir(parents=True, exist_ok=True)
        report = dict(medicion_realizada=any(x['conectado'] for x in samples),
                      duracion_s=end-start, codec_solicitado=a.codec, calidad_solicitada=a.calidad,
                      fps_solicitados=a.fps, muestras=samples, errores=errors,
                      latencia_optica_ms=a.latencia_optica_ms,
                      nota="Procesado del receptor y ACK NO son latencia extremo a extremo. Sin temperatura en grados en iOS.")
        a.salida.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == '__main__':
    main()
