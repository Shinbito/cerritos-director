import os
os.environ.setdefault("CERRITOS_CONTROL_TOKEN", "a" * 64)  # solo pruebas
from ccam_gimbal import token_control
"""python -m unittest discover -s apps/iphone-obs/windows-python -p test_*.py"""
import http.client
import json
import socket
import struct
import threading
import unittest
from recibir_iphone import Ultimo, crear_servidor, recibir_cuadros, _recibir, espera_cliente


def jpeg_con_anuncio(**datos):
    j = json.dumps({"codecs": ["h264"], **datos}).encode()
    return b"\xff\xd8\xff\xef" + struct.pack(">H", len(j) + 7) + b"CCAM2" + j + b"\xff\xd9"


def cuadro(jpeg, secuencia):
    return struct.pack(">4sBBHIIQ", b"CCAM", 1, 0, 24, len(jpeg), secuencia, 1) + jpeg


def bloque(pcm, secuencia=1, version=1, cabecera=24, largo=None):
    return struct.pack(">4sBBHIIQ", b"CCAU", version, 0, cabecera, len(pcm) if largo is None else largo, secuencia, 5) + pcm


class AudioTests(unittest.TestCase):  # protocol/CCAM-AUDIO.md
    OFERTA = jpeg_con_anuncio(audio=["pcm_s16le_48k_mono"])
    PEDIDO = struct.pack(">II", 0xC0DE000B, 1)

    def abrir(self, activo=True):
        iphone, b = socket.socketpair()
        iphone.settimeout(2); b.settimeout(2)
        u, errores = Ultimo(), []
        u.audio_activo = activo
        def consumir():
            try:
                recibir_cuadros(b, u)
            except Exception as e:
                errores.append(e)
        hilo = threading.Thread(target=consumir, daemon=True)
        hilo.start()
        def cerrar():
            iphone.close(); hilo.join(3); b.close()
        self.addCleanup(cerrar)
        return iphone, u, hilo, errores

    def servir(self, u):
        srv = crear_servidor(u, 0)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close); self.addCleanup(srv.shutdown)
        def pedir(ruta, **cabeceras):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_port, timeout=2)
            c.request("GET", ruta, headers=cabeceras)
            r = c.getresponse()
            self.addCleanup(c.close); self.addCleanup(r.close)
            return r
        return pedir

    def test_se_pide_una_vez_y_llega_a_todos_los_clientes(self):
        iphone, u, _, _ = self.abrir()
        pedir = self.servir(u)
        self.assertEqual(u.estado_audio(), "la app no envia audio")
        iphone.sendall(cuadro(self.OFERTA, 1))
        self.assertEqual(_recibir(iphone, 12), struct.pack(">I", 1) + self.PEDIDO)  # el ACK va primero
        self.assertEqual(json.loads(pedir("/estado").read())["audio"], "esperando")
        iphone.sendall(bloque(b"viejo.") + cuadro(self.OFERTA, 2))
        self.assertEqual(_recibir(iphone, 4), struct.pack(">I", 2))  # el audio no lleva ACK
        clientes = [pedir("/audio.pcm"), pedir("/audio.pcm")]  # desde el presente: no reciben "viejo."
        for r in clientes:
            self.assertEqual((r.status, r.getheader("X-Formato-Audio")), (200, "s16le; rate=48000; channels=1"))
        uno, dos = bytes(range(16)), b"\x01\x80" * 32768  # 64 KiB: el bloque mas grande permitido
        iphone.sendall(bloque(uno, 2))
        for r in clientes:
            self.assertEqual(r.read(len(uno)), uno)
        iphone.sendall(bloque(dos, 3) + cuadro(self.OFERTA, 3))
        for r in clientes:
            self.assertEqual(r.read(len(dos)), dos)
        self.assertEqual(_recibir(iphone, 4), struct.pack(">I", 3))
        iphone.sendall(cuadro(self.OFERTA, 4))
        self.assertEqual(_recibir(iphone, 4), struct.pack(">I", 4))  # sin repetir el pedido entre 3 y 4
        self.assertEqual(json.loads(pedir("/estado").read())["audio"], "recibiendo")

    def test_app_vieja_o_sin_audio_no_recibe_la_orden(self):
        casos = [(True, jpeg_con_anuncio(), "la app no envia audio"), (True, b"\xff\xd8\xff\xd9", "la app no envia audio"),
                 (True, jpeg_con_anuncio(audio="pcm_s16le_48k_mono"), "la app no envia audio"),
                 (True, jpeg_con_anuncio(audio=["otro"]), "la app no envia audio"), (False, self.OFERTA, "apagado")]
        for activo, jpeg, estado in casos:
            iphone, u, _, _ = self.abrir(activo)
            iphone.sendall(cuadro(jpeg, 1) + cuadro(jpeg, 2))
            self.assertEqual(_recibir(iphone, 8), struct.pack(">II", 1, 2))  # solo los ACK
            self.assertEqual(u.estado_audio(), estado)

    def test_audio_invalido_o_sin_pedir_corta(self):
        sin_pedir = [(False, self.OFERTA, bloque(b"\0\0")), (True, jpeg_con_anuncio(), bloque(b"\0\0"))]
        malos = [bloque(b"", largo=0), bloque(b"", largo=3), bloque(b"", largo=65538), bloque(b"\0\0", version=2),
                 bloque(b"\0\0", cabecera=48)]
        for activo, jpeg, mensaje in sin_pedir + [(True, self.OFERTA, m) for m in malos]:
            iphone, u, hilo, errores = self.abrir(activo)
            iphone.sendall(cuadro(jpeg, 1))
            _recibir(iphone, 12 if activo and jpeg is self.OFERTA else 4)
            iphone.sendall(mensaje)
            hilo.join(2)
            self.assertTrue(errores and isinstance(errores[0], ValueError), mensaje[:24])
            self.assertEqual(u.audio_n, 0)

    def test_audio_pcm_mismas_reglas_que_el_video(self):
        u = Ultimo()
        pedir = self.servir(u)
        for malas in ({"Host": "atacante.cl"}, {"Origin": "https://atacante.cl"}, {"Origin": "null"}, {"Sec-Fetch-Site": "cross-site"}):
            self.assertEqual(pedir("/audio.pcm", **malas).status, 403, malas)
        self.assertEqual(pedir("/audio.pcm", **{"Sec-Fetch-Site": "same-origin"}).status, 200)  # OBS, sin credencial
        self.assertEqual(pedir("/?audio=1").status, 200)
        u.audio_activo = False
        self.assertEqual(pedir("/audio.pcm").status, 503)


class ReceptorTests(unittest.TestCase):
    def test_espera_de_cliente_mjpeg(self):
        # OBS (sin parametro) se corta a los 0,75 s para no acumular retraso; el VAR pide ?espera=5 para no caerse.
        self.assertEqual(espera_cliente("/stream.mjpg"), 0.75)
        self.assertEqual(espera_cliente("/stream.mjpg?espera=5"), 5.0)
        self.assertEqual(espera_cliente("/stream.mjpg?espera=99"), 10.0)
        for malo in ("0", "-3", "x", "nan", "inf"):
            self.assertEqual(espera_cliente("/stream.mjpg?espera=" + malo), 0.75, malo)

    def test_cambio_30_60_con_ordenes_entre_ack(self):
        # El comando FPS comparte TCP con los ACK y ZOOM: se debe poder volver a 60 tras bajar a 30.
        a, b = socket.socketpair()
        a.settimeout(2)
        b.settimeout(2)
        ultimo = Ultimo()
        def consumir():
            try:
                recibir_cuadros(b, ultimo)
            except (ConnectionError, OSError):
                pass  # el productor cierra su escritura al terminar el ensayo
        hilo = threading.Thread(target=consumir, daemon=True)
        hilo.start()
        try:
            for n, fps in enumerate((30, 60, 30, 60), 1):
                ultimo.fps_orden = fps
                factor = 1 if fps == 30 else 2
                ultimo.zoom_orden = (factor, 2)
                paquete = struct.pack(">4sBBHIIQ", b"CCAM", 1, 0x03, 24, 4, n, n) + b"\xff\xd8\xff\xd9"
                a.sendall(paquete)
                self.assertEqual(_recibir(a, 4), struct.pack(">I", n))
                self.assertEqual(_recibir(a, 12), struct.pack(">Iff", 0xC0DE0003, factor, 2))
                self.assertEqual(_recibir(a, 8), struct.pack(">II", 0xC0DE0004, fps))
                self.assertIsNone(ultimo.fps_orden)
                self.assertTrue(ultimo.grabando)
        finally:
            a.shutdown(socket.SHUT_WR)
            hilo.join(3)
            a.close()
            b.close()
        self.assertFalse(hilo.is_alive())

    def test_canal_fragmentado_ack_zoom_fps(self):
        a, b = socket.socketpair()
        a.settimeout(2)
        b.settimeout(2)
        ultimo = Ultimo()
        ultimo.orden, ultimo.zoom_orden, ultimo.fps_orden = "grabar", (1, 2), 60
        errores = []
        def recibir():
            try:
                recibir_cuadros(b, ultimo)
            except (OSError, ConnectionError) as e:
                errores.append(e)
        hilo = threading.Thread(target=recibir)
        hilo.start()
        try:
            paquete = struct.pack(">4sBBHIIQ", b"CCAM", 1, 0x43, 24, 4, 7, 1234) + b"\xff\xd8\xff\xd9"
            for byte in paquete:
                a.sendall(bytes([byte]))
            self.assertEqual(_recibir(a, 4), struct.pack(">I", 7))
            self.assertEqual(_recibir(a, 4), struct.pack(">I", 0xC0DE0001))
            self.assertEqual(_recibir(a, 12), struct.pack(">Iff", 0xC0DE0003, 1, 2))
            self.assertEqual(_recibir(a, 8), struct.pack(">II", 0xC0DE0004, 60))
            self.assertEqual((ultimo.zoom, ultimo.zoom_normal, ultimo.grabando), (2, 2, True))
            # Tres cuadros juntos se aceptan/ackean en orden; no se conserva una cola HTTP.
            for n in (8, 9, 10):
                a.sendall(struct.pack(">4sBBHIIQ", b"CCAM", 1, 2, 24, 4, n, 1235) + b"\xff\xd8\xff\xd9")
            self.assertEqual(_recibir(a, 12), struct.pack(">III", 8, 9, 10))
            self.assertEqual(ultimo.zoom, 1)
            self.assertEqual(ultimo.n, 4)
        finally:
            a.close()
            hilo.join(3)
            b.close()
        self.assertFalse(hilo.is_alive())

    def test_http_ordenes_y_limites(self):
        u = Ultimo()
        u.poner(b"\xff\xd8\xff\xd9", False, 2, 2)
        srv = crear_servidor(u, 0)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        def post(path, datos, autorizado=True):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_port, timeout=2)
            headers = {"Content-Type": "application/json"}
            if autorizado:
                headers["X-Cerritos"] = "1"
                headers["Authorization"] = "Bearer " + token_control()
            c.request("POST", path, json.dumps(datos), headers)
            r = c.getresponse()
            r.read()
            c.close()
            return r.status
        try:
            self.assertEqual(post('/zoom', {"factor": 1, "rate": 2}), 200)
            self.assertEqual(u.zoom_orden, (1, 2))
            self.assertEqual(post('/zoom', {"factor": 0.5}), 400)
            self.assertEqual(post('/zoom', {"factor": float('nan')}), 400)
            self.assertEqual(post('/zoom', {"factor": 1}, False), 403)
            self.assertEqual(post('/fps', {"fps": 60}), 200)
            self.assertEqual(post('/fps', {"fps": 120}), 400)
            self.assertEqual(post('/fps', {"fps": 60.0}), 400)
            u.poner(b"\xff\xd8\xff\xd9", False, 1, 1)
            self.assertEqual(post('/zoom', {"factor": 2}), 200)
            self.assertEqual(u.zoom_orden[0], 1)  # wide de respaldo
            u.hora = 0
            self.assertEqual(post('/zoom', {"factor": 1}), 409)
        finally:
            srv.shutdown()
            srv.server_close()

    def test_dos_receptores_no_comparten_el_puerto(self):
        # En Windows SO_REUSEADDR deja a dos procesos escuchar el MISMO puerto: un receptor que quedo de una sesion
        # anterior y uno nuevo se repartian la imagen y las ordenes de grabar. El segundo debe fallar al abrir.
        srv = crear_servidor(Ultimo(), 0)
        try:
            with self.assertRaises(OSError):
                crear_servidor(Ultimo(), srv.server_port).server_close()
        finally:
            srv.server_close()

    def test_cabecera_invalida_antes_del_jpeg(self):
        for flags, size in ((4, 4), (0, 0), (0, (8 << 20)+1)):
            a, b = socket.socketpair()
            try:
                a.sendall(struct.pack(">4sBBHIIQ", b"CCAM", 1, flags, 24, size, 1, 0))
                with self.assertRaises(ValueError):
                    recibir_cuadros(b, Ultimo())
            finally:
                a.close()
                b.close()


if __name__ == '__main__':
    unittest.main()
