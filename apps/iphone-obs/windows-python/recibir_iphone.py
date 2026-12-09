"""Receptor (Windows y Mac): video del iPhone (app Cerritos Cámara, CCAM v1/v2) por cable USB -> OBS.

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
Audio (protocol/CCAM-AUDIO.md): si la app lo ofrece se pide el microfono (PCM 48 kHz mono). Crudo en /audio.pcm (s16le,
48000 Hz, 1 canal). En OBS suena solo la fuente con URL http://127.0.0.1:8090/?audio=1 (la pone el Director) y con
"Controlar audio mediante OBS" marcado; "/" a secas es solo imagen, asi dos fuentes no suenan dobles. --sin-audio no lo pide.
Gimbal via iPhone (protocol/CCAM-GIMBAL.md): con --gimbal este receptor reemplaza a gimbal_ble.py / la app TOKQI:
escucha las ordenes del Director en 127.0.0.1:8766 y las manda al iPhone por el MISMO cable USB; el iPhone las
reenvia al gimbal por su Bluetooth. Estado en http://127.0.0.1:8767/estado (y /gimbal/estado en --puerto).
"""
import argparse, json, math, os, plistlib, socket, struct, sys, threading, time
import puente_archivos  # /contexto y /grabaciones* -> puerto 2346 de Cerritos Camara (TRANSFERENCIA.md)
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ccam_video import anuncio, extension, VideoDecoder, codecs_disponibles
import ccam_gimbal

USBMUX = ("127.0.0.1", 27015)          # Windows (Apple Devices / iTunes)
# Solo pruebas: CERRITOS_USBMUX=127.0.0.1:PUERTO usa un usbmux falso (iPhones simulados) en vez del de Apple.
if os.environ.get("CERRITOS_USBMUX"):
    _h, _, _p = os.environ["CERRITOS_USBMUX"].rpartition(":")
    USBMUX = (_h or "127.0.0.1", int(_p))
USBMUX_MAC = "/var/run/usbmuxd"         # macOS
PUERTO_APP = 2345
MAX_JPEG = 8 << 20
MAGIA_AUDIO, ORDEN_AUDIO = b"CCAU", 0xC0DE000B  # protocol/CCAM-AUDIO.md
FORMATO_AUDIO, MAX_AUDIO = "pcm_s16le_48k_mono", 64 * 1024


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
    if not os.environ.get("CERRITOS_USBMUX") and (sys.platform == "darwin" or (hasattr(socket, "AF_UNIX") and os.path.exists(USBMUX_MAC))):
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


def conectar(device_id, puerto=PUERTO_APP):
    """Tunel TCP al puerto 2345 del iPhone (2346: transferencias). El puerto va en orden de red dentro del plist (htons)."""
    s = _abrir_usbmux()
    r = _usbmux(s, {"MessageType": "Connect", "DeviceID": device_id, "PortNumber": socket.htons(puerto)})
    if r.get("Number", r.get("Result", 1)) != 0:
        s.close()
        raise ConnectionError(f"el iPhone rechazo la conexion (codigo {r.get('Number')}): abre Cerritos Cámara y pulsa Iniciar")
    s.settimeout(5)
    return s


ORDEN = {"grabar": 0xC0DE0001, "detener": 0xC0DE0002}  # mismo canal que el ACK (ver protocol/CCAM-v1.md)
VIEJO_S = 2.0  # sin cuadros nuevos por mas de esto = camara cortada (no se sirve la imagen congelada)


class Ultimo:
    """Ultimo JPEG recibido; los clientes HTTP esperan al siguiente con una condicion."""
    def __init__(self):
        self.obs = 0  # OBS que estan leyendo /stream.mjpg
        self.jpeg, self.n, self.cond, self.estado, self.hora = None, 0, threading.Condition(), "esperando iPhone", 0.0
        self.grabando, self.orden, self.fps, self._cuenta, self._seg = False, None, 0, 0, time.monotonic()
        self.zoom, self.zoom_normal, self.zoom_orden, self.fps_orden = 1.0, 1.0, None, None
        self.preferido, self.jpeg_local = "mjpeg", 95
        self.calidad_orden, self.video_orden, self.bitrate_orden = None, None, None
        self.capacidades, self.telemetria = [], {}
        self.codec, self.usb_MB_s, self.usb_fps = "mjpeg", 0.0, 0.0
        self.bytes_usb, self.cuadros_usb = 0, 0
        self._bytes_ventana, self._cuadros_ventana, self._usb_seg = 0, 0, time.monotonic()
        self.procesado_ms = deque(maxlen=600)
        self.secuencia = None  # secuencia CCAM del iPhone del ultimo cuadro publicado (diagnostico/latencia)
        self.fallo_video = None  # ultimo error al decodificar video v2 (el receptor vuelve a MJPEG)
        self.gimbal = None  # ccam_gimbal.PuenteGimbal con --gimbal (ordenes del gimbal por este mismo cable)
        self.abrir_archivos = None  # opcional: tunel aparte al 2346 (pruebas); no intercala bytes en CCAM/video
        # Microfono: ultimos bloques PCM. Condicion propia: el audio (~50 bloques/s) no despierta a los clientes de video.
        self.audio_activo, self.audio_ofrecido = True, False
        self.audio_cond, self.audio_bloques = threading.Condition(), deque(maxlen=100)
        self.audio_n, self.audio_hora = 0, None

    def poner_audio(self, pcm):
        with self.audio_cond:
            self.audio_n += 1
            self.audio_bloques.append((self.audio_n, pcm))
            self.audio_hora = time.monotonic()
            self.audio_cond.notify_all()

    def estado_audio(self):
        if not self.audio_activo:
            return "apagado"
        if self.audio_hora is not None and time.monotonic() - self.audio_hora <= VIEJO_S:
            return "recibiendo"
        return "esperando" if self.audio_ofrecido else "la app no envia audio"

    def metricas_usb(self, size, codec, meta):
        with self.cond:
            now = time.monotonic()
            self.codec, self.telemetria = codec, meta or {}
            self.bytes_usb += size; self.cuadros_usb += 1
            self._bytes_ventana += size; self._cuadros_ventana += 1
            elapsed = now - self._usb_seg
            if elapsed >= 1:
                self.usb_MB_s = self._bytes_ventana / elapsed / 1_000_000
                self.usb_fps = self._cuadros_ventana / elapsed
                self._bytes_ventana = self._cuadros_ventana = 0; self._usb_seg = now

    def procesado(self, inicio):
        """inicio = time.perf_counter() al llegar la cabecera (monotonic en Windows tiene pasos de ~16 ms)."""
        with self.cond:
            self.procesado_ms.append((time.perf_counter() - inicio) * 1000)

    def resumen(self):
        with self.cond:
            connected = bool(self.vigente())
            samples = sorted(self.procesado_ms)
            return dict(conectado=connected, grabando=self.grabando and connected,
                        fps=self.fps if connected else 0, estado=self.estado,
                        zoom=self.zoom, zoom_normal=self.zoom_normal, gran_angular=self.zoom_normal > 1,
                        codec=self.codec, codec_preferido=self.preferido, fallo_video=self.fallo_video,
                        capacidades=self.capacidades, telemetria=self.telemetria if connected else {},
                        usb_MB_s=self.usb_MB_s if connected else 0, usb_fps=self.usb_fps if connected else 0,
                        bytes_usb=self.bytes_usb, cuadros_usb=self.cuadros_usb,
                        procesado_p50_ms=samples[len(samples)//2] if samples else None,
                        procesado_p95_ms=samples[min(len(samples)-1, int(len(samples)*.95))] if samples else None,
                        latencia_extremo_ms=None, audio=self.estado_audio(), obs=self.obs)

    def poner(self, jpeg, grabando, zoom=1.0, zoom_normal=1.0, secuencia=None):
        with self.cond:
            self.jpeg, self.n, self.hora, self.grabando = jpeg, self.n + 1, time.monotonic(), grabando
            self.secuencia = secuencia
            self.zoom = zoom
            self.zoom_normal = zoom_normal
            self._cuenta += 1
            if self.hora - self._seg >= 1:
                self.fps, self._cuenta, self._seg = self._cuenta, 0, self.hora
            self.cond.notify_all()

    def vigente(self):
        return self.jpeg if self.jpeg and time.monotonic() - self.hora <= VIEJO_S else None


def device_id_de(udid):
    """El DeviceID cambia cada vez que el iPhone se reconecta (o se reinstala la app): se busca de nuevo por UDID."""
    return next((d for d, u in listar() if u == udid), None)


def recibir(udid, ultimo, directo=None):
    """Reconecta al mismo iPhone, negociando video solo despues del anuncio compatible JPEG.
    directo=(host, puerto): TCP sin usbmux, para el iPhone simulado (simular_iphone.py)."""
    while True:
        s = None
        try:
            if directo:
                s = socket.create_connection(directo, timeout=5)
            else:
                device_id = device_id_de(udid)
                if device_id is None:
                    raise ConnectionError("el iPhone no esta conectado por USB")
                s = conectar(device_id)
            try:  # ACK de 4 bytes sin esperar a Nagle (en usbmux puede no aplicar)
                s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            except OSError:
                pass
            ultimo.estado = "recibiendo"
            print("conectado al iPhone", flush=True)
            recibir_cuadros(s, ultimo)
        except Exception as e:  # el iPhone se desconecto, la app se cerro, etc.: reintentar
            ultimo.estado = f"reconectando: {e}"
            print(ultimo.estado, flush=True)
            try:
                if s:
                    s.close()
            except Exception:
                pass
            time.sleep(1.5)


class Conversor(threading.Thread):
    """Video decodificado -> JPEG local -> Ultimo, en su propio hilo, para que el ACK salga apenas se decodifica
    (el iPhone no espera los ~6-8 ms del JPEG) y decodificar/convertir se solapen en dos nucleos.
    Ranura de UN cuadro: si llega otro antes de terminar, el anterior se descarta (nunca hay cola). Un orden
    creciente de publicacion impide que un cuadro viejo pise a uno mas nuevo (p. ej. al volver a JPEG v1)."""
    def __init__(self, ultimo, calidad):
        super().__init__(daemon=True)
        self.ultimo, self.jpeg = ultimo, VideoDecoder(calidad)
        self.cond, self.lock = threading.Condition(), threading.Lock()
        self.ranura, self.fin, self.error = None, False, None
        self.orden = self.publicado = self.descartados = 0

    def siguiente(self):  # solo desde el hilo de recepcion
        self.orden += 1
        return self.orden

    def entregar(self, frame, args, inicio):
        with self.cond:
            self.descartados += self.ranura is not None
            self.ranura = (self.siguiente(), frame, args, inicio)
            self.cond.notify()

    def publicar(self, k, jpeg, args, inicio):
        with self.lock:
            if k <= self.publicado:
                return
            self.publicado = k
            self.ultimo.poner(jpeg, *args)
        self.ultimo.procesado(inicio)

    def run(self):
        while True:
            with self.cond:
                self.cond.wait_for(lambda: self.ranura is not None or self.fin)
                if self.fin:
                    return
                k, frame, args, inicio = self.ranura
                self.ranura = None
            try:
                self.publicar(k, self.jpeg.a_jpeg(frame), args, inicio)
            except Exception as e:  # el hilo de recepcion lo relanza y reconecta
                self.error = e
                return

    def cerrar(self):
        with self.cond:
            self.fin = True
            self.cond.notify()


def recibir_cuadros(s, ultimo):
    """ACK inmediato a cada cuadro; permite hasta tres en vuelo en el iPhone nuevo.
    Las ordenes se envian desde este mismo hilo para no intercalar bytes con los ACK.
    Video v2: se decodifica aqui (todos los paquetes, en orden) y el JPEG local lo hace el Conversor.
    """
    decoder, negociado, anterior, conversor = None, False, None, None
    candado = threading.Lock()  # ACK, ordenes y gimbal (otro hilo) nunca intercalan bytes
    def enviar(datos):
        with candado:
            s.sendall(datos)
    if ultimo.gimbal:
        ultimo.gimbal.adjuntar(s, candado)
    ultimo.capacidades = []
    ultimo.audio_ofrecido = audio_pedido = False  # cada conexion empieza sin audio
    ultimo.telemetria = {}
    ultimo._bytes_ventana = ultimo._cuadros_ventana = 0
    ultimo._usb_seg = time.monotonic()
    try:
        while True:
            magia, version, flags, largo_cab, largo, secuencia, _reloj = struct.unpack(">4sBBHIIQ", _recibir(s, 24))
            inicio = time.perf_counter()  # excluye espera por la proxima captura, no equivale a latencia E2E
            if magia == ccam_gimbal.MAGIA_ESTADO:  # gimbal_estado del iPhone: no es cuadro, no lleva ACK
                seq_eco, datos = ccam_gimbal.leer_mensaje_estado(
                    (magia, version, flags, largo_cab, largo, secuencia, _reloj), lambda n: _recibir(s, n))
                if ultimo.gimbal:
                    ultimo.gimbal.estado_iphone(seq_eco, datos)
                continue
            if magia == MAGIA_AUDIO:  # microfono del iPhone: no es cuadro, no lleva ACK
                if not audio_pedido or (version, largo_cab) != (1, 24) or not 2 <= largo <= MAX_AUDIO or largo % 2:
                    raise ValueError("audio CCAM invalido o sin pedir")
                ultimo.poner_audio(_recibir(s, largo))
                continue
            if magia != b"CCAM" or (version, largo_cab) not in ((1, 24), (2, 48)) or not 0 < largo <= MAX_JPEG or (not flags & 2 and flags >> 2):
                raise ValueError("cabecera CCAM invalida")
            if ccam_gimbal.RESERVADAS[0] <= secuencia <= ccam_gimbal.RESERVADAS[1] or (anterior is not None and not 0 < ((secuencia-anterior) & 0xffffffff) < 0x80000000):
                raise ValueError("secuencia CCAM invalida")
            anterior = secuencia
            meta = extension(_recibir(s, 24)) if version == 2 else None
            if version == 2 and not negociado:
                raise ValueError("CCAM v2 sin negociar")
            payload = _recibir(s, largo)
            args = (bool(flags & 1), 1 + (flags >> 2) / 16 if flags & 2 else 1, 2 if flags & 2 else 1, secuencia)
            if version == 1:
                if payload[:2] != b"\xff\xd8":
                    raise ValueError("el cuadro no es JPEG")
                meta = anuncio(payload)
                decoder = None
                if meta:
                    ultimo.capacidades = [c for c in meta["codecs"] if c in ("h264", "hevc")]
                    formatos = meta.get("audio")
                    ultimo.audio_ofrecido = isinstance(formatos, list) and FORMATO_AUDIO in formatos
                    if ultimo.gimbal:
                        ultimo.gimbal.anunciado(meta)
                if conversor:  # tras volver de video: no dejar que un cuadro viejo pise este JPEG
                    conversor.publicar(conversor.siguiente(), payload, args, inicio)
                else:
                    ultimo.poner(payload, *args)
                    ultimo.procesado(inicio)
            else:
                try:
                    if conversor is None:
                        conversor = Conversor(ultimo, ultimo.jpeg_local)
                        conversor.start()
                    if conversor.error:
                        raise conversor.error
                    if decoder is None:
                        decoder = VideoDecoder(ultimo.jpeg_local)
                    frame = decoder.decodificar(payload, meta)  # None: el decodificador aun no entrega cuadro
                except Exception as e:
                    # Sin bucle de reconexiones con un video que no se puede decodificar: la proxima conexion
                    # se queda en MJPEG v1 hasta reiniciar el receptor (o POST /video).
                    ultimo.preferido, ultimo.fallo_video = "mjpeg", f"{type(e).__name__}: {e}"
                    print(f"video USB fallo, se vuelve a MJPEG: {ultimo.fallo_video}", flush=True)
                    raise
                if frame is not None:
                    conversor.entregar(frame, args, inicio)
            ultimo.metricas_usb(largo_cab + largo, "mjpeg" if version == 1 else meta["codec"], meta)
            enviar(struct.pack(">I", secuencia))
            if meta and ultimo.capacidades and not negociado:
                negociado = True
                if ultimo.preferido in ultimo.capacidades and ultimo.preferido in codecs_disponibles():
                    ultimo.video_orden = ultimo.preferido
            if ultimo.audio_ofrecido and ultimo.audio_activo and not audio_pedido:
                audio_pedido = True
                enviar(struct.pack(">II", ORDEN_AUDIO, 1))
            with ultimo.cond:
                orden, ultimo.orden = ultimo.orden, None
                zoom, ultimo.zoom_orden = ultimo.zoom_orden, None
                fps, ultimo.fps_orden = ultimo.fps_orden, None
                quality, ultimo.calidad_orden = ultimo.calidad_orden, None
                video, ultimo.video_orden = ultimo.video_orden, None
                bitrate, ultimo.bitrate_orden = ultimo.bitrate_orden, None
            if orden:
                enviar(struct.pack(">I", ORDEN[orden]))
            if zoom:
                enviar(struct.pack(">Iff", 0xC0DE0003, *zoom))
            if fps:
                enviar(struct.pack(">II", 0xC0DE0004, fps))
            if negociado:
                if video is not None:
                    enviar(struct.pack(">II", 0xC0DE0005, {"mjpeg": 0, "h264": 1, "hevc": 2}[video]))
                if quality is not None:
                    enviar(struct.pack(">II", 0xC0DE0006, quality))
                if bitrate is not None:
                    enviar(struct.pack(">II", 0xC0DE0007, bitrate))
    finally:
        if ultimo.gimbal:
            ultimo.gimbal.soltar()
        if conversor:
            conversor.cerrar()


PAGINA = b"""<!doctype html><html><body style="margin:0;background:#000;overflow:hidden">
<img id="v" src="/stream.mjpg" style="width:100vw;height:100vh;object-fit:contain">
<script>const v=document.getElementById('v');v.onerror=()=>setTimeout(()=>v.src='/stream.mjpg?t='+Date.now(),300);
// Microfono del iPhone (PCM 48 kHz mono). Suena solo en OBS y solo con /?audio=1 (la fuente que prepara el Director):
// otra fuente o vista del mismo receptor queda muda. En un navegador normal hay que hacer clic en la imagen.
// Colchon de ~60 ms; si se atrasa mas de 300 ms bota lo pendiente y salta al presente.
let ctx=null,t=0,puestos=[];
function tocar(b,n){
 const dv=new DataView(b.buffer,b.byteOffset,n*2),buf=ctx.createBuffer(1,n,48000),d=buf.getChannelData(0);
 for(let i=0;i<n;i++)d[i]=dv.getInt16(i*2,true)/32768;
 const ahora=ctx.currentTime;
 if(t>ahora+0.3){for(const f of puestos)f.stop();puestos=[];t=0;}
 if(t<ahora+0.005)t=ahora+0.06;
 const f=ctx.createBufferSource();f.buffer=buf;f.connect(ctx.destination);f.start(t);t+=buf.duration;
 puestos.push(f);f.onended=()=>{puestos=puestos.filter(x=>x!==f);};
}
async function audio(){
 try{
  ctx=ctx||new AudioContext({sampleRate:48000,latencyHint:'interactive'});
  const r=await fetch('/audio.pcm',{cache:'no-store'});if(!r.ok)throw Error(r.status);
  const rd=r.body.getReader();let resto=new Uint8Array(0);
  for(;;){
   const {value,done}=await rd.read();if(done)break;
   const b=new Uint8Array(resto.length+value.length);b.set(resto);b.set(value,resto.length);
   const n=b.length>>1;resto=b.slice(n*2);
   if(ctx.state!=='running'){ctx.resume();continue;}
   if(n)tocar(b,n);
  }
 }catch(e){}
 setTimeout(audio,1000);
}
if(window.obsstudio){if(new URLSearchParams(location.search).get('audio')==='1')audio();}
else document.addEventListener('click',()=>audio(),{once:true});
</script></body></html>"""


def crear_servidor(ultimo, puerto, abrir_archivos=None):
    """abrir_archivos(): socket al puerto 2346 de la app (contexto del partido y copia de videos al PC). Sin el, el
    Director recibia 403 en /contexto: el iPhone grababa sin el partido (Cerritos-<fecha>.mp4 -> IMG_xxxx en Fotos)."""
    from ccam_gimbal import token_control, validar_http
    token = token_control()
    class H(BaseHTTPRequestHandler):
        def parse_request(self):
            if not super().parse_request():
                return False
            # OBS lee MJPEG/foto sin credencial; todas las escrituras y el gimbal requieren sesion.
            codigo = validar_http(self.command, self.headers, self.server.server_port, token,
                                  exigir_sesion=self.command != "GET" or self.path.startswith("/gimbal/"))
            if codigo != 200:
                self.send_error(codigo)
                return False
            return True

        def log_message(self, *a):
            pass

        def _json(self, datos, codigo=200):
            cuerpo = json.dumps(datos).encode()
            self.send_response(codigo); self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(cuerpo))); self.end_headers(); self.wfile.write(cuerpo)

        def _archivos(self):
            if not puente_archivos.es_ruta_de_archivos(self.path):
                return False
            abrir = abrir_archivos or ultimo.abrir_archivos
            # /contexto y /copiado cambian el iPhone: misma cabecera que el resto de las ordenes (una pagina web
            # cualquiera no puede mandarlas). El iPhone igual la vuelve a pedir en el 2346.
            if self.command == "POST" and self.headers.get("X-Cerritos") != "1":
                self._json({"ok": False, "error": "Falta X-Cerritos: 1"}, 403)
            elif abrir is None:
                self._json({"ok": False, "error": "receptor sin puente de transferencias"}, 503)
            else:
                puente_archivos.reenviar(self, abrir)
            return True

        def do_POST(self):
            if self._archivos():
                return
            orden = self.path.strip("/").split("?")[0]
            if orden in ("gimbal/detener", "gimbal/reanudar") and self.headers.get("X-Cerritos") == "1":
                if not ultimo.gimbal:
                    self._json({"ok": False, "error": "receptor sin --gimbal"}, 409); return
                ultimo.gimbal.detener() if orden.endswith("detener") else ultimo.gimbal.reanudar()
                self._json({"ok": True, "detenido": ultimo.gimbal.detenido}); return
            # el encabezado propio impide que una pagina web cualquiera mande ordenes a este receptor
            if orden not in (*ORDEN, "zoom", "fps", "calidad", "video", "bitrate") or self.headers.get("X-Cerritos") != "1":
                self.send_error(403); return
            if not ultimo.vigente():
                self._json({"ok": False, "error": "el iPhone no esta enviando imagen"}, 409); return
            if orden in ("calidad", "video", "bitrate") and not ultimo.capacidades:
                self._json({"ok": False, "error": "requiere app con CCAM v2"}, 409); return
            if orden in ("zoom", "fps", "calidad", "video", "bitrate"):
                try:
                    largo = int(self.headers.get("Content-Length", "0"))
                    if not 0 < largo <= 512:
                        raise ValueError("cuerpo JSON requerido (hasta 512 bytes)")
                    self.connection.settimeout(1)
                    datos = json.loads(self.rfile.read(largo))
                    if orden == "zoom":
                        factor, rate = float(datos["factor"]), float(datos.get("rate", 2))
                        if not all(math.isfinite(x) for x in (factor, rate)) or not 1 <= factor <= 2 or not 0 < rate <= 10:
                            raise ValueError("factor 1..2 y rate >0..10")
                        with ultimo.cond:
                            ultimo.zoom_orden = (min(factor, ultimo.zoom_normal), rate)
                    elif orden == "fps":
                        fps = datos["fps"]
                        if not isinstance(fps, int) or isinstance(fps, bool) or fps not in (30, 60):
                            raise ValueError("fps debe ser 30 o 60")
                        with ultimo.cond:
                            ultimo.fps_orden = fps
                    elif orden == "video":
                        codec = datos["codec"]
                        if codec not in ("mjpeg", *ultimo.capacidades) or (codec != "mjpeg" and codec not in codecs_disponibles()):
                            raise ValueError("codec no disponible; instala av y Pillow para video")
                        with ultimo.cond:
                            ultimo.video_orden = ultimo.preferido = codec  # tambien para las reconexiones
                    else:
                        field, low, high = ("calidad", 85, 92) if orden == "calidad" else ("mbps", 15, 25)
                        value = datos[field]
                        if type(value) is not int or not low <= value <= high:
                            raise ValueError(f"{field} debe ser entero entre {low} y {high}")
                        with ultimo.cond:
                            if orden == "calidad": ultimo.calidad_orden = value
                            else: ultimo.bitrate_orden = value
                except (ValueError, KeyError, TypeError, OSError) as e:
                    self._json({"ok": False, "error": str(e)}, 400); return
            else:
                with ultimo.cond:
                    ultimo.orden = orden
            self._json({"ok": True, "orden": orden})

        def do_GET(self):
            if self._archivos():
                return
            if self.path.startswith("/estado"):
                self._json(ultimo.resumen())
                return
            if self.path.startswith("/gimbal/estado"):
                self._json(ultimo.gimbal.resumen() if ultimo.gimbal else {"salida": None, "error": "receptor sin --gimbal"})
                return
            if self.path.startswith("/foto.jpg"):
                jpeg = ultimo.vigente()
                if not jpeg:
                    self.send_error(503, ultimo.estado)
                    return
                self.send_response(200); self.send_header("Content-Type", "image/jpeg"); self.end_headers()
                self.wfile.write(jpeg)
            elif self.path.startswith("/audio.pcm"):
                if not ultimo.audio_activo:
                    self.send_error(503, "audio apagado")
                    return
                with ultimo.audio_cond:
                    visto = ultimo.audio_n  # desde el presente: sin audio viejo
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("X-Formato-Audio", "s16le; rate=48000; channels=1")
                self.send_header("Cache-Control", "no-store"); self.end_headers()
                try:
                    self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 16 * 1024)
                    self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                except OSError:
                    pass
                try:
                    self.connection.settimeout(espera_cliente(self.path))  # igual que el video: atrasado = se corta
                    while True:
                        with ultimo.audio_cond:
                            # Sin audio por 5 s se cierra (la pagina reconecta): no quedan hilos de clientes que ya se fueron.
                            if not ultimo.audio_cond.wait_for(lambda: ultimo.audio_n != visto, timeout=5):
                                break
                            pcm = b"".join(b for n, b in ultimo.audio_bloques if n > visto)
                            visto = ultimo.audio_n
                        self.wfile.write(pcm)
                except (ConnectionError, OSError):
                    pass  # OBS cerro la fuente o se atraso
            elif self.path.startswith("/stream.mjpg"):
                self.send_response(200)
                self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=cuadro")
                self.send_header("Cache-Control", "no-store"); self.end_headers()
                visto = -1
                # Cuantos OBS leen esta camara: si hay imagen y es 0, el Director recarga la fuente (obs-fuentes.mjs).
                es_obs = "OBS/" in (self.headers.get("User-Agent") or "")
                if es_obs:
                    with ultimo.cond:
                        ultimo.obs += 1
                # Sin acumulacion: con el buffer de envio TCP por defecto (se autoajusta a varios MB) los cuadros se
                # encolaban si el cliente (OBS/navegador/ffmpeg) leia mas lento y el retraso crecia todo el partido.
                # Con un buffer chico el write se bloquea apenas el cliente se atrasa y al volver se manda el ULTIMO
                # cuadro (los intermedios se saltan). Queda un JPEG parcial y los buffers del cliente/red;
                # eso NO equivale a un solo cuadro de retraso: medirlo con prueba_larga.py.
                try:
                    self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 16 * 1024)
                    self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                except OSError:
                    pass
                try:
                    # Un cliente detenido se reconecta: no se puede retirar un JPEG parcial de TCP.
                    # ?espera=N (0.75-10 s): clientes que graban (VAR) prefieren esperar a cortarse; OBS usa 0.75 s.
                    self.connection.settimeout(espera_cliente(self.path))
                    while True:
                        with ultimo.cond:
                            ultimo.cond.wait_for(lambda: ultimo.n != visto, timeout=5)
                            jpeg, visto, hora, zoom, normal = ultimo.vigente(), ultimo.n, ultimo.hora, ultimo.zoom, ultimo.zoom_normal
                            secuencia = ultimo.secuencia if ultimo.secuencia is not None else -1
                        if jpeg:
                            self.wfile.write(b"--cuadro\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\nX-Cuadro-N: %d\r\nX-Cuadro-Monotonic: %.9f\r\nX-Zoom: %.4f\r\nX-Zoom-Normal: %.4f\r\nX-Secuencia-iPhone: %d\r\n\r\n" % (len(jpeg), visto, hora, zoom, normal, secuencia)
                                             + jpeg + b"\r\n")
                        else:
                            break
                except (ConnectionError, OSError):
                    pass  # OBS cerro la fuente
                finally:
                    if es_obs:
                        with ultimo.cond:
                            ultimo.obs -= 1
            else:
                self.send_response(200); self.send_header("Content-Type", "text/html"); self.end_headers()
                self.wfile.write(PAGINA)

    # solo en este PC (127.0.0.1): no se publica la camara en la red. Sin SO_REUSEADDR en Windows: ahi deja que dos
    # receptores (uno que quedo de una sesion anterior y uno nuevo) escuchen el MISMO puerto y el Director, OBS y el
    # bufer del VAR le hablen a cualquiera de los dos. Mismo arreglo que Cerritos Camara (PC) del 09-11.
    class Servidor(ThreadingHTTPServer):
        allow_reuse_address = os.name != "nt"
    return Servidor(("127.0.0.1", puerto), H)


def espera_cliente(ruta, defecto=0.75):
    """Segundos que un cliente de /stream.mjpg puede atrasarse antes de cortarlo (?espera=N, entre 0.75 y 10)."""
    from urllib.parse import urlsplit, parse_qs
    try:
        valor = float(parse_qs(urlsplit(ruta).query).get("espera", [defecto])[0])
    except (TypeError, ValueError):
        return defecto
    return min(10.0, max(defecto, valor)) if math.isfinite(valor) else defecto


def servidor(ultimo, puerto, abrir_archivos=None):
    try:
        srv = crear_servidor(ultimo, puerto, abrir_archivos)
    except OSError as e:
        raise SystemExit(f"El puerto {puerto} ya esta en uso: quedo un receptor de una sesion anterior. "
                         f"Cierra los python que sobren en el "
                         f"{'Administrador de tareas' if os.name == 'nt' else 'Monitor de Actividad'}. ({e})")
    srv.serve_forever()


def abrir_archivos_usb(udid):
    """Cada pedido abre su propio tunel al 2346 (el DeviceID cambia al reconectar: se busca por UDID)."""
    def abrir():
        device_id = device_id_de(udid)
        if device_id is None:
            raise ConnectionError("el iPhone no esta conectado por USB")
        return conectar(device_id, puente_archivos.PUERTO_IPHONE)
    return abrir


def elegir_codec(pedido):
    """auto: H.264 si este PC tiene PyAV (cable USB 2 holgado y menos latencia que JPEG 0.90), si no MJPEG."""
    disponibles = codecs_disponibles()
    if pedido == "auto":
        if "h264" in disponibles:
            return "h264"
        print("PyAV no instalado (requirements-video.txt): se recibe MJPEG del iPhone", flush=True)
        return "mjpeg"
    if pedido != "mjpeg" and pedido not in disponibles:
        raise SystemExit("Para video instala los paquetes de requirements-video.txt en el venv; usa --codec mjpeg mientras tanto")
    return pedido


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--listar", action="store_true")
    p.add_argument("--udid")
    p.add_argument("--puerto", type=int, default=8090)
    p.add_argument("--codec", choices=("auto", "mjpeg", "h264", "hevc"), default="auto",
                   help="video se negocia solo con app nueva (CCAM v2); MJPEG v1 sigue como respaldo automatico")
    p.add_argument("--jpeg-local", type=int, choices=range(90, 101), default=95,
                   help="indice JPEG local tras decodificar: 90..100 -> qscale 3..1 (95 -> 2)")
    p.add_argument("--directo", metavar="HOST:PUERTO",
                   help="sin usbmux: conectar por TCP a un iPhone simulado (simular_iphone.py)")
    p.add_argument("--archivos-directo", type=int, default=23461,
                   help="puerto de archivos del iPhone simulado, solo con --directo")
    p.add_argument("--sin-audio", action="store_true", help="no pedir el microfono del iPhone (CCAM-AUDIO.md)")
    p.add_argument("--gimbal", action="store_true",
                   help="este iPhone lleva el gimbal: ordenes de 127.0.0.1:8766 -> USB -> iPhone -> Bluetooth (CCAM-GIMBAL.md)")
    p.add_argument("--gimbal-nombre", default="M0X", help="prefijo Bluetooth del gimbal que busca el iPhone")
    p.add_argument("--gimbal-puertos", default="8766,8767", help="ordenes,estado (los de gimbal_ble.py)")
    a = p.parse_args()
    ultimo = Ultimo()
    ultimo.audio_activo = not a.sin_audio
    if a.gimbal:
        po, pe = (int(x) for x in a.gimbal_puertos.split(","))
        ultimo.gimbal = ccam_gimbal.PuenteGimbal(a.gimbal_nombre)
        try:
            ultimo.gimbal.iniciar(po, pe)
        except OSError as e:
            raise SystemExit(f"Puertos del gimbal {po}/{pe} ocupados (gimbal_ble.py o la app TOKQI abiertos?): {e}")
        print(f"Gimbal via iPhone: ordenes en 127.0.0.1:{po}, estado en http://127.0.0.1:{pe}/estado", flush=True)
    if a.directo:
        host, _, puerto = a.directo.rpartition(":")
        ultimo.preferido, ultimo.jpeg_local = elegir_codec(a.codec), a.jpeg_local
        threading.Thread(target=recibir, args=(None, ultimo, (host or "127.0.0.1", int(puerto))), daemon=True).start()
        print(f"iPhone simulado {a.directo} -> http://127.0.0.1:{a.puerto}/", flush=True)
        # iphone_transferencia_falso.py escucha las transferencias en 23461 (--archivos-directo)
        servidor(ultimo, a.puerto, lambda: socket.create_connection((host or "127.0.0.1", a.archivos_directo), timeout=5))
        return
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
    ultimo.preferido, ultimo.jpeg_local = elegir_codec(a.codec), a.jpeg_local
    threading.Thread(target=recibir, args=(udid, ultimo), daemon=True).start()
    print(f"iPhone {udid} ({ultimo.preferido}). En OBS: fuente Navegador -> http://127.0.0.1:{a.puerto}/   (Ctrl+C para salir)", flush=True)
    servidor(ultimo, a.puerto, abrir_archivos_usb(udid))


if __name__ == "__main__":
    main()
