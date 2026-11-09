"""Gimbal TOKQI via el iPhone (protocol/CCAM-GIMBAL.md): el Director calcula, el iPhone solo reenvia por Bluetooth.

El PC de transmision no tiene Bluetooth que funcione. En vez de gimbal_ble.py, el receptor del iPhone que lleva el
gimbal (recibir_iphone.py --gimbal) abre los MISMOS puertos que gimbal_ble.py / la app TOKQI del Mac:
  127.0.0.1:8766  lineas JSON {"pan": -1..1, "tilt": -1..1, "modo"?: "preciso"|...}  (main.mjs, prueba_gimbal.mjs)
  127.0.0.1:8767  GET /estado (mismos campos bluetooth/gimbal/listo + salida, latencia_ms...), POST /detener, /reanudar
y manda las ordenes por el cable USB (canal de ACK de CCAM) al iPhone, que las escribe al gimbal con su Bluetooth.
El Director no cambia: sigue escribiendo en 8766.
"""
import json, math, os, re, socket, socketserver, struct, threading, time
from collections import OrderedDict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

CMD, STOP, CONFIG = 0xC0DE0008, 0xC0DE0009, 0xC0DE000A
RESERVADAS = (0xC0DE0001, 0xC0DE000F)  # el iPhone nuevo nunca usa estas secuencias de cuadro
MAGIA_ESTADO = b"CCGM"
MAX_ESTADO = 4096
MAX_CONFIG = 1024
MODOS = {"": 0, "preciso": 1, "suave": 2, "camara_fija": 3, "calibrando": 4, "manual": 5}
HZ = 25                 # ordenes por USB por segundo (objetivo del protocolo: 20-30)
VENCE_DIRECTOR_S = 0.65  # igual que gimbal_ble.py: si el Director calla, se manda quieto
REPITE_STOP_S = 0.5      # DETENER enganchado se repite (por si el iPhone se reconecto)
ESTADO_VIEJO_S = 1.5     # sin gimbal_estado del iPhone en este tiempo = "sin respuesta"
ESCALA_PAN, ESCALA_TILT = 24, 18  # GimbalProtocol.swift / AutomationBridge.swift / gimbal_ble.py
WINDOWS = os.name == "nt"
# Una pagina web puede hacer fetch POST a 127.0.0.1:8766 (texto plano, sin preflight): su cuerpo llegaria como
# lineas JSON y moveria el gimbal. Los clientes de verdad (Director, Cerritos Camara) solo mandan lineas "{...}".
PEDIDO_HTTP = re.compile(rb"^[A-Z]{3,10} \S+ HTTP/\d")


def es_pedido_http(linea):
    return bool(PEDIDO_HTTP.match(linea.lstrip()))


def milli(v):
    v = float(v)
    return round(max(-1.0, min(1.0, v)) * 1000) if math.isfinite(v) else 0


def orden_cmd(seq, t_ms, pan, tilt, modo=""):
    """0xC0DE0008 + 16 bytes: seq u32, t_ms u32, pan i16 milesimas, tilt i16, modo u8, flags u8 (0), reservado u16 (0)."""
    return struct.pack(">IIIhhBBH", CMD, seq & 0xffffffff, int(t_ms) & 0xffffffff, milli(pan), milli(tilt),
                       MODOS.get(modo or "", 0), 0, 0)


def orden_stop(seq, enganchar):
    """0xC0DE0009 + seq u32 + motivo u32: 0 = quieto ya (la proxima CMD posterior sigue), 1 = DETENER enganchado."""
    return struct.pack(">III", STOP, seq & 0xffffffff, 1 if enganchar else 0)


def orden_config(datos):
    """0xC0DE000A + largo u32 + JSON UTF-8 (1..1024)."""
    j = json.dumps(datos, separators=(",", ":")).encode()
    if not 0 < len(j) <= MAX_CONFIG:
        raise ValueError("config del gimbal: JSON de 1 a 1024 bytes")
    return struct.pack(">II", CONFIG, len(j)) + j


def trama_ble(pan_milli, tilt_milli):
    """Lo que el iPhone escribe en FFE1 (referencia para el iPhone simulado y los vectores de prueba)."""
    x = 128 + int(max(-1000, min(1000, pan_milli)) / 1000 * ESCALA_PAN)
    y = 128 + int(max(-1000, min(1000, tilt_milli)) / 1000 * ESCALA_TILT)
    cs = ((0x06 ^ 0x01 ^ x ^ y) + x) & 0xFF
    return bytes([0x01, 0x09, 0x06, 0x48, 0x06, 0x01, x, y, cs])


def leer_mensaje_estado(cabecera, cuerpo_de):
    """cabecera: tupla ">4sBBHIIQ" ya leida con magia CCGM. cuerpo_de(n) lee n bytes. Devuelve (seq, datos)."""
    _magia, version, tipo, largo_cab, largo, seq, _uptime = cabecera
    if version != 1 or largo_cab != 24 or not 0 < largo <= MAX_ESTADO:
        raise ValueError("mensaje CCGM invalido")
    cuerpo = cuerpo_de(largo)
    if tipo != 1:
        return seq, None  # tipos futuros: se ignoran sin cortar el video
    try:
        datos = json.loads(cuerpo)
    except (ValueError, UnicodeError):
        raise ValueError("gimbal_estado: JSON invalido")
    if not isinstance(datos, dict):
        raise ValueError("gimbal_estado: se esperaba un objeto")
    return seq, datos


def mensaje_estado(seq, datos, uptime_ns=0):
    """Lo que manda el iPhone (para el simulado y las pruebas)."""
    j = json.dumps(datos, separators=(",", ":")).encode()
    return struct.pack(">4sBBHIIQ", MAGIA_ESTADO, 1, 1, 24, len(j), seq & 0xffffffff, uptime_ns) + j


class PuenteGimbal:
    """Estado del gimbal via iPhone. Hilos: el de recepcion USB (adjuntar/soltar/estado_iphone), el ticker de 25 Hz,
    y los servidores 8766/8767. Toda escritura al socket pasa por el candado del enlace (no se intercala con los ACK)."""

    def __init__(self, nombre="M0X", reloj=time.monotonic, vence_s=VENCE_DIRECTOR_S):
        self.nombre, self.reloj = nombre, reloj
        # s sin orden en 8766 antes de mandar quieto (Cerritos Cámara del PC pide 0,3 = el seguro del iPhone)
        self.vence_s = max(0.1, min(2.0, float(vence_s))) if math.isfinite(float(vence_s)) else VENCE_DIRECTOR_S
        self.mutex = threading.Lock()
        self.pan = self.tilt = 0.0
        self.modo, self.ultima = "", -1e9
        self.seq = 0
        self.enviados = OrderedDict()   # seq -> hora de envio (para el eco)
        self.rtt = deque(maxlen=50)
        self.enlace = None              # (socket, candado) mientras hay conexion USB
        self.capacidad = False          # el iPhone anuncio "gimbal" en APP15
        self.configurado = False
        self.detenido = False           # DETENER enganchado desde el PC
        self.ultimo_stop = -1e9
        self.iphone, self.hora_iphone, self.eco = {}, -1e9, None
        self.enviadas = 0
        self.escala = None              # (pan, tilt) pedida desde el PC: se manda al conectar y al cambiar
        self.fin = False

    # ---- lado USB ----
    def adjuntar(self, sock, candado):
        with self.mutex:
            self.enlace, self.capacidad, self.configurado = (sock, candado), False, False
            self.iphone, self.hora_iphone = {}, -1e9
            self.enviados.clear()

    def soltar(self):
        with self.mutex:
            self.enlace, self.capacidad, self.configurado = None, False, False

    def anunciado(self, meta):
        """APP15 del iPhone: {"gimbal": 1} = la app sabe reenviar al gimbal."""
        if isinstance(meta, dict) and meta.get("gimbal") == 1:
            with self.mutex:
                self.capacidad = True

    def _enviar(self, datos):
        enlace = self.enlace
        if not enlace:
            return False
        sock, candado = enlace
        with candado:
            sock.sendall(datos)
        return True

    def _sig_seq(self):
        self.seq = (self.seq + 1) & 0xffffffff
        return self.seq

    def tick(self):
        """Una vuelta del ticker: config al conectar, luego CMD (o STOP si esta DETENIDO). Errores de socket: el hilo
        de recepcion los ve en su proximo recv y reconecta."""
        with self.mutex:
            if not self.enlace or not self.capacidad:
                return None
            ahora = self.reloj()
            paquete = b""
            if not self.configurado:
                self.configurado = True
                paquete += orden_config({"accion": "conectar", "nombre": self.nombre})
                if self.escala:
                    paquete += orden_config({"accion": "escala", "pan": self.escala[0], "tilt": self.escala[1]})
                if self.detenido:
                    self.ultimo_stop = -1e9
            if self.detenido and ahora - self.ultimo_stop < REPITE_STOP_S:
                return None
            seq = self._sig_seq()
            if self.detenido:
                self.ultimo_stop = ahora
                paquete += orden_stop(seq, True)
            else:
                vigente = ahora - self.ultima <= self.vence_s
                pan, tilt = (self.pan, self.tilt) if vigente else (0.0, 0.0)
                paquete += orden_cmd(seq, ahora * 1000, pan, tilt, self.modo if vigente else "")
            self.enviados[seq] = ahora
            while len(self.enviados) > 256:
                self.enviados.popitem(last=False)
            self.enviadas += 1
        self._enviar(paquete)
        return paquete

    def estado_iphone(self, seq_eco, datos):
        if datos is None:
            return
        with self.mutex:
            ahora = self.reloj()
            self.iphone, self.hora_iphone = datos, ahora
            eco = datos.get("ultimo_seq", seq_eco)
            enviado = self.enviados.get(eco) if isinstance(eco, int) else None
            if enviado is not None and eco != self.eco:
                retenido = datos.get("retenido_ms", 0)
                retenido = retenido if isinstance(retenido, (int, float)) and math.isfinite(retenido) and retenido >= 0 else 0
                self.rtt.append(max(0.0, (ahora - enviado) * 1000 - retenido))
            self.eco = eco

    # ---- lado Director (8766) y botones ----
    def orden_director(self, o):
        pan, tilt = float(o["pan"]), float(o["tilt"])
        if not (math.isfinite(pan) and math.isfinite(tilt)):
            raise ValueError("pan/tilt no finitos")
        with self.mutex:
            self.pan, self.tilt = max(-1.0, min(1.0, pan)), max(-1.0, min(1.0, tilt))
            modo = o.get("modo")
            self.modo = modo if modo in MODOS else ""
            self.ultima = self.reloj()

    def director_se_fue(self):
        with self.mutex:
            self.pan = self.tilt = 0.0
            self.ultima = -1e9

    def detener(self):
        """Prioridad: se manda STOP al tiro (sin esperar el ticker) y no se mandan mas CMD hasta reanudar()."""
        with self.mutex:
            self.detenido, self.pan, self.tilt = True, 0.0, 0.0
            if not self.enlace or not self.capacidad:
                return
            self.ultimo_stop = self.reloj()
            seq = self._sig_seq()
            self.enviados[seq] = self.ultimo_stop
            paquete = orden_stop(seq, True)
        self._enviar(paquete)

    def reanudar(self):
        with self.mutex:
            self.detenido = False
            listo = self.enlace and self.capacidad
        if listo:
            self._enviar(orden_config({"accion": "reanudar"}))

    def fijar_escala(self, pan, tilt):
        """Velocidad maxima del stick en el iPhone (gimbal_config "escala", 1..100; probada 24/18). Se recuerda."""
        def lim(v, d):
            try:
                v = float(v)
            except (TypeError, ValueError):
                return d
            return max(1.0, min(100.0, v)) if math.isfinite(v) else d
        with self.mutex:
            p, t = lim(pan, ESCALA_PAN), lim(tilt, ESCALA_TILT)
            self.escala = (p, t)
            listo = self.enlace and self.capacidad and self.configurado
        if listo:
            self._enviar(orden_config({"accion": "escala", "pan": p, "tilt": t}))
        return p, t

    def resumen(self):
        with self.mutex:
            ahora = self.reloj()
            fresco = ahora - self.hora_iphone <= ESTADO_VIEJO_S
            i = self.iphone if fresco else {}
            conectado = bool(self.enlace and self.capacidad and fresco and i.get("conectado"))
            rtt = sorted(self.rtt)
            if not self.enlace:
                texto = "iPhone del gimbal sin conexion USB"
            elif not self.capacidad:
                texto = "la app del iPhone no trae el puente del gimbal (actualiza Cerritos Cámara)"
            elif not fresco:
                texto = "esperando estado del gimbal desde el iPhone"
            elif self.detenido or i.get("detenido"):
                texto = "DETENIDO (pulsa reanudar)"
            elif conectado:
                texto = "conectado via iPhone"
            else:
                texto = "iPhone: " + str(i.get("estado") or "buscando gimbal")
            return {"salida": "iphone", "bluetooth": texto, "gimbal": i.get("nombre"),
                    "listo": conectado and not self.detenido, "conectado": conectado, "usb": bool(self.enlace),
                    "capacidad": self.capacidad, "detenido": self.detenido or bool(i.get("detenido")),
                    "frenado": bool(i.get("frenado")), "bateria": i.get("bateria"), "error": i.get("error"),
                    "pan": self.pan, "tilt": self.tilt, "modo": self.modo or None,
                    "latencia_ms": round(rtt[len(rtt) // 2], 1) if rtt else None,
                    "latencia_p95_ms": round(rtt[min(len(rtt) - 1, int(len(rtt) * .95))], 1) if rtt else None,
                    "rtt_ble_ms": i.get("rtt_ms"), "ultimo_seq": self.seq, "eco_seq": self.eco,
                    "ordenes_enviadas": self.enviadas, "ble_hz": i.get("ble_hz"),
                    "escala_pan": i.get("escala_pan"), "escala_tilt": i.get("escala_tilt"),
                    "escala_pedida": list(self.escala) if self.escala else None}

    # ---- hilos ----
    def ticker(self):
        periodo = 1 / HZ
        siguiente = time.perf_counter()
        while not self.fin:
            try:
                self.tick()
            except OSError:
                pass  # el hilo de recepcion detecta el corte y reconecta
            siguiente += periodo
            espera = siguiente - time.perf_counter()
            if espera < -periodo:
                siguiente = time.perf_counter()
            else:
                time.sleep(max(0, espera))

    def servidores(self, puerto_ordenes=8766, puerto_estado=8767):
        """Devuelve (tcp, http) ya escuchando en 127.0.0.1 (puerto 0 = libre, para pruebas)."""
        puente = self

        class Ordenes(socketserver.StreamRequestHandler):
            def handle(self):
                try:
                    for linea in self.rfile:
                        if len(linea) > 4096 or es_pedido_http(linea):
                            break
                        try:
                            puente.orden_director(json.loads(linea))
                        except (ValueError, KeyError, TypeError):
                            pass
                except OSError:
                    pass
                finally:
                    puente.director_se_fue()

        class Estado(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _json(self, datos, codigo=200):
                cuerpo = json.dumps(datos).encode()
                self.send_response(codigo); self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(cuerpo))); self.end_headers(); self.wfile.write(cuerpo)

            def do_GET(self):
                if self.path.split("?")[0] in ("/estado", "/gimbal/estado"):
                    self._json(puente.resumen())
                else:
                    self.send_error(404)

            def do_POST(self):
                ruta = self.path.split("?")[0].rsplit("/", 1)[-1]
                if ruta not in ("detener", "reanudar", "escala") or self.headers.get("X-Cerritos") != "1":
                    self.send_error(403); return
                if ruta == "escala":
                    q = parse_qs(urlparse(self.path).query)
                    p, t = puente.fijar_escala(q.get("pan", [None])[0], q.get("tilt", [None])[0])
                    self._json({"ok": True, "escala": [p, t]}); return
                puente.detener() if ruta == "detener" else puente.reanudar()
                self._json({"ok": True, "detenido": puente.detenido})

        # En Windows SO_REUSEADDR deja que DOS procesos escuchen el mismo puerto (p. ej. un receptor huérfano y uno
        # nuevo, o este y gimbal_ble.py): las órdenes del gimbal irían a cualquiera. Ahí se pide el puerto exclusivo.
        class TCP(socketserver.ThreadingTCPServer):
            daemon_threads = True
            allow_reuse_address = not WINDOWS

        class Web(ThreadingHTTPServer):
            daemon_threads = True
            allow_reuse_address = not WINDOWS

        tcp = TCP(("127.0.0.1", puerto_ordenes), Ordenes)
        web = Web(("127.0.0.1", puerto_estado), Estado)
        return tcp, web

    def iniciar(self, puerto_ordenes=8766, puerto_estado=8767):
        tcp, web = self.servidores(puerto_ordenes, puerto_estado)
        for objetivo in (tcp.serve_forever, web.serve_forever, self.ticker):
            threading.Thread(target=objetivo, daemon=True).start()
        return tcp, web
