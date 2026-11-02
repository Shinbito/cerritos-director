"""Ensayo real HTTP de ultimo cuadro, sin GPU ni iPhone. 30 min por defecto.

python prueba_larga.py --segundos 1800 --salida resultado.json
Dos mitades a 30/60 c/s; clientes rapido y lento (8 c/s), mas uno detenido.
La edad se mide desde Ultimo.poner hasta terminar de recibir cada JPEG.
No incluye captura/JPEG del iPhone ni decodificacion/render de OBS.
"""
import argparse
import http.client
import json
import socket
import statistics
import threading
import time
from pathlib import Path
from recibir_iphone import Ultimo, crear_servidor


def ensayo(segundos):
    ultimo = Ultimo()
    server = crear_servidor(ultimo, 0)
    puerto = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    fin = threading.Event()
    inicio = time.monotonic()
    datos = {k: [] for k in ("rapido", "lento")}
    errores = []
    reconexiones = {k: 0 for k in datos}
    # Imagen sintetica grande: fuerza presion de TCP tambien en loopback.
    jpeg = b"\xff\xd8" + b"x" * (96 * 1024 - 4) + b"\xff\xd9"

    def productor():
        proximo = time.monotonic()
        while not fin.is_set():
            t = time.monotonic() - inicio
            fps = 30 if t < segundos / 2 else 60
            ultimo.poner(jpeg, False)
            proximo += 1 / fps
            fin.wait(max(0, proximo - time.monotonic()))

    def cliente(nombre, pausa):
        while not fin.is_set():
            conn = http.client.HTTPConnection("127.0.0.1", puerto, timeout=3)
            try:
                conn.connect()
                conn.sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 16 * 1024)
                conn.request("GET", "/stream.mjpg")
                response = conn.getresponse()
                while not fin.is_set():
                    line = response.readline()
                    if not line:
                        break
                    if line.strip() != b"--cuadro":
                        continue
                    headers = {}
                    while True:
                        line = response.readline()
                        if line in (b"\r\n", b"\n", b""):
                            break
                        key, value = line.decode().split(":", 1)
                        headers[key.lower()] = value.strip()
                    n = int(headers["content-length"])
                    body = response.read(n)
                    if len(body) != n:
                        break
                    t = time.monotonic()
                    datos[nombre].append((t - inicio, t - float(headers["x-cuadro-monotonic"]), int(headers["x-cuadro-n"])))
                    fin.wait(pausa)
            except (OSError, http.client.HTTPException, ValueError) as e:
                errores.append(type(e).__name__)
            finally:
                conn.close()
                reconexiones[nombre] += 1

    # Un lector que no consume no debe frenar al resto ni al productor.
    detenido = socket.create_connection(("127.0.0.1", puerto))
    detenido.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1024)
    detenido.sendall(b"GET /stream.mjpg HTTP/1.0\r\n\r\n")
    hilos = [threading.Thread(target=productor, daemon=True)]
    hilos += [threading.Thread(target=cliente, args=(k, p), daemon=True) for k, p in (("rapido", 0), ("lento", .12))]
    for h in hilos:
        h.start()
    while time.monotonic() - inicio < segundos:
        time.sleep(min(1, max(.001, segundos - (time.monotonic() - inicio))))
    fin.set()
    for h in hilos:
        h.join(4)
    detenido.close()
    server.shutdown()
    server.server_close()
    filas = []
    for fps, a, b in ((30, 0, segundos/2), (60, segundos/2, segundos)):
        for nombre, muestras in datos.items():
            s = [(t, e, n) for t, e, n in muestras if a+min(2, segundos/20) <= t < b]
            edades = sorted(e*1000 for _, e, _ in s)
            borde = max(1, len(s)//5)
            primeros = statistics.median(e for _, e, _ in s[:borde])*1000
            ultimos = statistics.median(e for _, e, _ in s[-borde:])*1000
            filas.append(dict(fps_envio=fps, cliente=nombre, cuadros=len(s),
                fps_recibidos=len(s)/max(.001, b-a-min(2, segundos/20)),
                edad_mediana_ms=statistics.median(edades), p99_ms=edades[int(.99*(len(edades)-1))],
                max_ms=max(edades), primeros_ms=primeros, ultimos_ms=ultimos,
                crecimiento_ms=ultimos-primeros,
                saltados=sum(max(0, s[i][2]-s[i-1][2]-1) for i in range(1,len(s)))))
    sin_acumulacion = all(f["max_ms"] < 2000 and f["crecimiento_ms"] < 250 for f in filas)
    sin_acumulacion &= all(f["saltados"] > 0 for f in filas if f["cliente"] == "lento")
    ritmo_suficiente = all(f["fps_recibidos"] > f["fps_envio"]*.90 for f in filas if f["cliente"] == "rapido")
    correcto = sin_acumulacion and ritmo_suficiente
    return dict(segundos_reales=time.monotonic()-inicio, correcto=correcto, filas=filas,
                sin_acumulacion=sin_acumulacion, ritmo_suficiente=ritmo_suficiente,
                reconexiones=reconexiones, errores=errores[-20:], jpeg_bytes=len(jpeg))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--segundos", type=float, default=1800)
    p.add_argument("--salida", default="prueba_larga.json")
    a = p.parse_args()
    r = ensayo(a.segundos)
    Path(a.salida).write_text(json.dumps(r, indent=2), encoding="utf8")
    print(json.dumps(r), flush=True)
    raise SystemExit(0 if r["correcto"] else 1)
