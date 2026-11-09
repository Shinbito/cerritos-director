"""Control del gimbal TOKQI M0X por Bluetooth desde Windows (equivalente a la app TOKQI Controller del Mac).

Mismo protocolo que Sources/TOKQIController/GimbalProtocol.swift (probado en el gimbal real desde el Mac):
servicio FFE0, escritura FFE1 (sin respuesta), estado FFE2 (notificaciones); inicio alternando
48 04 00 04 y 01 09 04 48 04 00 04 hasta recibir estado; movimiento 01 09 06 48 06 01 X Y CS, con X/Y velocidad
(128 = quieto) y CS = ((06 ^ 01 ^ X ^ Y) + X) & 0xFF. Byte = 128 + trunc(milesimas/1000 * escala), escala 24 PAN /
18 TILT por defecto (maximo probado; MandoGimbal.stick de Cerritos Cámara), ajustable 1..100.

Escucha en 127.0.0.1:8766 lineas JSON {"pan": -1..1, "tilt": -1..1} (igual que la app del Mac), asi el director
(main.mjs --gimbal) y el panel del gimbal funcionan igual en Windows. Si no llega una orden en --vence s (0,65 por
defecto, el del Director; Cerritos Cámara del PC pide 0,3 = el seguro del iPhone), se detiene.
Estado: GET http://127.0.0.1:8767/estado (bluetooth, gimbal, listo, encontrados, gatt, lectura_pan, escala...).
GET /paquetes (ultimas 120 notificaciones/lecturas FFE2, como TOKQI Controller; ?todo=1 = hasta 5000, para exportar).
POST (X-Cerritos: 1): /detener y /reanudar (DETENER con prioridad, quieto hasta reanudar), /escala?pan=24&tilt=18,
/buscar (vuelve a buscar y conecta solo al primero), /conectar?direccion=AA:BB:..., /desconectar, /limpiar.
Sin Bluetooth en el PC: salida "via iPhone" (iphone-obs/protocol/CCAM-GIMBAL.md).

Uso: python gimbal_ble.py [--nombre M0X] [--puertos 8766,8767] [--vence 0.65] [--escala 24,18]
(necesita Bluetooth en el PC: adaptador USB si no tiene)
"""
import argparse, asyncio, json, math, re, time
from collections import deque
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlparse

SERVICIO, ESCRITURA, ESTADO = "0000ffe0-0000-1000-8000-00805f9b34fb", "0000ffe1-0000-1000-8000-00805f9b34fb", "0000ffe2-0000-1000-8000-00805f9b34fb"
INICIO = [bytes([0x48, 0x04, 0x00, 0x04]), bytes([0x01, 0x09, 0x04, 0x48, 0x04, 0x00, 0x04])]
ESCALA_PAN, ESCALA_TILT = 24, 18  # como MandoGimbal.escalaPan/escalaTilt: velocidad maxima probada (PAN 153)
VENCE_S = 0.65
# Una pagina web puede hacer fetch POST a 127.0.0.1:8766 (texto plano, sin preflight) y su cuerpo llegaria aqui
# como lineas JSON: se corta cualquier conexion que empiece como pedido HTTP (el Director solo manda "{...}").
PEDIDO_HTTP = re.compile(rb"^[A-Z]{3,10} \S+ HTTP/\d")
BASE_UUID = "-0000-1000-8000-00805f9b34fb"
PROPIEDADES = {"read": "Read", "write": "Write", "write-without-response": "Write Without Response",
               "notify": "Notify", "indicate": "Indicate"}


def trama(x, y):
    x, y = max(0, min(255, int(x))), max(0, min(255, int(y)))
    cs = ((0x06 ^ 0x01 ^ x ^ y) + x) & 0xFF
    return bytes([0x01, 0x09, 0x06, 0x48, 0x06, 0x01, x, y, cs])


def stick(pan, tilt, escala_pan=ESCALA_PAN, escala_tilt=ESCALA_TILT):
    """-1..1 -> bytes del stick, igual que MandoGimbal.stick (milesimas redondeadas, truncado hacia 0)."""
    def uno(v, e):
        v = float(v)
        v = v if math.isfinite(v) else 0.0
        m = round(max(-1.0, min(1.0, v)) * 1000)
        return 128 + int(m / 1000 * e)
    return uno(pan, escala_pan), uno(tilt, escala_tilt)


assert trama(128, 128).hex() == "010906480601808087" and trama(153, 128).hex() == "0109064806019980b7"  # PROTOCOLO-BLE.md
assert trama(*stick(1, 0)).hex() == "0109064806019880b7" and trama(*stick(0.5, -0.25)).hex() == "0109064806018c7c83"
assert trama(*stick(1, 0, 48, 36)).hex() == "010906480601b080e7"  # vectores de Cerritos Cámara (pruebas_gimbal.swift)

estado = {"salida": "ble", "bluetooth": "buscando", "gimbal": None, "direccion": None, "listo": False, "pan": 0.0, "tilt": 0.0,
          "ultima": 0.0, "detenido": False, "escala": [ESCALA_PAN, ESCALA_TILT], "vence_s": VENCE_S, "encontrados": [],
          "gatt": [], "servicios": [], "lectura_pan": None, "paquetes": 0, "pausa": False, "elegido": None, "tx": None}
paquetes = deque(maxlen=5000)   # notificaciones y lecturas FFE2 recibidas: (fecha ISO, hex, largo)
aviso_cambio = {"evento": None}  # asyncio.Event creado dentro del bucle (despierta la busqueda al pulsar algo)


def es_tokqi(n, prefijo):
    if not n:
        return False
    a, p = n.upper().replace("O", "0"), prefijo.upper().replace("O", "0")
    return a.startswith(p) or a.startswith("M0X-") or a.startswith("M02-") or "T0KQI" in a


def corto(uuid):
    u = str(uuid).lower()
    return u[4:8].upper() if u.startswith("0000") and u.endswith(BASE_UUID) else u.upper()


def registrar(datos):
    hexa = " ".join(f"{b:02X}" for b in datos)
    paquetes.append((datetime.now(timezone.utc).isoformat(timespec="milliseconds"), hexa, len(datos)))
    estado["paquetes"] += 1
    r = datos
    if len(r) >= 14 and r[0] == 0x02 and r[1] == 0x08 and r[3] == 0x84 and r[5] == 0x01:  # como BLEController.add
        v = r[10] | (r[11] << 8)
        estado["lectura_pan"] = v - 0x10000 if v >= 0x8000 else v


async def bluetooth(nombre):
    from bleak import BleakClient, BleakScanner
    cambio = asyncio.Event()
    aviso_cambio["evento"] = cambio
    vistos = {}

    def visto(d, ad):
        n = getattr(ad, "local_name", None) or d.name
        if es_tokqi(n, nombre):
            vistos[d.address] = (d, n, getattr(ad, "rssi", None))
            estado["encontrados"] = [{"direccion": k, "nombre": v[1], "rssi": v[2]}
                                     for k, v in sorted(vistos.items(), key=lambda kv: kv[1][1])]

    while True:
        try:
            estado.update(bluetooth="pausado (pulsa Buscar o elige un gimbal)" if estado["pausa"] else "buscando gimbal",
                          listo=False, gatt=[], servicios=[], direccion=None, tx=None)
            elegido = None
            async with BleakScanner(detection_callback=visto):
                fin = time.monotonic() + 8
                while time.monotonic() < fin:
                    try:
                        await asyncio.wait_for(cambio.wait(), 0.2)
                    except asyncio.TimeoutError:
                        pass
                    cambio.clear()
                    if estado["pausa"]:
                        continue
                    if estado["elegido"]:
                        if estado["elegido"] in vistos:
                            elegido = vistos[estado["elegido"]]
                            break
                    elif vistos:
                        elegido = sorted(vistos.values(), key=lambda v: v[1])[0]
                        break
            if not elegido:
                continue
            dispositivo, n, _ = elegido
            estado.update(bluetooth="conectando", gimbal=n, direccion=dispositivo.address)
            async with BleakClient(dispositivo) as cliente:
                gatt, servicios = [], []
                for s in cliente.services:
                    servicios.append(corto(s.uuid))
                    for c in s.characteristics:
                        gatt.append({"servicio": corto(s.uuid), "uuid": corto(c.uuid),
                                     "propiedades": ", ".join(PROPIEDADES[p] for p in c.properties if p in PROPIEDADES)})
                estado.update(gatt=gatt, servicios=servicios)
                vivo = asyncio.Event()

                def aviso(_c, datos):
                    registrar(bytes(datos))
                    vivo.set()

                await cliente.start_notify(ESTADO, aviso)
                for c in [c for s in cliente.services for c in s.characteristics if "read" in c.properties]:
                    try:
                        registrar(bytes(await cliente.read_gatt_char(c)))
                    except Exception:
                        pass
                for i in range(40):  # inicio de protocolo (cada 0,5 s hasta que el gimbal manda estado)
                    if vivo.is_set():
                        break
                    await cliente.write_gatt_char(ESCRITURA, INICIO[i % 2], response=False)
                    await asyncio.sleep(0.5)
                if not vivo.is_set():
                    raise RuntimeError("el gimbal no respondio al inicio de protocolo")
                estado.update(bluetooth="conectado", listo=True)
                await cliente.write_gatt_char(ESCRITURA, trama(128, 128), response=False)  # primera trama: quieta
                while cliente.is_connected:
                    if estado["pausa"] or (estado["elegido"] and estado["elegido"] != dispositivo.address):
                        await cliente.write_gatt_char(ESCRITURA, trama(128, 128), response=False)
                        break
                    vigente = time.monotonic() - estado["ultima"] <= estado["vence_s"] and not estado["detenido"]
                    pan, tilt = (estado["pan"], estado["tilt"]) if vigente else (0.0, 0.0)
                    x, y = stick(pan, tilt, *estado["escala"])
                    estado["tx"] = [x, y]
                    await cliente.write_gatt_char(ESCRITURA, trama(x, y), response=False)
                    await asyncio.sleep(0.05)
        except Exception as e:
            msg = str(e)
            if "adapter" in msg.lower() or "bluetooth" in msg.lower() and "not" in msg.lower():
                msg = "este PC no tiene Bluetooth (conecta un adaptador Bluetooth USB)"
            estado.update(bluetooth="error: " + msg[:120], listo=False)
            await asyncio.sleep(3)


async def ordenes(lector, escritor):
    try:
        while linea := await lector.readline():
            if PEDIDO_HTTP.match(linea.lstrip()):
                break
            try:
                o = json.loads(linea)
                pan, tilt = float(o["pan"]), float(o["tilt"])
                if math.isfinite(pan) and math.isfinite(tilt):
                    estado.update(pan=max(-1.0, min(1.0, pan)), tilt=max(-1.0, min(1.0, tilt)), ultima=time.monotonic())
            except (ValueError, KeyError, TypeError):
                pass
    finally:
        estado.update(pan=0.0, tilt=0.0)
        escritor.close()


def escala(v, d):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return d
    return max(1.0, min(100.0, v)) if math.isfinite(v) else d


async def http_estado(lector, escritor):
    pedido = (await lector.readline()).decode("latin-1").split()
    cabeceras = []
    while (l := await lector.readline()) not in (b"\r\n", b"\n", b""):
        cabeceras.append(l.decode("latin-1").strip().lower())
    metodo, url = (pedido[0], urlparse(pedido[1])) if len(pedido) >= 2 else ("", urlparse("/"))
    ruta, q = url.path, parse_qs(url.query)
    if metodo == "POST" and "x-cerritos: 1" in cabeceras:
        if ruta in ("/detener", "/reanudar"):
            estado.update(detenido=ruta == "/detener", pan=0.0, tilt=0.0)
        elif ruta == "/escala":
            estado["escala"] = [escala(q.get("pan", [None])[0], estado["escala"][0]), escala(q.get("tilt", [None])[0], estado["escala"][1])]
        elif ruta == "/buscar":
            estado.update(pausa=False, elegido=None)
        elif ruta == "/conectar":
            estado.update(pausa=False, elegido=(q.get("direccion", [None])[0] or None))
        elif ruta == "/desconectar":
            estado.update(pausa=True, elegido=None, pan=0.0, tilt=0.0)
        elif ruta == "/limpiar":
            paquetes.clear()
            estado["paquetes"] = 0
        if aviso_cambio["evento"]:
            aviso_cambio["evento"].set()
    if metodo == "GET" and ruta == "/paquetes":
        lista = list(paquetes)
        if q.get("todo", ["0"])[0] != "1":
            lista = lista[-120:]
        datos = {"total": estado["paquetes"], "paquetes": [{"fecha": f, "hex": h, "largo": n} for f, h, n in lista]}
    else:
        datos = {k: v for k, v in estado.items() if k != "ultima"}
    cuerpo = json.dumps(datos).encode()
    escritor.write(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n" % len(cuerpo) + cuerpo)
    await escritor.drain()
    escritor.close()


async def main():
    p = argparse.ArgumentParser()
    p.add_argument("--nombre", default="M0X")
    p.add_argument("--puertos", default="8766,8767", help="ordenes,estado (otros solo para pruebas)")
    p.add_argument("--vence", type=float, default=VENCE_S, help="s sin orden antes de frenar (Cerritos Cámara: 0.3)")
    p.add_argument("--escala", default=f"{ESCALA_PAN},{ESCALA_TILT}", help="velocidad maxima del stick pan,tilt (1..100)")
    a = p.parse_args()
    po, pe = (int(x) for x in a.puertos.split(","))
    ep, et = (a.escala.split(",") + [None])[:2]
    estado.update(vence_s=max(0.1, min(2.0, a.vence)), escala=[escala(ep, ESCALA_PAN), escala(et, ESCALA_TILT)])
    await asyncio.start_server(ordenes, "127.0.0.1", po)
    await asyncio.start_server(http_estado, "127.0.0.1", pe)
    print(f"Control del gimbal: ordenes en 127.0.0.1:{po}, estado en http://127.0.0.1:{pe}/estado", flush=True)
    await bluetooth(a.nombre)


if __name__ == "__main__":
    asyncio.run(main())
