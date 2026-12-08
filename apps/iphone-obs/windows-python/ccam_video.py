"""CCAM v2: validacion antes de reservar y decodificacion sin cola de cuadros (Mac: chip de video; si no, CPU)."""
import json
import os
import struct
import sys
from fractions import Fraction

MAX_PAYLOAD = 8 << 20
EXTENSION = struct.Struct(">BBBBHHIHHII")
THERMAL = ("normal", "templado", "alto", "critico")
HILOS_JPEG = max(1, min(4, (os.cpu_count() or 2) // 2))


def anuncio(jpeg):
    # La app pone APP15 inmediatamente despues de SOI. JPEG antiguo sigue siendo valido.
    if jpeg[:4] != b"\xff\xd8\xff\xef" or len(jpeg) < 11:
        return None
    n = int.from_bytes(jpeg[4:6], "big")
    if not 7 <= n <= 1031 or len(jpeg) < n + 4 or jpeg[6:11] != b"CCAM2":
        return None
    try:
        datos = json.loads(jpeg[11:n+4])
        if not isinstance(datos, dict) or not isinstance(datos.get("codecs"), list):
            return None
        return datos
    except (ValueError, UnicodeError):
        return None


def extension(datos):
    codec, key, thermal, quality, w, h, bitrate, capture, sent, ack_us, reserved = EXTENSION.unpack(datos)
    if (codec not in (1, 2) or key not in (0, 1) or thermal > 3 or not 85 <= quality <= 92
            or min(w, h) < 2 or max(w, h) > 1920 or w % 2 or h % 2
            or not 15_000_000 <= bitrate <= 25_000_000 or reserved):
        raise ValueError("extension CCAM v2 invalida")
    return dict(codec="h264" if codec == 1 else "hevc", key=bool(key), width=w, height=h,
                termico=thermal, calidad=quality / 100, bitrate=bitrate, captura_fps=capture / 100,
                envio_fps=sent / 100, ack_ms=ack_us / 1000)


class VideoDecoder:
    def __init__(self, quality=95, chip=None):
        import av  # opcional: MJPEG v1 funciona sin paquetes externos
        self.av = av
        self.quality = quality
        # Mac: VideoToolbox decodifica en menos de la mitad del tiempo que la CPU. CERRITOS_VIDEO_CPU=1 lo apaga.
        self.chip = (sys.platform == "darwin" and os.environ.get("CERRITOS_VIDEO_CPU") != "1") if chip is None else chip
        self.codec = None
        self.context = None
        self.dimensions = None
        self.jpeg_encoder = None
        self.jpeg_dimensions = None
        self.output_sequence = 0
        self.espera_clave = False  # solo tras pasar del chip a la CPU a mitad de camino
        self.retenidos = 0  # paquetes que no dieron exactamente un cuadro (diagnostico)

    def _abrir(self, codec):
        self.espera_clave = False
        if self.chip:
            try:
                from av.codec.hwaccel import HWAccel
                return self.av.CodecContext.create(codec, "r", hwaccel=HWAccel("videotoolbox", allow_software_fallback=True))
            except Exception:  # PyAV viejo o sin VideoToolbox
                self.chip = False
        return self.av.CodecContext.create(codec, "r")

    def decode(self, payload, meta):
        """Paquete Annex B -> JPEG (o None si el decodificador no entrego cuadro). Igual que las dos etapas juntas."""
        frame = self.decodificar(payload, meta)
        return None if frame is None else self.a_jpeg(frame)

    def decodificar(self, payload, meta):
        """Etapa 1 (hilo de recepcion, antes del ACK): todos los paquetes, en orden; nunca se salta un P."""
        if not payload.startswith(b"\x00\x00\x00\x01"):
            raise ValueError("video CCAM debe ser Annex B")
        dims = (meta["width"], meta["height"])
        if self.codec != meta["codec"] or self.dimensions != dims:
            if not meta["key"]:
                if self.espera_clave:
                    return None
                raise ValueError("el video debe empezar con un cuadro clave")
            self.context = self._abrir(meta["codec"])
            self.context.thread_count = 2
            self.context.thread_type = "SLICE"  # paralelismo dentro del cuadro, sin cola FRAME
            # Sin B-frames el decodificador no debe retener cuadros; low_delay lo fuerza aunque el SPS de
            # VideoToolbox no declare max_num_reorder_frames.
            self.context.flags |= self.av.codec.context.Flags.low_delay
            self.codec, self.dimensions = meta["codec"], dims
        try:
            frames = self.context.decode(self.av.Packet(payload))
        except self.av.FFmpegError:
            if not self.chip:
                raise
            # El chip fallo: seguir por CPU desde el proximo cuadro clave (llega en 0,5 s o menos), sin cortar el enlace.
            self.chip, self.codec = False, None
            if not meta["key"]:
                self.espera_clave = True
                return None
            return self.decodificar(payload, meta)
        self.retenidos += len(frames) != 1
        if not frames:
            return None  # se ACKea igual; no se corta el enlace por un cuadro retenido
        frame = frames[-1]  # si salieran varios, solo el mas nuevo (sin cola)
        if (frame.width, frame.height) != dims:
            raise ValueError("dimensiones del video no coinciden con CCAM")
        return frame

    def a_jpeg(self, frame):
        """Etapa 2 (puede ir en otro hilo): cuadro YUV -> JPEG local para OBS/vista/detector."""
        dims = (frame.width, frame.height)
        # Evitar YUV->RGB->Pillow->YUV: el MJPEG de FFmpeg trabaja directamente sobre YUV.
        if self.jpeg_dimensions != dims:
            c = self.av.CodecContext.create("mjpeg", "w")
            c.width, c.height, c.pix_fmt, c.time_base = frame.width, frame.height, "yuvj420p", Fraction(1, 60)
            c.thread_count = HILOS_JPEG  # 1080p qscale 2: ~17 ms con 1 hilo, ~8 con 2, ~6 con 4 (Ryzen 3600X)
            c.thread_type = "SLICE"
            c.options = {"huffman": "default"}  # una pasada, misma cuantizacion
            q = max(1, round(1 + (100-self.quality)/5))  # indice 95 -> qscale 2, 100 -> 1
            c.flags |= self.av.codec.context.Flags.qscale
            c.global_quality, c.qmin, c.qmax = q * 118, q, q
            self.jpeg_encoder, self.jpeg_dimensions = c, dims
        converted = frame.reformat(format="yuvj420p")
        converted.pts = self.output_sequence
        converted.time_base = Fraction(1, 60)
        self.output_sequence += 1
        packets = self.jpeg_encoder.encode(converted)
        if len(packets) != 1:
            raise ValueError("el encoder JPEG retuvo un cuadro")
        return bytes(packets[0])


def codecs_disponibles():
    try:
        import av  # Pillow solo lo usan las pruebas, no el camino de video
        return [c for c in ("h264", "hevc") if c in av.codecs_available]
    except ImportError:
        return []
