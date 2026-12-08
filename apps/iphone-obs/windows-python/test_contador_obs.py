"""El receptor cuenta los OBS que leen /stream.mjpg (el Director recarga la fuente si hay imagen y nadie la lee)."""
import threading, time, unittest, urllib.request
import recibir_iphone as r


class ContadorOBS(unittest.TestCase):
    def test_cuenta_solo_obs_y_descuenta_al_cerrar(self):
        u = r.Ultimo(); u.vigente = lambda: b"jpeg"
        srv = r.crear_servidor(u, 0); threading.Thread(target=srv.serve_forever, daemon=True).start()
        vivo = [True]
        def mover():
            while vivo[0]:
                with u.cond:
                    u.n += 1; u.hora = time.monotonic(); u.cond.notify_all()
                time.sleep(.01)
        threading.Thread(target=mover, daemon=True).start()
        def abrir(agente):
            return urllib.request.urlopen(urllib.request.Request(
                "http://127.0.0.1:%d/stream.mjpg" % srv.server_address[1], headers={"User-Agent": agente}), timeout=5)
        def esperar(n):
            fin = time.time() + 4
            while u.obs != n and time.time() < fin:
                time.sleep(.02)
            self.assertEqual(u.obs, n)
        try:
            otro = abrir("Lavf/61"); otro.read(10); self.assertEqual(u.obs, 0)
            obs = abrir("Mozilla/5.0 Chrome/127 OBS/31.0.0"); obs.read(10); esperar(1)
            obs.close(); esperar(0); otro.close()
        finally:
            vivo[0] = False; srv.shutdown(); srv.server_close()


if __name__ == "__main__":
    unittest.main()
