"""Control del gimbal TOKQI M0X por Bluetooth desde Windows (equivalente a la app TOKQI del Mac).

Mismo protocolo que Sources/TOKQIController/GimbalProtocol.swift (probado en el gimbal real desde el Mac):
servicio FFE0, escritura FFE1 (sin respuesta), estado FFE2 (notificaciones); inicio alternando
48 04 00 04 y 01 09 04 48 04 00 04 hasta recibir estado; movimiento 01 09 06 48 06 01 X Y CS, con X/Y velocidad
(128 = quieto) y CS = ((06 ^ 01 ^ X ^ Y) + X) & 0xFF.

Escucha en 127.0.0.1:8766 lineas JSON {"pan": -1..1, "tilt": -1..1} (igual que la app del Mac), asi el director
(main.mjs --gimbal) y el panel del gimbal funcionan igual en Windows. Si no llega una orden en 0,65 s, se detiene.
Estado: GET http://127.0.0.1:8767/estado. POST /detener y /reanudar (X-Cerritos: 1): DETENER con prioridad, se queda
quieto hasta reanudar. Sin Bluetooth en el PC: salida "via iPhone" (iphone-obs/protocol/CCAM-GIMBAL.md).

Uso: python gimbal_ble.py [--nombre M0X]      (necesita Bluetooth en el PC: adaptador USB si no tiene)
"""
import argparse, asyncio, json, time

SERVICIO, ESCRITURA, ESTADO = "0000ffe0-0000-1000-8000-00805f9b34fb", "0000ffe1-0000-1000-8000-00805f9b34fb", "0000ffe2-0000-1000-8000-00805f9b34fb"
INICIO = [bytes([0x48, 0x04, 0x00, 0x04]), bytes([0x01, 0x09, 0x04, 0x48, 0x04, 0x00, 0x04])]
ESCALA_PAN, ESCALA_TILT = 24, 18  # como AutomationBridge.swift: velocidad maxima probada (PAN 153)
VENCE_S = 0.65


def trama(x, y):
    x, y = max(0, min(255, int(x))), max(0, min(255, int(y)))
    cs = ((0x06 ^ 0x01 ^ x ^ y) + x) & 0xFF
    return bytes([0x01, 0x09, 0x06, 0x48, 0x06, 0x01, x, y, cs])


assert trama(128, 128).hex() == "010906480601808087" and trama(153, 128).hex() == "0109064806019980b7"  # PROTOCOLO-BLE.md

estado = {"salida": "ble", "bluetooth": "buscando", "gimbal": None, "listo": False, "pan": 0.0, "tilt": 0.0, "ultima": 0.0, "detenido": False}


async def bluetooth(nombre):
    from bleak import BleakClient, BleakScanner
    while True:
        try:
            estado.update(bluetooth="buscando gimbal", listo=False)
            dispositivo = await BleakScanner.find_device_by_filter(
                lambda d, _ad: bool(d.name) and d.name.upper().replace("O", "0").startswith(nombre.upper().replace("O", "0")), timeout=8)
            if not dispositivo:
                continue
            estado.update(bluetooth="conectando", gimbal=dispositivo.name)
            async with BleakClient(dispositivo) as cliente:
                vivo = asyncio.Event()
                await cliente.start_notify(ESTADO, lambda _c, _d: vivo.set())
                for i in range(40):  # inicio de protocolo (cada 0,5 s hasta que el gimbal manda estado)
                    if vivo.is_set():
                        break
                    await cliente.write_gatt_char(ESCRITURA, INICIO[i % 2], response=False)
                    await asyncio.sleep(0.5)
                if not vivo.is_set():
                    raise RuntimeError("el gimbal no respondio al inicio de protocolo")
                estado.update(bluetooth="conectado", listo=True)
                while cliente.is_connected:
                    vigente = time.monotonic() - estado["ultima"] <= VENCE_S and not estado["detenido"]
                    pan, tilt = (estado["pan"], estado["tilt"]) if vigente else (0.0, 0.0)
                    await cliente.write_gatt_char(ESCRITURA, trama(128 + pan * ESCALA_PAN, 128 + tilt * ESCALA_TILT), response=False)
                    await asyncio.sleep(0.05)
        except Exception as e:
            msg = str(e)
            if "adapter" in msg.lower() or "bluetooth" in msg.lower() and "not" in msg.lower():
                msg = "este PC no tiene Bluetooth (conecta un adaptador Bluetooth USB)"
            estado.update(bluetooth="error: " + msg[:120], listo=False)
            await asyncio.sleep(3)


def es_http(linea):
    """Una pagina web no abre TCP crudo, pero si puede hacer POST a 127.0.0.1:8766 con lineas JSON en el cuerpo.
    El director y el panel mandan JSON desde la primera linea: si llega un pedido HTTP, se corta la conexion."""
    return linea.split(b" ", 1)[0].upper() in (b"GET", b"POST", b"PUT", b"HEAD", b"OPTIONS", b"DELETE", b"PATCH", b"CONNECT", b"TRACE")


assert es_http(b"POST / HTTP/1.1\r\n") and not es_http(b'{"pan": 0.5, "tilt": 0}\n')


async def ordenes(lector, escritor):
    try:
        primera = True
        while linea := await lector.readline():
            if primera and es_http(linea):
                return  # sin tocar pan/tilt de la conexion buena (finally solo cierra esta)
            primera = False
            try:
                o = json.loads(linea)
                estado.update(pan=max(-1.0, min(1.0, float(o["pan"]))), tilt=max(-1.0, min(1.0, float(o["tilt"]))), ultima=time.monotonic())
            except (ValueError, KeyError, TypeError):
                pass
    finally:
        if not primera:  # solo la conexion que mandaba ordenes deja el gimbal quieto al cerrarse
            estado.update(pan=0.0, tilt=0.0)
        escritor.close()


async def http_estado(lector, escritor):
    pedido = (await lector.readline()).decode("latin-1").split()
    cabeceras = []
    while (l := await lector.readline()) not in (b"\r\n", b"\n", b""):
        cabeceras.append(l.decode("latin-1").strip().lower())
    if len(pedido) >= 2 and pedido[0] == "POST" and "x-cerritos: 1" in cabeceras and pedido[1] in ("/detener", "/reanudar"):
        estado.update(detenido=pedido[1] == "/detener", pan=0.0, tilt=0.0)
    cuerpo = json.dumps({k: v for k, v in estado.items() if k != "ultima"}).encode()
    escritor.write(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n" % len(cuerpo) + cuerpo)
    await escritor.drain(); escritor.close()


async def main():
    p = argparse.ArgumentParser()
    p.add_argument("--nombre", default="M0X")
    a = p.parse_args()
    await asyncio.start_server(ordenes, "127.0.0.1", 8766)
    await asyncio.start_server(http_estado, "127.0.0.1", 8767)
    print("Control del gimbal: ordenes en 127.0.0.1:8766, estado en http://127.0.0.1:8767/estado", flush=True)
    await bluetooth(a.nombre)


if __name__ == "__main__":
    asyncio.run(main())
