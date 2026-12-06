import os
os.environ.setdefault("CERRITOS_CONTROL_TOKEN", "a" * 64)  # solo pruebas
from ccam_gimbal import token_control
"""CPU real: negociacion, fragmentacion, referencias P y retorno a JPEG."""
import io
import http.client
import json
import socket
import struct
import threading
import unittest
from pathlib import Path
from fractions import Fraction
from ccam_video import anuncio, extension, VideoDecoder, EXTENSION, codecs_disponibles
from recibir_iphone import Ultimo, recibir_cuadros, crear_servidor, _recibir


def jpeg_anunciado():
    data = b'CCAM2' + json.dumps({"codecs": ["h264", "hevc"], "termico": 1}).encode()
    return b'\xff\xd8\xff\xef' + struct.pack('>H', len(data)+2) + data + b'\xff\xd9'


def ext(codec=1, key=1, w=64, h=48, **kwargs):
    values = dict(codec=codec, key=key, thermal=1, quality=90, w=w, h=h, bitrate=20_000_000,
                  capture=6000, sent=5900, ack_us=1500, reserved=0)
    values.update(kwargs)
    return EXTENSION.pack(*values.values())


def paquete(payload, n, version=1, extra=b''):
    return struct.pack('>4sBBHIIQ', b'CCAM', version, 0, 24+len(extra), len(payload), n, n*16666667) + extra + payload


def video(codec, n=4):
    import av
    from PIL import Image
    c = av.CodecContext.create('libx264' if codec == 1 else 'libx265', 'w')
    c.width, c.height, c.pix_fmt, c.time_base, c.framerate = 64, 48, 'yuv420p', Fraction(1, 60), Fraction(60)
    c.thread_count = 1
    c.options = {'preset': 'ultrafast', 'tune': 'zerolatency'}
    if codec == 1:
        c.options['x264-params'] = 'bframes=0:keyint=30:repeat-headers=1'
    else:
        c.options['x265-params'] = 'bframes=0:keyint=30:repeat-headers=1:pools=none:frame-threads=1:log-level=error'
    result = []
    for i in range(n):
        frame = av.VideoFrame.from_image(Image.new('RGB', (64, 48), (i*40, 80, 120)))
        frame.pts = i
        result.extend(c.encode(frame))
    result.extend(c.encode(None))
    return result


class CalidadTests(unittest.TestCase):
    def test_vector_compartido_swift_python(self):
        fixture = json.loads((Path(__file__).parents[1]/'protocol/fixtures-v2.json').read_text())
        h = bytes.fromhex(fixture['headerHex'])
        self.assertEqual(struct.unpack('>4sBBHIIQ', h[:24]), (b'CCAM',2,0,48,5,42,123))
        meta = extension(h[24:])
        self.assertEqual((meta['width'],meta['height'],meta['ack_ms']), (1920,1080,4))
        self.assertEqual(anuncio(bytes.fromhex(fixture['capabilityHex']))['codecs'], ['h264','hevc'])

    def test_anuncio_compatible_y_limites(self):
        j = jpeg_anunciado()
        self.assertEqual(anuncio(j)['codecs'], ['h264', 'hevc'])
        for invalid in (b'\xff\xd8\xff\xd9', j[:10], j[:4]+b'\xff\xff'+j[6:], j.replace(b'CCAM2', b'CCAM3')):
            self.assertIsNone(anuncio(invalid))
        self.assertEqual(extension(ext())['ack_ms'], 1.5)
        for params in ({'codec': 3}, {'key': 2}, {'thermal': 4}, {'quality': 65}, {'w': 3840},
                       {'w': 63}, {'h': 0}, {'bitrate': 1}, {'reserved': 1}):
            with self.subTest(params=params), self.assertRaises(ValueError):
                extension(ext(**params))

    @unittest.skipUnless(codecs_disponibles(), 'av/Pillow opcionales')
    def test_decodificar_h264_hevc_y_referencias(self):
        from PIL import Image
        for codec in (1, 2):
            with self.subTest(codec=codec):
                packets = video(codec)
                self.assertEqual(len(packets), 4)
                decoder = VideoDecoder()
                self.assertTrue(packets[0].is_keyframe)
                self.assertFalse(packets[1].is_keyframe)
                for i, packet in enumerate(packets):
                    self.assertEqual(packet.pts, packet.dts, 'no B-frames')
                    meta = extension(ext(codec=codec, key=int(packet.is_keyframe)))
                    out = decoder.decode(bytes(packet), meta)
                    image = Image.open(io.BytesIO(out))
                    self.assertEqual(image.size, (64, 48))
                    self.assertLess(abs(image.getpixel((32, 24))[0] - i*40), 12)
                with self.assertRaises(ValueError):
                    VideoDecoder().decode(bytes(packets[1]), extension(ext(codec=codec, key=0)))

    @unittest.skipUnless(codecs_disponibles(), 'av/Pillow opcionales')
    def test_negociar_fragmentar_video_y_volver_a_mjpeg(self):
        a, b = socket.socketpair()
        a.settimeout(4); b.settimeout(4)
        u = Ultimo(); u.preferido = 'h264'
        errors = []
        def run():
            try: recibir_cuadros(b, u)
            except (ConnectionError, OSError): pass
            except Exception as e: errors.append(e)
        thread = threading.Thread(target=run)
        thread.start()
        try:
            first = paquete(jpeg_anunciado(), 1)
            for byte in first: a.sendall(bytes([byte]))
            self.assertEqual(_recibir(a, 12), struct.pack('>III', 1, 0xc0de0005, 1))
            for i, packet in enumerate(video(1), 2):
                data = paquete(bytes(packet), i, 2, ext(key=int(packet.is_keyframe)))
                for start in range(0, len(data), 7): a.sendall(data[start:start+7])
                self.assertEqual(_recibir(a, 4), struct.pack('>I', i))
            self.assertEqual(u.codec, 'h264')
            # El JPEG local se hace en el Conversor (otro hilo): el ultimo video termina publicado.
            with u.cond:
                self.assertTrue(u.cond.wait_for(lambda: u.secuencia == 5, timeout=3))
            self.assertEqual(u.jpeg[:2], b'\xff\xd8')
            self.assertEqual(u.telemetria['termico'], 1)
            self.assertIsNone(u.resumen()['latencia_extremo_ms'])
            # El emisor puede fallar y volver a JPEG sin cortar el enlace ni renegociar en bucle.
            u.calidad_orden = 92; u.bitrate_orden = 25; u.video_orden = 'mjpeg'
            a.sendall(paquete(jpeg_anunciado(), 6))
            # Las ordenes pueden salir tras ACK5 o ACK6: comparten canal, sin quedar atadas a un cuadro.
            values = struct.unpack('>IIIIIII', _recibir(a, 28))
            commands, ack, position = {}, False, 0
            while position < len(values):
                token = values[position]; position += 1
                if token == 6: ack = True
                else:
                    commands[token] = values[position]; position += 1
            self.assertTrue(ack)
            self.assertEqual(commands, {0xc0de0005:0,0xc0de0006:92,0xc0de0007:25})
            self.assertEqual(u.codec, 'mjpeg')
            self.assertEqual(u.secuencia, 6)  # ningun cuadro de video viejo pisa al JPEG v1 nuevo
            self.assertEqual(u.jpeg, jpeg_anunciado())
            self.assertGreater(u.bytes_usb, 0)
        finally:
            a.close(); thread.join(5); b.close()
        self.assertFalse(thread.is_alive())
        self.assertEqual(errors, [])

    @unittest.skipUnless(codecs_disponibles(), 'av opcional')
    def test_video_que_falla_vuelve_a_mjpeg_sin_bucle(self):
        a, b = socket.socketpair()
        a.settimeout(2); b.settimeout(2)
        u = Ultimo(); u.preferido = 'h264'
        try:
            a.sendall(paquete(jpeg_anunciado(), 1))
            packet = video(1)[0]
            # cabecera dice 128x48 pero el flujo es 64x48: el receptor no debe reconectar pidiendo video otra vez
            a.sendall(paquete(bytes(packet), 2, 2, ext(key=1, w=128)))
            with self.assertRaises(ValueError): recibir_cuadros(b, u)
            self.assertEqual(u.preferido, 'mjpeg')
            self.assertIn('dimensiones', u.fallo_video)
            self.assertEqual(u.resumen()['fallo_video'], u.fallo_video)
        finally: a.close(); b.close()

    def test_codec_auto(self):
        from recibir_iphone import elegir_codec
        self.assertEqual(elegir_codec('auto'), 'h264' if 'h264' in codecs_disponibles() else 'mjpeg')
        self.assertEqual(elegir_codec('mjpeg'), 'mjpeg')

    def test_rechazar_v2_sin_negociar_y_secuencias(self):
        for data in (paquete(b'x', 1, 2, ext()), paquete(b'\xff\xd8', 0xc0de0005),
                     paquete(b'\xff\xd8', 1)+paquete(b'\xff\xd8', 1)):
            a, b = socket.socketpair()
            a.settimeout(1); b.settimeout(1)
            try:
                a.sendall(data)
                with self.assertRaises(ValueError): recibir_cuadros(b, Ultimo())
            finally: a.close(); b.close()

    def test_receptor_nuevo_con_app_antigua_no_manda_orden_video(self):
        a, b = socket.socketpair()
        a.settimeout(1); b.settimeout(1)
        u = Ultimo(); u.preferido = 'hevc'
        a.sendall(paquete(b'\xff\xd8\xff\xd9', 1))
        a.shutdown(socket.SHUT_WR)
        try:
            with self.assertRaises(ConnectionError): recibir_cuadros(b, u)
            self.assertEqual(_recibir(a, 4), struct.pack('>I', 1))
            self.assertEqual(u.capacidades, [])
            a.settimeout(.05)
            with self.assertRaises(socket.timeout): a.recv(1)
        finally: a.close(); b.close()

    def test_http_calidad_video_bitrate_y_estado(self):
        u = Ultimo(); u.poner(b'\xff\xd8\xff\xd9', False)
        srv = crear_servidor(u, 0)
        thread = threading.Thread(target=srv.serve_forever, daemon=True); thread.start()
        def post(path, data, autorizado=True):
            c = http.client.HTTPConnection('127.0.0.1',srv.server_port,timeout=2)
            headers = {'Content-Type':'application/json'}
            if autorizado: headers.update({'X-Cerritos': '1', 'Authorization': 'Bearer ' + token_control()})
            c.request('POST',path,json.dumps(data),headers)
            r = c.getresponse(); r.read(); c.close(); return r.status
        try:
            self.assertEqual(post('/calidad',{'calidad':90}),409)
            u.capacidades = ['h264','hevc']
            self.assertEqual(post('/calidad',{'calidad':92}),200)
            self.assertEqual(u.calidad_orden,92)
            self.assertEqual(post('/calidad',{'calidad':65}),400)
            self.assertEqual(post('/calidad',{'calidad':90.0}),400)
            self.assertEqual(post('/calidad',{'calidad':90},False),403)
            self.assertEqual(post('/bitrate',{'mbps':25}),200)
            self.assertEqual(u.bitrate_orden,25)
            self.assertEqual(post('/bitrate',{'mbps':26}),400)
            self.assertEqual(post('/video',{'codec':'mjpeg'}),200)
            self.assertEqual(post('/video',{'codec':'h265'}),400)
            self.assertIsNone(u.resumen()['latencia_extremo_ms'])
        finally:
            srv.shutdown(); srv.server_close(); thread.join(2)


if __name__ == '__main__': unittest.main()
