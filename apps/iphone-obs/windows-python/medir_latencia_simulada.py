"""Latencia extremo a extremo con iPhone SIMULADO: captura -> USB limitado -> receptor -> /stream.mjpg recibido.

Lanza simular_iphone.py y recibir_iphone.py --directo como procesos aparte (como en el partido) y lee el MJPEG
igual que OBS/detector. Empareja por la secuencia CCAM (cabecera X-Secuencia-iPhone). Mismo reloj (time.time).

  python medir_latencia_simulada.py --modos mjpeg65 mjpeg90 h264 hevc --segundos 20 --salida mediciones/latencia-simulada.json
No incluye: codificacion por hardware del iPhone (aqui la hace la CPU del PC, es mas lenta), usbmux real, ni el
render de OBS. Sirve para comparar codecs entre si en la misma maquina, no como cifra optica final.
"""
import argparse
import json
import socket
import statistics
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent


def puerto_libre():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def leer_stream(url, segundos):
    """[(secuencia, hora_recibido, bytes)] leyendo multipart como un cliente MJPEG."""
    salida = []
    r = urllib.request.urlopen(url, timeout=10)
    fin = time.time() + segundos
    while time.time() < fin:
        linea = r.readline()
        if not linea:
            break
        if not linea.startswith(b"--cuadro"):
            continue
        cab = {}
        while True:
            linea = r.readline().strip()
            if not linea:
                break
            k, _, v = linea.partition(b":")
            cab[k.strip().lower()] = v.strip()
        datos = r.read(int(cab[b"content-length"]))
        salida.append((int(cab.get(b"x-secuencia-iphone", b"-1")), time.time(), len(datos)))
    r.close()
    return salida


def pct(x, q):
    x = sorted(x)
    return round(x[min(len(x) - 1, int(len(x) * q))], 1) if x else None


def medir(modo, a):
    codec = "mjpeg" if modo.startswith("mjpeg") else modo
    calidad = int(modo[5:]) if modo.startswith("mjpeg") else 90
    p_sim, p_http = puerto_libre(), puerto_libre()
    log = Path(a.salida).with_suffix(f".{modo}.sim.json")
    total = a.segundos + a.calentamiento + 2
    sim = subprocess.Popen([sys.executable, str(AQUI / "simular_iphone.py"), "--puerto", str(p_sim), "--segundos", str(total),
                            "--calidad", str(calidad), "--usb-MBps", str(a.usb_MBps), "--log", str(log),
                            "--cuadros", str(a.cuadros), "--codecs", codec if codec != "mjpeg" else "h264",
                            "--ms-jpeg", str(a.ms_jpeg), "--ms-video", str(a.ms_video)], stdout=subprocess.PIPE, text=True)
    sim.stdout.readline()  # "escuchando": el video ya esta en memoria
    rec = subprocess.Popen([sys.executable, str(AQUI / "recibir_iphone.py"), "--directo", f"127.0.0.1:{p_sim}",
                            "--puerto", str(p_http), "--codec", codec], stdout=subprocess.DEVNULL)
    try:
        url = f"http://127.0.0.1:{p_http}"
        for _ in range(100):
            try:
                if json.load(urllib.request.urlopen(url + "/estado", timeout=1))["conectado"]:
                    break
            except OSError:
                pass
            time.sleep(0.1)
        time.sleep(a.calentamiento)
        try:  # en Windows el python del venv es un lanzador: el receptor real es su hijo
            import psutil
            raiz = psutil.Process(rec.pid)
            procs = [raiz, *raiz.children(recursive=True)]
            for x in procs:
                x.cpu_percent(None)
        except Exception:
            procs = []
        recibidos = leer_stream(url + "/stream.mjpg", a.segundos)
        cpu = round(sum(x.cpu_percent(None) for x in procs), 1) if procs else None
        estado = json.load(urllib.request.urlopen(url + "/estado", timeout=2))
    finally:
        rec.terminate(); rec.wait(5)
        sim.wait(total + 30)
    registro = json.loads(log.read_text(encoding="utf-8"))
    log.unlink()
    paquetes = registro["paquetes"]
    e2e, sin_cod, cod, codecs = [], [], [], set()
    for seq, hora, _ in recibidos:
        p = paquetes.get(str(seq))
        if not p:
            continue
        codecs.add(p["codec"])
        e2e.append((hora - p["captura"]) * 1000)
        sin_cod.append((hora - p["codificado"]) * 1000)
        cod.append((p["codificado"] - p["captura"]) * 1000)
    enviados = [p for p in paquetes.values() if p["codec"] == (codec if codec != "mjpeg" else "mjpeg")]
    dur = a.segundos
    return dict(modo=modo, codecs_vistos=sorted(codecs), cuadros_cliente=len(recibidos), fps_cliente=round(len(recibidos) / dur, 1),
                e2e_p50_ms=pct(e2e, .5), e2e_p95_ms=pct(e2e, .95), e2e_max_ms=pct(e2e, 1),
                sin_codificar_p50_ms=pct(sin_cod, .5), sin_codificar_p95_ms=pct(sin_cod, .95),
                codificar_simulado_p50_ms=pct(cod, .5),
                usb_MB_s=round(statistics.mean(p["bytes"] for p in enviados) * len(enviados) / (a.segundos + a.calentamiento + 2) / 1e6, 1) if enviados else None,
                bytes_por_cuadro=round(statistics.mean(p["bytes"] for p in enviados)) if enviados else None,
                descartados_ventana=registro["descartados_ventana"], capturados=registro["capturados"],
                receptor_cpu_pct=cpu, receptor_procesado_p50_ms=estado.get("procesado_p50_ms"),
                receptor_procesado_p95_ms=estado.get("procesado_p95_ms"), error_simulador=registro.get("error_lector"))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--modos", nargs="+", default=["mjpeg65", "mjpeg90", "h264", "hevc"])
    p.add_argument("--segundos", type=float, default=20)
    p.add_argument("--calentamiento", type=float, default=3)
    p.add_argument("--cuadros", type=int, default=120)
    p.add_argument("--usb-MBps", type=float, default=35.0)
    p.add_argument("--ms-jpeg", type=float, default=8.0, help="supuesto: JPEG CoreImage en el iPhone")
    p.add_argument("--ms-video", type=float, default=6.0, help="supuesto: VideoToolbox en el iPhone")
    p.add_argument("--salida", required=True)
    a = p.parse_args()
    resultados = []
    for modo in a.modos:
        r = medir(modo, a)
        if not r["cuadros_cliente"]:  # arranque fallido (puerto/conexion): un reintento, y queda anotado
            r = dict(medir(modo, a), reintento=True)
        print(json.dumps(r), flush=True)
        resultados.append(r)
    try:
        import psutil
        carga = psutil.cpu_percent(1)
    except Exception:
        carga = None
    Path(a.salida).parent.mkdir(parents=True, exist_ok=True)
    Path(a.salida).write_text(json.dumps(dict(
        tipo="iPhone simulado en CPU del PC + receptor real + cliente MJPEG; sin usbmux real ni render OBS",
        usb_MBps_simulado=a.usb_MBps, segundos=a.segundos, carga_cpu_pc_al_final_pct=carga, resultados=resultados),
        indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
