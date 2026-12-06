import os
os.environ.setdefault("CERRITOS_CONTROL_TOKEN", "a" * 64)  # solo pruebas
"""python -m unittest discover -s apps/iphone-obs/windows-python -p test_*.py  (gimbal via iPhone, CCAM-GIMBAL.md)"""
import http.client
import json
import socket
import struct
import threading
import time
import unittest

import ccam_gimbal as G
from iphone_gimbal_falso import IphoneFalso, PuenteIphone
from recibir_iphone import Ultimo, recibir


class Reloj:
    def __init__(self):
        self.t = 100.0

    def __call__(self):
        return self.t


def esperar(cond, s=3.0):
    fin = time.monotonic() + s
    while time.monotonic() < fin:
        if cond():
            return True
        time.sleep(0.02)
    return False


class VectoresTests(unittest.TestCase):
    def test_vectores_de_bytes(self):
        # Mismos vectores en protocol/CCAM-GIMBAL.md (el iPhone debe producir/leer exactamente esto).
        self.assertEqual(G.orden_cmd(7, 1234, 0.5, -0.25, "suave").hex(), "c0de000800000007000004d201f4ff0602000000")
        self.assertEqual(G.orden_stop(8, True).hex(), "c0de00090000000800000001")
        self.assertEqual(G.orden_config({"accion": "reanudar"}).hex(),
                         "c0de000a00000015" + b'{"accion":"reanudar"}'.hex())
        self.assertEqual(G.trama_ble(0, 0).hex(), "010906480601808087")
        self.assertEqual(G.trama_ble(1000, 0).hex(), "0109064806019880b7")
        self.assertEqual(G.trama_ble(500, -250), G.trama_ble(500, -250))
        self.assertEqual(G.trama_ble(5000, 0), G.trama_ble(1000, 0))  # limite: nunca mas que la escala probada
        self.assertEqual(G.orden_cmd(1, 0, float("nan"), 9, "x")[12:16], struct.pack(">hh", 0, 1000))
        m = G.mensaje_estado(5, {"conectado": True})
        cab = struct.unpack(">4sBBHIIQ", m[:24])
        self.assertEqual(G.leer_mensaje_estado(cab, lambda n: m[24:24 + n]), (5, {"conectado": True}))
        with self.assertRaises(ValueError):
            G.leer_mensaje_estado((b"CCGM", 1, 1, 24, 5000, 1, 0), lambda n: b"")


class PuenteTests(unittest.TestCase):
    def test_ticker_cmd_vence_y_eco(self):
        r = Reloj()
        p = G.PuenteGimbal(reloj=r)
        a, b = socket.socketpair()
        try:
            p.adjuntar(a, threading.Lock())
            self.assertIsNone(p.tick())  # sin anuncio del iPhone: nada (app antigua cortaria)
            p.anunciado({"codecs": [], "gimbal": 1})
            p.orden_director({"pan": 2, "tilt": -0.5, "modo": "preciso"})
            primero = p.tick()
            self.assertTrue(primero.startswith(struct.pack(">I", G.CONFIG)))
            cmd = primero[-20:]
            seq, _t, pan, tilt, modo = struct.unpack(">IIIhhB", cmd[:17])[1:]
            self.assertEqual((pan, tilt, modo), (1000, -500, 1))
            r.t += 0.7  # Director callado: se manda quieto (el iPhone igual frenaria a los 300 ms)
            self.assertEqual(struct.unpack(">hh", p.tick()[12:16]), (0, 0))
            r.t += 0.010
            p.estado_iphone(seq + 1, {"conectado": True, "nombre": "M0X-1", "ultimo_seq": seq + 1, "retenido_ms": 4})
            e = p.resumen()
            self.assertTrue(e["conectado"] and e["listo"])
            self.assertAlmostEqual(e["latencia_ms"], 6, places=3)
            r.t += 2  # el iPhone dejo de informar
            self.assertFalse(p.resumen()["conectado"])
        finally:
            a.close(); b.close()

    def test_pedido_http_de_una_pagina_no_mueve_el_gimbal(self):
        # Una pagina web puede hacer fetch POST a 127.0.0.1:8766 en texto plano (sin preflight): antes su cuerpo se leia
        # como ordenes y movia el gimbal. Arreglado el 09-11 en Cerritos Camara (PC); faltaba en el puente del Director.
        p = G.PuenteGimbal()
        tcp, web = p.servidores(0, 0)
        threading.Thread(target=tcp.serve_forever, daemon=True).start()
        try:
            s = socket.create_connection(tcp.server_address)
            s.sendall(b'POST / HTTP/1.1\r\nHost: 127.0.0.1:8766\r\nContent-Type: text/plain\r\n\r\n{"pan":1,"tilt":0}\n')
            time.sleep(0.3)
            self.assertEqual((p.pan, p.tilt), (0.0, 0.0))
            s.close()
            c = socket.create_connection(tcp.server_address)  # el cliente de verdad (con saludo) sigue funcionando
            c.sendall((json.dumps({"auth": G.token_control()}) + "\n").encode() + b'{"pan":0.4,"tilt":0}\n')
            self.assertTrue(esperar(lambda: p.pan == 0.4))
            c.close()
        finally:
            tcp.shutdown(); tcp.server_close(); web.server_close()

    def test_dos_puentes_no_comparten_los_puertos(self):
        # En Windows SO_REUSEADDR deja que dos procesos escuchen el mismo puerto: las ordenes del gimbal irian a cualquiera.
        tcp, web = G.PuenteGimbal().servidores(0, 0)
        try:
            for puertos in ((tcp.server_address[1], 0), (0, web.server_address[1])):
                with self.assertRaises(OSError):
                    for s in G.PuenteGimbal().servidores(*puertos):
                        s.server_close()
        finally:
            tcp.server_close(); web.server_close()

    def test_detener_tiene_prioridad_y_se_engancha(self):
        r = Reloj()
        p = G.PuenteGimbal(reloj=r)
        a, b = socket.socketpair()
        b.settimeout(1)
        try:
            p.adjuntar(a, threading.Lock()); p.anunciado({"gimbal": 1}); p.tick()
            b.recv(4096)
            p.orden_director({"pan": 1, "tilt": 1})
            p.detener()
            self.assertEqual(b.recv(12)[:4], struct.pack(">I", G.STOP))  # al tiro, sin esperar el ticker
            p.orden_director({"pan": 1, "tilt": 1})
            r.t += 0.1
            self.assertIsNone(p.tick())  # ni CMD mientras este detenido
            r.t += 0.5
            self.assertEqual(p.tick()[:4], struct.pack(">I", G.STOP))  # se repite
            p.reanudar()
            self.assertEqual(b.recv(4096)[-29:], G.orden_config({"accion": "reanudar"})[-29:])
            r.t += 0.04
            self.assertEqual(p.tick()[:4], struct.pack(">I", G.CMD))
        finally:
            a.close(); b.close()


class IphoneTests(unittest.TestCase):
    def test_seguro_300ms_limite_y_stop(self):
        r = Reloj()
        i = PuenteIphone(reloj=r, max_pan=0.5)
        i.orden(G.CONFIG, b'{"accion":"conectar","nombre":"M0X"}')
        r.t += 0.3; i.tick_ble()
        self.assertEqual(i.estado, "conectado")
        i.orden(G.CMD, G.orden_cmd(1, 0, 1, 0.5)[4:])
        self.assertEqual(i.tick_ble(), G.trama_ble(500, 500))  # limite de velocidad del iPhone
        r.t += 0.31
        self.assertEqual(i.tick_ble(), G.trama_ble(0, 0)); self.assertTrue(i.frenado)
        i.orden(G.CMD, G.orden_cmd(2, 0, 0.2, 0)[4:])
        self.assertFalse(i.tick_ble() == G.trama_ble(0, 0))
        i.orden(G.STOP, G.orden_stop(3, True)[4:])
        self.assertEqual(i.tramas[-1], G.trama_ble(0, 0))
        i.orden(G.CMD, G.orden_cmd(2, 0, 1, 1)[4:])  # vieja, cruzada con el STOP
        i.orden(G.CMD, G.orden_cmd(4, 0, 1, 1)[4:])  # nueva, pero DETENER esta enganchado
        self.assertEqual(i.tick_ble(), G.trama_ble(0, 0))
        i.orden(G.CONFIG, b'{"accion":"reanudar"}')
        i.orden(G.CMD, G.orden_cmd(5, 0, -1, 0)[4:])
        self.assertEqual(i.tick_ble(), G.trama_ble(-500, 0))


class ExtremoTests(unittest.TestCase):
    """Director (8766) -> receptor real -> TCP 'USB' -> iPhone simulado -> gimbal falso, y estado de vuelta."""

    def correr(self, gimbal_app):
        f = IphoneFalso(gimbal=gimbal_app).iniciar()
        u = Ultimo()
        u.gimbal = G.PuenteGimbal()
        tcp, web = u.gimbal.iniciar(0, 0)
        threading.Thread(target=recibir, args=(None, u, ("127.0.0.1", f.puerto)), daemon=True).start()
        return f, u, tcp, web

    def test_extremo_a_extremo(self):
        f, u, tcp, web = self.correr(True)
        try:
            d = socket.create_connection(tcp.server_address, timeout=2)
            d.sendall((json.dumps({"auth": G.token_control()}) + "\n").encode())
            fin = time.monotonic() + 1.2
            while time.monotonic() < fin:  # el Director manda a 20 Hz
                d.sendall(b'{"pan":0.5,"tilt":-0.25,"modo":"suave"}\n')
                time.sleep(0.05)
            self.assertTrue(esperar(lambda: f.puente.tramas and f.puente.tramas[-1] == G.trama_ble(500, -250)))
            c = http.client.HTTPConnection(*web.server_address, timeout=2)
            c.request("GET", "/estado", headers={"Authorization": "Bearer " + G.token_control()}); e = json.loads(c.getresponse().read())
            self.assertTrue(e["conectado"], e); self.assertEqual(e["salida"], "iphone"); self.assertEqual(e["gimbal"], "M0X-SIM")
            self.assertIsNotNone(e["latencia_ms"]); self.assertLess(e["latencia_ms"], 200)
            self.assertGreater(u.n, 5)  # el video sigue entrando por el mismo cable
            c.request("POST", "/detener", headers={"X-Cerritos": "1", "Authorization": "Bearer " + G.token_control()}); c.getresponse().read()
            self.assertTrue(esperar(lambda: f.puente.detenido and f.puente.tramas[-1] == G.trama_ble(0, 0)))
            d.close(); c.close()
            self.assertEqual(f.cortes, [])
        finally:
            u.gimbal.fin = True; tcp.shutdown(); web.shutdown(); tcp.server_close(); web.server_close(); f.cerrar()

    def test_app_antigua_no_recibe_ordenes_de_gimbal(self):
        f, u, tcp, web = self.correr(False)
        try:
            d = socket.create_connection(tcp.server_address, timeout=2)
            d.sendall((json.dumps({"auth": G.token_control()}) + "\n").encode())
            for _ in range(10):
                d.sendall(b'{"pan":1,"tilt":0}\n'); time.sleep(0.05)
            self.assertTrue(esperar(lambda: u.n > 5))
            self.assertFalse(any(cod >= G.CMD for cod, _ in f.ordenes))
            self.assertEqual(f.cortes, [])
            self.assertIn("actualiza", u.gimbal.resumen()["bluetooth"])
            d.close()
        finally:
            u.gimbal.fin = True; tcp.shutdown(); web.shutdown(); tcp.server_close(); web.server_close(); f.cerrar()


if __name__ == "__main__":
    unittest.main()
