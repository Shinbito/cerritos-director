"""Ensayo CPU sintetico 1080p: no reemplaza iPhone/USB/OBS ni mide temperatura."""
import argparse
import io
import json
import platform
import statistics
import time
from fractions import Fraction
from pathlib import Path
import av
import numpy as np
from PIL import Image
from ccam_video import VideoDecoder


def resumen(samples):
    return dict(p50_ms=statistics.median(samples), p95_ms=sorted(samples)[min(len(samples)-1, int(len(samples)*.95))],
                fps_secuencial=1000/statistics.mean(samples))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--cuadros', type=int, default=60)
    p.add_argument('--salida', type=Path, required=True)
    a = p.parse_args()
    if a.cuadros < 10: p.error('al menos 10 cuadros')
    rng = np.random.default_rng(42)
    # Textura reproducible de cancha; no usar este dibujo como medida de calidad visual de futbol real.
    base = np.empty((1080,1920,3), dtype=np.uint8)
    base[:] = (55, 115, 50)
    base = np.clip(base.astype(np.int16) + rng.integers(-20, 21, base.shape, dtype=np.int16), 0, 255).astype(np.uint8)
    base[530:535] = 235
    image = Image.fromarray(base)
    report = dict(tipo='CPU sintetico; sin GPU, USB, iPhone ni OBS', python=platform.python_version(),
                  av=av.__version__, resolucion=[1920,1080], cuadros=a.cuadros, jpeg={}, video={}, latencia_extremo_ms=None)
    for quality in (65,85,90,92,95):
        samples, sizes = [], []
        for _ in range(10):
            start = time.perf_counter(); out = io.BytesIO()
            image.save(out, 'JPEG', quality=quality)
            samples.append((time.perf_counter()-start)*1000); sizes.append(out.tell())
        report['jpeg'][str(quality)] = dict(**resumen(samples), bytes=statistics.mean(sizes),
                                           MB_s_a_60=statistics.mean(sizes)*60/1_000_000)
    for codec, name in ((1,'h264'),(2,'hevc')):
        encoder = av.CodecContext.create('libx264' if codec == 1 else 'libx265', 'w')
        encoder.width, encoder.height, encoder.pix_fmt = 1920,1080,'yuv420p'
        encoder.time_base, encoder.framerate, encoder.bit_rate = Fraction(1,60), Fraction(60), 20_000_000
        encoder.thread_count = 1
        encoder.options = {'preset':'ultrafast', 'tune':'zerolatency'}
        encoder.options['x264-params' if codec == 1 else 'x265-params'] = (
            'bframes=0:keyint=30:repeat-headers=1' if codec == 1 else
            'bframes=0:keyint=30:repeat-headers=1:pools=none:frame-threads=1:log-level=error')
        decoder, times, sizes = VideoDecoder(95), [], []
        for i in range(a.cuadros):
            moving = np.roll(base, i*4, axis=1).copy()
            moving[400:490, (i*20)%1800:(i*20)%1800+60] = (210, 40, 40)
            frame = av.VideoFrame.from_ndarray(moving, format='rgb24'); frame.pts = i
            packets = encoder.encode(frame)
            if len(packets) != 1: raise RuntimeError('el encoder retuvo cuadros')
            packet = packets[0]
            start = time.perf_counter()
            decoder.decode(bytes(packet), dict(codec=name,key=packet.is_keyframe,width=1920,height=1080))
            times.append((time.perf_counter()-start)*1000); sizes.append(packet.size)
        report['video'][name] = dict(**resumen(times), bytes_por_cuadro=statistics.mean(sizes),
                                     MB_s_a_60=statistics.mean(sizes)*60/1_000_000,
                                     alcance='solo decodificar CPU y generar JPEG local indice 95 (qscale 2, YUV420); no incluye codificar iPhone/USB/OBS')
    a.salida.parent.mkdir(parents=True, exist_ok=True)
    a.salida.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding='utf-8')
    print(json.dumps(report, indent=2, ensure_ascii=True))


if __name__ == '__main__': main()
