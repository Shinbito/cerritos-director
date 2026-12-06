"""Puente de archivos PC -> iPhone para TRANSFERENCIA.md (lado del receptor recibir_iphone.py).

El Director (cerritos-director, apps/lanzador/transferencias.mjs e iphones.mjs) consulta 127.0.0.1:8090..8098.
Cerritos Camara responde el contrato en el puerto 2346 del iPhone (solo loopback, por el mismo tunel usbmux que CCAM
en 2345). Este modulo reenvia TAL CUAL las rutas de archivos a ese puerto; el resto de /estado, /grabar, /detener...
sigue en el receptor. Solo usa la biblioteca estandar.

Integrado en recibir_iphone.py (rama camara-pro). Ejemplo del enlace:
    import puente_archivos
    # conectar(device_id, puerto=PUERTO_APP): el mismo Connect de usbmux con el puerto como parametro (htons).
    # al comienzo de do_GET y do_POST de crear_servidor():
    if puente_archivos.es_ruta_de_archivos(self.path):
        puente_archivos.reenviar(self, lambda: conectar(device_id_de(udid), puente_archivos.PUERTO_IPHONE))
        return
    # con --directo (iPhone simulado): lambda: socket.create_connection((host, 23461), timeout=5)
"""
import json
import socket

PUERTO_IPHONE = 2346
MAX_CABECERA = 16384
MAX_CUERPO = 16384
MAX_RESPUESTA = 4 * 1024 * 1024 + 65536  # un bloque de 4 MiB y algo de margen


def es_ruta_de_archivos(ruta):
    p = ruta.split("?", 1)[0]
    return p in ("/contexto", "/grabaciones", "/transferencia/estado") or p.startswith("/grabaciones/")


def _fallo(handler, codigo, texto):
    cuerpo = json.dumps({"ok": False, "error": texto}).encode()
    handler.send_response(codigo)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(cuerpo)))
    handler.end_headers()
    handler.wfile.write(cuerpo)


def reenviar(handler, abrir, timeout=30.0):
    """handler: BaseHTTPRequestHandler del receptor. abrir(): socket TCP ya conectado al 2346 del iPhone.
    Una peticion por conexion; el cuerpo de la respuesta (hasta 4 MiB) se copia en flujo, sin guardarlo entero."""
    try:
        largo = int(handler.headers.get("Content-Length") or 0)
    except ValueError:
        largo = -1
    if not 0 <= largo <= MAX_CUERPO:
        _fallo(handler, 400, "cuerpo invalido (maximo 16 KiB)")
        return
    if handler.headers.get("Transfer-Encoding"):
        _fallo(handler, 400, "usa Content-Length")
        return
    try:
        handler.connection.settimeout(5)
        cuerpo = handler.rfile.read(largo) if largo else b""
        if len(cuerpo) != largo:
            raise ValueError("cuerpo incompleto")
    except (OSError, ValueError) as e:
        _fallo(handler, 400, str(e))
        return
    lineas = [f"{handler.command} {handler.path} HTTP/1.1", "Host: 127.0.0.1", "Connection: close"]
    for k in ("Range", "X-Cerritos", "Content-Type"):
        v = handler.headers.get(k)
        if v is not None:
            lineas.append(f"{k}: {v}")
    lineas.append(f"Content-Length: {len(cuerpo)}")
    pedido = ("\r\n".join(lineas) + "\r\n\r\n").encode("latin-1") + cuerpo
    try:
        s = abrir()
    except Exception as e:  # app antigua, cerrada o iPhone desconectado
        _fallo(handler, 502, f"el iPhone no responde la transferencia (abre Cerritos Camara actualizada): {e}")
        return
    with s:
        try:
            s.settimeout(timeout)
            s.sendall(pedido)
            recibido = bytearray()
            while b"\r\n\r\n" not in recibido:
                parte = s.recv(65536)
                if not parte:
                    raise ConnectionError("el iPhone cerro sin responder")
                recibido += parte
                if len(recibido) > MAX_CABECERA + 65536 and b"\r\n\r\n" not in recibido:
                    raise ValueError("cabecera demasiado grande")
            cabecera, _, resto = bytes(recibido).partition(b"\r\n\r\n")
            if len(cabecera) > MAX_CABECERA:
                raise ValueError("cabecera demasiado grande")
            filas = cabecera.decode("latin-1").split("\r\n")
            estado = int(filas[0].split(" ", 2)[1])
            cabeceras = {}
            for fila in filas[1:]:
                k, _, v = fila.partition(":")
                cabeceras[k.strip().lower()] = v.strip()
            total = int(cabeceras.get("content-length", "-1"))
            if not 0 <= total <= MAX_RESPUESTA or len(resto) > total:
                raise ValueError("respuesta del iPhone con largo invalido")
        except Exception as e:
            _fallo(handler, 502, f"respuesta invalida del iPhone: {e}")
            return
        handler.send_response(estado)
        for k in ("Content-Type", "Content-Range"):
            if k.lower() in cabeceras:
                handler.send_header(k, cabeceras[k.lower()])
        handler.send_header("Content-Length", str(total))
        handler.end_headers()
        handler.wfile.write(resto)
        faltan = total - len(resto)
        while faltan > 0:  # si se corta a la mitad, el Director ve un bloque incompleto y reintenta desde su offset
            parte = s.recv(min(262144, faltan))
            if not parte:
                break
            handler.wfile.write(parte)
            faltan -= len(parte)
