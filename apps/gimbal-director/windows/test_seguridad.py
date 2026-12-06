"""Ataques locales contra puentes reales, sin BLE, USB ni iPhone fisico."""
import asyncio
import http.client
import importlib.util
import json
import os
from pathlib import Path
import socket
import sys
import threading
import uuid
import time
import unittest
from unittest.mock import patch

APPS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(APPS / "iphone-obs" / "windows-python"))
import ccam_gimbal as G
from recibir_iphone import Ultimo, crear_servidor
spec = importlib.util.spec_from_file_location("gimbal_ble_seguro", Path(__file__).with_name("gimbal_ble.py"))
B = importlib.util.module_from_spec(spec)
spec.loader.exec_module(B)
TOKEN = "a" * 64
SALUDO = (json.dumps({"auth": TOKEN}) + "\n").encode()


class IphoneSeguridad(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {"CERRITOS_CONTROL_TOKEN": TOKEN})
        self.env.start()
        self.p = G.PuenteGimbal()
        self.tcp, self.web = self.p.servidores(0, 0)
        for s in (self.tcp, self.web):
            threading.Thread(target=s.serve_forever, daemon=True).start()

    def tearDown(self):
        for s in (self.tcp, self.web):
            s.shutdown()
            s.server_close()
        self.env.stop()

    def enviar(self, datos):
        with socket.create_connection(self.tcp.server_address, timeout=2) as s:
            s.sendall(datos)
            s.shutdown(socket.SHUT_WR)
            try:
                s.recv(1)
            except ConnectionResetError:
                pass

    def test_5_http_y_json_sin_token_no_mueven_ni_detienen(self):
        self.p.pan, self.p.tilt = .25, -.25
        for ataque in (
            b'POST / HTTP/1.1\r\nHost: localhost\r\n\r\n{"pan":1,"tilt":1}\n',
            b'  POST / HTTP/1.1\r\n\r\n{"pan":1,"tilt":1}\n',
            b'{"pan":1,"tilt":1}\n',
            b'{"auth":"incorrecto"}\n{"pan":1,"tilt":1}\n',
            b'x' * 5000 + b'\n{"pan":1,"tilt":1}\n',
        ):
            self.enviar(ataque)
            self.assertEqual((self.p.pan, self.p.tilt), (.25, -.25))
        with socket.create_connection(self.tcp.server_address, timeout=2) as s:
            s.sendall(SALUDO + b'{"pan":0.5,"tilt":-0.5}\n')
            for _ in range(100):
                if self.p.pan == .5:
                    break
                time.sleep(.005)
            self.assertEqual((self.p.pan, self.p.tilt), (.5, -.5))
            self.enviar(b'POST / HTTP/1.1\r\n\r\n{"pan":1,"tilt":1}\n')
            self.assertEqual((self.p.pan, self.p.tilt), (.5, -.5))

    def test_6_estado_control_host_origin_metodos_y_token(self):
        host = f"127.0.0.1:{self.web.server_port}"
        auth = {"Authorization": "Bearer " + TOKEN, "Host": host}
        def pedir(metodo, ruta, headers):
            c = http.client.HTTPConnection(*self.web.server_address, timeout=2)
            try:
                c.request(metodo, ruta, headers=headers)
                r = c.getresponse(); r.read(); return r.status
            finally:
                c.close()
        for headers in ({"Host": host}, {**auth, "Host": "atacante.invalid"}, {**auth, "Origin": "https://atacante.invalid"}, {**auth, "Origin": "null"}):
            self.assertEqual(pedir("GET", "/estado", headers), 403)
            self.assertEqual(pedir("POST", "/detener", {**headers, "X-Cerritos": "1"}), 403)
            self.assertFalse(self.p.detenido)
        self.assertEqual(pedir("OPTIONS", "/estado", auth), 405)
        self.assertEqual(pedir("GET", "/estado", auth), 200)
        self.assertEqual(pedir("POST", "/detener", {**auth, "X-Cerritos": "1", "Origin": "http://127.0.0.1:8099"}), 200)
        self.assertTrue(self.p.detenido)


class BleSeguridad(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.env = patch.dict(os.environ, {"CERRITOS_CONTROL_TOKEN": TOKEN})
        self.env.start()
        B.control_ocupado = False
        B.estado.update(pan=.25, tilt=-.25, detenido=False)
        self.tcp = await asyncio.start_server(B.ordenes, "127.0.0.1", 0, limit=8192)
        self.web = await asyncio.start_server(B.http_estado, "127.0.0.1", 0, limit=16384)

    async def asyncTearDown(self):
        for s in (self.tcp, self.web):
            s.close(); await s.wait_closed()
        self.env.stop()

    async def enviar(self, srv, datos):
        r, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0].getsockname()[1])
        w.write(datos); await w.drain()
        try:
            return await asyncio.wait_for(r.read(), 2)
        except ConnectionResetError:
            return b""
        finally:
            w.close(); await w.wait_closed()

    async def test_5_ble_rechaza_http_y_sesion_incorrecta(self):
        for datos in (b'POST / HTTP/1.1\r\n\r\n{"pan":1,"tilt":1}\n', b'{"pan":1,"tilt":1}\n', b'{"auth":"malo"}\n'):
            await self.enviar(self.tcp, datos)
            self.assertEqual((B.estado["pan"], B.estado["tilt"]), (.25, -.25))
        r, w = await asyncio.open_connection("127.0.0.1", self.tcp.sockets[0].getsockname()[1])
        try:
            # Autenticación fragmentada en dos lecturas y orden en el mismo envío final.
            w.write(SALUDO[:8]); await w.drain(); await asyncio.sleep(.01)
            w.write(SALUDO[8:] + b'{"pan":0.5,"tilt":-0.5}\n'); await w.drain(); await asyncio.sleep(.02)
            self.assertEqual((B.estado["pan"], B.estado["tilt"]), (.5, -.5))
            await self.enviar(self.tcp, b'POST / HTTP/1.1\r\n\r\n{"pan":1,"tilt":1}\n')
            self.assertEqual(B.estado["pan"], .5)
        finally:
            w.close(); await w.wait_closed(); await asyncio.sleep(.01)

    async def test_6_ble_host_origin_metodos_sesion_y_ruta(self):
        puerto = self.web.sockets[0].getsockname()[1]
        async def pedir(metodo="POST", host=None, origin=None, token=TOKEN, ruta="/detener"):
            headers = f"Host: {host or f'127.0.0.1:{puerto}'}\r\nX-Cerritos: 1\r\n"
            if origin is not None:
                headers += f"Origin: {origin}\r\n"
            if token is not None:
                headers += f"Authorization: Bearer {token}\r\n"
            return await self.enviar(self.web, (f"{metodo} {ruta} HTTP/1.1\r\n{headers}\r\n").encode())
        for opciones in ({"host": "atacante.invalid"}, {"origin": "https://atacante.invalid"}, {"origin": "null"}, {"token": None}, {"token": "malo"}):
            self.assertIn(b" 403 ", await pedir(**opciones)); self.assertFalse(B.estado["detenido"])
        self.assertIn(b" 405 ", await pedir(metodo="OPTIONS"))
        self.assertIn(b" 404 ", await pedir(ruta="/otra"))
        self.assertIn(b" 200 ", await pedir(metodo="GET", ruta="/estado"))
        self.assertIn(b" 200 ", await pedir(origin="http://127.0.0.1:8099")); self.assertTrue(B.estado["detenido"])


class ReceptorSeguridad(unittest.TestCase):
    def test_5_credencial_completa_persistente_sin_sobrescritura(self):
        carpeta = APPS / "lanzador" / (".local-seguridad-token-" + uuid.uuid4().hex)
        carpeta.mkdir()
        archivo = carpeta / "control-token"
        try:
            with patch.dict(os.environ, {"CERRITOS_CONTROL_TOKEN_FILE": str(archivo)}):
                os.environ.pop("CERRITOS_CONTROL_TOKEN", None)
                token = G.token_control()
                self.assertRegex(token, r"^[a-f0-9]{64}$")
                self.assertEqual(G.token_control(), token)
                self.assertEqual(list(carpeta.iterdir()), [archivo])
                archivo.write_text("corto", encoding="utf-8")
                with self.assertRaises(ValueError):
                    G.token_control()
                self.assertEqual(archivo.read_text(encoding="utf-8"), "corto")
        finally:
            archivo.unlink(missing_ok=True)
            carpeta.rmdir()

    def test_6_copia_rutas_gimbal_y_lectura_obs(self):
        with patch.dict(os.environ, {"CERRITOS_CONTROL_TOKEN": TOKEN}):
            u = Ultimo(); u.poner(b"\xff\xd8\xff\xd9", False); u.gimbal = G.PuenteGimbal()
            srv = crear_servidor(u, 0)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            def pedir(metodo, ruta, headers):
                c = http.client.HTTPConnection("127.0.0.1", srv.server_port, timeout=2)
                try:
                    c.request(metodo, ruta, headers=headers)
                    r = c.getresponse(); cuerpo = r.read(); return r.status, cuerpo
                finally:
                    c.close()
            try:
                # OBS puede seguir leyendo foto y estado sin un encabezado nuevo.
                self.assertEqual(pedir("GET", "/foto.jpg", {})[0], 200)
                self.assertEqual(pedir("GET", "/estado", {})[0], 200)
                self.assertEqual(pedir("GET", "/foto.jpg", {"Host": "atacante.invalid"})[0], 403)
                self.assertEqual(pedir("POST", "/gimbal/detener", {"X-Cerritos": "1"})[0], 403)
                self.assertFalse(u.gimbal.detenido)
                auth = {"X-Cerritos": "1", "Authorization": "Bearer " + TOKEN}
                self.assertEqual(pedir("POST", "/gimbal/detener", {**auth, "Origin": "null"})[0], 403)
                self.assertFalse(u.gimbal.detenido)
                self.assertEqual(pedir("POST", "/gimbal/detener", auth)[0], 200)
                self.assertTrue(u.gimbal.detenido)
            finally:
                srv.shutdown(); srv.server_close()


if __name__ == "__main__":
    unittest.main()
