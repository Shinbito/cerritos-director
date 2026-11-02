"""Receptor (Windows y Mac): video del iPhone (app Cerritos Camera, protocolo CCAM v1) por cable USB -> OBS.

No necesita compilar nada ni el SDK de OBS: habla con el servicio de Apple (usbmux, 127.0.0.1:27015, el mismo que usa
iTunes / Apple Devices), abre el puerto 2345 de la app del iPhone y publica la imagen como MJPEG en este PC.
Hace lo mismo que el plugin C++ de ../obs-windows, sin compilar nada (sirve con OBS 25). En el Mac el servicio de
Apple es el socket /var/run/usbmuxd (viene con macOS); se usa solo.

Uso (con el venv del proyecto):
  python recibir_iphone.py --listar                 -> iPhones conectados por USB (UDID)
  python recibir_iphone.py [--udid UDID] [--puerto 8090]
En OBS: fuente "Navegador" con URL http://127.0.0.1:8090/  (o "Fuente multimedia" desmarcando "archivo local" y
poniendo http://127.0.0.1:8090/stream.mjpg). Ver tambien http://127.0.0.1:8090/foto.jpg (ultimo cuadro).
Varios iPhones: una copia del programa por iPhone, cada una con su --udid y otro --puerto.
Grabacion en el iPhone desde el PC (lo usa el panel del gimbal): POST /grabar y /detener con el encabezado
"X-Cerritos: 1"; GET /estado -> {"conectado", "grabando", "fps", "estado"}.
"""
import argparse, json, os, plistlib, socket, struct, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

USBMUX = ("127.0.0.1", 27015)          # Windows (Apple Devices / iTunes)
USBMUX_MAC = "/var/run/usbmuxd"         # macOS
PUERTO_APP = 2345
MAX_JPEG = 8 << 20


def _recibir(s, n):
    """Lee exactamente n bytes (USB puede partir cualquier mensaje en varios pedazos)."""
    datos = bytearray()
    while len(datos) < n:
        parte = s.recv(n - len(datos))
        if not parte:
            raise ConnectionError("se corto la conexion")
        datos += parte
    return bytes(datos)


def _usbmux(s, mensaje, tag=1):
    """Mensaje plist v1 de usbmux: cabecera LE (largo total, version 1, tipo 8 = plist, tag) + XML."""
    cuerpo = plistlib.dumps(dict(mensaje, ClientVersionString="cerritos-recibir", ProgName="cerritos-recibir"))
    s.sendall(struct.pack("<IIII", 16 + len(cuerpo), 1, 8, tag) + cuerpo)
    largo, _version, _tipo, _tag = struct.unpack("<IIII", _recibir(s, 16))
    if largo < 16 or largo > (1 << 20):
        raise ValueError(f"respuesta usbmux invalida ({largo} bytes)")
    return plistlib.loads(_recibir(s, largo - 16))


def _abrir_usbmux():
    if sys.platform == "darwin" or (hasattr(socket, "AF_UNIX") and os.path.exists(USBMUX_MAC)):
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        s.settimeout(5)
        s.connect(USBMUX_MAC)
        return s
    return socket.create_connection(USBMUX, timeout=5)


def listar():
    """[(DeviceID, UDID)] de los iPhones conectados por USB (se ignoran los de Wi-Fi)."""
    with _abrir_usbmux() as s:
        r = _usbmux(s, {"MessageType": "ListDevices"})
    salida = []
    for d in r.get("DeviceList", []):
        p = d.get("Properties", {})
        if p.get("ConnectionType") == "USB":
            salida.append((d.get("DeviceID") or p.get("DeviceID"), p.get("SerialNumber", "?")))
    return salida


def conectar(device_id):
    """Tunel TCP al puerto 2345 del iPhone. El puerto va en orden de red dentro del plist (htons)."""
    s = _abrir_usbmux()
    r = _usbmux(s, {"MessageType": "Connect", "DeviceID": device_id, "PortNumber": socket.htons(PUERTO_APP)})
    if r.get("Number", r.get("Result", 1)) != 0:
        s.close()
        raise ConnectionError(f"el iPhone rechazo la conexion (codigo {r.get('Number')}): abre Cerritos Camera y pulsa Iniciar")
    s.settimeout(5)
    return s


ORDEN = {"grabar": 0xC0DE0001, "detener": 0xC0DE0002}  # mismo canal que el ACK (ver protocol/CCAM-v1.md)
VIEJO_S = 2.0  # sin cuadros nuevos por mas de esto = camara cortada (no se sirve la imagen congelada)


class Ultimo:
    """Ultimo JPEG recibido; los clientes HTTP esperan al siguiente con una condicion."""
    def __init__(self):
        self.jpeg, self.n, self.cond, self.estado, self.hora = None, 0, threading.Condition(), "esperando iPhone", 0.0
        self.grabando, self.orden, self.fps, self._cuenta, self._seg = False, None, 0, 0, time.monotonic()

    def poner(self, jpeg, grabando):
        with self.cond:
            self.jpeg, self.n, self.hora, self.grabando = jpeg, self.n + 1, time.monotonic(), grabando
            self._cuenta += 1
            if self.hora - self._seg >= 1:
                self.fps, self._cuenta, self._seg = self._cuenta, 0, self.hora
            self.cond.notify_all()

    def vigente(self):
        return self.jpeg if self.jpeg and time.monotonic() - self.hora <= VIEJO_S else None


def device_id_de(udid):
    """El DeviceID cambia cada vez que el iPhone se reconecta (o se reinstala la app): se busca de nuevo por UDID."""
    return next((d for d, u in listar() if u == udid), None)


def recibir(udid, ultimo):
    """CCAM v1: cabecera BE de 24 bytes ('CCAM', version, flags, largo cabecera, largo JPEG, secuencia, reloj iPhone)
    + JPEG. Tras cada cuadro se devuelve la secuencia (uint32 BE) como ACK; sin ACK el iPhone no manda el siguiente."""
    while True:
        s = None
        try:
            device_id = device_id_de(udid)
            if device_id is None:
                raise ConnectionError("el iPhone no esta conectado por USB")
            s = conectar(device_id)
            ultimo.estado = "recibiendo"
            print("conectado al iPhone", flush=True)
            while True:
                magia, version, flags, largo_cab, largo, secuencia, _reloj = struct.unpack(">4sBBHIIQ", _recibir(s, 24))
                if magia != b"CCAM" or version != 1 or largo_cab != 24 or not 0 < largo <= MAX_JPEG:
                    raise ValueError("cabecera CCAM invalida")
                jpeg = _recibir(s, largo)
                if jpeg[:2] != b"\xff\xd8":
                    raise ValueError("el cuadro no es JPEG")
                ultimo.poner(jpeg, bool(flags & 1))
                s.sendall(struct.pack(">I", secuencia))
                orden, ultimo.orden = ultimo.orden, None  # la orden del panel viaja despues del ACK
                if orden:
                    s.sendall(struct.pack(">I", ORDEN[orden]))
        except Exception as e:  # el iPhone se desconecto, la app se cerro, etc.: reintentar
            ultimo.estado = f"reconectando: {e}"
            print(ultimo.estado, flush=True)
            try:
                if s:
                    s.close()
            except Exception:
                pass
            time.sleep(1.5)


PAGINA = b"""<!doctype html><html><body style="margin:0;background:#000;overflow:hidden">
<img src="/stream.mjpg" style="width:100vw;height:100vh;object-fit:contain"></body></html>"""


def servidor(ultimo, puerto):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _json(self, datos, codigo=200):
            cuerpo = json.dumps(datos).encode()
            self.send_response(codigo); self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(cuerpo))); self.end_headers(); self.wfile.write(cuerpo)

        def do_POST(self):
            orden = self.path.strip("/").split("?")[0]
            # el encabezado propio impide que una pagina web cualquiera mande ordenes a este receptor
            if orden not in ORDEN or self.headers.get("X-Cerritos") != "1":
                self.send_error(403); return
            if not ultimo.vigente():
                self._json({"ok": False, "error": "el iPhone no esta enviando imagen"}, 409); return
            ultimo.orden = orden
            self._json({"ok": True, "orden": orden})

        def do_GET(self):
            if self.path.startswith("/estado"):
                self._json({"conectado": bool(ultimo.vigente()), "grabando": ultimo.grabando and bool(ultimo.vigente()),
                            "fps": ultimo.fps if ultimo.vigente() else 0, "estado": ultimo.estado})
                return
            if self.path.startswith("/foto.jpg"):
                jpeg = ultimo.vigente()
                if not jpeg:
                    self.send_error(503, ultimo.estado)
                    return
                self.send_response(200); self.send_header("Content-Type", "image/jpeg"); self.end_headers()
                self.wfile.write(jpeg)
            elif self.path.startswith("/stream.mjpg"):
                self.send_response(200)
                self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=cuadro")
                self.send_header("Cache-Control", "no-store"); self.end_headers()
                visto = -1
                # Sin acumulacion: con el buffer de envio TCP por defecto (se autoajusta a varios MB) los cuadros se
                # encolaban si el cliente (OBS/navegador/ffmpeg) leia mas lento y el retraso crecia todo el partido.
                # Con un buffer chico el write se bloquea apenas el cliente se atrasa y al volver se manda el ULTIMO
                # cuadro (los intermedios se saltan): el retraso queda acotado a ~1 cuadro.
                try:
                    self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 256 * 1024)
                    self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                except OSError:
                    pass
                try:
                    while True:
                        with ultimo.cond:
                            ultimo.cond.wait_for(lambda: ultimo.n != visto, timeout=5)
                            jpeg, visto = ultimo.jpeg, ultimo.n
                        if jpeg:
                            self.wfile.write(b"--cuadro\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n" % len(jpeg)
                                             + jpeg + b"\r\n")
                except (ConnectionError, OSError):
                    pass  # OBS cerro la fuente
            else:
                self.send_response(200); self.send_header("Content-Type", "text/html"); self.end_headers()
                self.wfile.write(PAGINA)

    # solo en este PC (127.0.0.1): no se publica la camara en la red
    ThreadingHTTPServer(("127.0.0.1", puerto), H).serve_forever()


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--listar", action="store_true")
    p.add_argument("--udid")
    p.add_argument("--puerto", type=int, default=8090)
    a = p.parse_args()
    try:
        equipos = listar()
    except OSError:
        raise SystemExit("No responde el servicio de Apple (usbmux): en Windows instala Apple Devices o iTunes; en el Mac viene incluido.")
    if a.listar:
        print("\n".join(f"{u}  (DeviceID {d})" for d, u in equipos) or "Ningun iPhone por USB. Desbloquealo y acepta 'Confiar'.")
        return
    elegido = [x for x in equipos if not a.udid or x[1] == a.udid]
    if not elegido:
        raise SystemExit("No encuentro ese iPhone por USB. Usa --listar.")
    _device_id, udid = elegido[0]
    ultimo = Ultimo()
    threading.Thread(target=recibir, args=(udid, ultimo), daemon=True).start()
    print(f"iPhone {udid}. En OBS: fuente Navegador -> http://127.0.0.1:{a.puerto}/   (Ctrl+C para salir)", flush=True)
    servidor(ultimo, a.puerto)


if __name__ == "__main__":
    main()
