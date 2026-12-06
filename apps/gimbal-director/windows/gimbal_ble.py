"""Control del gimbal TOKQI M0X por Bluetooth desde Windows (equivalente a la app TOKQI del Mac).

Mismo protocolo que Sources/TOKQIController/GimbalProtocol.swift (probado en el gimbal real desde el Mac):
servicio FFE0, escritura FFE1 (sin respuesta), estado FFE2 (notificaciones); inicio alternando
48 04 00 04 y 01 09 04 48 04 00 04 hasta recibir estado; movimiento 01 09 06 48 06 01 X Y CS, con X/Y velocidad
(128 = quieto) y CS = ((06 ^ 01 ^ X ^ Y) + X) & 0xFF.

Escucha en 127.0.0.1:8766 lineas JSON {"pan": -1..1, "tilt": -1..1} (igual que la app del Mac), asi el director
(main.mjs --gimbal) y el panel del gimbal funcionan igual en Windows. Si no llega una orden en 0,65 s, se detiene.
Primera linea TCP: {"auth":"<token>"}; token compartido en ~/.cerritos/control-token o CERRITOS_CONTROL_TOKEN.
Estado/control HTTP con Authorization: Bearer <token>. GET http://127.0.0.1:8767/estado.
POST /detener y /reanudar: DETENER con prioridad, se queda
quieto hasta reanudar. Sin Bluetooth en el PC: salida "via iPhone" (iphone-obs/protocol/CCAM-GIMBAL.md).

Uso: python gimbal_ble.py [--nombre M0X]      (necesita Bluetooth en el PC: adaptador USB si no tiene)
"""
import argparse, asyncio, json, time, math, sys
from pathlib import Path
from email.parser import Parser
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from seguridad_local import token_control, autenticar_linea, es_pedido_http, validar_http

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
control_ocupado = False

async def ordenes(lector, escritor):
    global control_ocupado
    autorizado = False
    try:
        linea = await asyncio.wait_for(lector.readline(), 3)
        if not autenticar_linea(linea, token_control()) or control_ocupado:
            return
        autorizado = control_ocupado = True
        while linea := await lector.readline():
            if len(linea) > 4096 or es_pedido_http(linea):
                return
            try:
                o = json.loads(linea)
                pan, tilt = float(o["pan"]), float(o["tilt"])
                if not math.isfinite(pan) or not math.isfinite(tilt):
                    return
                estado.update(pan=max(-1.0, min(1.0, pan)), tilt=max(-1.0, min(1.0, tilt)), ultima=time.monotonic())
            except (ValueError, KeyError, TypeError):
                return
    except (OSError, ValueError, asyncio.TimeoutError):
        pass
    finally:
        if autorizado:
            estado.update(pan=0.0, tilt=0.0)
            control_ocupado = False
        escritor.close()


async def http_estado(lector, escritor):
    try:
        # Cabeceras acotadas y plazo total: un cliente no bloquea el servicio.
        bruto = await asyncio.wait_for(lector.readuntil(b"\r\n\r\n"), 3)
        if len(bruto) > 16384:
            return
        primera, resto = bruto.decode("latin-1").split("\r\n", 1)
        pedido = primera.split()
        if len(pedido) != 3 or pedido[2] != "HTTP/1.1":
            codigo = 400
        else:
            headers = Parser().parsestr(resto)
            codigo = validar_http(pedido[0], headers, escritor.get_extra_info("sockname")[1], token_control())
            ruta = pedido[1].split("?", 1)[0]
            if codigo == 200:
                if pedido[0] == "GET" and ruta in ("/estado", "/gimbal/estado"):
                    pass
                elif pedido[0] == "POST" and ruta in ("/detener", "/reanudar"):
                    estado.update(detenido=ruta == "/detener", pan=0.0, tilt=0.0)
                else:
                    codigo = 404
        cuerpo = json.dumps({k: v for k, v in estado.items() if k != "ultima"} if codigo == 200 else {"error": "Pedido rechazado"}).encode()
        escritor.write((f"HTTP/1.1 {codigo} Respuesta\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {len(cuerpo)}\r\n\r\n").encode() + cuerpo)
        await escritor.drain()
    except (OSError, ValueError, asyncio.TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
        pass
    finally:
        escritor.close()


async def main():
    p = argparse.ArgumentParser()
    p.add_argument("--nombre", default="M0X")
    a = p.parse_args()
    token_control()  # falla antes de abrir puertos si la configuracion es invalida
    await asyncio.start_server(ordenes, "127.0.0.1", 8766)
    await asyncio.start_server(http_estado, "127.0.0.1", 8767)
    print("Control del gimbal: ordenes en 127.0.0.1:8766, estado en http://127.0.0.1:8767/estado", flush=True)
    await bluetooth(a.nombre)


if __name__ == "__main__":
    asyncio.run(main())
