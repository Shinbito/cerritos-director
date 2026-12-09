"""usbmux falso: hace pasar iPhones simulados (simular_iphone.py) por iPhones conectados por USB.

Sirve para probar el Director completo sin teléfonos: el Director los lista, lanza sus receptores, prepara OBS (con el
microfono) y graba el bufer del VAR igual que con un iPhone de verdad. Solo responde lo que usa recibir_iphone.py:
ListDevices y Connect (el puerto 2345 de la app va al simulador; los demas, como el 2346 de archivos, se rechazan).

  python simular_iphone.py --puerto 23450 --audio --segundos 7200 --log sim0.json
  python usbmux_falso.py --puerto 27115 --iphone UDID1=127.0.0.1:23450 --iphone UDID2=127.0.0.1:23451
  CERRITOS_USBMUX=127.0.0.1:27115  (en el entorno del Director: sus receptores usan este usbmux)
"""
import argparse
import plistlib
import socket
import struct
import threading

PUERTO_APP = 2345


def leer(s, n):
    datos = bytearray()
    while len(datos) < n:
        parte = s.recv(n - len(datos))
        if not parte:
            raise ConnectionError("se corto")
        datos += parte
    return bytes(datos)


def responder(s, tag, mensaje):
    cuerpo = plistlib.dumps(mensaje)
    s.sendall(struct.pack("<IIII", 16 + len(cuerpo), 1, 8, tag) + cuerpo)


def unir(a, b):
    def pasar(x, y):
        try:
            while True:
                d = x.recv(65536)
                if not d:
                    break
                y.sendall(d)
        except OSError:
            pass
        for z in (x, y):
            try:
                z.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
    threading.Thread(target=pasar, args=(a, b), daemon=True).start()
    pasar(b, a)


def atender(s, iphones):
    try:
        largo, _v, _t, tag = struct.unpack("<IIII", leer(s, 16))
        m = plistlib.loads(leer(s, largo - 16))
        tipo = m.get("MessageType")
        if tipo == "ListDevices":
            lista = [{"DeviceID": i + 1, "MessageType": "Attached",
                      "Properties": {"ConnectionType": "USB", "DeviceID": i + 1, "SerialNumber": udid}}
                     for i, (udid, _) in enumerate(iphones)]
            responder(s, tag, {"DeviceList": lista})
        elif tipo == "Connect":
            i, puerto = m.get("DeviceID", 0) - 1, socket.ntohs(m.get("PortNumber", 0))
            if not 0 <= i < len(iphones) or puerto != PUERTO_APP:
                responder(s, tag, {"MessageType": "Result", "Number": 3})  # conexion rechazada
                return
            try:
                destino = socket.create_connection(iphones[i][1], timeout=5)
            except OSError:
                responder(s, tag, {"MessageType": "Result", "Number": 3})
                return
            destino.settimeout(None)
            s.settimeout(None)
            responder(s, tag, {"MessageType": "Result", "Number": 0})
            unir(s, destino)
        else:
            responder(s, tag, {"MessageType": "Result", "Number": 1})
    except (OSError, ValueError, ConnectionError):
        pass
    finally:
        s.close()


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--puerto", type=int, default=27115)
    p.add_argument("--iphone", action="append", required=True, metavar="UDID=HOST:PUERTO")
    a = p.parse_args()
    iphones = []
    for x in a.iphone:
        udid, _, destino = x.partition("=")
        host, _, puerto = destino.rpartition(":")
        iphones.append((udid, (host or "127.0.0.1", int(puerto))))
    srv = socket.create_server(("127.0.0.1", a.puerto))
    print(f"usbmux falso en 127.0.0.1:{a.puerto}: " + ", ".join(f"{u} -> {h}:{p}" for u, (h, p) in iphones), flush=True)
    while True:
        c, _ = srv.accept()
        threading.Thread(target=atender, args=(c, iphones), daemon=True).start()


if __name__ == "__main__":
    main()
