"""HTTP real en loopback, sin usbmux, iPhone, video ni paquetes adicionales."""
import os
os.environ.setdefault("CERRITOS_CONTROL_TOKEN", "a" * 64)  # solo pruebas
import json
import socket
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import recibir_iphone as receptor

AUTH = {"Authorization": "Bearer " + os.environ["CERRITOS_CONTROL_TOKEN"]}


class PuenteTests(unittest.TestCase):
    def setUp(self):
        self.pedidos = []
        pedidos = self.pedidos

        class Telefono(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def responder(self):
                cuerpo = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                pedidos.append((self.command, self.path, dict(self.headers), cuerpo))
                if self.path == "/grabaciones/clip-1":
                    datos = b"video-por-rango"
                    self.send_response(206)
                    self.send_header("Content-Range", "bytes 0-13/14")
                    self.send_header("Content-Type", "application/octet-stream")
                else:
                    datos = json.dumps({"clip": {"tipo": "var", "minuto": 8}, "ok": True}).encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(datos)))
                self.end_headers()
                self.wfile.write(datos)

            do_GET = responder
            do_POST = responder

        self.telefono = ThreadingHTTPServer(("127.0.0.1", 0), Telefono)
        self.ultimo = receptor.Ultimo()
        self.ultimo.abrir_archivos = lambda: socket.create_connection(self.telefono.server_address, timeout=2)
        self.servidor = receptor.crear_servidor(self.ultimo, 0)
        for s in (self.telefono, self.servidor):
            threading.Thread(target=s.serve_forever, daemon=True).start()
        self.base = "http://127.0.0.1:" + str(self.servidor.server_address[1])

    def tearDown(self):
        for s in (self.servidor, self.telefono):
            s.shutdown()
            s.server_close()

    def pedir(self, ruta, metodo="GET", cuerpo=None, headers=None):
        req = urllib.request.Request(self.base + ruta, method=metodo, data=cuerpo, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=3) as r:
                return r.status, dict(r.headers), r.read()
        except urllib.error.HTTPError as r:
            return r.code, dict(r.headers), r.read()

    def test_lista_conserva_json_de_clips(self):
        code, _, data = self.pedir("/grabaciones")
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(data)["clip"], {"tipo": "var", "minuto": 8})

    def test_range_no_cambia_bytes(self):
        code, headers, data = self.pedir("/grabaciones/clip-1", headers={"Range": "bytes=0-13"})
        self.assertEqual(code, 206)
        self.assertEqual(headers["Content-Range"], "bytes 0-13/14")
        self.assertEqual(data, b"video-por-rango")
        self.assertEqual(self.pedidos[0][2]["Range"], "bytes=0-13")

    def test_contexto_y_ack_exigen_cabecera(self):
        # Seguridad (#6): ademas de X-Cerritos, las escrituras exigen la credencial local; la credencial no viaja al iPhone.
        for ruta in ("/contexto", "/grabaciones/clip-1/copiado"):
            self.assertEqual(self.pedir(ruta, "POST", b"{}")[0], 403)
            self.assertEqual(self.pedir(ruta, "POST", b"{}", {"X-Cerritos": "1"})[0], 403)
            self.assertEqual(self.pedir(ruta, "POST", b'{"verificado":true}', {"X-Cerritos": "1", **AUTH})[0], 200)
        self.assertEqual(len(self.pedidos), 2)
        self.assertEqual(self.pedidos[1][3], b'{"verificado":true}')
        self.assertFalse(any(k.lower() == "authorization" for p in self.pedidos for k in p[2]))

    def test_sin_tunel_devuelve_error_sin_romper_estado(self):
        self.ultimo.abrir_archivos = None
        self.assertEqual(self.pedir("/grabaciones")[0], 503)
        self.assertEqual(self.pedir("/estado")[0], 200)

    def test_cuerpo_grande_no_llega_al_iphone(self):
        self.assertEqual(self.pedir("/contexto", "POST", b"x" * 16385, {"X-Cerritos": "1", **AUTH})[0], 400)
        self.assertEqual(self.pedidos, [])


if __name__ == "__main__":
    unittest.main()
