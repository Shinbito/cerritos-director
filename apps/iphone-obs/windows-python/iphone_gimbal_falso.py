"""iPhone simulado con el puente del gimbal (CCAM-GIMBAL.md), sin hardware ni PyAV: como obs-falso.mjs, para probar.

Hace lo que hara Cerritos Cámara: JPEG CCAM v1 con APP15 {"codecs":[],"gimbal":1}, ventana de 3 ACK, lee las
ordenes del canal de ACK (todas, con sus largos), y un gimbal TOKQI falso que recibe tramas 01 09 06 48 06 01 X Y CS
a 20 Hz con el seguro de 300 ms, el limite de velocidad y DETENER enganchado. Manda gimbal_estado (CCGM) a 5 Hz.
Es la implementacion de referencia del lado iPhone (ver protocol/TAREA_IPHONE_GIMBAL.md).

  python iphone_gimbal_falso.py --puerto 23460            (y en otra consola:)
  python recibir_iphone.py --directo 127.0.0.1:23460 --gimbal --puerto 8090
  luego el Director (main.mjs --gimbal) o prueba_gimbal.mjs escriben en 8766 como siempre; ver 8767/estado.
  --sin-gimbal: app antigua (no anuncia el puente; si le llega una orden desconocida corta, como la app real).
"""
import argparse, json, socket, struct, threading, time
import ccam_gimbal as G

JPEG = b"\xff\xd8\xff\xd9"
LARGOS = {0xC0DE0001: 0, 0xC0DE0002: 0, 0xC0DE0003: 8, 0xC0DE0004: 4, 0xC0DE0005: 4, 0xC0DE0006: 4, 0xC0DE0007: 4,
          G.CMD: 16, G.STOP: 8}
SEGURO_S = 0.300   # sin CMD en 300 ms -> quieto
BLE_HZ = 20
ESTADO_HZ = 5


def jpeg_anuncio(gimbal):
    j = json.dumps({"codecs": [], "gimbal": 1} if gimbal else {"codecs": []}).encode()
    return b"\xff\xd8\xff\xef" + struct.pack(">H", 7 + len(j)) + b"CCAM2" + j + JPEG[2:]


def _leer(s, n):
    datos = bytearray()
    while len(datos) < n:
        parte = s.recv(n - len(datos))
        if not parte:
            raise ConnectionError("cerrado")
        datos += parte
    return bytes(datos)


class PuenteIphone:
    """Logica del iPhone (sin red): ordenes -> velocidad vigente -> trama BLE cada 50 ms. reloj en segundos."""

    def __init__(self, reloj=time.monotonic, max_pan=1.0, max_tilt=1.0):
        self.reloj = reloj
        self.max_pan, self.max_tilt = max_pan, max_tilt
        self.pan = self.tilt = 0          # milesimas
        self.ultimo_seq, self.hora_seq, self.hora_cmd = 0, -1e9, -1e9
        self.stop_seq = None
        self.detenido = self.frenado = False
        self.estado, self.nombre, self.hora_conectar = "apagado", None, None
        self.tramas = []                  # lo que "salio" por Bluetooth
        self.activo = False               # recibio alguna orden del gimbal en esta conexion

    @staticmethod
    def _posterior(a, b):  # a mas nuevo que b (con wrap)
        return 0 < ((a - b) & 0xffffffff) < 0x80000000

    def orden(self, codigo, cuerpo):
        ahora = self.reloj()
        self.activo = True
        if codigo == G.CMD:
            seq, _t, pan, tilt, _modo, _flags, _res = struct.unpack(">IIhhBBH", cuerpo)
            if self.stop_seq is not None and not self._posterior(seq, self.stop_seq):
                return  # orden vieja que se cruzo con un STOP
            if self.ultimo_seq and not self._posterior(seq, self.ultimo_seq):
                return
            self.ultimo_seq, self.hora_seq, self.hora_cmd = seq, ahora, ahora
            if not self.detenido:
                lp, lt = round(self.max_pan * 1000), round(self.max_tilt * 1000)
                self.pan, self.tilt = max(-lp, min(lp, pan)), max(-lt, min(lt, tilt))
        elif codigo == G.STOP:
            seq, motivo = struct.unpack(">II", cuerpo)
            self.stop_seq, self.ultimo_seq, self.hora_seq = seq, seq, ahora
            self.detenido = self.detenido or motivo == 1
            self.pan = self.tilt = 0
            self.escribir_ble(prioridad=True)  # prioridad: no espera al ticker
        elif codigo == G.CONFIG:
            datos = json.loads(cuerpo)
            accion = datos.get("accion")
            if accion == "conectar" and self.estado in ("apagado", "error"):
                self.estado, self.hora_conectar = "buscando", ahora
                self.nombre = None
            elif accion == "desconectar":
                self.estado, self.nombre, self.pan, self.tilt = "apagado", None, 0, 0
            elif accion == "reanudar":
                self.detenido = False

    def boton_detener(self):
        """Boton DETENER en la pantalla del iPhone: igual que STOP motivo 1."""
        self.detenido, self.pan, self.tilt = True, 0, 0
        self.escribir_ble(prioridad=True)

    def escribir_ble(self, prioridad=False):
        if self.estado != "conectado":
            return None
        vigente = self.reloj() - self.hora_cmd <= SEGURO_S
        self.frenado = not vigente
        pan, tilt = (self.pan, self.tilt) if vigente and not self.detenido else (0, 0)
        t = G.trama_ble(pan, tilt)
        self.tramas.append(t)
        return t

    def tick_ble(self):
        if self.estado == "buscando" and self.reloj() - self.hora_conectar >= 0.2:
            self.estado, self.nombre = "conectado", "M0X-SIM"
        return self.escribir_ble()

    def estado_json(self):
        return {"conectado": self.estado == "conectado", "estado": self.estado, "nombre": self.nombre,
                "bateria": None, "ultimo_seq": self.ultimo_seq,
                "retenido_ms": round(max(0.0, self.reloj() - self.hora_seq) * 1000, 2) if self.ultimo_seq else 0,
                "frenado": self.frenado, "detenido": self.detenido, "ble_hz": BLE_HZ, "rtt_ms": None, "error": None,
                "modo_app": "puente", "autonomo_activo": False}


class IphoneFalso:
    def __init__(self, puerto=0, gimbal=True, fps=30):
        self.gimbal, self.fps = gimbal, fps
        self.srv = socket.create_server(("127.0.0.1", puerto))
        self.puerto = self.srv.getsockname()[1]
        self.puente = PuenteIphone()
        self.lock = threading.Lock()   # un solo escritor hacia el PC
        self.ordenes = []              # (codigo, cuerpo) recibidas
        self.cortes = []
        self.fin = False

    def iniciar(self):
        threading.Thread(target=self._aceptar, daemon=True).start()
        return self

    def cerrar(self):
        self.fin = True
        self.srv.close()

    def _aceptar(self):
        while not self.fin:
            try:
                c, _ = self.srv.accept()
            except OSError:
                return
            self.puente = PuenteIphone()
            try:
                self._sesion(c)
            except (OSError, ConnectionError, ValueError) as e:
                self.cortes.append(str(e))
            finally:
                c.close()
                self.puente.pan = self.puente.tilt = 0  # USB cortado: el gimbal se queda quieto

    def _sesion(self, c):
        c.settimeout(5)
        pendientes, sesion_viva = [], [True]
        cond = threading.Condition()

        def enviar(b):
            with self.lock:
                c.sendall(b)

        def lector():
            try:
                while True:
                    v = struct.unpack(">I", _leer(c, 4))[0]
                    if v == G.CONFIG:
                        n = struct.unpack(">I", _leer(c, 4))[0]
                        if not 0 < n <= G.MAX_CONFIG:
                            raise ValueError("config invalida")
                        cuerpo = _leer(c, n)
                    elif v in LARGOS and (self.gimbal or v < G.CMD):
                        cuerpo = _leer(c, LARGOS[v])
                    else:
                        with cond:
                            if not pendientes or pendientes[0] != v:
                                raise ValueError(f"ACK inesperado {v:#x}")  # como la app: corta el enlace
                            pendientes.pop(0)
                            cond.notify_all()
                        continue
                    self.ordenes.append((v, cuerpo))
                    if v >= G.CMD:
                        with self.lock:
                            self.puente.orden(v, cuerpo)
            except (OSError, ConnectionError, ValueError, struct.error) as e:
                self.cortes.append(str(e))
            finally:
                sesion_viva[0] = False
                with cond:
                    cond.notify_all()

        threading.Thread(target=lector, daemon=True).start()
        seq, t_ble, t_estado = 0, 0.0, 0.0
        jpeg = jpeg_anuncio(self.gimbal)
        while sesion_viva[0] and not self.fin:
            ahora = time.monotonic()
            with cond:
                if len(pendientes) < 3:
                    seq += 1
                    pendientes.append(seq)
                    paquete = struct.pack(">4sBBHIIQ", b"CCAM", 1, 0, 24, len(jpeg), seq, int(ahora * 1e9)) + jpeg
                else:
                    paquete = None
            if paquete:
                enviar(paquete)
            if self.gimbal and ahora - t_ble >= 1 / BLE_HZ:
                t_ble = ahora
                with self.lock:
                    self.puente.tick_ble()
            if self.gimbal and self.puente.activo and ahora - t_estado >= 1 / ESTADO_HZ:
                t_estado = ahora
                with self.lock:
                    datos = self.puente.estado_json()
                    c.sendall(G.mensaje_estado(datos["ultimo_seq"], datos, int(ahora * 1e9)))
            time.sleep(min(1 / self.fps, 1 / BLE_HZ) / 2)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--puerto", type=int, default=23460)
    p.add_argument("--sin-gimbal", action="store_true")
    a = p.parse_args()
    f = IphoneFalso(a.puerto, gimbal=not a.sin_gimbal).iniciar()
    print(f"iPhone simulado (gimbal {'no' if a.sin_gimbal else 'si'}) en 127.0.0.1:{f.puerto}", flush=True)
    try:
        while True:
            time.sleep(2)
            u = f.puente
            print(json.dumps({"estado": u.estado, "pan": u.pan, "tilt": u.tilt, "frenado": u.frenado,
                              "detenido": u.detenido, "tramas": len(u.tramas),
                              "ultima": u.tramas[-1].hex() if u.tramas else None}), flush=True)
    except KeyboardInterrupt:
        f.cerrar()


if __name__ == "__main__":
    main()
