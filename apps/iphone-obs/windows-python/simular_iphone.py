"""iPhone CCAM simulado (v1 JPEG y v2 H.264/HEVC) para medir latencia sin hardware.

Sirve TCP en 127.0.0.1:PUERTO como la app (el puerto 2345 que usbmux tuneliza). Reproduce un video real de futbol
a 60 c/s con las reglas de CameraService.swift: ventana de 3 ACK, una sola captura codificandose, descarte ANTES de
codificar, anuncio APP15 "CCAM2" en cada JPEG, orden 0xC0DE0005 para cambiar de codec, primer video siempre clave.
El enlace se limita a --usb-MBps sin credito de rafaga (USB 2 por usbmux rinde ~30-35 MB/s; el iPhone SE 2 del
clip de prueba es Lightning = USB 2): asi MJPEG paga su peso como en el cable real.

Para no medir la CPU del PC (que no es el hardware del iPhone) el video se codifica UNA vez al cargar: JPEG por
cuadro y H.264/HEVC en bucle valido (IDR cada 30, sin B-frames, el bucle de 120 cuadros empieza en IDR). La
codificacion del iPhone se modela con una demora fija (--ms-jpeg, --ms-video; supuestos, sin CPU). Si la ventana de
ACK esta llena la captura se descarta y NO se avanza el video (como la app: nunca se salta un P ya codificado).
Por paquete registra secuencia, hora de captura (time.time, mismo reloj que el medidor) y fin de codificacion.

  python simular_iphone.py --puerto 23450 --segundos 20 --log sim.json
Lo usa medir_latencia_simulada.py. Con --audio ofrece tambien el microfono (CCAM-AUDIO.md): un tono de 440 Hz.
"""
import argparse
import io
import json
import math
import queue
import socket
import struct
import threading
import time
from fractions import Fraction

import av
from PIL import Image

ORDENES = {0xC0DE0001: 0, 0xC0DE0002: 0, 0xC0DE0003: 8, 0xC0DE0004: 4, 0xC0DE0005: 4, 0xC0DE0006: 4, 0xC0DE0007: 4,
           0xC0DE000B: 4}
VENTANA = 3
GOP = 30


def cargar(video, cuadros):
    salida = []
    with av.open(video) as c:
        s = c.streams.video[0]
        s.thread_type = "AUTO"
        for f in c.decode(s):
            salida.append(f.reformat(width=1920, height=1080, format="yuv420p"))
            if len(salida) >= cuadros:
                break
    if not salida:
        raise SystemExit("video sin cuadros")
    return salida[:max(GOP, len(salida) // GOP * GOP)]  # bucle de GOP completos: vuelve a empezar en IDR


def codificar_video(cuadros, codec, bitrate):
    c = av.CodecContext.create("libx264" if codec == 1 else "libx265", "w")
    c.width, c.height, c.pix_fmt = 1920, 1080, "yuv420p"
    c.time_base, c.framerate, c.bit_rate = Fraction(1, 60), Fraction(60), bitrate
    kbps = bitrate // 1000
    # Como VideoToolbox en la app: sin B-frames, GOP 0.5 s, parametros en cada clave, sin cola de cuadros.
    # Claves forzadas en cada multiplo de GOP (IDR), asi el bucle es un flujo valido.
    c.options = {"preset": "veryfast", "tune": "zerolatency", "forced-idr": "1"}
    comun = f"bframes=0:keyint={GOP * 1000}:scenecut=0:repeat-headers=1:vbv-maxrate={kbps}:vbv-bufsize={kbps//2}"
    if codec == 1:
        c.options["x264-params"] = comun
    else:
        c.options["x265-params"] = comun + ":open-gop=0:log-level=error"
    salida = []
    for i, f in enumerate(cuadros):
        f = f.reformat(format="yuv420p")
        f.pts, f.time_base = i, Fraction(1, 60)
        f.pict_type = av.video.frame.PictureType.I if i % GOP == 0 else av.video.frame.PictureType.NONE
        salida += [(bytes(p), p.is_keyframe) for p in c.encode(f)]
    salida += [(bytes(p), p.is_keyframe) for p in c.encode(None)]
    if len(salida) != len(cuadros) or not all(k for i, (_, k) in enumerate(salida) if i % GOP == 0):
        raise RuntimeError("el bucle de video no quedo con un paquete por cuadro e IDR cada GOP")
    return salida


def codificar_jpeg(cuadros, calidad):
    salida = []
    for f in cuadros:
        out = io.BytesIO()
        Image.fromarray(f.to_ndarray(format="rgb24")).save(out, "JPEG", quality=calidad)
        salida.append(out.getvalue())
    return salida


def anunciado(jpeg, metricas):
    datos = json.dumps(metricas, separators=(",", ":")).encode()
    return b"\xff\xd8\xff\xef" + struct.pack(">H", len(datos) + 7) + b"CCAM2" + datos + jpeg[2:]


def bloque_audio(n, muestras=960):
    """Bloque n (20 ms) de un tono de 440 Hz en PCM s16le 48 kHz mono, continuo entre bloques."""
    return struct.pack(f"<{muestras}h", *(round(8000 * math.sin(2 * math.pi * 440 * (n * muestras + i) / 48000))
                                          for i in range(muestras)))


class Enlace(threading.Thread):
    """Cable USB: escribe los paquetes en orden al ritmo maximo dado (bytes/s)."""
    def __init__(self, sock, bps):
        super().__init__(daemon=True)
        self.sock, self.bps, self.cola, self.error = sock, bps, queue.Queue(), None

    def run(self):
        libre = time.perf_counter()  # cuando termina de "pasar por el cable" lo ya enviado
        try:
            while True:
                datos = self.cola.get()
                if datos is None:
                    return
                # Sin credito: un cable ocioso no permite rafagas mas rapidas despues. Dentro del paquete el
                # horario es absoluto, asi el exceso de un sleep (~1 ms en Windows) se compensa en los siguientes.
                libre = max(libre, time.perf_counter())
                for i in range(0, len(datos), 16384):
                    parte = datos[i:i + 16384]
                    libre += len(parte) / self.bps
                    espera = libre - time.perf_counter()
                    if espera > 0:
                        time.sleep(espera)
                    self.sock.sendall(parte)
        except OSError as e:
            self.error = e


def servir(a, jpegs, videos):
    srv = socket.create_server(("127.0.0.1", a.puerto))
    srv.settimeout(30)
    print(f"iPhone simulado escuchando en 127.0.0.1:{a.puerto}", flush=True)
    conn, _ = srv.accept()
    conn.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    conn.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 256 * 1024)
    enlace = Enlace(conn, a.usb_MBps * 1_000_000)
    enlace.start()
    lock = threading.Lock()
    esperando, registro, estado = [], {}, {"codec": 0, "cambio": False, "fin": False, "audio": False}

    def lector():
        try:
            while not estado["fin"]:
                datos = b""
                while len(datos) < 4:
                    parte = conn.recv(4 - len(datos))
                    if not parte:
                        raise ConnectionError("receptor cerro")
                    datos += parte
                valor = struct.unpack(">I", datos)[0]
                if valor in ORDENES:
                    extra = b""
                    while len(extra) < ORDENES[valor]:
                        extra += conn.recv(ORDENES[valor] - len(extra))
                    if valor == 0xC0DE0005:
                        codec = struct.unpack(">I", extra)[0]
                        if codec <= 2:
                            with lock:
                                estado["codec"], estado["cambio"] = codec, True
                    elif valor == 0xC0DE000B:
                        estado["audio"] = struct.unpack(">I", extra)[0] == 1
                    continue
                with lock:
                    if not esperando or esperando[0] != valor:
                        raise ValueError(f"ACK fuera de orden {valor}")
                    esperando.pop(0)
                    registro[valor]["ack"] = time.time()
        except (OSError, ConnectionError, ValueError) as e:
            if not estado["fin"]:
                estado["error_lector"] = str(e)
            estado["fin"] = True

    def microfono():  # sin ACK y por el mismo cable que el video; nada hasta que el receptor lo pida
        n, proximo = 0, time.perf_counter()
        while not estado["fin"]:
            if estado["audio"]:
                pcm = bloque_audio(n)
                enlace.cola.put(struct.pack(">4sBBHIIQ", b"CCAU", 1, 0, 24, len(pcm), n, int(time.time() * 1e9)) + pcm)
                n += 1
            proximo += 0.02
            time.sleep(max(0, proximo - time.perf_counter()))

    threading.Thread(target=lector, daemon=True).start()
    if a.audio:
        threading.Thread(target=microfono, daemon=True).start()
    codec, secuencia, cuadro, video_i = 0, 0, 0, 0
    inicio = time.perf_counter()
    proximo = inicio
    capturados = descartados = 0
    while not estado["fin"] and time.perf_counter() - inicio < a.segundos:
        espera = proximo - time.perf_counter()
        if espera > 0:
            time.sleep(espera)
        proximo += 1 / 60
        if proximo < time.perf_counter():  # la codificacion se atraso: la camara descarta cuadros viejos
            proximo = time.perf_counter() + 1 / 60
        capturados += 1
        t_captura = time.time()
        with lock:
            lleno = len(esperando) >= VENTANA
            cambio = estado["cambio"]
            if cambio:
                codec, estado["cambio"] = estado["codec"], False
        if cambio and codec:
            video_i = -(-cuadro // GOP) * GOP  # encoder nuevo: el primer video es clave con parametros
        cuadro += 1
        if lleno:
            descartados += 1
            continue
        secuencia += 1
        if codec:
            payload, clave = videos[codec][video_i % len(videos[codec])]
            video_i += 1
            time.sleep(a.ms_video / 1000)  # VideoToolbox por hardware: demora sin CPU
            ext = struct.pack(">BBBBHHIHHII", codec, int(clave), 0, 90, 1920, 1080, a.bitrate, 6000, 6000, 0, 0)
            paquete = struct.pack(">4sBBHIIQ", b"CCAM", 2, 0, 48, len(payload), secuencia, int(t_captura * 1e9)) + ext + payload
            nombre = "h264" if codec == 1 else "hevc"
        else:
            time.sleep(a.ms_jpeg / 1000)  # CoreImage JPEG en el iPhone: demora sin CPU
            payload = anunciado(jpegs[cuadro % len(jpegs)], {**({"audio": ["pcm_s16le_48k_mono"]} if a.audio else {}), "codecs": sorted(n for n, k in (("h264", 1), ("hevc", 2)) if k in videos),
                                "termico": 0, "calidad": a.calidad / 100, "captura_fps": 60, "envio_fps": 60, "usb_MB_s": 0, "ack_ms": 0})
            paquete = struct.pack(">4sBBHIIQ", b"CCAM", 1, 0, 24, len(payload), secuencia, int(t_captura * 1e9)) + payload
            nombre = "mjpeg"
        with lock:
            esperando.append(secuencia)
            registro[secuencia] = {"codec": nombre, "captura": t_captura, "codificado": time.time(), "bytes": len(paquete)}
        enlace.cola.put(paquete)
    estado["fin"] = True
    enlace.cola.put(None)
    enlace.join(2)
    conn.close()
    srv.close()
    return {"capturados": capturados, "descartados_ventana": descartados, "usb_MBps": a.usb_MBps, "calidad_jpeg": a.calidad,
            "bitrate": a.bitrate, "ms_jpeg": a.ms_jpeg, "ms_video": a.ms_video, "error_lector": estado.get("error_lector"),
            "paquetes": {str(k): v for k, v in registro.items()}}


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--puerto", type=int, default=23450)
    p.add_argument("--segundos", type=float, default=20)
    p.add_argument("--video", default="D:/futbol-bot/IMG_1679.MOV")
    p.add_argument("--cuadros", type=int, default=120, help="cuadros del video en memoria (se repiten, multiplo de 30)")
    p.add_argument("--calidad", type=int, default=90, help="calidad JPEG (la app usa 0.85..0.92; antes 0.65)")
    p.add_argument("--bitrate", type=int, default=20_000_000)
    p.add_argument("--codecs", default="h264,hevc", help="video que anuncia y tiene listo (vacio = app vieja/JPEG)")
    p.add_argument("--ms-jpeg", type=float, default=8.0, help="supuesto: JPEG 1080p por CoreImage en el iPhone")
    p.add_argument("--ms-video", type=float, default=6.0, help="supuesto: VideoToolbox 1080p RealTime en el iPhone")
    p.add_argument("--usb-MBps", type=float, default=35.0)
    p.add_argument("--audio", action="store_true", help="ofrecer el microfono (tono de 440 Hz)")
    p.add_argument("--log", required=True)
    a = p.parse_args()
    cuadros = cargar(a.video, a.cuadros)
    jpegs = codificar_jpeg(cuadros, a.calidad)
    videos = {k: codificar_video(cuadros, k, a.bitrate) for n, k in (("h264", 1), ("hevc", 2)) if n in a.codecs.split(",")}
    del cuadros
    resultado = servir(a, jpegs, videos)
    with open(a.log, "w", encoding="utf-8") as f:
        json.dump(resultado, f)


if __name__ == "__main__":
    main()
